from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from typing import Literal

from chatbot import (
    AIConfigurationError,
    InvalidResearchCitationsError,
    generate_followup_answer,
    generate_general_research_answer,
    generate_research_answer,
)
from database import get_db
from deps import require_permission
from jurisdiction_schemas import ResearchMatch, ResearchRequest, ResearchResponse
from models import Jurisdiction, LegalDocument, User

router = APIRouter(prefix="/research", tags=["research"])


def _escape_like(value: str) -> str:
    """Escape SQL LIKE wildcards so user questions match literally."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _document_score(document: LegalDocument, terms: list[str]) -> int:
    text = document.full_text.lower()
    return sum(text.count(term.lower()) for term in terms)


def _general_guidance(
    payload: ResearchRequest,
    jurisdiction_name: str,
) -> tuple[str, bool]:
    try:
        answer = generate_general_research_answer(
            payload.question.strip(),
            jurisdiction_name,
            audience=payload.audience,
            other_role=payload.other_role,
            conversation=[
                {"role": message.role, "content": message.content}
                for message in payload.conversation
            ],
        )
    except AIConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

    if answer is None:
        return (
            "AI is not configured. Configure an AI provider to receive "
            "general guidance for this jurisdiction.",
            False,
        )

    disclaimer = (
        f"Research notes for {jurisdiction_name}. This response was not verified "
        "against current official legal sources and may be incomplete or "
        "inaccurate. Confirm applicable law before relying on it."
    )
    return f"{disclaimer}\n\n{answer}", True


@router.post("/search", response_model=ResearchResponse)
def search_research(
    payload: ResearchRequest,
    user: User = Depends(require_permission("research:read")),
    db: Session = Depends(get_db),
):
    jurisdiction_code = (
        payload.jurisdiction_code or user.default_jurisdiction_code
    ).upper()
    jurisdiction = (
        db.query(Jurisdiction)
        .filter(
            Jurisdiction.code == jurisdiction_code,
            Jurisdiction.is_active.is_(True),
        )
        .first()
    )
    if jurisdiction is None:
        return ResearchResponse(
            jurisdiction_code=jurisdiction_code,
            jurisdiction_name=jurisdiction_code,
            status="not_covered",
            answer=(
                f"Not found in the loaded sources for {jurisdiction_code}. "
                "That country is not in the coverage list yet."
            ),
            matches=[],
        )
    jurisdiction_name = str(jurisdiction.name)

    documents_count = (
        db.query(func.count(LegalDocument.id))
        .filter(LegalDocument.jurisdiction_code == jurisdiction_code)
        .scalar()
        or 0
    )
    if not documents_count:
        answer, ai_generated = _general_guidance(payload, jurisdiction_name)
        return ResearchResponse(
            jurisdiction_code=jurisdiction.code,
            jurisdiction_name=jurisdiction_name,
            status="worldwide_fallback",
            answer=answer,
            ai_generated=ai_generated,
            matches=[],
        )

    query_text = payload.question.strip()
    terms = list(dict.fromkeys(term for term in query_text.split() if len(term) >= 3))[:12]
    like_patterns = [_escape_like(term) for term in terms]
    conditions = [
        LegalDocument.full_text.ilike(f"%{pattern}%", escape="\\")
        for pattern in like_patterns
    ]
    if not conditions:
        conditions = [
            LegalDocument.full_text.ilike(f"%{_escape_like(query_text)}%", escape="\\")
        ]

    documents = (
        db.query(LegalDocument)
        .filter(
            LegalDocument.jurisdiction_code == jurisdiction_code,
            or_(*conditions),
        )
        .order_by(LegalDocument.retrieved_at.desc())
        .limit(30)
        .all()
    )
    ranked = sorted(
        documents,
        key=lambda doc: (_document_score(doc, terms or [query_text]), doc.retrieved_at),
        reverse=True,
    )[:10]

    if not ranked:
        answer, ai_generated = _general_guidance(payload, jurisdiction_name)
        return ResearchResponse(
            jurisdiction_code=jurisdiction.code,
            jurisdiction_name=jurisdiction_name,
            status="worldwide_fallback",
            answer=answer,
            ai_generated=ai_generated,
            matches=[],
        )

    sources = [
        {
            "id": f"D{index}",
            "title": document.title,
            "citation": document.citation or "",
            "source_url": document.source_url,
            "passage": document.full_text[:5000],
        }
        for index, document in enumerate(ranked, start=1)
    ]
    matches = [
        ResearchMatch(
            document_id=document.id,
            source_ref=f"D{index}",
            document_type=document.document_type,
            title=document.title,
            citation=document.citation,
            passage=document.full_text,
            source_url=document.source_url,
            retrieved_at=document.retrieved_at,
            version_label=document.version_label,
            in_force_from=document.in_force_from,
            in_force_to=document.in_force_to,
        )
        for index, document in enumerate(ranked, start=1)
    ]
    conversation = [
        {"role": message.role, "content": message.content}
        for message in payload.conversation
    ]
    try:
        ai_answer = generate_research_answer(
            query_text,
            jurisdiction_name,
            sources,
            audience=payload.audience,
            other_role=payload.other_role,
            conversation=conversation,
        )
    except AIConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except InvalidResearchCitationsError:
        answer, ai_generated = _general_guidance(payload, jurisdiction_name)
        return ResearchResponse(
            jurisdiction_code=jurisdiction.code,
            jurisdiction_name=jurisdiction_name,
            status="worldwide_fallback",
            answer=answer,
            ai_generated=ai_generated,
            matches=matches,
        )

    answer = (
        ai_answer
        if ai_answer is not None
        else (
            "AI analysis is unavailable. These are matching passages from stored "
            f"sources for {jurisdiction_name}; no AI answer was generated."
        )
    )

    return ResearchResponse(
        jurisdiction_code=jurisdiction.code,
        jurisdiction_name=jurisdiction_name,
        status="matches_found",
        answer=answer,
        ai_generated=ai_answer is not None,
        matches=matches,
    )


class FollowupRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    jurisdiction_code: str | None = Field(default=None, pattern=r"^[A-Z]{2}$")
    audience: Literal["lawyer", "judge", "prosecutor", "researcher", "other"] = "researcher"
    other_role: str | None = Field(default=None, max_length=80)
    conversation: list[ResearchConversationMessage] = Field(default_factory=list, max_length=20)


@router.post("/followup")
def followup_research(
    payload: FollowupRequest,
    user: User = Depends(require_permission("research:read")),
    db: Session = Depends(get_db),
):
    jurisdiction_code = (
        payload.jurisdiction_code or user.default_jurisdiction_code
    ).upper()
    jurisdiction = (
        db.query(Jurisdiction)
        .filter(Jurisdiction.code == jurisdiction_code, Jurisdiction.is_active.is_(True))
        .first()
    )
    jurisdiction_name = jurisdiction.name if jurisdiction else jurisdiction_code

    conversation = [
        {"role": m.role, "content": m.content} for m in payload.conversation
    ]

    try:
        answer = generate_followup_answer(
            payload.question.strip(),
            jurisdiction_name,
            audience=payload.audience,
            other_role=payload.other_role,
            conversation=conversation,
        )
    except AIConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

    if answer is None:
        answer = "AI is not configured. Cannot answer follow-up."

    return {"answer": answer, "jurisdiction_name": jurisdiction_name}
