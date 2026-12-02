"""Missing-evidence gap detector per case/invoice."""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AcceptanceEvent, Document, UdyamProfile


@dataclass(frozen=True)
class GapEntry:
    requirement: str
    label: str
    status: str  # "Found" | "Not found in uploaded documents"
    reason: str
    document_ids: list[UUID]


async def detect_gaps(db: AsyncSession, case_id: UUID, org_id: UUID) -> list[GapEntry]:
    """Evaluate the 6-item evidence requirement matrix for a case."""
    docs = (
        await db.execute(
            select(Document).where(
                Document.case_id == case_id,
                Document.org_id == org_id,
                Document.state != "REJECTED",
            )
        )
    ).scalars().all()
    udyam = (
        await db.execute(select(UdyamProfile).where(UdyamProfile.case_id == case_id, UdyamProfile.org_id == org_id))
    ).scalar_one_or_none()
    acceptances = (
        await db.execute(select(AcceptanceEvent).where(AcceptanceEvent.org_id == org_id))
    ).scalars().all()

    by_type: dict[str, list[UUID]] = {}
    for d in docs:
        by_type.setdefault(d.doc_type, []).append(d.id)

    def _entry(req: str, label: str, doc_ids: list[UUID], found_msg: str, missing_msg: str) -> GapEntry:
        if doc_ids:
            return GapEntry(req, label, "Found", found_msg, doc_ids)
        return GapEntry(req, label, "Not found in uploaded documents", missing_msg, [])

    acc_status = "Found" if acceptances else "Not found in uploaded documents"
    acc_reason = (
        "Acceptance / objection details recorded."
        if acceptances
        else "No written acceptance or absence-of-objection record has been confirmed yet."
    )

    udyam_status = "Found" if udyam else "Not found in uploaded documents"
    udyam_reason = (
        f"Udyam {udyam.udyam_number} ({udyam.category}) recorded."
        if udyam
        else "Udyam registration number and category have not been entered."
    )

    return [
        _entry(
            "po",
            "Purchase order or written agreement",
            by_type.get("po", []),
            "Purchase order uploaded.",
            "No purchase order or written contract found in uploaded documents (15-day default may apply).",
        ),
        _entry(
            "invoice",
            "Tax invoice",
            by_type.get("invoice", []),
            "Tax invoice uploaded.",
            "No tax invoice found in uploaded documents.",
        ),
        _entry(
            "challan",
            "Proof of delivery (challan / LR)",
            by_type.get("challan", []),
            "Delivery proof uploaded.",
            "No delivery challan or proof of delivery found in uploaded documents.",
        ),
        GapEntry("acceptance", "Written acceptance or absence of objection", acc_status, acc_reason, []),
        _entry(
            "bank",
            "Bank / payment records",
            by_type.get("bank", []),
            "Bank record uploaded.",
            "No bank statement or payment record found in uploaded documents.",
        ),
        GapEntry(
            "udyam",
            "Udyam registration details",
            udyam_status,
            udyam_reason,
            [udyam.certificate_document_id] if udyam and udyam.certificate_document_id else [],
        ),
    ]
