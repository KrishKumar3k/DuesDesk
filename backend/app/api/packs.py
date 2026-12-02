"""Pack preflight, server-side generation, and short-lived download URL endpoints."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, get_current_user, get_org_db
from app.config import settings
from app.db.models import Case, Pack
from app.pack.builder import PreflightBlockedError, build_pack_pdf, run_preflight
from app.pipeline.storage import storage

router = APIRouter(tags=["packs"])


class PackOut(BaseModel):
    id: UUID
    case_id: UUID
    version: int
    sha256: str
    manifest: dict[str, Any]
    rules_version: str
    rate_table_version: str
    generated_at: datetime

    model_config = {"from_attributes": True}


async def _ensure_case(db: AsyncSession, case_id: UUID, org_id: UUID) -> None:
    case = (await db.execute(select(Case).where(Case.id == case_id, Case.org_id == org_id))).scalar_one_or_none()
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "CASE_NOT_FOUND", "message": "Case not found."},
        )


@router.post("/cases/{case_id}/packs/preflight")
async def pack_preflight(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> dict[str, Any]:
    await _ensure_case(db, case_id, user.org_id)
    res = await run_preflight(db, case_id, user.org_id)
    return {"ready": res.ready, "checks": res.checks}


@router.post("/cases/{case_id}/packs", response_model=PackOut, status_code=status.HTTP_201_CREATED)
async def generate_pack(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Pack:
    await _ensure_case(db, case_id, user.org_id)
    try:
        return await build_pack_pdf(db, case_id, user.org_id, user.user_id)
    except PreflightBlockedError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "PREFLIGHT_BLOCKED",
                "message": "Pack generation is blocked until all preflight checks pass.",
                "details": {"checks": exc.checks},
            },
        ) from exc


@router.get("/packs/{pack_id}/download-url")
async def get_pack_download_url(
    pack_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> dict[str, Any]:
    pack = (
        await db.execute(select(Pack).where(Pack.id == pack_id, Pack.org_id == user.org_id))
    ).scalar_one_or_none()
    if pack is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "PACK_NOT_FOUND", "message": "Pack not found."},
        )
    if settings.APP_ENV == "local" and not settings.SQS_QUEUE_URL:
        url = f"/v1/packs/local-download/{pack.s3_key}"
    else:
        url = storage.create_presigned_get(settings.S3_BUCKET_PACKS, pack.s3_key)
    return {"url": url, "expires_in": settings.PRESIGNED_URL_TTL_SECONDS, "sha256": pack.sha256}


@router.get("/packs/local-download/{key:path}")
async def local_download_pack(
    key: str,
    user: CurrentUser = Depends(get_current_user),
) -> Response:
    if settings.APP_ENV != "local":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "NOT_FOUND", "message": "Not found."},
        )
    if not key.startswith(f"org/{user.org_id}/"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "FORBIDDEN", "message": "Access denied."},
        )
    pdf_bytes = storage.get_bytes(settings.S3_BUCKET_PACKS, key)
    return Response(content=pdf_bytes, media_type="application/pdf")
