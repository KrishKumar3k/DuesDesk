"""Pipeline and documents API tests: idempotency, resume, fallback, isolation, and confirmation."""

from __future__ import annotations

import io
from uuid import uuid4

import httpx
import pytest
from pypdf import PdfWriter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.models import AuditLog, Case, Document
from app.pipeline.scan import scan_document
from app.pipeline.schemas import DocumentState, DocumentType, ExtractedFact
from app.pipeline.storage import storage
from app.pipeline.textract import RetryablePipelineError
from app.pipeline.workers import process_document
from tests.conftest import ORG_ALPHA_ID, USER_ALPHA_ID


def _valid_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_idempotent_scan_and_resume_mid_step(db_session: AsyncSession) -> None:
    case = Case(org_id=ORG_ALPHA_ID, title="Resume Test", status="draft", created_by=USER_ALPHA_ID)
    db_session.add(case)
    await db_session.flush()

    key = f"org/{ORG_ALPHA_ID}/case/{case.id}/{uuid4()}/inv.pdf"
    storage.put_bytes(settings.S3_BUCKET_QUARANTINE, key, _valid_pdf())

    doc = Document(
        org_id=ORG_ALPHA_ID,
        case_id=case.id,
        doc_type=DocumentType.INVOICE.value,
        s3_key=key,
        mime="application/pdf",
        state=DocumentState.UPLOADED.value,
        uploaded_by=USER_ALPHA_ID,
    )
    db_session.add(doc)
    await db_session.commit()

    # Step 1 only: scan (simulating worker stop after scan)
    await scan_document(db_session, doc, USER_ALPHA_ID)
    await db_session.commit()
    assert doc.state == DocumentState.SCANNED.value

    # Re-running scan is idempotent (no duplicate audit row)
    await scan_document(db_session, doc, USER_ALPHA_ID)
    await db_session.commit()
    scan_events = (
        await db_session.execute(
            select(AuditLog).where(AuditLog.entity_id == doc.id, AuditLog.action == "document.step.scan")
        )
    ).scalars().all()
    assert len(scan_events) == 1

    # Resume from SCANNED -> CLASSIFIED -> EXTRACTED -> NEEDS_REVIEW
    await process_document(db_session, doc, USER_ALPHA_ID)
    assert doc.state == DocumentState.NEEDS_REVIEW.value


@pytest.mark.asyncio
async def test_textract_fallback_to_vision_llm(db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> None:
    case = Case(org_id=ORG_ALPHA_ID, title="Fallback Test", status="draft", created_by=USER_ALPHA_ID)
    db_session.add(case)
    await db_session.flush()

    key = f"org/{ORG_ALPHA_ID}/case/{case.id}/{uuid4()}/invoice_scan.pdf"
    storage.put_bytes(settings.S3_BUCKET_QUARANTINE, key, _valid_pdf())
    doc = Document(
        org_id=ORG_ALPHA_ID,
        case_id=case.id,
        doc_type=DocumentType.INVOICE.value,
        s3_key=key,
        mime="application/pdf",
        state=DocumentState.UPLOADED.value,
        uploaded_by=USER_ALPHA_ID,
    )
    db_session.add(doc)
    await db_session.commit()

    def empty_textract(_dt: DocumentType, _b: bytes) -> list[ExtractedFact]:
        return []

    monkeypatch.setattr("app.pipeline.workers.extract_with_textract", empty_textract)
    await process_document(db_session, doc, USER_ALPHA_ID)
    assert doc.state == DocumentState.NEEDS_REVIEW.value


@pytest.mark.asyncio
async def test_failed_doc_does_not_block_other_docs_and_retryable_isolates(
    client_alpha: httpx.AsyncClient,
    client_beta: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    case_resp = await client_alpha.post("/v1/cases", json={"title": "Meridian Case"})
    assert case_resp.status_code == 201
    case_id = case_resp.json()["id"]

    # Upload 1: valid invoice
    up1 = await client_alpha.post(
        f"/v1/cases/{case_id}/documents/upload-url",
        json={"filename": "invoice_01.pdf", "mime": "application/pdf", "size_bytes": 1024, "doc_type": "invoice"},
    )
    assert up1.status_code == 201
    doc1 = up1.json()["document"]
    await client_alpha.put(up1.json()["upload_url"], content=_valid_pdf())
    proc1 = await client_alpha.post(f"/v1/documents/{doc1['id']}/process")
    assert proc1.status_code == 200
    assert proc1.json()["state"] == "NEEDS_REVIEW"

    # Upload 2: bad magic bytes -> REJECTED, must not block doc1
    up2 = await client_alpha.post(
        f"/v1/cases/{case_id}/documents/upload-url",
        json={"filename": "corrupt.pdf", "mime": "application/pdf", "size_bytes": 100, "doc_type": "po"},
    )
    doc2 = up2.json()["document"]
    await client_alpha.put(up2.json()["upload_url"], content=b"not-a-pdf")
    proc2 = await client_alpha.post(f"/v1/documents/{doc2['id']}/process")
    assert proc2.status_code == 200
    assert proc2.json()["state"] == "REJECTED"
    assert proc2.json()["failure_code"] == "MAGIC_BYTES_MISMATCH"

    # Upload 3: transient throttling -> FAILED_RETRYABLE
    def throttle(*_args: object, **_kwargs: object) -> list[ExtractedFact]:
        raise RetryablePipelineError("TEXTRACT_THROTTLED", "Busy")

    monkeypatch.setattr("app.pipeline.workers.extract_with_textract", throttle)
    up3 = await client_alpha.post(
        f"/v1/cases/{case_id}/documents/upload-url",
        json={"filename": "po_01.pdf", "mime": "application/pdf", "size_bytes": 1024, "doc_type": "po"},
    )
    doc3 = up3.json()["document"]
    await client_alpha.put(up3.json()["upload_url"], content=_valid_pdf())
    proc3 = await client_alpha.post(f"/v1/documents/{doc3['id']}/process")
    assert proc3.json()["state"] == "FAILED_RETRYABLE"

    # Facts from doc1 exist with page + bbox + confidence and can be confirmed
    facts_resp = await client_alpha.get(f"/v1/cases/{case_id}/facts")
    assert facts_resp.status_code == 200
    facts = facts_resp.json()
    assert len(facts) >= 4
    first_fact = facts[0]
    assert first_fact["page_no"] == 1
    assert len(first_fact["bbox"]) == 4

    confirm_resp = await client_alpha.post(f"/v1/facts/{first_fact['id']}/confirm")
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["status"] == "confirmed"

    # Page image URL returns short-lived presigned URL
    page_resp = await client_alpha.get(f"/v1/documents/{doc1['id']}/pages/1/image")
    assert page_resp.status_code == 200
    assert page_resp.json()["expires_in"] <= 300

    # Cross-tenant isolation: Org Beta cannot see Org Alpha's documents or facts
    assert (await client_beta.get(f"/v1/cases/{case_id}/documents")).status_code == 404
    assert (await client_beta.get(f"/v1/cases/{case_id}/facts")).status_code == 404
    assert (await client_beta.get(f"/v1/documents/{doc1['id']}/pages/1/image")).status_code == 404
