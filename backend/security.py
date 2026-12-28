import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

import bcrypt
import jwt

ENVIRONMENT = os.getenv("JURISGLOBAL_ENV", os.getenv("ENVIRONMENT", "development")).strip().lower()
ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = 60


def _load_secret_key() -> str:
    configured = os.getenv("JURISGLOBAL_SECRET_KEY", "").strip()
    if configured:
        if ENVIRONMENT == "production" and len(configured) < 32:
            raise RuntimeError(
                "JURISGLOBAL_SECRET_KEY must be at least 32 characters in production."
            )
        return configured

    if ENVIRONMENT == "production":
        raise RuntimeError("JURISGLOBAL_SECRET_KEY must be set in production.")

    # Stable across restarts for local development, never used in production.
    dev_key_file = Path(__file__).resolve().parent / ".dev_secret_key"
    try:
        key = dev_key_file.read_text(encoding="utf-8").strip()
        if len(key) < 32:
            raise ValueError
    except (OSError, ValueError):
        key = secrets.token_urlsafe(48)
        try:
            dev_key_file.write_text(key, encoding="utf-8")
        except OSError:
            pass
    return key


SECRET_KEY = _load_secret_key()


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def create_token(
    subject: str,
    token_type: str = "access",
    minutes: int = ACCESS_TOKEN_MINUTES,
) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": subject,
        "type": token_type,
        "iat": now,
        "exp": now + timedelta(minutes=minutes),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    return jwt.decode(
        token,
        SECRET_KEY,
        algorithms=[ALGORITHM],
        options={"require": ["sub", "type", "iat", "exp"]},
    )
