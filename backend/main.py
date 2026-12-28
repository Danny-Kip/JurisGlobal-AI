import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))

import pycountry
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import models  # noqa: F401  (registers the tables with SQLAlchemy)
from auth import router as auth_router
from cases import router as cases_router
from database import SessionLocal, engine, ensure_schema
from ingestion import router as ingestion_router, seed_open_sources
from jurisdictions import router as jurisdictions_router
from models import Jurisdiction, LegalSource
from research import router as research_router


def _configured_origins() -> list[str]:
    configured = os.getenv("CORS_ORIGINS", "")
    origins = [origin.strip() for origin in configured.split(",") if origin.strip()]
    if origins:
        return origins
    return ["http://localhost:3000", "http://127.0.0.1:3000"]


def seed_jurisdiction_catalog() -> None:
    db = SessionLocal()
    try:
        existing_codes = {code for (code,) in db.query(Jurisdiction.code).all()}
        for country in pycountry.countries:
            if country.alpha_2 in existing_codes:
                continue
            db.add(
                Jurisdiction(
                    code=country.alpha_2,
                    name=country.name,
                    currency_code="KES" if country.alpha_2 == "KE" else "XXX",
                    is_active=True,
                )
            )
        db.flush()

        known_sources = {
            source.name
            for source in db.query(LegalSource)
            .filter(LegalSource.jurisdiction_code == "KE")
            .all()
        }
        sources = (
            {
                "name": "Kenya Law - Laws of Kenya",
                "source_type": "legislation",
                "source_url": "https://kenyalaw.org/legislation/",
                "access_status": "authorization_required",
                "terms_url": "https://kenyalaw.org/robots.txt",
                "license_name": None,
                "access_policy": (
                    "The published robots.txt disallows AI input. Do not "
                    "ingest unless permission or an authorized API permits it."
                ),
            },
            {
                "name": "Kenya Law - Case Law",
                "source_type": "judgments",
                "source_url": "https://kenyalaw.org/judgments/",
                "access_status": "authorization_required",
                "terms_url": "https://kenyalaw.org/robots.txt",
                "license_name": None,
                "access_policy": (
                    "The published robots.txt disallows AI input and crawling "
                    "of judgment routes. Do not ingest unless permission or "
                    "an authorized API permits it."
                ),
            },
            {
                "name": "Laws.Africa Content API - Kenya legislation candidate",
                "source_type": "legislation",
                "source_url": "https://laws.africa/platform/content/",
                "access_status": "license_required",
                "terms_url": "https://laws.africa/platform/content/",
                "license_name": None,
                "access_policy": (
                    "A licensed content API is advertised for internal "
                    "retrieval and embeddings. Kenya availability and license "
                    "provisioning must be confirmed before ingestion. This "
                    "offer does not include judgments."
                ),
            },
        )
        for source in sources:
            if source["name"] in known_sources:
                continue
            db.add(
                LegalSource(
                    jurisdiction_code="KE",
                    name=source["name"],
                    source_type=source["source_type"],
                    source_url=source["source_url"],
                    terms_url=source["terms_url"],
                    license_name=source["license_name"],
                    access_status=source["access_status"],
                    access_policy=source["access_policy"],
                )
            )
        db.commit()
        seed_open_sources(db)
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_schema()
    seed_jurisdiction_catalog()
    yield


app = FastAPI(title="JurisGlobal AI API", lifespan=lifespan)

_origins = _configured_origins()
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials="*" not in _origins,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

# The frontend calls /api/..., so everything lives under /api
app.include_router(auth_router, prefix="/api")
app.include_router(cases_router, prefix="/api")
app.include_router(jurisdictions_router, prefix="/api")
app.include_router(research_router, prefix="/api")
app.include_router(ingestion_router, prefix="/api")


@app.get("/health")
def health():
    from sqlalchemy import text

    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return {"status": "ok"}
