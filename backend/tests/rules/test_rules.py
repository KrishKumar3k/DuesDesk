from datetime import date
from decimal import Decimal

import pytest

from app.rules.duesdesk_rules import (
    Acceptance,
    NeedsReview,
    PaymentEntry,
    RateRecord,
    RateTable,
    acceptance_date,
    compute_interest,
    payment_due,
)
from app.rules.provisions import ProvisionStatus, check_provision, require_in_force


@pytest.fixture
def test_rate_table() -> RateTable:
    return RateTable(
        version="DEMO-2026.03",
        entries=[
            RateRecord(effective_from=date(2025, 1, 1), bank_rate_pct=Decimal("6.50"), source="TEST"),
            RateRecord(effective_from=date(2026, 1, 1), bank_rate_pct=Decimal("6.00"), source="TEST"),
        ],
        is_test=True,
    )


def test_acceptance_no_objection() -> None:
    acc = Acceptance(delivery_date=date(2026, 1, 14))
    assert acceptance_date(acc) == date(2026, 1, 14)


def test_acceptance_objection_within_15_days_removed() -> None:
    acc = Acceptance(
        delivery_date=date(2026, 1, 14),
        objection_date=date(2026, 1, 20),
        objection_removed_date=date(2026, 1, 25),
    )
    assert acceptance_date(acc) == date(2026, 1, 25)


def test_acceptance_late_objection_raises_needs_review() -> None:
    acc = Acceptance(
        delivery_date=date(2026, 1, 1),
        objection_date=date(2026, 1, 20),
        objection_removed_date=date(2026, 1, 25),
    )
    with pytest.raises(NeedsReview) as exc:
        acceptance_date(acc)
    assert exc.value.code == "OBJECTION_LATE"


def test_acceptance_unresolved_objection_raises_needs_review() -> None:
    acc = Acceptance(
        delivery_date=date(2026, 1, 14),
        objection_date=date(2026, 1, 20),
        objection_removed_date=None,
    )
    with pytest.raises(NeedsReview) as exc:
        acceptance_date(acc)
    assert exc.value.code == "OBJECTION_UNRESOLVED"


def test_payment_due_within_45_days() -> None:
    assert payment_due(date(2026, 1, 14), has_agreement=True, agreed_days=30) == date(2026, 2, 13)


def test_payment_due_capped_at_45_days() -> None:
    assert payment_due(date(2026, 1, 14), has_agreement=True, agreed_days=60) == date(2026, 2, 28)


def test_payment_due_no_agreement_defaults_to_15_days() -> None:
    assert payment_due(date(2026, 1, 14), has_agreement=False, agreed_days=None) == date(2026, 1, 29)


def test_compute_interest_single_and_multi_month_compounding(test_rate_table: RateTable) -> None:
    # Principal 345,000; due_date 2026-01-27; end_date 2026-03-12; rate 6% bank -> 18% annual.
    # Jan: 4 days (28..31): 345000 * 0.18 / 365 * 4 = 680.547945205... -> 680.55
    # Feb: 28 days: (345000 + 680.547945205...) * 0.18 / 365 * 28 = 4773.234936... -> 4773.23
    # Mar: 12 days: (345000 + 5453.782881...) * 0.18 / 365 * 12 = 2073.9182... -> 2073.92
    result = compute_interest(
        principal=Decimal("345000.00"),
        due_date=date(2026, 1, 27),
        end_date=date(2026, 3, 12),
        rate_table=test_rate_table,
    )
    assert len(result.rows) == 3
    assert result.rows[0].days == 4
    assert result.rows[0].accrued_interest == Decimal("680.55")
    assert result.rows[1].days == 28
    assert result.rows[1].accrued_interest == Decimal("4773.23")
    assert result.rows[2].days == 12
    assert result.rows[2].accrued_interest == Decimal("2073.92")
    assert result.total_interest == Decimal("7527.70")
    assert result.principal_outstanding == Decimal("345000.00")


def test_compute_interest_partial_payment_interest_first(test_rate_table: RateTable) -> None:
    result = compute_interest(
        principal=Decimal("345000.00"),
        due_date=date(2026, 1, 27),
        end_date=date(2026, 3, 12),
        rate_table=test_rate_table,
        payments=[PaymentEntry(payment_date=date(2026, 3, 5), amount=Decimal("100000.00"))],
        interest_first=True,
    )
    # Payment of 100,000 on Mar 5 first clears Jan+Feb compounded interest (~5453.79) + Mar 1-4 accrued,
    # then reduces principal by the remainder (~93865.66).
    assert result.principal_outstanding < Decimal("252000.00")
    assert result.principal_outstanding > Decimal("250000.00")
    assert result.total_interest < Decimal("1500.00")


def test_compute_interest_rate_change_mid_period() -> None:
    rate_table = RateTable(
        version="TEST-CHANGE",
        entries=[
            RateRecord(effective_from=date(2025, 12, 1), bank_rate_pct=Decimal("6.50")),
            RateRecord(effective_from=date(2026, 1, 1), bank_rate_pct=Decimal("6.00")),
        ],
    )
    result = compute_interest(
        principal=Decimal("100000.00"),
        due_date=date(2025, 12, 20),
        end_date=date(2026, 1, 10),
        rate_table=rate_table,
    )
    assert result.rows[0].bank_rate_pct == Decimal("6.50")
    assert result.rows[1].bank_rate_pct == Decimal("6.00")


def test_compute_interest_overpayment_raises_needs_review(test_rate_table: RateTable) -> None:
    with pytest.raises(NeedsReview) as exc:
        compute_interest(
            principal=Decimal("10000.00"),
            due_date=date(2026, 1, 27),
            end_date=date(2026, 2, 10),
            rate_table=test_rate_table,
            payments=[PaymentEntry(payment_date=date(2026, 2, 5), amount=Decimal("50000.00"))],
        )
    assert exc.value.code == "OVERPAYMENT"


def test_compute_interest_missing_rate_raises_needs_review() -> None:
    rate_table = RateTable(
        version="SPARSE",
        entries=[RateRecord(effective_from=date(2026, 2, 1), bank_rate_pct=Decimal("6.00"))],
    )
    with pytest.raises(NeedsReview) as exc:
        compute_interest(
            principal=Decimal("100000.00"),
            due_date=date(2026, 1, 10),
            end_date=date(2026, 2, 10),
            rate_table=rate_table,
        )
    assert exc.value.code == "RATE_MISSING"


def test_provision_gating() -> None:
    provisions = {
        "MSMED_2026_S2_7_11_13_17": "in_force",
        "MSMED_2026_S8_9_10_MEDIATION_90D": "not_commenced",
    }
    assert check_provision("MSMED_2026_S2_7_11_13_17", provisions) == ProvisionStatus.IN_FORCE
    require_in_force("MSMED_2026_S2_7_11_13_17", provisions)

    with pytest.raises(NeedsReview) as exc:
        require_in_force("MSMED_2026_S8_9_10_MEDIATION_90D", provisions)
    assert exc.value.code == "PROVISION_NOT_COMMENCED"
