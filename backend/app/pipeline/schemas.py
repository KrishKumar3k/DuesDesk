"""Pipeline schemas, document states, fact wrappers, and deterministic value normalization."""

from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class DocumentType(StrEnum):
    PO = "po"
    INVOICE = "invoice"
    CHALLAN = "challan"
    CHAT = "chat"
    BANK = "bank"
    CERTIFICATE = "certificate"
    OTHER = "other"


class DocumentState(StrEnum):
    UPLOADED = "UPLOADED"
    SCANNED = "SCANNED"
    CLASSIFIED = "CLASSIFIED"
    EXTRACTED = "EXTRACTED"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    CONFIRMED = "CONFIRMED"
    REJECTED = "REJECTED"
    FAILED_RETRYABLE = "FAILED_RETRYABLE"
    FAILED_MANUAL = "FAILED_MANUAL"


INVOICE_FIELDS = (
    "invoice_number",
    "invoice_date",
    "seller_name",
    "seller_gstin",
    "buyer_name",
    "buyer_gstin",
    "taxable_value",
    "tax_amount",
    "invoice_amount",
    "po_reference",
    "payment_terms_text",
    "due_date_text",
)

PO_FIELDS = (
    "po_number",
    "po_date",
    "buyer_name",
    "supplier_name",
    "total_value",
    "payment_terms_text",
    "delivery_terms",
)

CRITICAL_FIELDS = frozenset(
    {
        "invoice_amount",
        "taxable_value",
        "tax_amount",
        "invoice_date",
        "due_date_text",
        "payment_terms_text",
        "po_date",
        "total_value",
        "delivery_date",
        "objection_date",
        "objection_removed_date",
        "amount",
        "txn_date",
    }
)

AMOUNT_FIELDS = frozenset({"invoice_amount", "taxable_value", "tax_amount", "total_value", "amount"})
DATE_FIELDS = frozenset({"invoice_date", "po_date", "delivery_date", "txn_date", "registration_date"})


class ExtractedFact(BaseModel):
    """Canonical Fact wrapper matching BUILD_SPEC section 7."""

    model_config = ConfigDict(extra="forbid")

    field: str = Field(min_length=1, max_length=64)
    value_raw: str | None = None
    value_norm: str | None = None
    page: int = Field(default=1, ge=1)
    bbox: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0, 0.0], min_length=4, max_length=4)
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    extractor: Literal["textract", "llm", "manual"] = "textract"


class LLMExtractionPayload(BaseModel):
    """Strict schema for LLM extraction responses."""

    model_config = ConfigDict(extra="forbid")

    doc_type: DocumentType
    facts: list[ExtractedFact]


def normalize_amount(raw: str | None) -> str | None:
    """Normalize currency string (including Indian grouping) to 2-decimal string."""
    if not raw or raw.strip().lower() in {"not_found", "null", "n/a", "-"}:
        return None
    cleaned = re.sub(r"[₹,\s]|INR|Rs\.?", "", raw, flags=re.IGNORECASE).strip()
    try:
        val = Decimal(cleaned)
    except InvalidOperation:
        return None
    return f"{val:.2f}"


def normalize_date(raw: str | None) -> str | None:
    """Normalize common Indian/ISO date formats to ISO YYYY-MM-DD."""
    if not raw or raw.strip().lower() in {"not_found", "null", "n/a", "-"}:
        return None
    text = raw.strip()
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d %b %Y", "%d %B %Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def normalize_fact_value(field: str, raw: str | None) -> str | None:
    """Apply deterministic field-specific normalization."""
    if raw is None or raw.strip().lower() in {"", "not_found", "null"}:
        return None
    if field in AMOUNT_FIELDS:
        return normalize_amount(raw)
    if field in DATE_FIELDS:
        return normalize_date(raw)
    return " ".join(raw.strip().split())
