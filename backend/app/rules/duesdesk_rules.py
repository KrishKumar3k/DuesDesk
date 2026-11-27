"""Deterministic MSMED Act 2006 (Chapter V) rules engine.

All monetary and rate arithmetic uses ``decimal.Decimal`` exclusively — never floats.
Ambiguous or missing legal inputs raise ``NeedsReview`` rather than picking a silent default.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

RULES_VERSION = "1.0.0"
TWO_PLACES = Decimal("0.01")
DAYS_IN_YEAR = Decimal("365")
INTEREST_MULTIPLIER = Decimal("3")
MAX_AGREED_DAYS = 45
DEFAULT_NO_AGREEMENT_DAYS = 15
OBJECTION_WINDOW_DAYS = 15


class NeedsReview(Exception):
    """Raised when a legal rule or calculation input is ambiguous, missing, or disputed."""

    def __init__(self, code: str, message: str) -> None:
        self.code = code
        self.message = message
        super().__init__(f"{code}: {message}")


@dataclass(frozen=True)
class RateRecord:
    effective_from: date
    bank_rate_pct: Decimal
    source: str = "TEST"


class RateTable:
    """Versioned daily lookup for RBI Bank Rate (3x multiplier applied for statutory interest)."""

    def __init__(self, version: str, entries: list[RateRecord], is_test: bool = True) -> None:
        self.version = version
        self.entries = sorted(entries, key=lambda e: e.effective_from)
        self.is_test = is_test

    def bank_rate_for(self, day: date) -> Decimal:
        matched: RateRecord | None = None
        for entry in self.entries:
            if entry.effective_from <= day:
                matched = entry
            else:
                break
        if matched is None:
            raise NeedsReview(
                "RATE_MISSING",
                f"No bank rate entry covers {day.isoformat()} in rate table {self.version}.",
            )
        return matched.bank_rate_pct

    def annual_rate_for(self, day: date) -> Decimal:
        """Return annual statutory interest rate (3 x RBI Bank Rate) as a decimal fraction (e.g. 0.18)."""
        bank_pct = self.bank_rate_for(day)
        return (bank_pct * INTEREST_MULTIPLIER) / Decimal("100")


@dataclass(frozen=True)
class Acceptance:
    delivery_date: date | None
    objection_date: date | None = None
    objection_removed_date: date | None = None
    has_written_agreement: bool = False
    agreed_days: int | None = None


def acceptance_date(acc: Acceptance) -> date:
    """Determine deemed acceptance date per MSMED Act 2006 s.2(b).

    - No objection: actual delivery date.
    - Written objection within 15 days of delivery, later removed: date objection removed.
    - Unresolved objection or objection raised after 15 days: raises NeedsReview.
    """
    if acc.delivery_date is None:
        raise NeedsReview("DELIVERY_DATE_MISSING", "Delivery date is required to determine acceptance.")

    if acc.objection_date is None:
        if acc.objection_removed_date is not None:
            raise NeedsReview(
                "OBJECTION_DATE_MISSING",
                "Objection removal date is set without an objection date.",
            )
        return acc.delivery_date

    days_to_objection = (acc.objection_date - acc.delivery_date).days
    if days_to_objection < 0:
        raise NeedsReview(
            "OBJECTION_BEFORE_DELIVERY",
            "Objection date cannot precede the delivery date.",
        )
    if days_to_objection > OBJECTION_WINDOW_DAYS:
        raise NeedsReview(
            "OBJECTION_LATE",
            f"Buyer objection was raised {days_to_objection} days after delivery (> {OBJECTION_WINDOW_DAYS} days).",
        )
    if acc.objection_removed_date is None:
        raise NeedsReview(
            "OBJECTION_UNRESOLVED",
            "Buyer raised a written objection within 15 days and no removal date is recorded.",
        )
    if acc.objection_removed_date < acc.objection_date:
        raise NeedsReview(
            "OBJECTION_REMOVAL_INVALID",
            "Objection removal date cannot precede the objection date.",
        )
    return acc.objection_removed_date


def payment_due(acceptance: date, has_agreement: bool, agreed_days: int | None) -> date:
    """Compute statutory due date: acceptance + min(agreed_days, 45) with written agreement, else +15 days."""
    if not has_agreement:
        return acceptance + timedelta(days=DEFAULT_NO_AGREEMENT_DAYS)
    if agreed_days is None or agreed_days <= 0:
        raise NeedsReview(
            "AGREED_DAYS_INVALID",
            "Written agreement is indicated, but agreed payment days are missing or non-positive.",
        )
    effective_days = min(agreed_days, MAX_AGREED_DAYS)
    return acceptance + timedelta(days=effective_days)


@dataclass(frozen=True)
class PaymentEntry:
    payment_date: date
    amount: Decimal


@dataclass(frozen=True)
class InterestRow:
    month_label: str
    days: int
    bank_rate_pct: Decimal
    annual_rate_pct: Decimal
    opening_principal: Decimal
    opening_interest: Decimal
    accrued_interest: Decimal
    closing_interest: Decimal


@dataclass(frozen=True)
class InterestResult:
    rows: list[InterestRow]
    total_interest: Decimal
    principal_outstanding: Decimal
    assumptions: dict[str, object] = field(default_factory=dict)


def _is_month_end(day: date) -> bool:
    return (day + timedelta(days=1)).month != day.month


def compute_interest(
    principal: Decimal,
    due_date: date,
    end_date: date,
    rate_table: RateTable,
    payments: list[PaymentEntry] | None = None,
    interest_first: bool = True,
) -> InterestResult:
    """Compute compound interest with monthly rests (calendar month-end), 365-day basis.

    Interest starts the day after ``due_date`` through ``end_date`` inclusive.
    Payments on or before ``due_date`` reduce principal directly; payments after ``due_date``
    are allocated interest-first (default) or principal-first.
    """
    if principal <= Decimal("0"):
        raise NeedsReview("PRINCIPAL_INVALID", "Invoice principal must be greater than zero.")
    if end_date < due_date:
        raise NeedsReview("END_DATE_BEFORE_DUE", "Calculation end date cannot precede the due date.")

    sorted_payments = sorted(payments or [], key=lambda p: p.payment_date)
    for p in sorted_payments:
        if p.amount <= Decimal("0"):
            raise NeedsReview("PAYMENT_INVALID", "Payment amount must be greater than zero.")
        if p.payment_date > end_date:
            raise NeedsReview("PAYMENT_AFTER_END", "Assigned payment date is after the calculation end date.")

    outstanding_principal = principal
    compounded_interest = Decimal("0")
    current_month_accrued = Decimal("0")

    payments_by_date: dict[date, Decimal] = {}
    for p in sorted_payments:
        if p.payment_date <= due_date:
            outstanding_principal -= p.amount
            if outstanding_principal < Decimal("0"):
                raise NeedsReview("OVERPAYMENT", "Payments on or before due date exceed principal.")
        else:
            payments_by_date[p.payment_date] = payments_by_date.get(p.payment_date, Decimal("0")) + p.amount

    rows: list[InterestRow] = []
    start_day = due_date + timedelta(days=1)

    if end_date < start_day:
        return InterestResult(
            rows=[],
            total_interest=Decimal("0.00"),
            principal_outstanding=outstanding_principal.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
            assumptions={
                "day_basis": 365,
                "compounding": "calendar_month_end",
                "allocation": "interest_first" if interest_first else "principal_first",
                "rate_table_version": rate_table.version,
                "is_test_rates": rate_table.is_test,
                "rules_version": RULES_VERSION,
            },
        )

    day = start_day
    month_days = 0
    month_opening_principal = outstanding_principal
    month_opening_interest = compounded_interest
    month_bank_rate = rate_table.bank_rate_for(day)

    while day <= end_date:
        # Apply any payment received at start of this day
        paid_today = payments_by_date.get(day, Decimal("0"))
        if paid_today > Decimal("0"):
            if interest_first:
                total_interest_available = compounded_interest + current_month_accrued
                if paid_today <= compounded_interest:
                    compounded_interest -= paid_today
                    paid_today = Decimal("0")
                elif paid_today <= total_interest_available:
                    rem = paid_today - compounded_interest
                    compounded_interest = Decimal("0")
                    current_month_accrued -= rem
                    paid_today = Decimal("0")
                else:
                    paid_today -= total_interest_available
                    compounded_interest = Decimal("0")
                    current_month_accrued = Decimal("0")
                    outstanding_principal -= paid_today
            else:
                if paid_today <= outstanding_principal:
                    outstanding_principal -= paid_today
                else:
                    rem = paid_today - outstanding_principal
                    outstanding_principal = Decimal("0")
                    if rem <= compounded_interest:
                        compounded_interest -= rem
                    elif rem <= compounded_interest + current_month_accrued:
                        current_month_accrued -= rem - compounded_interest
                        compounded_interest = Decimal("0")
                    else:
                        raise NeedsReview("OVERPAYMENT", "Assigned payments exceed principal and accrued interest.")

            if outstanding_principal < Decimal("0"):
                raise NeedsReview("OVERPAYMENT", "Assigned payments exceed principal and accrued interest.")

        bank_rate_today = rate_table.bank_rate_for(day)
        annual_rate_today = (bank_rate_today * INTEREST_MULTIPLIER) / Decimal("100")

        # Daily accrual on principal + prior compounded interest
        daily_interest = ((outstanding_principal + compounded_interest) * annual_rate_today) / DAYS_IN_YEAR
        current_month_accrued += daily_interest
        month_days += 1
        month_bank_rate = bank_rate_today

        is_end = _is_month_end(day) or day == end_date
        if is_end:
            if _is_month_end(day):
                compounded_interest += current_month_accrued
                closing = compounded_interest
            else:
                closing = compounded_interest + current_month_accrued

            rows.append(
                InterestRow(
                    month_label=day.strftime("%b %Y"),
                    days=month_days,
                    bank_rate_pct=month_bank_rate.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
                    annual_rate_pct=(month_bank_rate * INTEREST_MULTIPLIER).quantize(
                        TWO_PLACES, rounding=ROUND_HALF_UP
                    ),
                    opening_principal=month_opening_principal.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
                    opening_interest=month_opening_interest.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
                    accrued_interest=current_month_accrued.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
                    closing_interest=closing.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
                )
            )
            if _is_month_end(day):
                current_month_accrued = Decimal("0")
            month_days = 0
            next_day = day + timedelta(days=1)
            if next_day <= end_date:
                month_opening_principal = outstanding_principal
                month_opening_interest = compounded_interest

        day += timedelta(days=1)

    total_interest = (compounded_interest + current_month_accrued).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    return InterestResult(
        rows=rows,
        total_interest=total_interest,
        principal_outstanding=outstanding_principal.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
        assumptions={
            "day_basis": 365,
            "compounding": "calendar_month_end",
            "allocation": "interest_first" if interest_first else "principal_first",
            "rate_table_version": rate_table.version,
            "is_test_rates": rate_table.is_test,
            "rules_version": RULES_VERSION,
        },
    )
