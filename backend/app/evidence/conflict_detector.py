"""Cross-document conflict detection and user-driven resolution."""

from __future__ import annotations

import re
from collections import defaultdict
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Conflict, Document, Fact, ReviewItem
from app.security.audit import record_event

CONFLICT_GROUPS: dict[str, tuple[str, ...]] = {
    "payment_terms": ("payment_terms_text",),
    "amount": ("invoice_amount", "total_value"),
    "buyer_name": ("buyer_name", "consignee_name"),
}


def _canonical_compare(group: str, val: str | None) -> str | None:
    if not val:
        return None
    low = val.strip().lower()
    if group == "payment_terms":
        m = re.search(r"(\d+)\s*days?", low)
        return f"{m.group(1)}d" if m else low
    return " ".join(low.split())


async def detect_conflicts(db: AsyncSession, case_id: UUID, org_id: UUID) -> list[Conflict]:
    """Compare non-rejected facts across documents and record open conflicts."""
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
    existing = {
        c.field: c
        for c in (await db.execute(select(Conflict).where(Conflict.case_id == case_id, Conflict.org_id == org_id)))
        .scalars()
        .all()
    }

    for group, fields in CONFLICT_GROUPS.items():
        grouped: dict[str, list[dict[str, object]]] = defaultdict(list)
        for fact in facts:
            if fact.field not in fields:
                continue
            comp = _canonical_compare(group, fact.value_norm or fact.value_raw)
            if not comp:
                continue
            doc = docs.get(fact.document_id)
            grouped[comp].append(
                {
                    "fact_id": str(fact.id),
                    "document_id": str(fact.document_id),
                    "doc_type": doc.doc_type if doc else "other",
                    "page_no": fact.page_no,
                    "value_raw": fact.value_raw,
                    "value_norm": fact.value_norm,
                }
            )

        if len(grouped) > 1:
            sources = [item for items in grouped.values() for item in items]
            if group not in existing:
                conflict = Conflict(
                    org_id=org_id,
                    case_id=case_id,
                    field=group,
                    sources=sources,
                    status="open",
                )
                db.add(conflict)
                db.add(
                    ReviewItem(
                        org_id=org_id,
                        case_id=case_id,
                        type="FACT_CONFLICT",
                        severity="warning",
                        message=f"Conflicting values found for {group.replace('_', ' ')} across documents.",
                        status="open",
                    )
                )
                existing[group] = conflict
            elif existing[group].status == "open":
                existing[group].sources = sources

    await db.commit()
    return list(
        (
            await db.execute(
                select(Conflict).where(Conflict.case_id == case_id, Conflict.org_id == org_id)
            )
        )
        .scalars()
        .all()
    )


async def resolve_conflict(
    db: AsyncSession,
    conflict: Conflict,
    actor_id: UUID,
    resolved_value: str,
    resolution_note: str | None = None,
) -> Conflict:
    """Resolve an open conflict with an explicit user value and optional note."""
    conflict.status = "resolved"
    conflict.resolved_value = resolved_value.strip()
    conflict.resolution_note = resolution_note.strip() if resolution_note else None
    await db.flush()
    await record_event(
        db,
        org_id=conflict.org_id,
        actor_id=actor_id,
        action="conflict.resolved",
        entity_type="conflict",
        entity_id=conflict.id,
        meta={"field": conflict.field},
    )
    await db.commit()
    await db.refresh(conflict)
    return conflict
