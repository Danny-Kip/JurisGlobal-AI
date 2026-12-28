from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class JurisdictionChoice(BaseModel):
    code: str
    name: str
    currency_code: str | None
    covered: bool
    document_count: int
    last_updated_at: datetime | None
    coverage_message: str


class LegalSourceOut(BaseModel):
    id: int
    name: str
    source_type: str
    source_url: str
    terms_url: str
    license_name: str | None
    access_status: str
    access_policy: str
    document_count: int


class JurisdictionCoverage(BaseModel):
    jurisdiction: JurisdictionChoice
    sources: list[LegalSourceOut]


class JurisdictionPreference(BaseModel):
    jurisdiction_code: str = Field(pattern=r"^[A-Z]{2}$")


class ResearchConversationMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class FollowupRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    jurisdiction_code: str | None = Field(default=None, pattern=r"^[A-Z]{2}$")
    audience: Literal["lawyer", "judge", "prosecutor", "researcher", "other"] = "researcher"
    other_role: str | None = Field(default=None, max_length=80)
    conversation: list[ResearchConversationMessage] = Field(default_factory=list, max_length=20)


class ResearchRequest(BaseModel):
    question: str = Field(min_length=3, max_length=20000)
    jurisdiction_code: str | None = Field(default=None, pattern=r"^[A-Z]{2}$")
    audience: Literal["lawyer", "judge", "prosecutor", "researcher", "other"] = (
        "researcher"
    )
    other_role: str | None = Field(default=None, max_length=80)
    conversation: list[ResearchConversationMessage] = Field(
        default_factory=list,
        max_length=12,
    )


class ResearchMatch(BaseModel):
    document_id: int
    source_ref: str
    document_type: str
    title: str
    citation: str | None
    passage: str
    source_url: str
    retrieved_at: datetime
    version_label: str | None
    in_force_from: date | None
    in_force_to: date | None


class ResearchResponse(BaseModel):
    jurisdiction_code: str
    jurisdiction_name: str
    status: str
    answer: str
    ai_generated: bool = False
    matches: list[ResearchMatch]
    coverage_url: str = "/coverage"
