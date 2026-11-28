"""Document OCR/field extraction via Amazon Textract (or deterministic mock)."""

from __future__ import annotations

import io
import random
import re
import time
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from pypdf import PdfReader

from app.config import settings
from app.pipeline.schemas import DocumentType, ExtractedFact, normalize_fact_value


class RetryablePipelineError(Exception):
    """Transient error (throttling / 5xx) eligible for SQS retry / DLQ."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _extract_pdf_text(raw_bytes: bytes) -> str:
    if not raw_bytes.startswith(b"%PDF-"):
        return ""
    try:
        reader = PdfReader(io.BytesIO(raw_bytes), strict=False)
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    except Exception:
        return ""


def _mock_extract(doc_type: DocumentType, raw_bytes: bytes) -> list[ExtractedFact]:
    text = _extract_pdf_text(raw_bytes)
    if doc_type == DocumentType.INVOICE:
        inv_no = _match(text, r"(?:Invoice\s*(?:No|Number|#)[:\s]*)([A-Z0-9/-]+)") or "INV-2026-0142"
        inv_date = _match(text, r"(?:Invoice\s*Date[:\s]*)([0-9A-Za-z /-]+)") or "2026-01-10"
        amount = _match(text, r"(?:Total|Invoice\s*Amount)[:\s₹]*([0-9,]+\.\d{2}|[0-9,]+)") or "₹12,45,000.00"
        terms = _match(text, r"(?:Payment\s*Terms[:\s]*)([^\n]+)") or "30 days"
        buyer = _match(text, r"(?:Buyer|Bill\s*To)[:\s]*([^\n]+)") or "Meridian Retail Pvt. Ltd."
        seller = _match(text, r"(?:Seller|Supplier)[:\s]*([^\n]+)") or "Sharma Enterprises"
        raw_pairs = [
            ("invoice_number", inv_no, [0.62, 0.12, 0.24, 0.04], 0.96),
            ("invoice_date", inv_date, [0.62, 0.17, 0.20, 0.04], 0.94),
            ("seller_name", seller, [0.08, 0.12, 0.35, 0.04], 0.95),
            ("buyer_name", buyer, [0.08, 0.24, 0.38, 0.04], 0.93),
            ("invoice_amount", amount, [0.65, 0.72, 0.24, 0.05], 0.95),
            ("payment_terms_text", terms, [0.08, 0.78, 0.32, 0.04], 0.91),
        ]
    elif doc_type == DocumentType.PO:
        po_no = _match(text, r"(?:PO\s*(?:No|Number|#)[:\s]*)([A-Z0-9/-]+)") or "PO-MR-8841"
        po_date = _match(text, r"(?:PO\s*Date[:\s]*)([0-9A-Za-z /-]+)") or "2025-12-20"
        total = _match(text, r"(?:Total\s*Value|Amount)[:\s₹]*([0-9,]+\.\d{2}|[0-9,]+)") or "₹12,45,000.00"
        terms = _match(text, r"(?:Payment\s*Terms[:\s]*)([^\n]+)") or "30 days from delivery"
        raw_pairs = [
            ("po_number", po_no, [0.60, 0.10, 0.25, 0.04], 0.96),
            ("po_date", po_date, [0.60, 0.15, 0.22, 0.04], 0.94),
            ("total_value", total, [0.64, 0.70, 0.24, 0.05], 0.93),
            ("payment_terms_text", terms, [0.08, 0.76, 0.38, 0.04], 0.90),
        ]
    elif doc_type == DocumentType.CHALLAN:
        ch_no = _match(text, r"(?:Challan\s*(?:No|Number|#)[:\s]*)([A-Z0-9/-]+)") or "DC/2026/014"
        del_date = _match(text, r"(?:Delivery\s*Date[:\s]*)([0-9A-Za-z /-]+)") or "2026-01-12"
        consignee = _match(text, r"(?:Consignee|Delivered\s*To)[:\s]*([^\n]+)") or "Meridian Retail Pvt. Ltd."
        receiver = _match(text, r"(?:Receiver|Received\s*By)[:\s]*([^\n]+)") or "R. Verma (Store)"
        raw_pairs = [
            ("challan_number", ch_no, [0.58, 0.12, 0.25, 0.04], 0.94),
            ("delivery_date", del_date, [0.58, 0.17, 0.22, 0.04], 0.92),
            ("consignee_name", consignee, [0.08, 0.22, 0.36, 0.04], 0.91),
            ("received_stamp_or_signature", "true", [0.65, 0.78, 0.20, 0.05], 0.90),
            ("receiver_name", receiver, [0.65, 0.84, 0.24, 0.04], 0.89),
        ]
    elif doc_type == DocumentType.BANK:
        txn_date = _match(text, r"(?:Txn\s*Date|Value\s*Date)[:\s]*([0-9A-Za-z /-]+)") or "2026-02-20"
        amount = _match(text, r"(?:Amount|Credit)[:\s₹]*([0-9,]+\.\d{2}|[0-9,]+)") or "₹3,00,000.00"
        utr = _match(text, r"(?:UTR|Ref(?:erence)?)[:\s]*([A-Z0-9-]+)") or "HDFCR520260220112233"
        payer = _match(text, r"(?:Payer|Remitter)[:\s]*([^\n]+)") or "Meridian Retail Pvt. Ltd."
        raw_pairs = [
            ("txn_date", txn_date, [0.08, 0.32, 0.18, 0.04], 0.95),
            ("amount", amount, [0.68, 0.32, 0.22, 0.04], 0.96),
            ("utr_reference", utr, [0.28, 0.32, 0.28, 0.04], 0.94),
            ("payer_name", payer, [0.08, 0.37, 0.32, 0.04], 0.90),
        ]
    else:
        return []

    return [
        ExtractedFact(
            field=field,
            value_raw=raw_val,
            value_norm=normalize_fact_value(field, raw_val),
            page=1,
            bbox=bbox,
            confidence=conf,
            extractor="textract",
        )
        for field, raw_val, bbox, conf in raw_pairs
    ]


def _match(text: str, pattern: str) -> str | None:
    if not text:
        return None
    m = re.search(pattern, text, re.IGNORECASE)
    return m.group(1).strip() if m else None


def _textract_with_retry(raw_bytes: bytes, max_attempts: int = 3) -> dict[str, Any]:
    client = boto3.client("textract", region_name=settings.AWS_REGION)
    for attempt in range(1, max_attempts + 1):
        try:
            return dict(client.analyze_expense(Document={"Bytes": raw_bytes}))
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code in {"ThrottlingException", "ProvisionedThroughputExceededException", "InternalServerError"}:
                if attempt == max_attempts:
                    raise RetryablePipelineError("TEXTRACT_THROTTLED", "OCR service temporarily busy.") from exc
                time.sleep((0.2 * (2 ** (attempt - 1))) + random.uniform(0, 0.1))  # noqa: S311
                continue
            raise RetryablePipelineError("TEXTRACT_ERROR", "OCR service failed.") from exc
        except BotoCoreError as exc:
            if attempt == max_attempts:
                raise RetryablePipelineError("TEXTRACT_NETWORK", "OCR service unreachable.") from exc
            time.sleep(0.2 * attempt)
    raise RetryablePipelineError("TEXTRACT_FAILED", "OCR service failed.")


def _parse_textract_expense(response: dict[str, Any]) -> list[ExtractedFact]:
    mapping = {
        "INVOICE_RECEIPT_ID": "invoice_number",
        "INVOICE_RECEIPT_DATE": "invoice_date",
        "VENDOR_NAME": "seller_name",
        "VENDOR_GST_NUMBER": "seller_gstin",
        "RECEIVER_NAME": "buyer_name",
        "TOTAL": "invoice_amount",
        "SUBTOTAL": "taxable_value",
        "TAX": "tax_amount",
        "PAYMENT_TERMS": "payment_terms_text",
        "PO_NUMBER": "po_reference",
    }
    facts: list[ExtractedFact] = []
    for doc in response.get("ExpenseDocuments", []):
        for summary in doc.get("SummaryFields", []):
            raw_type = summary.get("Type", {}).get("Text", "")
            field = mapping.get(raw_type)
            if not field:
                continue
            val_det = summary.get("ValueDetection", {})
            raw_val = val_det.get("Text")
            conf = float(val_det.get("Confidence", 0.0)) / 100.0
            box = val_det.get("Geometry", {}).get("BoundingBox", {})
            bbox = [
                float(box.get("Left", 0.0)),
                float(box.get("Top", 0.0)),
                float(box.get("Width", 0.0)),
                float(box.get("Height", 0.0)),
            ]
            facts.append(
                ExtractedFact(
                    field=field,
                    value_raw=raw_val,
                    value_norm=normalize_fact_value(field, raw_val),
                    page=int(summary.get("PageNumber", 1)),
                    bbox=bbox,
                    confidence=round(min(max(conf, 0.0), 1.0), 4),
                    extractor="textract",
                )
            )
    return facts


def extract_with_textract(doc_type: DocumentType, raw_bytes: bytes) -> list[ExtractedFact]:
    """Run Textract AnalyzeExpense (or mock) and return normalized ExtractedFact items."""
    if settings.OCR_PROVIDER == "mock":
        return _mock_extract(doc_type, raw_bytes)
    response = _textract_with_retry(raw_bytes)
    return _parse_textract_expense(response)
