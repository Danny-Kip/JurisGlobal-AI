from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
)
from database import Base


def _now():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    full_name = Column(String, nullable=True)
    role = Column(String, nullable=False, default="lawyer")
    hashed_password = Column(String, nullable=False)
    default_jurisdiction_code = Column(
        String(2), ForeignKey("jurisdictions.code"), nullable=False, default="KE"
    )
    is_active = Column(Boolean, default=True)
    mfa_enabled = Column(Boolean, default=False)
    mfa_secret = Column(String, nullable=True)
    created_at = Column(DateTime, default=_now)


class Case(Base):
    __tablename__ = "cases"

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    title = Column(String, nullable=False)
    case_number = Column(String, nullable=True)
    court = Column(String, nullable=True)
    status = Column(String, nullable=False, default="open")
    summary = Column(Text, nullable=True)
    created_at = Column(DateTime, default=_now)
    updated_at = Column(DateTime, default=_now, onupdate=_now)


class Jurisdiction(Base):
    __tablename__ = "jurisdictions"

    code = Column(String(2), primary_key=True)
    name = Column(String, nullable=False)
    currency_code = Column(String(3), nullable=False, default="XXX")
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=_now)


class LegalSource(Base):
    __tablename__ = "legal_sources"

    id = Column(Integer, primary_key=True, index=True)
    jurisdiction_code = Column(
        String(2), ForeignKey("jurisdictions.code"), index=True, nullable=False
    )
    name = Column(String, nullable=False)
    source_type = Column(String, nullable=False)
    source_url = Column(String, nullable=False)
    terms_url = Column(String, nullable=False)
    license_name = Column(String, nullable=True)
    access_status = Column(String, nullable=False, default="authorization_required")
    access_policy = Column(Text, nullable=False)


class LegalDocument(Base):
    __tablename__ = "legal_documents"

    id = Column(Integer, primary_key=True, index=True)
    jurisdiction_code = Column(
        String(2), ForeignKey("jurisdictions.code"), index=True, nullable=False
    )
    source_id = Column(Integer, ForeignKey("legal_sources.id"), index=True, nullable=False)
    document_type = Column(String, nullable=False)
    title = Column(String, nullable=False)
    citation = Column(String, nullable=True)
    source_url = Column(String, nullable=False)
    retrieved_at = Column(DateTime, nullable=False)
    language = Column(String, nullable=False, default="en")
    version_label = Column(String, nullable=True)
    in_force_from = Column(Date, nullable=True)
    in_force_to = Column(Date, nullable=True)
    court = Column(String, nullable=True)
    decided_on = Column(Date, nullable=True)
    full_text = Column(Text, nullable=False)


class IngestionRun(Base):
    __tablename__ = "ingestion_runs"

    id = Column(Integer, primary_key=True, index=True)
    source_id = Column(Integer, ForeignKey("legal_sources.id"), index=True, nullable=False)
    started_at = Column(DateTime, nullable=False, default=_now)
    completed_at = Column(DateTime, nullable=True)
    status = Column(String, nullable=False, default="pending")
    documents_added = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)