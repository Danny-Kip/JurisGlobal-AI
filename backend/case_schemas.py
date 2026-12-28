from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

CaseStatus = Literal["open", "closed", "archived"]


class CaseCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    case_number: str | None = Field(default=None, max_length=100)
    court: str | None = Field(default=None, max_length=200)
    status: CaseStatus = "open"
    summary: str | None = Field(default=None, max_length=5000)

    @field_validator("title")
    @classmethod
    def non_blank_title(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 3:
            raise ValueError("Title must contain at least 3 characters.")
        return cleaned


class CaseUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    case_number: str | None = Field(default=None, max_length=100)
    court: str | None = Field(default=None, max_length=200)
    status: CaseStatus | None = None
    summary: str | None = Field(default=None, max_length=5000)

    @field_validator("title")
    @classmethod
    def non_blank_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if len(cleaned) < 3:
            raise ValueError("Title must contain at least 3 characters.")
        return cleaned


class CaseOut(BaseModel):
    id: int
    title: str
    case_number: str | None = None
    court: str | None = None
    status: CaseStatus
    summary: str | None = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class CaseStats(BaseModel):
    case_files: int