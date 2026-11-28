"""Quarantine scan step: validate bytes, record page geometry, copy to documents bucket."""

from __future__ import annotations

import hashlib
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.models import Document, DocumentPage
from app.pipeline.schemas import DocumentState
from app.pipeline.state_machine import transition_document
from app.pipeline.storage import storage
from app.security.upload_validation import UploadValidationError, validate_upload_bytes


async def scan_document(db: AsyncSession, doc: Document, actor_id: UUID) -> bytes | None:
    """Validate quarantined file and copy clean file to the documents bucket."""
    raw = storage.get_bytes(settings.S3_BUCKET_QUARANTINE, doc.s3_key)
    input_hash = hashlib.sha256(raw).hexdigest()

    try:
        validated = validate_upload_bytes(raw, declared_mime=doc.mime)
    except UploadValidationError as exc:
        await transition_document(
            db,
            doc,
            actor_id=actor_id,
            step="scan",
            to_state=DocumentState.REJECTED,
            input_hash=input_hash,
            failure_code=exc.code,
        )
        return None

    doc.sha256 = validated.sha256
    doc.pages = validated.pages
    for idx, (width, height) in enumerate(validated.dimensions, start=1):
        db.add(
            DocumentPage(
                org_id=doc.org_id,
                document_id=doc.id,
                page_no=idx,
                width=width,
                height=height,
            )
        )

    storage.copy_object(settings.S3_BUCKET_QUARANTINE, doc.s3_key, settings.S3_BUCKET_DOCUMENTS, doc.s3_key)
    await transition_document(
        db,
        doc,
        actor_id=actor_id,
        step="scan",
        to_state=DocumentState.SCANNED,
        input_hash=input_hash,
    )
    return raw
