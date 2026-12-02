from datetime import date, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, get_current_user, get_org_db
from app.db.models import Case, Invoice, UdyamProfile
from app.evidence.review_items import check_udyam_flags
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


class UdyamUpsert(BaseModel):
    udyam_number: str = Field(min_length=5, max_length=64)
    category: Literal["micro", "small", "medium"]
    registration_date: date | None = None
    nic_code: str | None = Field(default=None, max_length=32)
    registered_address: str | None = None
    certificate_document_id: UUID | None = None


class UdyamOut(BaseModel):
    id: UUID
    case_id: UUID
    udyam_number: str
    category: str
    registration_date: date | None
    nic_code: str | None
    registered_address: str | None

    model_config = {"from_attributes": True}


@router.put("/{case_id}/udyam", response_model=UdyamOut)
async def upsert_udyam(
    case_id: UUID,
    payload: UdyamUpsert,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> UdyamProfile:
    case = (await db.execute(select(Case).where(Case.id == case_id, Case.org_id == user.org_id))).scalar_one_or_none()
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "CASE_NOT_FOUND", "message": "Case not found."},
        )
    profile = (
        await db.execute(
            select(UdyamProfile).where(UdyamProfile.case_id == case_id, UdyamProfile.org_id == user.org_id)
        )
    ).scalar_one_or_none()
    if profile is None:
        profile = UdyamProfile(org_id=user.org_id, case_id=case_id, **payload.model_dump())
        db.add(profile)
    else:
        for k, v in payload.model_dump().items():
            setattr(profile, k, v)
    await db.flush()
    first_invoice = (
        await db.execute(select(Invoice).where(Invoice.case_id == case_id, Invoice.org_id == user.org_id).limit(1))
    ).scalar_one_or_none()
    supply_dt = first_invoice.supply_date or first_invoice.invoice_date if first_invoice else None
    await check_udyam_flags(db, user.org_id, case_id, profile, supply_dt)
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="case.udyam.updated",
        entity_type="case",
        entity_id=case_id,
        meta={"category": profile.category},
    )
    await db.commit()
    await db.refresh(profile)
    return profile
