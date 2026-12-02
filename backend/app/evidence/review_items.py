"""Review item generation for Udyam flags, rules checks, and user resolution."""

from __future__ import annotations

from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import ReviewItem, UdyamProfile
from app.security.audit import record_event

TRADER_NIC_PREFIXES = ("45", "46", "47")


async def _upsert_review_item(
    db: AsyncSession,
    org_id: UUID,
    case_id: UUID,
    invoice_id: UUID | None,
    item_type: str,
    severity: str,
    message: str,
) -> ReviewItem:
    stmt = select(ReviewItem).where(
        ReviewItem.org_id == org_id,
        ReviewItem.case_id == case_id,
        ReviewItem.type == item_type,
        ReviewItem.status == "open",
    )
    existing = (await db.execute(stmt)).scalar_one_or_none()
    if existing is not None:
        existing.message = message
        existing.severity = severity
        return existing

    item = ReviewItem(
        org_id=org_id,
        case_id=case_id,
        invoice_id=invoice_id,
        type=item_type,
        severity=severity,
        message=message,
        status="open",
    )
    db.add(item)
    await db.flush()
    return item


async def check_udyam_flags(
    db: AsyncSession,
    org_id: UUID,
    case_id: UUID,
    udyam: UdyamProfile,
    supply_date: date | None,
) -> list[ReviewItem]:
    """Flag Udyam eligibility signals (never decide eligibility)."""
    flagged: list[ReviewItem] = []

    if udyam.category.lower() == "medium":
        flagged.append(
            await _upsert_review_item(
                db,
                org_id,
                case_id,
                None,
                "MEDIUM_ENTERPRISE_FLAG",
                "warning",
                (
                    "Udyam category is Medium. Chapter V delayed-payment provisions apply to "
                    "Micro and Small enterprises; verify eligibility with a professional."
                ),
            )
        )

    if udyam.nic_code and udyam.nic_code.strip()[:2] in TRADER_NIC_PREFIXES:
        flagged.append(
            await _upsert_review_item(
                db,
                org_id,
                case_id,
                None,
                "TRADER_NIC_FLAG",
                "warning",
                (
                    f"NIC code {udyam.nic_code} indicates wholesale/retail trade (45/46/47). "
                    "Verify Samadhaan/ODR filing eligibility with a professional."
                ),
            )
        )

    if supply_date and udyam.registration_date and udyam.registration_date > supply_date:
        flagged.append(
            await _upsert_review_item(
                db,
                org_id,
                case_id,
                None,
                "UDYAM_DATE_AFTER_SUPPLY",
                "warning",
                (
                    f"Udyam registration date ({udyam.registration_date.isoformat()}) is after "
                    f"the supply/invoice date ({supply_date.isoformat()}). This point is under "
                    "judicial review; confirm with counsel."
                ),
            )
        )

    return flagged


async def resolve_review_item(
    db: AsyncSession,
    item: ReviewItem,
    actor_id: UUID,
    status: str,
    resolution_note: str | None = None,
) -> ReviewItem:
    """Resolve or dismiss a review item with an audit trail."""
    item.status = status
    item.resolution_note = resolution_note.strip() if resolution_note else None
    await db.flush()
    await record_event(
        db,
        org_id=item.org_id,
        actor_id=actor_id,
        action="review_item.resolved",
        entity_type="review_item",
        entity_id=item.id,
        meta={"type": item.type, "status": status},
    )
    await db.commit()
    await db.refresh(item)
    return item
