from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, get_current_user, get_org_db
from app.db.models import Case
from app.security.audit import record_event

router = APIRouter(prefix="/cases", tags=["cases"])


class CaseCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)


class CaseOut(BaseModel):
    id: UUID
    org_id: UUID
    title: str
    status: str
    created_by: UUID
    created_at: datetime

    model_config = {"from_attributes": True}


@router.post("", response_model=CaseOut, status_code=status.HTTP_201_CREATED)
async def create_case(
    payload: CaseCreate,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Case:
    case = Case(
        org_id=user.org_id,
        title=payload.title.strip(),
        status="draft",
        created_by=user.user_id,
    )
    db.add(case)
    await db.flush()
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="case.created",
        entity_type="case",
        entity_id=case.id,
        meta={"status": case.status},
    )
    await db.commit()
    await db.refresh(case)
    return case


@router.get("", response_model=list[CaseOut])
async def list_cases(
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[Case]:
    stmt = select(Case).where(Case.org_id == user.org_id).order_by(Case.created_at.desc())
    result = await db.execute(stmt)
    return list(result.scalars().all())


@router.get("/{case_id}", response_model=CaseOut)
async def get_case(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Case:
    stmt = select(Case).where(Case.id == case_id, Case.org_id == user.org_id)
    case = (await db.execute(stmt)).scalar_one_or_none()
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "CASE_NOT_FOUND", "message": "Case not found."},
        )
    return case


@router.delete("/{case_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_case(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> None:
    stmt = select(Case).where(Case.id == case_id, Case.org_id == user.org_id)
    case = (await db.execute(stmt)).scalar_one_or_none()
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "CASE_NOT_FOUND", "message": "Case not found."},
        )
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="case.deleted",
        entity_type="case",
        entity_id=case.id,
        meta={"status": "purged"},
    )
    await db.delete(case)
    await db.commit()
