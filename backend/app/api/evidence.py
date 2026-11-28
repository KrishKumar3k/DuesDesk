"""Evidence endpoints: conflicts and source-linked chronological timeline."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, get_current_user, get_org_db
from app.db.models import Case, Conflict
from app.evidence.conflict_detector import detect_conflicts, resolve_conflict
from app.evidence.timeline import build_case_timeline

router = APIRouter(tags=["evidence"])


class ConflictOut(BaseModel):
    id: UUID
    case_id: UUID
    field: str
    sources: list[dict[str, Any]]
    status: str
    resolved_value: str | None
    resolution_note: str | None

    model_config = {"from_attributes": True}


class ResolveConflictRequest(BaseModel):
    resolved_value: str = Field(min_length=1, max_length=255)
    resolution_note: str | None = Field(default=None, max_length=1000)


class TimelineEventOut(BaseModel):
    event_date: str
    event_type: str
    title: str
    description: str
    document_id: UUID | None
    page_no: int
    fact_id: UUID | None
    confirmed: bool


async def _ensure_case(db: AsyncSession, case_id: UUID, org_id: UUID) -> None:
    case = (await db.execute(select(Case).where(Case.id == case_id, Case.org_id == org_id))).scalar_one_or_none()
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "CASE_NOT_FOUND", "message": "Case not found."},
        )


@router.get("/cases/{case_id}/conflicts", response_model=list[ConflictOut])
async def list_case_conflicts(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[Conflict]:
    await _ensure_case(db, case_id, user.org_id)
    return await detect_conflicts(db, case_id, user.org_id)


@router.post("/conflicts/{conflict_id}/resolve", response_model=ConflictOut)
async def resolve_case_conflict(
    conflict_id: UUID,
    payload: ResolveConflictRequest,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Conflict:
    conflict = (
        await db.execute(select(Conflict).where(Conflict.id == conflict_id, Conflict.org_id == user.org_id))
    ).scalar_one_or_none()
    if conflict is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "CONFLICT_NOT_FOUND", "message": "Conflict not found."},
        )
    return await resolve_conflict(
        db,
        conflict,
        actor_id=user.user_id,
        resolved_value=payload.resolved_value,
        resolution_note=payload.resolution_note,
    )


@router.get("/cases/{case_id}/timeline", response_model=list[TimelineEventOut])
async def get_case_timeline(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[TimelineEventOut]:
    await _ensure_case(db, case_id, user.org_id)
    events = await build_case_timeline(db, case_id, user.org_id)
    return [TimelineEventOut(**vars(ev)) for ev in events]
