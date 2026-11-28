"""Documents and extracted facts endpoints."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, get_current_user, get_org_db
from app.config import settings
from app.db.models import Case, Document, Fact
from app.pipeline.schemas import DocumentState, DocumentType, normalize_fact_value
from app.pipeline.state_machine import transition_document
from app.pipeline.storage import storage
from app.pipeline.workers import process_document
from app.security.audit import record_event
from app.security.upload_validation import ALLOWED_MIME_TYPES

router = APIRouter(tags=["documents"])


def _safe_filename(name: str) -> str:
    base = name.rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return cleaned[:100] or "document.pdf"


class UploadUrlRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    mime: str = Field(min_length=1, max_length=128)
    size_bytes: int = Field(gt=0)
    doc_type: DocumentType = DocumentType.OTHER


class DocumentOut(BaseModel):
    id: UUID
    case_id: UUID
    doc_type: str
    s3_key: str
    mime: str
    pages: int | None
    state: str
    failure_code: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class UploadUrlResponse(BaseModel):
    document: DocumentOut
    upload_url: str
    fields: dict[str, Any]


class DocumentPatch(BaseModel):
    doc_type: DocumentType


class ManualFactInput(BaseModel):
    field: str = Field(min_length=1, max_length=64)
    value_raw: str = Field(min_length=1, max_length=500)
    page_no: int = Field(default=1, ge=1)


class ManualEntryRequest(BaseModel):
    facts: list[ManualFactInput] = Field(min_length=1)


class FactOut(BaseModel):
    id: UUID
    case_id: UUID
    document_id: UUID
    page_no: int
    field: str
    value_raw: str | None
    value_norm: str | None
    bbox: list[Any] | None
    confidence: Decimal
    extractor: str
    status: str

    model_config = {"from_attributes": True}


async def _get_org_case(db: AsyncSession, case_id: UUID, org_id: UUID) -> Case:
    case = (await db.execute(select(Case).where(Case.id == case_id, Case.org_id == org_id))).scalar_one_or_none()
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "CASE_NOT_FOUND", "message": "Case not found."},
        )
    return case


async def _get_org_doc(db: AsyncSession, doc_id: UUID, org_id: UUID) -> Document:
    doc = (
        await db.execute(select(Document).where(Document.id == doc_id, Document.org_id == org_id))
    ).scalar_one_or_none()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "DOCUMENT_NOT_FOUND", "message": "Document not found."},
        )
    return doc


@router.post(
    "/cases/{case_id}/documents/upload-url",
    response_model=UploadUrlResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_upload_url(
    case_id: UUID,
    payload: UploadUrlRequest,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> UploadUrlResponse:
    await _get_org_case(db, case_id, user.org_id)

    max_bytes = settings.MAX_FILE_MB * 1024 * 1024
    if payload.size_bytes > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "FILE_TOO_LARGE", "message": f"File exceeds {settings.MAX_FILE_MB} MB limit."},
        )
    if payload.mime not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "UNSUPPORTED_TYPE", "message": "Only PDF, JPG, PNG, and WebP files are allowed."},
        )

    doc_count = (
        await db.execute(
            select(func.count())
            .select_from(Document)
            .where(Document.case_id == case_id, Document.org_id == user.org_id)
        )
    ).scalar_one()
    if doc_count >= settings.MAX_DOCS_PER_CASE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "DOC_LIMIT_REACHED",
                "message": f"Maximum {settings.MAX_DOCS_PER_CASE} documents per case.",
            },
        )

    doc_id = uuid4()
    key = f"org/{user.org_id}/case/{case_id}/{doc_id}/{_safe_filename(payload.filename)}"
    doc = Document(
        id=doc_id,
        org_id=user.org_id,
        case_id=case_id,
        doc_type=payload.doc_type.value,
        s3_key=key,
        mime=payload.mime,
        state=DocumentState.UPLOADED.value,
        uploaded_by=user.user_id,
    )
    db.add(doc)
    await db.flush()
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="document.upload_url.created",
        entity_type="document",
        entity_id=doc.id,
        meta={"doc_type": doc.doc_type, "mime": doc.mime},
    )
    await db.commit()
    await db.refresh(doc)

    presigned = storage.create_presigned_post(settings.S3_BUCKET_QUARANTINE, key, payload.mime, max_bytes)
    return UploadUrlResponse(
        document=DocumentOut.model_validate(doc),
        upload_url=presigned["url"],
        fields=presigned["fields"],
    )


@router.put("/documents/local-upload/{key:path}")
async def local_quarantine_upload(
    key: str,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, str]:
    """Local-mode upload target matching presigned upload when running without S3."""
    if settings.APP_ENV != "local":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "NOT_FOUND", "message": "Not found."},
        )
    if not key.startswith(f"org/{user.org_id}/"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "FORBIDDEN", "message": "Invalid upload key."},
        )
    data = await request.body()
    storage.put_bytes(settings.S3_BUCKET_QUARANTINE, key, data)
    return {"status": "uploaded"}


@router.post("/documents/{doc_id}/process", response_model=DocumentOut)
async def trigger_document_processing(
    doc_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Document:
    doc = await _get_org_doc(db, doc_id, user.org_id)
    processed = await process_document(db, doc, actor_id=user.user_id)
    await db.refresh(processed)
    return processed


@router.get("/cases/{case_id}/documents", response_model=list[DocumentOut])
async def list_case_documents(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[Document]:
    await _get_org_case(db, case_id, user.org_id)
    stmt = (
        select(Document)
        .where(Document.case_id == case_id, Document.org_id == user.org_id)
        .order_by(Document.created_at.asc())
    )
    return list((await db.execute(stmt)).scalars().all())


@router.patch("/documents/{doc_id}", response_model=DocumentOut)
async def update_document_type(
    doc_id: UUID,
    payload: DocumentPatch,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Document:
    doc = await _get_org_doc(db, doc_id, user.org_id)
    old_type = doc.doc_type
    doc.doc_type = payload.doc_type.value
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="document.type.updated",
        entity_type="document",
        entity_id=doc.id,
        meta={"from": old_type, "to": doc.doc_type},
    )
    await db.commit()
    await db.refresh(doc)
    return doc


@router.post("/documents/{doc_id}/retry", response_model=DocumentOut)
async def retry_document(
    doc_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Document:
    doc = await _get_org_doc(db, doc_id, user.org_id)
    if doc.state in {DocumentState.FAILED_RETRYABLE.value, DocumentState.FAILED_MANUAL.value}:
        await transition_document(
            db,
            doc,
            actor_id=user.user_id,
            step="retry",
            to_state=DocumentState.UPLOADED,
            input_hash=doc.sha256 or "retry",
            failure_code=None,
        )
    processed = await process_document(db, doc, actor_id=user.user_id)
    await db.refresh(processed)
    return processed


@router.post("/documents/{doc_id}/manual-entry", response_model=list[FactOut])
async def submit_manual_entry(
    doc_id: UUID,
    payload: ManualEntryRequest,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[Fact]:
    doc = await _get_org_doc(db, doc_id, user.org_id)
    created: list[Fact] = []
    for item in payload.facts:
        fact = Fact(
            org_id=user.org_id,
            case_id=doc.case_id,
            invoice_id=doc.invoice_id,
            document_id=doc.id,
            page_no=item.page_no,
            field=item.field,
            value_raw=item.value_raw.strip(),
            value_norm=normalize_fact_value(item.field, item.value_raw),
            bbox=[0.0, 0.0, 0.0, 0.0],
            confidence=Decimal("1.0000"),
            extractor="manual",
            status="confirmed",
            confirmed_by=user.user_id,
            confirmed_at=datetime.now(UTC),
        )
        db.add(fact)
        created.append(fact)

    if doc.state in {DocumentState.FAILED_MANUAL.value, DocumentState.NEEDS_REVIEW.value}:
        await transition_document(
            db,
            doc,
            actor_id=user.user_id,
            step="manual_entry",
            to_state=DocumentState.CONFIRMED,
            input_hash=doc.sha256 or "manual",
        )
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="document.manual_entry",
        entity_type="document",
        entity_id=doc.id,
        meta={"fact_count": len(created)},
    )
    await db.commit()
    for f in created:
        await db.refresh(f)
    return created


@router.get("/documents/{doc_id}/pages/{page_no}/image")
async def get_page_image_url(
    doc_id: UUID,
    page_no: int,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> dict[str, Any]:
    doc = await _get_org_doc(db, doc_id, user.org_id)
    if page_no < 1 or (doc.pages is not None and page_no > doc.pages):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "PAGE_NOT_FOUND", "message": "Document page not found."},
        )
    url = storage.create_presigned_get(settings.S3_BUCKET_DOCUMENTS, doc.s3_key)
    return {"url": url, "page_no": page_no, "expires_in": settings.PRESIGNED_URL_TTL_SECONDS}


@router.get("/cases/{case_id}/facts", response_model=list[FactOut])
async def list_case_facts(
    case_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> list[Fact]:
    await _get_org_case(db, case_id, user.org_id)
    stmt = select(Fact).where(Fact.case_id == case_id, Fact.org_id == user.org_id).order_by(Fact.created_at.asc())
    return list((await db.execute(stmt)).scalars().all())


class FactConfirmRequest(BaseModel):
    value_raw: str | None = Field(default=None, max_length=500)


class FactEditRequest(BaseModel):
    value_raw: str = Field(min_length=1, max_length=500)


async def _maybe_mark_document_confirmed(
    db: AsyncSession, doc_id: UUID, org_id: UUID, actor_id: UUID
) -> None:
    doc = (
        await db.execute(select(Document).where(Document.id == doc_id, Document.org_id == org_id))
    ).scalar_one_or_none()
    if doc is None or doc.state != DocumentState.NEEDS_REVIEW.value:
        return
    facts = (await db.execute(select(Fact).where(Fact.document_id == doc_id, Fact.org_id == org_id))).scalars().all()
    if facts and all(f.status in {"confirmed", "edited", "rejected"} for f in facts):
        await transition_document(
            db,
            doc,
            actor_id=actor_id,
            step="confirm",
            to_state=DocumentState.CONFIRMED,
            input_hash=doc.sha256 or "confirmed",
        )


@router.post("/facts/{fact_id}/confirm", response_model=FactOut)
async def confirm_fact(
    fact_id: UUID,
    payload: FactConfirmRequest | None = None,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Fact:
    fact = (await db.execute(select(Fact).where(Fact.id == fact_id, Fact.org_id == user.org_id))).scalar_one_or_none()
    if fact is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "FACT_NOT_FOUND", "message": "Fact not found."},
        )
    if fact.status == "needs_manual" and (payload is None or not payload.value_raw or not payload.value_raw.strip()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "MANUAL_REENTRY_REQUIRED",
                "message": "Low-confidence critical fields must be re-typed before confirming.",
            },
        )
    if payload is not None and payload.value_raw and payload.value_raw.strip():
        fact.value_raw = payload.value_raw.strip()
        fact.value_norm = normalize_fact_value(fact.field, fact.value_raw)
    fact.status = "confirmed"
    fact.confirmed_by = user.user_id
    fact.confirmed_at = datetime.now(UTC)
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="fact.confirmed",
        entity_type="fact",
        entity_id=fact.id,
        meta={"field": fact.field},
    )
    await _maybe_mark_document_confirmed(db, fact.document_id, user.org_id, user.user_id)
    await db.commit()
    await db.refresh(fact)
    return fact


@router.patch("/facts/{fact_id}", response_model=FactOut)
async def edit_fact(
    fact_id: UUID,
    payload: FactEditRequest,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Fact:
    fact = (await db.execute(select(Fact).where(Fact.id == fact_id, Fact.org_id == user.org_id))).scalar_one_or_none()
    if fact is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "FACT_NOT_FOUND", "message": "Fact not found."},
        )
    fact.value_raw = payload.value_raw.strip()
    fact.value_norm = normalize_fact_value(fact.field, fact.value_raw)
    fact.status = "edited"
    fact.confirmed_by = user.user_id
    fact.confirmed_at = datetime.now(UTC)
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="fact.edited",
        entity_type="fact",
        entity_id=fact.id,
        meta={"field": fact.field},
    )
    await _maybe_mark_document_confirmed(db, fact.document_id, user.org_id, user.user_id)
    await db.commit()
    await db.refresh(fact)
    return fact


@router.post("/facts/{fact_id}/reject", response_model=FactOut)
async def reject_fact(
    fact_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Fact:
    fact = (await db.execute(select(Fact).where(Fact.id == fact_id, Fact.org_id == user.org_id))).scalar_one_or_none()
    if fact is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "FACT_NOT_FOUND", "message": "Fact not found."},
        )
    fact.status = "rejected"
    fact.confirmed_by = user.user_id
    fact.confirmed_at = datetime.now(UTC)
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="fact.rejected",
        entity_type="fact",
        entity_id=fact.id,
        meta={"field": fact.field},
    )
    await _maybe_mark_document_confirmed(db, fact.document_id, user.org_id, user.user_id)
    await db.commit()
    await db.refresh(fact)
    return fact
