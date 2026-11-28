"""Phase 2 tests: challan/bank extraction, forced re-entry, edit/reject, conflicts, and timeline."""

from __future__ import annotations

import io
from decimal import Decimal

import httpx
import pytest
from pypdf import PdfWriter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Fact, PaymentEvent
from app.pipeline.schemas import DocumentType


def _pdf_with_text_hint() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


async def _upload_and_process(
    client: httpx.AsyncClient,
    case_id: str,
    filename: str,
    doc_type: str,
) -> dict[str, object]:
    up = await client.post(
        f"/v1/cases/{case_id}/documents/upload-url",
        json={"filename": filename, "mime": "application/pdf", "size_bytes": 1024, "doc_type": doc_type},
    )
    assert up.status_code == 201
    await client.put(up.json()["upload_url"], content=_pdf_with_text_hint())
    proc = await client.post(f"/v1/documents/{up.json()['document']['id']}/process")
    assert proc.status_code == 200
    return dict(proc.json())


@pytest.mark.asyncio
async def test_multidoc_conflicts_forced_reentry_and_timeline(
    client_alpha: httpx.AsyncClient,
    client_beta: httpx.AsyncClient,
    session_factory: object,
) -> None:
    case_resp = await client_alpha.post("/v1/cases", json={"title": "Multi-Doc Phase 2"})
    assert case_resp.status_code == 201
    case_id = case_resp.json()["id"]

    # Upload PO, Invoice, Challan, and Bank Statement
    await _upload_and_process(client_alpha, case_id, "po_042.pdf", DocumentType.PO.value)
    await _upload_and_process(client_alpha, case_id, "invoice_018.pdf", DocumentType.INVOICE.value)
    await _upload_and_process(client_alpha, case_id, "challan_014.pdf", DocumentType.CHALLAN.value)
    await _upload_and_process(client_alpha, case_id, "bank_march.pdf", DocumentType.BANK.value)

    # Verify Bank doc created an UNASSIGNED PaymentEvent
    async with session_factory() as db:  # type: ignore[operator]
        assert isinstance(db, AsyncSession)
        payments = (await db.execute(select(PaymentEvent))).scalars().all()
        assert len(payments) == 1
        assert payments[0].assignment_status == "unassigned"
        assert payments[0].amount == Decimal("300000.00")

        # Simulate a conflicting payment_terms_text on invoice (45 days vs PO 30 days)
        # and a low-confidence critical fact needing forced manual re-entry
        facts = (await db.execute(select(Fact))).scalars().all()
        inv_terms = [f for f in facts if f.field == "payment_terms_text"][-1]
        inv_terms.value_raw = "45 days"
        inv_terms.value_norm = "45 days"

        amount_fact = next(f for f in facts if f.field == "invoice_amount")
        amount_fact.status = "needs_manual"
        amount_fact.confidence = Decimal("0.6000")
        await db.commit()
        amount_fact_id = str(amount_fact.id)
        other_fact_id = str(next(f for f in facts if f.field == "seller_name").id)

    # Bare tick on needs_manual fact must be rejected
    bad_confirm = await client_alpha.post(f"/v1/facts/{amount_fact_id}/confirm", json={})
    assert bad_confirm.status_code == 400
    assert bad_confirm.json()["code"] == "MANUAL_REENTRY_REQUIRED"

    # Re-typing value succeeds
    ok_confirm = await client_alpha.post(
        f"/v1/facts/{amount_fact_id}/confirm",
        json={"value_raw": "₹12,45,000.00"},
    )
    assert ok_confirm.status_code == 200
    assert ok_confirm.json()["status"] == "confirmed"

    # Edit and Reject endpoints
    edited = await client_alpha.patch(f"/v1/facts/{other_fact_id}", json={"value_raw": "Sharma Enterprises LLP"})
    assert edited.status_code == 200
    assert edited.json()["status"] == "edited"

    rejected = await client_alpha.post(f"/v1/facts/{other_fact_id}/reject")
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"

    # Conflict detector finds payment_terms conflict (30 days vs 45 days)
    conflicts_resp = await client_alpha.get(f"/v1/cases/{case_id}/conflicts")
    assert conflicts_resp.status_code == 200
    conflicts = conflicts_resp.json()
    assert len(conflicts) == 1
    assert conflicts[0]["field"] == "payment_terms"
    assert conflicts[0]["status"] == "open"
    assert len(conflicts[0]["sources"]) == 2

    # Resolve conflict
    res_resp = await client_alpha.post(
        f"/v1/conflicts/{conflicts[0]['id']}/resolve",
        json={"resolved_value": "30 days", "resolution_note": "PO governs over invoice"},
    )
    assert res_resp.status_code == 200
    assert res_resp.json()["status"] == "resolved"
    assert res_resp.json()["resolved_value"] == "30 days"

    # Timeline derived chronologically with source links
    tl_resp = await client_alpha.get(f"/v1/cases/{case_id}/timeline")
    assert tl_resp.status_code == 200
    timeline = tl_resp.json()
    event_types = [ev["event_type"] for ev in timeline]
    assert event_types == ["po_issued", "invoice_raised", "goods_delivered", "payment_recorded"]
    assert all(ev["document_id"] is not None and ev["page_no"] >= 1 for ev in timeline)

    # Cross-tenant isolation on conflicts and timeline
    assert (await client_beta.get(f"/v1/cases/{case_id}/conflicts")).status_code == 404
    assert (await client_beta.get(f"/v1/cases/{case_id}/timeline")).status_code == 404
