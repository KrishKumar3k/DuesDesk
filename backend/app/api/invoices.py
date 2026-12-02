"""Invoices, acceptance/objection, payments, and deterministic interest computation APIs."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, get_current_user, get_org_db
from app.db.models import (
    AcceptanceEvent,
    Case,
    InterestCalc,
    Invoice,
    LegalProvision,
    PaymentEvent,
    RateEntry,
    RateTableVersion,
)
from app.evidence.reconciliation import assign_payment_to_invoice
from app.evidence.review_items import _upsert_review_item
from app.rules.duesdesk_rules import (
    MAX_AGREED_DAYS,
    RULES_VERSION,
    Acceptance,
    NeedsReview,
    PaymentEntry,
    acceptance_date,
    compute_interest,
    payment_due,
)
from app.rules.provisions import ProvisionStatus, check_provision
from app.rules.rates import load_rate_table
from app.security.audit import record_event

router = APIRouter(tags=["invoices"])

_DEFAULT_TEST_RATES = [
    {"effective_from": "2024-01-01", "bank_rate_pct": "6.75", "source": "TEST-ONLY"},
    {"effective_from": "2025-04-01", "bank_rate_pct": "6.50", "source": "TEST-ONLY"},
]


class InvoiceCreate(BaseModel):
    invoice_number: str = Field(min_length=1, max_length=128)
    invoice_date: date | None = None
    amount: Decimal = Field(gt=Decimal("0"))
    currency: str = Field(default="INR", max_length=8)
    supply_date: date | None = None


class InvoicePatch(BaseModel):
    invoice_number: str | None = Field(default=None, min_length=1, max_length=128)
    invoice_date: date | None = None
    amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    supply_date: date | None = None


class InvoiceOut(BaseModel):
    id: UUID
    case_id: UUID
    invoice_number: str
    invoice_date: date | None
    amount: Decimal | None
    currency: str
    supply_date: date | None
    status: str

    model_config = {"from_attributes": True}


class AcceptanceUpsert(BaseModel):
    delivery_date: date
    objection_date: date | None = None
    objection_removed_date: date | None = None
    written_agreement: bool = False
    agreed_days: int | None = Field(default=None, ge=1, le=365)
    evidence_fact_ids: list[UUID] = Field(default_factory=list)


class AcceptanceOut(BaseModel):
    id: UUID
    invoice_id: UUID
    delivery_date: date | None
    objection_date: date | None
    objection_removed_date: date | None
    written_agreement: bool
    agreed_days: int | None
    computed_acceptance_date: date | None = None
    computed_due_date: date | None = None
    review_code: str | None = None

    model_config = {"from_attributes": True}


class PaymentCreate(BaseModel):
    date: date
    amount: Decimal = Field(gt=Decimal("0"))
    utr: str | None = Field(default=None, max_length=128)
    kind: Literal["payment", "credit_note", "debit_note", "adjustment"] = "payment"
    assign_immediately: bool = False


class PaymentOut(BaseModel):
    id: UUID
    invoice_id: UUID | None
    date: date
    amount: Decimal
    utr: str | None
    kind: str
    assignment_status: str

    model_config = {"from_attributes": True}


class InterestComputeRequest(BaseModel):
    end_date: date
    allocation_mode: Literal["interest_first", "principal_first"] = "interest_first"


class InterestOut(BaseModel):
    id: UUID
    invoice_id: UUID
    rate_table_version: str
    end_date: date
    principal_outstanding: Decimal
    interest_outstanding: Decimal
    rules_version: str
    assumptions: dict[str, Any]
    rows: list[dict[str, Any]]
    computed_at: datetime

    model_config = {"from_attributes": True}


async def _get_invoice(db: AsyncSession, invoice_id: UUID, org_id: UUID) -> Invoice:
    inv = (
        await db.execute(select(Invoice).where(Invoice.id == invoice_id, Invoice.org_id == org_id))
    ).scalar_one_or_none()
    if inv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "INVOICE_NOT_FOUND", "message": "Invoice not found."},
        )
    return inv


@router.post("/cases/{case_id}/invoices", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
async def create_invoice(
    case_id: UUID,
    payload: InvoiceCreate,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Invoice:
    case = (await db.execute(select(Case).where(Case.id == case_id, Case.org_id == user.org_id))).scalar_one_or_none()
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "CASE_NOT_FOUND", "message": "Case not found."},
        )
    inv = Invoice(
        org_id=user.org_id,
        case_id=case_id,
        invoice_number=payload.invoice_number.strip(),
        invoice_date=payload.invoice_date,
        amount=payload.amount,
        currency=payload.currency,
        supply_date=payload.supply_date,
        status="draft",
    )
    db.add(inv)
    await db.flush()
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="invoice.created",
        entity_type="invoice",
        entity_id=inv.id,
        meta={"amount": str(inv.amount)},
    )
    await db.commit()
    await db.refresh(inv)
    return inv


@router.get("/invoices/{invoice_id}", response_model=InvoiceOut)
async def get_invoice(
    invoice_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Invoice:
    return await _get_invoice(db, invoice_id, user.org_id)


@router.patch("/invoices/{invoice_id}", response_model=InvoiceOut)
async def update_invoice(
    invoice_id: UUID,
    payload: InvoicePatch,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> Invoice:
    inv = await _get_invoice(db, invoice_id, user.org_id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(inv, k, v)
    await db.commit()
    await db.refresh(inv)
    return inv


@router.put("/invoices/{invoice_id}/acceptance", response_model=AcceptanceOut)
async def upsert_acceptance(
    invoice_id: UUID,
    payload: AcceptanceUpsert,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> AcceptanceOut:
    inv = await _get_invoice(db, invoice_id, user.org_id)
    acc = (
        await db.execute(
            select(AcceptanceEvent).where(
                AcceptanceEvent.invoice_id == invoice_id,
                AcceptanceEvent.org_id == user.org_id,
            )
        )
    ).scalar_one_or_none()
    if acc is None:
        acc = AcceptanceEvent(
            org_id=user.org_id,
            invoice_id=invoice_id,
            delivery_date=payload.delivery_date,
            objection_date=payload.objection_date,
            objection_removed_date=payload.objection_removed_date,
            written_agreement=payload.written_agreement,
            agreed_days=payload.agreed_days,
            evidence_fact_ids=[str(fid) for fid in payload.evidence_fact_ids],
        )
        db.add(acc)
    else:
        acc.delivery_date = payload.delivery_date
        acc.objection_date = payload.objection_date
        acc.objection_removed_date = payload.objection_removed_date
        acc.written_agreement = payload.written_agreement
        acc.agreed_days = payload.agreed_days
        acc.evidence_fact_ids = [str(fid) for fid in payload.evidence_fact_ids]

    if payload.written_agreement and payload.agreed_days and payload.agreed_days > MAX_AGREED_DAYS:
        await _upsert_review_item(
            db,
            org_id=user.org_id,
            case_id=inv.case_id,
            invoice_id=inv.id,
            item_type="TERMS_EXCEED_45",
            severity="warning",
            message=(
                f"Agreed terms ({payload.agreed_days} days) exceed the 45-day statutory cap; "
                "calculations use 45 days."
            ),
        )

    comp_acc: date | None = None
    comp_due: date | None = None
    review_code: str | None = None
    try:
        comp_acc = acceptance_date(
            Acceptance(
                delivery_date=payload.delivery_date,
                objection_date=payload.objection_date,
                objection_removed_date=payload.objection_removed_date,
                has_written_agreement=payload.written_agreement,
                agreed_days=payload.agreed_days,
            )
        )
        comp_due = payment_due(comp_acc, payload.written_agreement, payload.agreed_days)
    except NeedsReview as nr:
        review_code = nr.code
        await _upsert_review_item(
            db,
            org_id=user.org_id,
            case_id=inv.case_id,
            invoice_id=inv.id,
            item_type=nr.code,
            severity="blocking",
            message=nr.message,
        )

    await db.commit()
    await db.refresh(acc)
    return AcceptanceOut(
        id=acc.id,
        invoice_id=acc.invoice_id,
        delivery_date=acc.delivery_date,
        objection_date=acc.objection_date,
        objection_removed_date=acc.objection_removed_date,
        written_agreement=acc.written_agreement,
        agreed_days=acc.agreed_days,
        computed_acceptance_date=comp_acc,
        computed_due_date=comp_due,
        review_code=review_code,
    )


@router.post("/invoices/{invoice_id}/payments", response_model=PaymentOut, status_code=status.HTTP_201_CREATED)
async def create_payment(
    invoice_id: UUID,
    payload: PaymentCreate,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> PaymentEvent:
    inv = await _get_invoice(db, invoice_id, user.org_id)
    payment = PaymentEvent(
        org_id=user.org_id,
        invoice_id=None,
        date=payload.date,
        amount=payload.amount,
        utr=payload.utr,
        kind=payload.kind,
        assignment_status="unassigned",
    )
    db.add(payment)
    await db.flush()
    if payload.assign_immediately:
        try:
            return await assign_payment_to_invoice(db, payment, inv, user.user_id)
        except NeedsReview as nr:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": nr.code, "message": nr.message},
            ) from nr
    await db.commit()
    await db.refresh(payment)
    return payment


@router.post("/payments/{payment_id}/assign", response_model=PaymentOut)
async def assign_payment(
    payment_id: UUID,
    invoice_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> PaymentEvent:
    payment = (
        await db.execute(select(PaymentEvent).where(PaymentEvent.id == payment_id, PaymentEvent.org_id == user.org_id))
    ).scalar_one_or_none()
    if payment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "PAYMENT_NOT_FOUND", "message": "Payment not found."},
        )
    inv = await _get_invoice(db, invoice_id, user.org_id)
    try:
        return await assign_payment_to_invoice(db, payment, inv, user.user_id)
    except NeedsReview as nr:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": nr.code, "message": nr.message},
        ) from nr


@router.post("/invoices/{invoice_id}/interest/compute", response_model=InterestOut)
async def compute_invoice_interest(
    invoice_id: UUID,
    payload: InterestComputeRequest,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_org_db),
) -> InterestCalc:
    inv = await _get_invoice(db, invoice_id, user.org_id)
    if inv.amount is None or inv.amount <= Decimal("0"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVOICE_AMOUNT_MISSING", "message": "Invoice amount must be confirmed."},
        )

    acc = (
        await db.execute(
            select(AcceptanceEvent).where(
                AcceptanceEvent.invoice_id == invoice_id,
                AcceptanceEvent.org_id == user.org_id,
            )
        )
    ).scalar_one_or_none()
    if acc is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "ACCEPTANCE_MISSING", "message": "Delivery and acceptance details are required."},
        )

    # Load versioned RBI Bank Rate table from DB (or labelled TEST fallback if unseeded)
    rt_ver = (
        await db.execute(select(RateTableVersion).order_by(RateTableVersion.created_at.desc()).limit(1))
    ).scalar_one_or_none()
    if rt_ver is not None:
        db_entries = (
            await db.execute(select(RateEntry).where(RateEntry.version_id == rt_ver.id))
        ).scalars().all()
        rate_table = load_rate_table(
            rt_ver.version,
            [
                {"effective_from": e.effective_from, "bank_rate_pct": e.bank_rate_pct, "source": e.source}
                for e in db_entries
            ],
            is_test="TEST" in rt_ver.version.upper() or "TEST" in rt_ver.source_note.upper(),
        )
    else:
        rate_table = load_rate_table("TEST-2026.03", _DEFAULT_TEST_RATES, is_test=True)

    provisions = {
        p.code: p.status for p in (await db.execute(select(LegalProvision))).scalars().all()
    }
    mediation_status = check_provision("MSMED_2026_S8_10", provisions)

    assigned_payments = (
        await db.execute(
            select(PaymentEvent).where(
                PaymentEvent.org_id == user.org_id,
                PaymentEvent.invoice_id == invoice_id,
                PaymentEvent.assignment_status == "assigned",
            )
        )
    ).scalars().all()
    payment_entries = [
        PaymentEntry(payment_date=p.date, amount=Decimal(str(p.amount)))
        for p in assigned_payments
        if p.kind == "payment"
    ]

    try:
        acc_dt = acceptance_date(
            Acceptance(
                delivery_date=acc.delivery_date,
                objection_date=acc.objection_date,
                objection_removed_date=acc.objection_removed_date,
                has_written_agreement=acc.written_agreement,
                agreed_days=acc.agreed_days,
            )
        )
        due_dt = payment_due(acc_dt, acc.written_agreement, acc.agreed_days)
        res = compute_interest(
            principal=Decimal(str(inv.amount)),
            due_date=due_dt,
            end_date=payload.end_date,
            rate_table=rate_table,
            payments=payment_entries,
            interest_first=payload.allocation_mode == "interest_first",
        )
    except NeedsReview as nr:
        await _upsert_review_item(
            db,
            org_id=user.org_id,
            case_id=inv.case_id,
            invoice_id=inv.id,
            item_type=nr.code,
            severity="blocking",
            message=nr.message,
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": nr.code, "message": nr.message},
        ) from nr

    serialized_rows = [
        {
            "month_label": r.month_label,
            "days": r.days,
            "bank_rate_pct": str(r.bank_rate_pct),
            "annual_rate_pct": str(r.annual_rate_pct),
            "opening_principal": str(r.opening_principal),
            "opening_interest": str(r.opening_interest),
            "accrued_interest": str(r.accrued_interest),
            "closing_interest": str(r.closing_interest),
        }
        for r in res.rows
    ]
    assumptions = {
        **res.assumptions,
        "acceptance_date": acc_dt.isoformat(),
        "due_date": due_dt.isoformat(),
        "ninety_day_mediation_clock": (
            "disabled (not yet in force)" if mediation_status != ProvisionStatus.IN_FORCE else "enabled"
        ),
    }

    calc = InterestCalc(
        org_id=user.org_id,
        invoice_id=inv.id,
        rate_table_version=rate_table.version,
        end_date=payload.end_date,
        principal_outstanding=res.principal_outstanding,
        interest_outstanding=res.total_interest,
        assumptions=assumptions,
        rows=serialized_rows,
        rules_version=RULES_VERSION,
    )
    db.add(calc)
    await db.flush()
    await record_event(
        db,
        org_id=user.org_id,
        actor_id=user.user_id,
        action="interest.computed",
        entity_type="invoice",
        entity_id=inv.id,
        meta={"rate_table_version": rate_table.version, "rules_version": RULES_VERSION},
    )
    await db.commit()
    await db.refresh(calc)
    return calc
