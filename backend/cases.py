from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from case_schemas import CaseCreate, CaseOut, CaseStats, CaseUpdate
from database import get_db
from deps import require_permission
from models import Case, User

router = APIRouter(prefix="/cases", tags=["cases"])


def _get_own_case(case_id: int, user: User, db: Session) -> Case:
    # Someone else's case looks the same as a missing one, so ids can't be probed.
    case = db.query(Case).filter(Case.id == case_id, Case.owner_id == user.id).first()
    if case is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found.")
    return case


@router.get("", response_model=list[CaseOut])
def list_cases(
    user: User = Depends(require_permission("cases:read")),
    db: Session = Depends(get_db),
):
    return (
        db.query(Case)
        .filter(Case.owner_id == user.id)
        .order_by(Case.updated_at.desc())
        .all()
    )


@router.get("/stats", response_model=CaseStats)
def case_stats(
    user: User = Depends(require_permission("cases:read")),
    db: Session = Depends(get_db),
):
    case_files = db.query(Case).filter(Case.owner_id == user.id).count()
    return CaseStats(case_files=case_files)


@router.post("", response_model=CaseOut, status_code=status.HTTP_201_CREATED)
def create_case(
    payload: CaseCreate,
    user: User = Depends(require_permission("cases:write")),
    db: Session = Depends(get_db),
):
    case = Case(owner_id=user.id, **payload.model_dump())
    db.add(case)
    db.commit()
    db.refresh(case)
    return case


@router.get("/{case_id}", response_model=CaseOut)
def get_case(
    case_id: int,
    user: User = Depends(require_permission("cases:read")),
    db: Session = Depends(get_db),
):
    return _get_own_case(case_id, user, db)


@router.patch("/{case_id}", response_model=CaseOut)
def update_case(
    case_id: int,
    payload: CaseUpdate,
    user: User = Depends(require_permission("cases:write")),
    db: Session = Depends(get_db),
):
    case = _get_own_case(case_id, user, db)
    for field, value in payload.model_dump(exclude_unset=True).items():
        # title and status are required, so an explicit null is ignored
        if value is None and field in ("title", "status"):
            continue
        setattr(case, field, value)
    db.commit()
    db.refresh(case)
    return case


@router.delete("/{case_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_case(
    case_id: int,
    user: User = Depends(require_permission("cases:write")),
    db: Session = Depends(get_db),
):
    case = _get_own_case(case_id, user, db)
    db.delete(case)
    db.commit()