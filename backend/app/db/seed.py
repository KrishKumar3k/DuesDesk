from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy.orm import Session

from app.db.models import LegalProvision, Organization, RateEntry, RateTableVersion
from app.db.session import sync_engine

ORG_ALPHA_ID = UUID("11111111-1111-1111-1111-111111111111")
ORG_BETA_ID = UUID("22222222-2222-2222-2222-222222222222")


def seed_all(session: Session) -> None:
    """Seed reference provisions, TEST rate table, and two test organizations."""
    provisions = [
        LegalProvision(
            code="MSMED_2026_S2_7_11_13_17",
            description="MSMED (Amendment) Act 2026 (Act 16 of 2026), Sections 2-7, 11, 13-17",
            status="in_force",
            effective_date=date(2026, 10, 15),
            source_note="Notification S.O. 5575(E), 12 Oct 2026",
            last_verified_on=date(2026, 11, 28),
        ),
        LegalProvision(
            code="MSMED_2026_S12",
            description="MSMED (Amendment) Act 2026 (Act 16 of 2026), Section 12",
            status="in_force",
            effective_date=date(2026, 12, 15),
            source_note="Notification S.O. 5575(E), 12 Oct 2026",
            last_verified_on=date(2026, 11, 28),
        ),
        LegalProvision(
            code="MSMED_2026_S8_9_10_MEDIATION_90D",
            description=(
                "MSMED (Amendment) Act 2026, Sections 8, 9, 10 "
                "(90-day mediation timeline & dispute/enforcement reforms)"
            ),
            status="not_commenced",
            effective_date=None,
            source_note="Not commenced as of 28 Nov 2026; 90-day clock disabled",
            last_verified_on=date(2026, 11, 28),
        ),
    ]
    for prov in provisions:
        session.merge(prov)

    existing_version = session.query(RateTableVersion).filter_by(version="DEMO-2026.03").first()
    if not existing_version:
        version = RateTableVersion(
            version="DEMO-2026.03",
            source_note="TEST RATES ONLY — illustrative bank rates, not verified RBI historical rates.",
        )
        session.add(version)
        session.flush()
        entries = [
            RateEntry(
                version_id=version.id,
                effective_from=date(2024, 1, 1),
                bank_rate_pct=Decimal("6.5000"),
                source="TEST",
            ),
            RateEntry(
                version_id=version.id,
                effective_from=date(2025, 4, 1),
                bank_rate_pct=Decimal("6.5000"),
                source="TEST",
            ),
            RateEntry(
                version_id=version.id,
                effective_from=date(2026, 1, 1),
                bank_rate_pct=Decimal("6.0000"),
                source="TEST",
            ),
        ]
        session.add_all(entries)

    for org_id, name in [(ORG_ALPHA_ID, "Test Org Alpha"), (ORG_BETA_ID, "Test Org Beta")]:
        if not session.get(Organization, org_id):
            session.add(Organization(id=org_id, name=name, retention_days=30))

    session.commit()


if __name__ == "__main__":
    with Session(sync_engine) as s:
        seed_all(s)
    print("Seeded legal_provisions, TEST rate_entries, and test organizations.")
