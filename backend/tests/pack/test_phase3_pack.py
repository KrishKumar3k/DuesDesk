"""Phase 3 tests: readiness, Udyam flags, acceptance, payments, interest, preflight, and PDF pack."""

from __future__ import annotations

import hashlib
import io
from datetime import date
from decimal import Decimal

import httpx
import pytest
from pypdf import PdfReader, PdfWriter
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import LegalProvision
from app.pack.templates import MANDATORY_DISCLAIMER


def _valid_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_phase3_rules_readiness_interest_and_pack(
    client_alpha: httpx.AsyncClient,
    client_beta: httpx.AsyncClient,
    session_factory: object,
) -> None:
    # Seed non-commenced 90-day mediation provision
    async with session_factory() as db:  # type: ignore[operator]
        assert isinstance(db, AsyncSession)
        db.add(
            LegalProvision(
                code="MSMED_2026_S8_10",
                description="90-day mediation timeline",
                status="not_commenced",
                effective_date=None,
                source_note="Act 16 of 2026",
                last_verified_on=date(2026, 11, 28),
            )
        )
        await db.commit()

    case_resp = await client_alpha.post("/v1/cases", json={"title": "Meridian Pack Case"})
    assert case_resp.status_code == 201
    case_id = case_resp.json()["id"]

    # Upload and process an invoice PDF, then confirm all its facts
    up = await client_alpha.post(
        f"/v1/cases/{case_id}/documents/upload-url",
        json={"filename": "invoice_01.pdf", "mime": "application/pdf", "size_bytes": 1024, "doc_type": "invoice"},
    )
    assert up.status_code == 201
    await client_alpha.put(up.json()["upload_url"], content=_valid_pdf())
    doc_id = up.json()["document"]["id"]
    await client_alpha.post(f"/v1/documents/{doc_id}/process")

    # Create invoice record
    inv_resp = await client_alpha.post(
        f"/v1/cases/{case_id}/invoices",
        json={
            "invoice_number": "INV-2026-0142",
            "invoice_date": "2026-01-10",
            "amount": "100000.00",
            "supply_date": "2026-01-10",
        },
    )
    assert inv_resp.status_code == 201
    inv_id = inv_resp.json()["id"]

    # Udyam with medium + trader NIC + date after supply -> triggers 3 review flags
    udyam_resp = await client_alpha.put(
        f"/v1/cases/{case_id}/udyam",
        json={
            "udyam_number": "UDYAM-DL-01-0123456",
            "category": "medium",
            "registration_date": "2026-01-20",
            "nic_code": "46909",
        },
    )
    assert udyam_resp.status_code == 200

    # Readiness checks gaps & Udyam flags
    readiness = (await client_alpha.get(f"/v1/cases/{case_id}/readiness")).json()
    assert any(g["requirement"] == "invoice" and g["status"] == "Found" for g in readiness["gaps"])
    assert any(
        g["requirement"] == "challan" and g["status"] == "Not found in uploaded documents"
        for g in readiness["gaps"]
    )

    review_items = (await client_alpha.get(f"/v1/cases/{case_id}/review-items")).json()
    item_types = {r["type"] for r in review_items}
    assert {"MEDIUM_ENTERPRISE_FLAG", "TRADER_NIC_FLAG", "UDYAM_DATE_AFTER_SUPPLY"}.issubset(item_types)

    # Acceptance with unresolved objection -> creates blocking review item
    acc_blocked = await client_alpha.put(
        f"/v1/invoices/{inv_id}/acceptance",
        json={
            "delivery_date": "2026-01-12",
            "objection_date": "2026-01-20",
            "written_agreement": True,
            "agreed_days": 60,
        },
    )
    assert acc_blocked.status_code == 200
    assert acc_blocked.json()["review_code"] == "OBJECTION_UNRESOLVED"

    # Preflight MUST block while facts are unconfirmed and blocking item is open
    pre_fail = await client_alpha.post(f"/v1/cases/{case_id}/packs/preflight")
    assert pre_fail.status_code == 200
    assert pre_fail.json()["ready"] is False
    pack_fail = await client_alpha.post(f"/v1/cases/{case_id}/packs")
    assert pack_fail.status_code == 400
    assert pack_fail.json()["code"] == "PREFLIGHT_BLOCKED"

    # Resolve objection, confirm all facts, and resolve blocking review items
    acc_ok = await client_alpha.put(
        f"/v1/invoices/{inv_id}/acceptance",
        json={
            "delivery_date": "2026-01-12",
            "objection_date": "2026-01-20",
            "objection_removed_date": "2026-01-25",
            "written_agreement": True,
            "agreed_days": 60,
        },
    )
    assert acc_ok.json()["computed_acceptance_date"] == "2026-01-25"
    # Capped at 45 days: 2026-01-25 + 45 = 2026-03-11
    assert acc_ok.json()["computed_due_date"] == "2026-03-11"

    facts = (await client_alpha.get(f"/v1/cases/{case_id}/facts")).json()
    for f in facts:
        assert (await client_alpha.post(f"/v1/facts/{f['id']}/confirm")).status_code == 200

    for item in (await client_alpha.get(f"/v1/cases/{case_id}/review-items")).json():
        if item["status"] == "open":
            await client_alpha.post(
                f"/v1/review-items/{item['id']}/resolve",
                json={"status": "resolved", "resolution_note": "Reviewed"},
            )

    # Payments: unassigned -> assign, and overpayment check
    pay1 = await client_alpha.post(
        f"/v1/invoices/{inv_id}/payments",
        json={"date": "2026-04-01", "amount": "20000.00", "utr": "UTR001"},
    )
    assert pay1.status_code == 201
    assert pay1.json()["assignment_status"] == "unassigned"
    assigned = await client_alpha.post(f"/v1/payments/{pay1.json()['id']}/assign", params={"invoice_id": inv_id})
    assert assigned.status_code == 200
    assert assigned.json()["assignment_status"] == "assigned"

    overpay = await client_alpha.post(
        f"/v1/invoices/{inv_id}/payments",
        json={"date": "2026-04-02", "amount": "90000.00", "assign_immediately": True},
    )
    assert overpay.status_code == 400
    assert overpay.json()["code"] == "OVERPAYMENT"

    # Resolve the OVERPAYMENT blocking item before preflight
    for item in (await client_alpha.get(f"/v1/cases/{case_id}/review-items")).json():
        if item["status"] == "open" and item["severity"] == "blocking":
            await client_alpha.post(
                f"/v1/review-items/{item['id']}/resolve",
                json={"status": "resolved", "resolution_note": "Duplicate entry ignored"},
            )

    # Compute deterministic interest
    calc = await client_alpha.post(
        f"/v1/invoices/{inv_id}/interest/compute",
        json={"end_date": "2026-04-30"},
    )
    assert calc.status_code == 200
    calc_data = calc.json()
    assert Decimal(calc_data["principal_outstanding"]) > Decimal("80000.00")
    assert Decimal(calc_data["interest_outstanding"]) > Decimal("0")
    assert calc_data["assumptions"]["ninety_day_mediation_clock"] == "disabled (not yet in force)"

    # Preflight passes & Pack generates server-side PDF
    pre_ok = await client_alpha.post(f"/v1/cases/{case_id}/packs/preflight")
    assert pre_ok.status_code == 200
    assert pre_ok.json()["ready"] is True

    pack_resp = await client_alpha.post(f"/v1/cases/{case_id}/packs")
    assert pack_resp.status_code == 201
    pack = pack_resp.json()
    assert pack["version"] == 1
    assert len(pack["manifest"]["exhibits"]) == 1

    dl_info = (await client_alpha.get(f"/v1/packs/{pack['id']}/download-url")).json()
    pdf_resp = await client_alpha.get(dl_info["url"])
    assert pdf_resp.status_code == 200
    assert hashlib.sha256(pdf_resp.content).hexdigest() == pack["sha256"]

    reader = PdfReader(io.BytesIO(pdf_resp.content))
    full_text = " ".join(page.extract_text() or "" for page in reader.pages)
    assert "DuesDesk Evidence Pack" in full_text
    assert MANDATORY_DISCLAIMER[:40] in full_text

    # Cross-tenant isolation
    assert (await client_beta.get(f"/v1/cases/{case_id}/readiness")).status_code == 404
    assert (await client_beta.post(f"/v1/cases/{case_id}/packs/preflight")).status_code == 404
    assert (await client_beta.get(f"/v1/packs/{pack['id']}/download-url")).status_code == 404
