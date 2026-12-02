"""Manual payment reconciliation. Payments are never auto-assigned."""

from __future__ import annotations

from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Invoice, PaymentEvent
from app.evidence.review_items import _upsert_review_item
from app.rules.duesdesk_rules import NeedsReview
from app.security.audit import record_event


async def assign_payment_to_invoice(
    db: AsyncSession,
    payment: PaymentEvent,
    invoice: Invoice,
    actor_id: UUID,
) -> PaymentEvent:
    """Assign an unassigned payment/credit/debit event to an invoice and check for overpayment."""
    payment.invoice_id = invoice.id
    payment.assignment_status = "assigned"
    await db.flush()

    assigned_rows = (
        await db.execute(
            select(PaymentEvent).where(
                PaymentEvent.org_id == invoice.org_id,
                PaymentEvent.invoice_id == invoice.id,
                PaymentEvent.assignment_status == "assigned",
            )
        )
    ).scalars().all()

    net_paid = Decimal("0.00")
    for row in assigned_rows:
        if row.kind in {"payment", "credit_note"}:
            net_paid += Decimal(str(row.amount))
        elif row.kind == "debit_note":
            net_paid -= Decimal(str(row.amount))

    inv_amt = Decimal(str(invoice.amount or "0.00"))
    if inv_amt > Decimal("0.00") and net_paid > inv_amt:
        payment.invoice_id = None
        payment.assignment_status = "unassigned"
        await _upsert_review_item(
            db,
            org_id=invoice.org_id,
            case_id=invoice.case_id,
            invoice_id=invoice.id,
            item_type="OVERPAYMENT",
            severity="blocking",
            message=f"Assigned payments ({net_paid:.2f}) exceed invoice amount ({inv_amt:.2f}).",
        )
        await db.commit()
        raise NeedsReview("OVERPAYMENT", f"Assigned payments ({net_paid:.2f}) exceed invoice amount ({inv_amt:.2f}).")

    await record_event(
        db,
        org_id=invoice.org_id,
        actor_id=actor_id,
        action="payment.assigned",
        entity_type="payment",
        entity_id=payment.id,
        meta={"invoice_id": str(invoice.id), "amount": str(payment.amount)},
    )
    await db.commit()
    await db.refresh(payment)
    return payment
