"""Document processing worker orchestrating scan -> classify -> extract -> review."""

from __future__ import annotations

import hashlib
from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.models import Document, Fact, PaymentEvent, ReviewItem
from app.pipeline.classify import classify_document
from app.pipeline.confidence import evaluate_facts
from app.pipeline.scan import scan_document
from app.pipeline.schemas import DocumentState, DocumentType, ExtractedFact
from app.pipeline.state_machine import transition_document
from app.pipeline.storage import storage
from app.pipeline.textract import RetryablePipelineError, extract_with_textract
from app.pipeline.vision_llm import extract_with_vision_llm
from app.security.llm_guard import LLMValidationError


def _extract_with_fallback(doc_type: DocumentType, raw_bytes: bytes, text_hint: str) -> list[ExtractedFact]:
    """Textract -> Claude Vision fallback chain."""
    try:
        facts = extract_with_textract(doc_type, raw_bytes)
        if facts:
            return facts
    except RetryablePipelineError:
        raise
    except Exception:
        facts = []

    return extract_with_vision_llm(doc_type, raw_bytes, text_hint=text_hint)


async def process_document(
    db: AsyncSession,
    doc: Document,
    actor_id: UUID,
    text_hint: str = "",
) -> Document:
    """Run or resume the idempotent pipeline for a single document.

    Failures are isolated to this document so other case documents are never blocked.
    """
    raw_bytes: bytes | None = None

    try:
        if doc.state == DocumentState.UPLOADED.value:
            raw_bytes = await scan_document(db, doc, actor_id)
            if raw_bytes is None:
                await db.commit()
                return doc

        if raw_bytes is None and doc.state in {DocumentState.SCANNED.value, DocumentState.CLASSIFIED.value}:
            raw_bytes = storage.get_bytes(settings.S3_BUCKET_DOCUMENTS, doc.s3_key)

        if doc.state == DocumentState.SCANNED.value:
            assert raw_bytes is not None
            await classify_document(db, doc, actor_id, raw_bytes, text_hint=text_hint)

        if doc.state == DocumentState.CLASSIFIED.value:
            assert raw_bytes is not None
            input_hash = hashlib.sha256(raw_bytes).hexdigest()
            doc_type = DocumentType(doc.doc_type)

            try:
                extracted = _extract_with_fallback(doc_type, raw_bytes, text_hint)
            except LLMValidationError:
                await transition_document(
                    db,
                    doc,
                    actor_id=actor_id,
                    step="extract",
                    to_state=DocumentState.FAILED_MANUAL,
                    input_hash=input_hash,
                    failure_code="EXTRACTION_SCHEMA_FAILED",
                )
                await db.commit()
                return doc

            evaluated = evaluate_facts(extracted)
            existing_facts = (
                await db.execute(select(Fact).where(Fact.document_id == doc.id, Fact.org_id == doc.org_id))
            ).scalars().all()
            if not existing_facts:
                for ev in evaluated:
                    f = ev.fact
                    db.add(
                        Fact(
                            org_id=doc.org_id,
                            case_id=doc.case_id,
                            invoice_id=doc.invoice_id,
                            document_id=doc.id,
                            page_no=f.page,
                            field=f.field,
                            value_raw=f.value_raw,
                            value_norm=f.value_norm,
                            bbox=f.bbox,
                            confidence=Decimal(f"{f.confidence:.4f}"),
                            extractor=f.extractor,
                            status=ev.status,
                        )
                    )
                    if ev.needs_review_reason:
                        db.add(
                            ReviewItem(
                                org_id=doc.org_id,
                                case_id=doc.case_id,
                                invoice_id=doc.invoice_id,
                                type="LOW_CONFIDENCE_FIELD",
                                severity="warning",
                                message=ev.needs_review_reason,
                                status="open",
                            )
                        )
                if doc_type == DocumentType.BANK:
                    by_field = {ev.fact.field: ev.fact for ev in evaluated}
                    txn_val = by_field.get("txn_date")
                    amt_val = by_field.get("amount")
                    utr_val = by_field.get("utr_reference")
                    if txn_val and txn_val.value_norm and amt_val and amt_val.value_norm:
                        db.add(
                            PaymentEvent(
                                org_id=doc.org_id,
                                invoice_id=None,
                                date=date.fromisoformat(txn_val.value_norm),
                                amount=Decimal(amt_val.value_norm),
                                utr=utr_val.value_norm if utr_val else None,
                                kind="payment",
                                assignment_status="unassigned",
                            )
                        )

            await transition_document(
                db,
                doc,
                actor_id=actor_id,
                step="extract",
                to_state=DocumentState.EXTRACTED,
                input_hash=input_hash,
            )
            await transition_document(
                db,
                doc,
                actor_id=actor_id,
                step="review_queue",
                to_state=DocumentState.NEEDS_REVIEW,
                input_hash=input_hash,
            )

        await db.commit()
        return doc

    except RetryablePipelineError as exc:
        await transition_document(
            db,
            doc,
            actor_id=actor_id,
            step="worker_error",
            to_state=DocumentState.FAILED_RETRYABLE,
            input_hash=doc.sha256 or "unknown",
            failure_code=exc.code,
        )
        await db.commit()
        return doc
