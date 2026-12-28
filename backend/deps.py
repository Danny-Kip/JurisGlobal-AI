from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import PyJWTError
from sqlalchemy.orm import Session

from database import get_db
from models import User
from schemas import ROLE_PERMISSIONS
from security import decode_token

_bearer = HTTPBearer(auto_error=False)


def _invalid_token() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired authentication token.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _get_token_user(
    credentials: HTTPAuthorizationCredentials | None,
    db: Session,
    token_type: str,
) -> User:
    if credentials is None:
        raise _invalid_token()

    try:
        payload = decode_token(credentials.credentials)
    except PyJWTError as error:
        raise _invalid_token() from error

    if payload.get("type") != token_type:
        raise _invalid_token()

    subject = payload.get("sub")
    if not isinstance(subject, str):
        raise _invalid_token()
    try:
        user_id = int(subject)
    except ValueError as error:
        raise _invalid_token() from error

    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise _invalid_token()
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is disabled.",
        )
    return user


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    return _get_token_user(credentials, db, "access")


def get_mfa_pending_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    return _get_token_user(credentials, db, "mfa_pending")


def get_mfa_setup_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    return _get_token_user(credentials, db, "mfa_setup")


def require_permission(permission: str):
    """Allow the request only if the signed-in user's role has this permission."""

    def dependency(user: User = Depends(get_current_user)) -> User:
        if permission not in ROLE_PERMISSIONS.get(user.role, []):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to do this.",
            )
        return user

    return dependency
