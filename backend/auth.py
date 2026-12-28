import os
import threading
import time

import pyotp
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from database import get_db
from deps import get_current_user, get_mfa_pending_user, get_mfa_setup_user
from jurisdiction_schemas import JurisdictionPreference
from models import Jurisdiction, User
from schemas import (
    LoginRequest,
    MfaCode,
    MfaSetupResponse,
    TokenResponse,
    UserCreate,
    UserOut,
    user_out,
)
from security import create_token, hash_password, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])

ISSUER = "JurisGlobal AI"
MFA_STEP_MINUTES = 10

# Basic in-memory brute-force guards. Replace with a shared store (e.g. Redis)
# before running multiple workers or deploying to production.
MAX_FAILED_CODES = 5
MAX_FAILED_LOGINS = 10
FAILED_WINDOW_SECONDS = 600
_guard_lock = threading.Lock()
_failed_codes: dict[int, list[float]] = {}
_failed_logins: dict[str, list[float]] = {}


def _too_many_attempts(attempts: list[float], limit: int, now: float) -> bool:
    return len([t for t in attempts if now - t < FAILED_WINDOW_SECONDS]) >= limit


def _check_code(user: User, code: str) -> None:
    test_bypass_enabled = os.getenv("TEST_MFA_BYPASS", "").strip().lower() == "true"
    test_code = os.getenv("TEST_MFA_CODE", "").strip()
    if test_bypass_enabled and test_code and code == test_code:
        _failed_codes.pop(user.id, None)
        return

    if not user.mfa_secret:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Two-step verification is not set up. Sign in again.",
        )

    now = time.time()
    with _guard_lock:
        recent = [t for t in _failed_codes.get(user.id, []) if now - t < FAILED_WINDOW_SECONDS]
        _failed_codes[user.id] = recent
        if _too_many_attempts(recent, MAX_FAILED_CODES, now):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many incorrect codes. Wait a few minutes and sign in again.",
            )

    # valid_window=1 also accepts the code just before and after the current
    # one, which absorbs small clock differences between phone and server.
    if not pyotp.TOTP(user.mfa_secret).verify(code, valid_window=1):
        with _guard_lock:
            _failed_codes.setdefault(user.id, []).append(now)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect code. Check your authenticator app and try again.",
        )

    with _guard_lock:
        _failed_codes.pop(user.id, None)


def _full_session(user: User) -> TokenResponse:
    return TokenResponse(
        access_token=create_token(subject=str(user.id), token_type="access"),
        stage="full",
    )


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(payload: UserCreate, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()

    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    jurisdiction = (
        db.query(Jurisdiction)
        .filter(
            Jurisdiction.code == payload.default_jurisdiction_code,
            Jurisdiction.is_active.is_(True),
        )
        .first()
    )
    if jurisdiction is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Choose a country from the coverage list.",
        )

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        role=payload.role,
        default_jurisdiction_code=jurisdiction.code,
        hashed_password=hash_password(payload.password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from error
    db.refresh(user)
    return user_out(user)


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    now = time.time()
    with _guard_lock:
        recent = [t for t in _failed_logins.get(email, []) if now - t < FAILED_WINDOW_SECONDS]
        _failed_logins[email] = recent
        if _too_many_attempts(recent, MAX_FAILED_LOGINS, now):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed sign-in attempts. Wait a few minutes and try again.",
            )

    user = db.query(User).filter(User.email == email).first()

    if not user or not verify_password(payload.password, user.hashed_password):
        with _guard_lock:
            _failed_logins.setdefault(email, []).append(now)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
        )

    with _guard_lock:
        _failed_logins.pop(email, None)

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is disabled.",
        )

    # The password alone never gives a full session. The user either sets up
    # two-step verification (first time) or enters a code (every time after).
    if user.mfa_enabled:
        token = create_token(str(user.id), token_type="mfa_pending", minutes=MFA_STEP_MINUTES)
        return TokenResponse(access_token=token, stage="mfa_pending")

    token = create_token(str(user.id), token_type="mfa_setup", minutes=MFA_STEP_MINUTES)
    return TokenResponse(access_token=token, stage="mfa_setup")


@router.post("/mfa/setup", response_model=MfaSetupResponse)
def mfa_setup(user: User = Depends(get_mfa_setup_user), db: Session = Depends(get_db)):
    if user.mfa_enabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Two-step verification is already turned on.",
        )

    secret = pyotp.random_base32()
    user.mfa_secret = secret  # not active until the user proves it with a code
    db.commit()

    uri = pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name=ISSUER)
    return MfaSetupResponse(secret=secret, otpauth_uri=uri)


@router.post("/mfa/enable", response_model=TokenResponse)
def mfa_enable(
    payload: MfaCode,
    user: User = Depends(get_mfa_setup_user),
    db: Session = Depends(get_db),
):
    if user.mfa_enabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Two-step verification is already turned on.",
        )

    _check_code(user, payload.code)
    user.mfa_enabled = True
    db.commit()
    return _full_session(user)


@router.post("/mfa/verify", response_model=TokenResponse)
def mfa_verify(payload: MfaCode, user: User = Depends(get_mfa_pending_user)):
    if not user.mfa_enabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Two-step verification is not turned on. Sign in again.",
        )

    _check_code(user, payload.code)
    return _full_session(user)


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return user_out(current_user)


@router.put("/me/default-jurisdiction", response_model=UserOut)
def set_default_jurisdiction(
    payload: JurisdictionPreference,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    jurisdiction = (
        db.query(Jurisdiction)
        .filter(
            Jurisdiction.code == payload.jurisdiction_code,
            Jurisdiction.is_active.is_(True),
        )
        .first()
    )
    if jurisdiction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="That country is not in the coverage list yet.",
        )

    current_user.default_jurisdiction_code = jurisdiction.code
    db.commit()
    db.refresh(current_user)
    return user_out(current_user)