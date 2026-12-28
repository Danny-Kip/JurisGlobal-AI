import re
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

# Role permissions returned to the frontend and enforced by require_permission.
ROLE_PERMISSIONS: dict[str, list[str]] = {
    "lawyer": ["research:read", "cases:read", "cases:write"],
    "prosecutor": ["research:read", "cases:read", "cases:write"],
    "researcher": ["research:read"],
    "judge": ["research:read", "cases:read"],
    "admin": [
        "research:read",
        "cases:read",
        "cases:write",
        "users:manage",
        "audit:read",
        "ingestion:run",
    ],
}


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=72)
    full_name: str = Field(min_length=2)
    role: Literal["lawyer", "prosecutor", "researcher"] = "lawyer"
    default_jurisdiction_code: str = Field(pattern=r"^[A-Z]{2}$")

    @field_validator("full_name")
    @classmethod
    def non_blank_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Full name must contain at least 2 characters.")
        return cleaned

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if not (re.search(r"[a-z]", v) and re.search(r"[A-Z]", v) and re.search(r"\d", v)):
            raise ValueError(
                "Password must include upper-case, lower-case and a number."
            )
        return v


class UserOut(BaseModel):
    id: str
    email: EmailStr
    full_name: str
    role: str
    default_jurisdiction_code: str
    permissions: list[str]
    is_active: bool
    mfa_enabled: bool


def user_out(user) -> UserOut:
    """Convert a database User into the shape the frontend expects."""
    return UserOut(
        id=str(user.id),
        email=user.email,
        full_name=user.full_name or "",
        role=user.role,
        default_jurisdiction_code=user.default_jurisdiction_code,
        permissions=ROLE_PERMISSIONS.get(user.role, []),
        is_active=user.is_active,
        mfa_enabled=user.mfa_enabled,
    )


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    stage: Literal["full", "mfa_pending", "mfa_setup"] = "full"


class MfaCode(BaseModel):
    code: str = Field(pattern=r"^\d{6,8}$")


class MfaSetupResponse(BaseModel):
    secret: str
    otpauth_uri: str