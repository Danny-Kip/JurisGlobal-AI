"""Ingest verified legal documents from official open-licensed APIs.

Only allowlisted hosts and fixed API paths are fetched. Sources are registered
in ``legal_sources`` with their licence and access policy so the coverage page
always shows where each document came from. No site is scraped where robots.txt
or the terms of use prohibit automated ingestion.
"""

from __future__ import annotations

import argparse
import base64
import html
import io
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass
from datetime import date, datetime, timezone
from html.parser import HTMLParser

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from database import SessionLocal, ensure_schema, get_db
from deps import require_permission
from models import IngestionRun, LegalDocument, LegalSource

USER_AGENT = "JurisGlobalAI/1.0 (open legal data ingestion; contact: admin@jurisglobal.ai)"
MAX_TEXT_CHARS = 250_000
ALLOWED_HOSTS = {
    "www.legislation.gov.uk",
    "www.federalregister.gov",
    "api.prod.legislation.gov.au",
}

# Per-host politeness delays. legislation.gov.uk asks for Crawl-delay: 5.
_HOST_DELAYS = {
    "www.legislation.gov.uk": 5.0,
    "www.federalregister.gov": 0.5,
    "api.prod.legislation.gov.au": 0.5,
}
_last_request: dict[str, float] = {}


def _now():
    return datetime.now(timezone.utc)


def _http_get(url: str, timeout: int = 35) -> bytes:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
        raise ValueError(f"Refusing to fetch unapproved host: {parsed.hostname}")

    delay = _HOST_DELAYS.get(parsed.hostname, 1.0)
    wait = delay - (time.monotonic() - _last_request.get(parsed.hostname, 0.0))
    if wait > 0:
        time.sleep(wait)
    _last_request[parsed.hostname] = time.monotonic()

    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


