"""Evidence endpoints: conflicts and source-linked chronological timeline."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, get_current_user, get_org_db
from app.db.models import Case, Conflict, LegalProvision, RateEntry, RateTableVersion, ReviewItem
from app.evidence.conflict_detector import detect_conflicts, resolve_conflict
from app.evidence.gap_detector import detect_gaps
from app.evidence.review_items import resolve_review_item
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


@router.get("/cases/{case_id}/readiness")
async def get_case_readiness(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> dict[str, Any]:
    await _ensure_case(db, case_id, user.org_id)
    gaps = await detect_gaps(db, case_id, user.org_id)
    review_items = (
        await db.execute(select(ReviewItem).where(ReviewItem.case_id == case_id, ReviewItem.org_id == user.org_id))
    ).scalars().all()
    return {
        "gaps": [
            {
                "requirement": g.requirement,
                "label": g.label,
                "status": g.status,
                "reason": g.reason,
                "document_ids": [str(d) for d in g.document_ids],
            }
            for g in gaps
        ],
        "open_blocking": sum(1 for r in review_items if r.status == "open" and r.severity == "blocking"),
        "open_warnings": sum(1 for r in review_items if r.status == "open" and r.severity != "blocking"),
    }


@router.get("/cases/{case_id}/review-items")
async def list_review_items(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[dict[str, Any]]:
    await _ensure_case(db, case_id, user.org_id)
    items = (
        await db.execute(select(ReviewItem).where(ReviewItem.case_id == case_id, ReviewItem.org_id == user.org_id))
    ).scalars().all()
    return [
        {
            "id": str(i.id),
            "case_id": str(i.case_id),
            "invoice_id": str(i.invoice_id) if i.invoice_id else None,
            "type": i.type,
            "severity": i.severity,
            "message": i.message,
            "status": i.status,
            "resolution_note": i.resolution_note,
        }
        for i in items
    ]


class ResolveReviewItemRequest(BaseModel):
    status: str = Field(default="resolved", pattern="^(resolved|dismissed)$")
    resolution_note: str | None = Field(default=None, max_length=1000)


@router.post("/review-items/{item_id}/resolve")
async def resolve_case_review_item(
    item_id: UUID,
    payload: ResolveReviewItemRequest,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> dict[str, Any]:
    item = (
        await db.execute(select(ReviewItem).where(ReviewItem.id == item_id, ReviewItem.org_id == user.org_id))
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "REVIEW_ITEM_NOT_FOUND", "message": "Review item not found."},
        )
    updated = await resolve_review_item(db, item, user.user_id, payload.status, payload.resolution_note)
    return {
        "id": str(updated.id),
        "status": updated.status,
        "resolution_note": updated.resolution_note,
    }


@router.get("/rates")
async def list_rates(
    _: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[dict[str, Any]]:
    versions = (await db.execute(select(RateTableVersion))).scalars().all()
    out: list[dict[str, Any]] = []
    for v in versions:
        entries = (await db.execute(select(RateEntry).where(RateEntry.version_id == v.id))).scalars().all()
        out.append(
            {
                "version": v.version,
                "source_note": v.source_note,
                "entries": [
                    {
                        "effective_from": e.effective_from.isoformat(),
                        "bank_rate_pct": str(e.bank_rate_pct),
                        "source": e.source,
                    }
                    for e in entries
                ],
            }
        )
    return out


@router.get("/provisions")
async def list_provisions(
    _: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[dict[str, Any]]:
    rows = (await db.execute(select(LegalProvision))).scalars().all()
    return [
        {
            "code": r.code,
            "description": r.description,
            "status": r.status,
            "effective_date": r.effective_date.isoformat() if r.effective_date else None,
            "source_note": r.source_note,
            "last_verified_on": r.last_verified_on.isoformat(),
        }
        for r in rows
    ]
