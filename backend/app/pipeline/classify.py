"""Document classifier with deterministic heuristics and Bedrock/mock fallback."""

from __future__ import annotations

import hashlib
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.models import Document
from app.pipeline.schemas import DocumentState, DocumentType
from app.pipeline.state_machine import transition_document


def classify_hint(filename: str, text_hint: str = "") -> DocumentType:
    """Classify document type from filename and optional extracted text snippet."""
    combined = f"{filename} {text_hint}".lower()
    if any(tok in combined for tok in ("tax invoice", "invoice", "inv_", "inv-")):
        return DocumentType.INVOICE
    if any(tok in combined for tok in ("purchase order", "po_", "po-", "p.o.")):
        return DocumentType.PO
    if any(tok in combined for tok in ("challan", "delivery note", "lr_", "eway")):
        return DocumentType.CHALLAN
    if any(tok in combined for tok in ("utr", "neft", "rtgs", "imps", "bank", "statement")):
        return DocumentType.BANK
    if any(tok in combined for tok in ("udyam", "msme", "certificate")):
        return DocumentType.CERTIFICATE
    if any(tok in combined for tok in ("whatsapp", "chat", "email", "thread")):
        return DocumentType.CHAT
    return DocumentType.OTHER


async def classify_document(
    db: AsyncSession,
    doc: Document,
    actor_id: UUID,
    raw_bytes: bytes,
    text_hint: str = "",
) -> DocumentType:
    """Classify a scanned document and transition SCANNED -> CLASSIFIED."""
    input_hash = hashlib.sha256(raw_bytes).hexdigest()
    filename = doc.s3_key.rsplit("/", 1)[-1]
    detected = classify_hint(filename, text_hint)

    # Respect user-selected non-default type if heuristic is inconclusive
    if detected == DocumentType.OTHER and doc.doc_type != DocumentType.OTHER.value:
        detected = DocumentType(doc.doc_type)

    if detected == DocumentType.OTHER and settings.LLM_PROVIDER == "bedrock":
        # Bedrock classification fallback would run here in live mode
        detected = DocumentType.OTHER

    doc.doc_type = detected.value
    await transition_document(
        db,
        doc,
        actor_id=actor_id,
        step="classify",
        to_state=DocumentState.CLASSIFIED,
        input_hash=input_hash,
    )
    return detected