class _TextExtractor(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in ("p", "br", "div", "li", "tr", "h1", "h2", "h3", "h4", "pre"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in ("p", "div", "li", "tr", "h1", "h2", "h3", "h4", "pre"):
            self.parts.append("\n")

    def handle_data(self, data):
        self.parts.append(data)


def _html_to_text(markup: str) -> str:
    extractor = _TextExtractor()
    extractor.feed(markup)
    text = html.unescape("".join(extractor.parts))
    lines = [" ".join(line.split()) for line in text.splitlines()]
    cleaned = "\n".join(line for line in lines if line)
    return cleaned[:MAX_TEXT_CHARS]


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    match = re.search(r"\d{4}-\d{2}-\d{2}", value)
    if not match:
        return None
    try:
        return date.fromisoformat(match.group(0))
    except ValueError:
        return None


@dataclass(frozen=True)
class DocumentRecord:
    document_type: str
    title: str
    citation: str | None
    source_url: str
    language: str
    version_label: str | None
    in_force_from: date | None
    full_text: str


def _fetch_uk(feed: str, limit: int) -> list[DocumentRecord]:
    """Fetch latest Acts or Statutory Instruments from legislation.gov.uk XML API."""
    atom = "{http://www.w3.org/2005/Atom}"
    feed_url = f"https://www.legislation.gov.uk/{feed}/data.feed?results-count={limit}"
    root = ET.fromstring(_http_get(feed_url))
    records: list[DocumentRecord] = []

    for entry in root.findall(f"{atom}entry"):
        title_node = entry.find(f"{atom}title")
        title = " ".join((title_node.text or "").split()) if title_node is not None else ""
        data_xml_url = None
        for link in entry.findall(f"{atom}link"):
            href = (link.get("href") or "").replace("http://", "https://")
            if "/data.xml" in href:
                data_xml_url = href
                break
        if not title or not data_xml_url:
            continue

        xml_bytes = _http_get(data_xml_url)
        legislation = ET.fromstring(xml_bytes)
        primary = next(
            (child for child in legislation if child.tag.endswith("Primary")),
            legislation,
        )
        parts: list[str] = []
        for element in primary.iter():
            tag = element.tag.rsplit("}", 1)[-1]
            if tag in ("Title", "Text"):
                chunk = " ".join("".join(element.itertext()).split())
                if chunk:
                    parts.append(chunk)
        full_text = "\n".join(parts)[:MAX_TEXT_CHARS]
        if len(full_text) < 100:
            continue

        source_url = data_xml_url.removesuffix("/data.xml")
        segments = [seg for seg in urllib.parse.urlparse(source_url).path.split("/") if seg]
        # e.g. ukpga/2026/31/2026-12-14 or uksi/2026/1234/2026-11-01
        citation = None
        if len(segments) >= 3:
            citation = f"{segments[0].upper()} {segments[1]}/{segments[2]}"
        doc_type = "Act" if feed == "ukpga" else "Statutory Instrument"

        records.append(
            DocumentRecord(
                document_type=doc_type,
                title=title,
                citation=citation,
                source_url=source_url,
                language="en",
                version_label="Latest available",
                in_force_from=_parse_date(source_url),
                full_text=full_text,
            )
        )
    return records


def _fetch_us(limit: int) -> list[DocumentRecord]:
    """Fetch recent documents from the U.S. Federal Register public API."""
    params = {
        "per_page": str(limit),
        "order": "newest",
        "fields[]": [
            "document_number",
            "title",
            "publication_date",
            "type",
            "citation",
            "html_url",
            "raw_text_url",
        ],
    }
    url = "https://www.federalregister.gov/api/v1/documents.json?" + urllib.parse.urlencode(
        params, doseq=True
    )
    results = json.loads(_http_get(url)).get("results", [])
    records: list[DocumentRecord] = []

    for item in results:
        raw_url = item.get("raw_text_url")
        if not raw_url:
            continue
        try:
            text = _html_to_text(_http_get(raw_url).decode("utf-8", errors="replace"))
        except (urllib.error.URLError, OSError, TimeoutError):
            continue
        if len(text) < 100:
            continue
        records.append(
            DocumentRecord(
                document_type=item.get("type") or "Federal Register Document",
                title=item.get("title") or item.get("document_number") or "Untitled",
                citation=item.get("citation") or item.get("document_number"),
                source_url=item.get("html_url") or raw_url,
                language="en",
                version_label=f"Published {item.get('publication_date', '')}".strip(),
                in_force_from=None,  # publication date is not necessarily effective date
                full_text=text,
            )
        )
    return records


def _epub_to_text(data: bytes) -> str:
    if data[:2] != b"PK":
        return ""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        pages = sorted(
            name
            for name in archive.namelist()
            if name.lower().endswith((".html", ".xhtml"))
        )
        chunks = [
            _html_to_text(archive.read(name).decode("utf-8", errors="replace"))
            for name in pages
        ]
    return "\n".join(chunk for chunk in chunks if chunk)[:MAX_TEXT_CHARS]


def _fetch_au(limit: int) -> list[DocumentRecord]:
    """Fetch in-force Commonwealth Acts from the Federal Register of Legislation API."""
    base = "https://api.prod.legislation.gov.au/v1"
    filt = urllib.parse.quote("collection eq 'Act' and isInForce eq true")
    order = urllib.parse.quote("year desc")
    titles_url = f"{base}/Titles?$filter={filt}&$orderby={order}&$top={limit}&$count=true"
    titles = json.loads(_http_get(titles_url)).get("value", [])
    records: list[DocumentRecord] = []

    for title in titles:
        title_id = title.get("id")
        name = title.get("name")
        if not title_id or not name:
            continue
        # The official EPUB rendition is an XHTML export of the authorised text.
        key = urllib.parse.quote(
            f"titleid='{title_id}',asatspecification='Latest',type='Primary',"
            "format='Epub',uniqueTypeNumber=0,volumeNumber=0,"
            "rectificationSpecification='Latest'"
        )
        try:
            raw = _http_get(f"{base}/documents/find({key})", timeout=60)
        except (urllib.error.URLError, OSError, TimeoutError):
            continue
        # Some responses wrap the binary in JSON with base64 "bytes".
        if raw[:1] in (b"{", b"["):
            payload = json.loads(raw)
            raw = base64.b64decode(payload.get("bytes", ""))
        text = _epub_to_text(raw)
        if len(text) < 100:
            continue
        records.append(
            DocumentRecord(
                document_type="Act",
                title=name,
                citation=f"{title_id} (Act No. {title.get('number', '?')}, {title.get('year', '?')})",
                source_url=f"https://www.legislation.gov.au/{title_id}/latest/text",
                language="en",
                version_label="Latest compilation",
                in_force_from=_parse_date(title.get("makingDate")),
                full_text=text,
            )
        )
    return records


@dataclass(frozen=True)
class SourceSpec:
    key: str
    jurisdiction_code: str
    name: str
    source_type: str
    source_url: str
    terms_url: str
    license_name: str
    access_policy: str
    fetcher: str


SOURCE_SPECS: list[SourceSpec] = [
    SourceSpec(
        key="uk_acts",
        jurisdiction_code="GB",
        name="UK legislation.gov.uk - Acts (XML API)",
        source_type="legislation",
        source_url="https://www.legislation.gov.uk/ukpga/data.feed",
        terms_url="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
        license_name="Open Government Licence v3.0",
        access_policy=(
            "Ingested from the official Atom/XML API with attribution under OGL "
            "v3.0. The Crown copyright material is not legal advice; the official "
            "legislation.gov.uk text prevails."
        ),
        fetcher="uk_ukpga",
    ),
    SourceSpec(
        key="uk_si",
        jurisdiction_code="GB",
        name="UK legislation.gov.uk - Statutory Instruments (XML API)",
        source_type="legislation",
        source_url="https://www.legislation.gov.uk/uksi/data.feed",
        terms_url="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
        license_name="Open Government Licence v3.0",
        access_policy=(
            "Ingested from the official Atom/XML API with attribution under OGL "
            "v3.0. The official legislation.gov.uk text prevails."
        ),
        fetcher="uk_uksi",
    ),
    SourceSpec(
        key="us_federal_register",
        jurisdiction_code="US",
        name="U.S. Federal Register - Rules and Notices (API)",
        source_type="legislation",
        source_url="https://www.federalregister.gov/developers/documentation/api/v1",
        terms_url="https://www.federalregister.gov/terms",
        license_name="U.S. Government work (public domain)",
        access_policy=(
            "Official U.S. government API; Federal Register documents are public "
            "domain. Publication date is not necessarily the effective date."
        ),
        fetcher="us",
    ),
    SourceSpec(
        key="au_acts",
        jurisdiction_code="AU",
        name="Federal Register of Legislation - Commonwealth Acts (API)",
        source_type="legislation",
        source_url="https://api.prod.legislation.gov.au/v1",
        terms_url="https://www.legislation.gov.au/help-and-resources/using-the-legislation-register/data-share-and-reuse",
        license_name="Creative Commons Attribution 4.0 (CC BY 4.0)",
        access_policy=(
            "Ingested from the official OData API and its EPUB renditions with "
            "attribution to the Commonwealth of Australia. The authorised "
            "Federal Register text prevails."
        ),
        fetcher="au",
    ),
]

SOURCE_SPEC_MAP = {spec.key: spec for spec in SOURCE_SPECS}


def _fetch_documents(spec: SourceSpec, limit: int) -> list[DocumentRecord]:
    if spec.fetcher.startswith("uk_"):
        return _fetch_uk(spec.fetcher.removeprefix("uk_"), limit)
    if spec.fetcher == "us":
        return _fetch_us(limit)
    if spec.fetcher == "au":
        return _fetch_au(limit)
    raise ValueError(f"Unknown fetcher: {spec.fetcher}")


def seed_open_sources(db: Session) -> None:
    """Register the open-licensed sources in legal_sources (idempotent)."""
    known = {
        source.name
        for source in db.query(LegalSource)
        .filter(LegalSource.jurisdiction_code.in_([s.jurisdiction_code for s in SOURCE_SPECS]))
        .all()
    }
    for spec in SOURCE_SPECS:
        if spec.name in known:
            continue
        db.add(
            LegalSource(
                jurisdiction_code=spec.jurisdiction_code,
                name=spec.name,
                source_type=spec.source_type,
                source_url=spec.source_url,
                terms_url=spec.terms_url,
                license_name=spec.license_name,
                access_status="open_licensed",
                access_policy=spec.access_policy,
            )
        )
    db.commit()


def ingest_source(db: Session, key: str, limit: int = 10) -> IngestionRun:
    spec = SOURCE_SPEC_MAP.get(key)
    if spec is None:
        raise ValueError(f"Unknown ingestion source: {key}")

    source = (
        db.query(LegalSource)
        .filter(LegalSource.name == spec.name)
        .first()
    )
    if source is None:
        seed_open_sources(db)
        source = db.query(LegalSource).filter(LegalSource.name == spec.name).first()

    run = IngestionRun(
        source_id=source.id,
        started_at=_now(),
        status="running",
        documents_added=0,
    )
    db.add(run)
    db.commit()

    try:
        records = _fetch_documents(spec, limit)
        existing_urls = {
            url
            for (url,) in db.query(LegalDocument.source_url)
            .filter(LegalDocument.source_id == source.id)
            .all()
        }
        added = 0
        for record in records:
            if record.source_url in existing_urls:
                continue
            db.add(
                LegalDocument(
                    jurisdiction_code=spec.jurisdiction_code,
                    source_id=source.id,
                    document_type=record.document_type,
                    title=record.title[:500],
                    citation=record.citation[:200] if record.citation else None,
                    source_url=record.source_url[:1000],
                    retrieved_at=_now(),
                    language=record.language,
                    version_label=record.version_label,
                    in_force_from=record.in_force_from,
                    full_text=record.full_text,
                )
            )
            existing_urls.add(record.source_url)
            added += 1
        db.commit()
        run.status = "completed"
        run.documents_added = added
    except Exception as error:  # noqa: BLE001 - record and surface the failure
        db.rollback()
        run.status = "failed"
        run.error_message = f"{type(error).__name__}: {error}"[:1000]
    finally:
        run.completed_at = _now()
        db.commit()
        db.refresh(run)
    return run


router = APIRouter(prefix="/admin", tags=["admin"])


class IngestRequest(BaseModel):
    limit: int = Field(default=10, ge=1, le=25)
    sources: list[str] | None = None


@router.post("/ingest")
def trigger_ingestion(
    payload: IngestRequest,
    _user=Depends(require_permission("ingestion:run")),
    db: Session = Depends(get_db),
):
    keys = payload.sources or list(SOURCE_SPEC_MAP)
    unknown = [key for key in keys if key not in SOURCE_SPEC_MAP]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown sources: {', '.join(unknown)}")
    seed_open_sources(db)
    runs = [ingest_source(db, key, payload.limit) for key in keys]
    return [
        {
            "source": next(spec.name for spec in SOURCE_SPECS if spec.key == key),
            "status": run.status,
            "documents_added": run.documents_added,
            "error_message": run.error_message,
        }
        for key, run in zip(keys, runs)
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest open-licensed legal documents")
    parser.add_argument("--limit", type=int, default=10, help="Documents per source (1-25)")
    parser.add_argument(
        "--source",
        action="append",
        choices=list(SOURCE_SPEC_MAP),
        help="Ingest only this source (repeatable)",
    )
    args = parser.parse_args()
    limit = max(1, min(25, args.limit))
    keys = args.source or list(SOURCE_SPEC_MAP)

    ensure_schema()
    db = SessionLocal()
    try:
        seed_open_sources(db)
        for key in keys:
            run = ingest_source(db, key, limit)
            print(
                f"{key}: {run.status} - {run.documents_added} documents added"
                + (f" ({run.error_message})" if run.error_message else "")
            )
    finally:
        db.close()


if __name__ == "__main__":
    main()
