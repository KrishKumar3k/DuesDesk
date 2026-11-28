"""Idempotent document state machine keyed by (document_id, step, input_hash)."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AuditLog, Document
from app.pipeline.schemas import DocumentState
from app.security.audit import record_event

ALLOWED_TRANSITIONS: dict[DocumentState, frozenset[DocumentState]] = {
    DocumentState.UPLOADED: frozenset(
        {DocumentState.SCANNED, DocumentState.REJECTED, DocumentState.FAILED_RETRYABLE, DocumentState.FAILED_MANUAL}
    ),
    DocumentState.SCANNED: frozenset(
        {DocumentState.CLASSIFIED, DocumentState.FAILED_RETRYABLE, DocumentState.FAILED_MANUAL}
    ),
    DocumentState.CLASSIFIED: frozenset(
        {
            DocumentState.EXTRACTED,
            DocumentState.NEEDS_REVIEW,
            DocumentState.FAILED_RETRYABLE,
            DocumentState.FAILED_MANUAL,
        }
    ),
    DocumentState.EXTRACTED: frozenset({DocumentState.NEEDS_REVIEW, DocumentState.CONFIRMED}),
    DocumentState.NEEDS_REVIEW: frozenset({DocumentState.CONFIRMED, DocumentState.FAILED_MANUAL}),
    DocumentState.CONFIRMED: frozenset(),
    DocumentState.REJECTED: frozenset(),
    DocumentState.FAILED_RETRYABLE: frozenset(
        {DocumentState.UPLOADED, DocumentState.SCANNED, DocumentState.CLASSIFIED, DocumentState.FAILED_MANUAL}
    ),
    DocumentState.FAILED_MANUAL: frozenset({DocumentState.NEEDS_REVIEW, DocumentState.CONFIRMED}),
}


async def transition_document(
    db: AsyncSession,
    doc: Document,
    actor_id: UUID,
    step: str,
    to_state: DocumentState,
    input_hash: str,
    failure_code: str | None = None,
) -> bool:
    """Apply an idempotent state transition and write an audit event.

    Returns True if a transition occurred, False if the exact (document_id, step, input_hash)
    was already recorded.
    """
    action = f"document.step.{step}"
    existing_stmt = select(AuditLog).where(
        AuditLog.org_id == doc.org_id,
        AuditLog.entity_type == "document",
        AuditLog.entity_id == doc.id,
        AuditLog.action == action,
    )
    for row in (await db.execute(existing_stmt)).scalars().all():
        if row.meta.get("input_hash") == input_hash and row.meta.get("to_state") == to_state.value:
            return False

    current = DocumentState(doc.state)
    if to_state not in ALLOWED_TRANSITIONS[current] and current != to_state:
        raise ValueError(f"Invalid document transition: {current.value} -> {to_state.value}")

    doc.state = to_state.value
    doc.failure_code = failure_code
    await db.flush()

    await record_event(
        db,
        org_id=doc.org_id,
        actor_id=actor_id,
        action=action,
        entity_type="document",
        entity_id=doc.id,
        meta={
            "step": step,
            "from_state": current.value,
            "to_state": to_state.value,
            "input_hash": input_hash,
            "failure_code": failure_code,
        },
    )
    return True
