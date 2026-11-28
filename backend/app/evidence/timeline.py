"""Chronological source-linked timeline derived from confirmed facts and events."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AcceptanceEvent, Document, Fact, PaymentEvent


@dataclass(frozen=True)
class TimelineEvent:
    event_date: str
    event_type: str
    title: str
    description: str
    document_id: UUID | None
    page_no: int
    fact_id: UUID | None
    confirmed: bool


def _parse_iso(val: str | None) -> date | None:
    if not val:
        return None
    try:
        return date.fromisoformat(val[:10])
    except ValueError:
        return None


async def build_case_timeline(db: AsyncSession, case_id: UUID, org_id: UUID) -> list[TimelineEvent]:
    """Derive a chronological, source-linked timeline without storing duplicate state."""
    facts = (
        await db.execute(
            select(Fact).where(Fact.case_id == case_id, Fact.org_id == org_id, Fact.status != "rejected")
        )
    ).scalars().all()
    docs = {
        d.id: d
        for d in (await db.execute(select(Document).where(Document.case_id == case_id, Document.org_id == org_id)))
        .scalars()
        .all()
    }

    events: list[tuple[date, TimelineEvent]] = []
    field_meta = {
        "po_date": ("po_issued", "Purchase order issued"),
        "invoice_date": ("invoice_raised", "Invoice raised"),
        "delivery_date": ("goods_delivered", "Goods delivered"),
        "txn_date": ("payment_recorded", "Bank transaction recorded"),
    }

    for fact in facts:
        if fact.field not in field_meta:
            continue
        parsed = _parse_iso(fact.value_norm)
        if parsed is None:
            continue
        ev_type, title = field_meta[fact.field]
        doc = docs.get(fact.document_id)
        doc_label = doc.doc_type.upper() if doc else "DOCUMENT"
        events.append(
            (
                parsed,
                TimelineEvent(
                    event_date=parsed.isoformat(),
                    event_type=ev_type,
                    title=title,
                    description=f"Recorded from {doc_label} (page {fact.page_no}).",
                    document_id=fact.document_id,
                    page_no=fact.page_no,
                    fact_id=fact.id,
                    confirmed=fact.status in {"confirmed", "edited"},
                ),
            )
        )

    acceptances = (
        await db.execute(select(AcceptanceEvent).where(AcceptanceEvent.org_id == org_id))
    ).scalars().all()
    for acc in acceptances:
        if acc.objection_date:
            events.append(
                (
                    acc.objection_date,
                    TimelineEvent(
                        event_date=acc.objection_date.isoformat(),
                        event_type="objection_raised",
                        title="Written objection noted",
                        description="Buyer written objection recorded for review.",
                        document_id=None,
                        page_no=1,
                        fact_id=None,
                        confirmed=True,
                    ),
                )
            )
        if acc.objection_removed_date:
            events.append(
                (
                    acc.objection_removed_date,
                    TimelineEvent(
                        event_date=acc.objection_removed_date.isoformat(),
                        event_type="objection_removed",
                        title="Objection resolved",
                        description="Date objection was removed.",
                        document_id=None,
                        page_no=1,
                        fact_id=None,
                        confirmed=True,
                    ),
                )
            )

    payments = (
        await db.execute(
            select(PaymentEvent).where(PaymentEvent.org_id == org_id, PaymentEvent.assignment_status == "assigned")
        )
    ).scalars().all()
    for pay in payments:
        events.append(
            (
                pay.date,
                TimelineEvent(
                    event_date=pay.date.isoformat(),
                    event_type="payment_assigned",
                    title="Payment assigned to invoice",
                    description=f"Amount {pay.amount} (ref: {pay.utr or 'N/A'}).",
                    document_id=None,
                    page_no=1,
                    fact_id=pay.source_fact_id,
                    confirmed=True,
                ),
            )
        )

    events.sort(key=lambda pair: (pair[0], pair[1].event_type))
    return [ev for _, ev in events]
