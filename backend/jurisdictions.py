from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from database import get_db
from jurisdiction_schemas import (
    JurisdictionChoice,
    JurisdictionCoverage,
    LegalSourceOut,
)
from models import Jurisdiction, LegalDocument, LegalSource

router = APIRouter(prefix="/jurisdictions", tags=["jurisdictions"])


def _document_count(db: Session, code: str) -> int:
    return (
        db.query(func.count(LegalDocument.id))
        .filter(LegalDocument.jurisdiction_code == code)
        .scalar()
        or 0
    )


def _jurisdiction_choice(
    jurisdiction: Jurisdiction,
    count: int,
    latest,
) -> JurisdictionChoice:
    covered = count > 0
    message = (
        f"{count} source documents loaded."
        if covered
        else "No legal documents are loaded for this country yet."
    )
    return JurisdictionChoice(
        code=jurisdiction.code,
        name=jurisdiction.name,
        currency_code=(
            jurisdiction.currency_code
            if jurisdiction.currency_code != "XXX"
            else None
        ),
        covered=covered,
        document_count=count,
        last_updated_at=latest,
        coverage_message=message,
    )


def _jurisdiction_stats(db: Session) -> dict[str, tuple[int, object]]:
    rows = (
        db.query(
            LegalDocument.jurisdiction_code,
            func.count(LegalDocument.id),
            func.max(LegalDocument.retrieved_at),
        )
        .group_by(LegalDocument.jurisdiction_code)
        .all()
    )
    return {code: (count, latest) for code, count, latest in rows}


@router.get("", response_model=list[JurisdictionChoice])
def list_jurisdictions(db: Session = Depends(get_db)):
    jurisdictions = (
        db.query(Jurisdiction)
        .filter(Jurisdiction.is_active.is_(True))
        .order_by(Jurisdiction.name)
        .all()
    )
    stats = _jurisdiction_stats(db)
    return [
        _jurisdiction_choice(item, *stats.get(item.code, (0, None)))
        for item in jurisdictions
    ]


@router.get("/coverage", response_model=list[JurisdictionCoverage])
def list_jurisdiction_coverage(db: Session = Depends(get_db)):
    jurisdictions = (
        db.query(Jurisdiction)
        .filter(Jurisdiction.is_active.is_(True))
        .order_by(Jurisdiction.name)
        .all()
    )
    stats = _jurisdiction_stats(db)
    sources = (
        db.query(LegalSource)
        .order_by(LegalSource.source_type, LegalSource.name)
        .all()
    )
    source_counts = dict(
        db.query(LegalDocument.source_id, func.count(LegalDocument.id))
        .group_by(LegalDocument.source_id)
        .all()
    )
    sources_by_country: dict[str, list[LegalSourceOut]] = {}
    for source in sources:
        sources_by_country.setdefault(source.jurisdiction_code, []).append(
            LegalSourceOut(
                id=source.id,
                name=source.name,
                source_type=source.source_type,
                source_url=source.source_url,
                terms_url=source.terms_url,
                license_name=source.license_name,
                access_status=source.access_status,
                access_policy=source.access_policy,
                document_count=source_counts.get(source.id, 0),
            )
        )

    return [
        JurisdictionCoverage(
            jurisdiction=_jurisdiction_choice(
                item, *stats.get(item.code, (0, None))
            ),
            sources=sources_by_country.get(item.code, []),
        )
        for item in jurisdictions
    ]


@router.get("/{code}/coverage", response_model=JurisdictionCoverage)
def jurisdiction_coverage(code: str, db: Session = Depends(get_db)):
    normalized_code = code.upper()
    jurisdiction = (
        db.query(Jurisdiction)
        .filter(
            Jurisdiction.code == normalized_code,
            Jurisdiction.is_active.is_(True),
        )
        .first()
    )
    if jurisdiction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This country is not in the coverage list yet.",
        )

    sources = (
        db.query(LegalSource)
        .filter(LegalSource.jurisdiction_code == normalized_code)
        .order_by(LegalSource.source_type, LegalSource.name)
        .all()
    )
    source_counts = dict(
        db.query(LegalDocument.source_id, func.count(LegalDocument.id))
        .group_by(LegalDocument.source_id)
        .all()
    )
    source_results = [
        LegalSourceOut(
            id=source.id,
            name=source.name,
            source_type=source.source_type,
            source_url=source.source_url,
            terms_url=source.terms_url,
            license_name=source.license_name,
            access_status=source.access_status,
            access_policy=source.access_policy,
            document_count=source_counts.get(source.id, 0),
        )
        for source in sources
    ]

    return JurisdictionCoverage(
        jurisdiction=_jurisdiction_choice(
            jurisdiction,
            *_jurisdiction_stats(db).get(jurisdiction.code, (0, None)),
        ),
        sources=source_results,
    )
