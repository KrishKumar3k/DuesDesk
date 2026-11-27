"""Append-only hash-chained audit log. Never store document contents or PII in meta."""

from __future__ import annotations

import hashlib
import json
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AuditLog

GENESIS_HASH = "GENESIS"
FORBIDDEN_META_KEYS = frozenset({"content", "text", "raw_text", "document_body", "email", "phone", "gstin", "address"})


def canonical_json(data: dict[str, Any]) -> str:
    """Deterministic JSON serialization for hash chaining."""
    return json.dumps(data, sort_keys=True, separators=(",", ":"), default=str)


def compute_event_hash(prev_hash: str, payload: dict[str, Any]) -> str:
    """Compute SHA-256 hash over prev_hash + canonical JSON of the audit event."""
    raw = f"{prev_hash}{canonical_json(payload)}".encode()
    return hashlib.sha256(raw).hexdigest()


def _sanitize_meta(meta: dict[str, Any] | None) -> dict[str, Any]:
    if not meta:
        return {}
    clean: dict[str, Any] = {}
    for k, v in meta.items():
        if k.lower() in FORBIDDEN_META_KEYS:
            raise ValueError(f"Audit log meta must not contain sensitive/content key: {k}")
        clean[k] = v
    return clean


async def record_event(
    session: AsyncSession,
    org_id: UUID,
    actor_id: UUID,
    action: str,
    entity_type: str,
    entity_id: UUID,
    meta: dict[str, Any] | None = None,
) -> AuditLog:
    """Append a hash-chained event to audit_log."""
    safe_meta = _sanitize_meta(meta)

    last_stmt = (
        select(AuditLog)
        .where(AuditLog.org_id == org_id)
        .order_by(AuditLog.seq.desc())
        .limit(1)
    )
    last_row = (await session.execute(last_stmt)).scalar_one_or_none()
    seq = (last_row.seq + 1) if last_row else 1
    prev_hash = last_row.hash if last_row else GENESIS_HASH

    payload = {
        "org_id": str(org_id),
        "seq": seq,
        "actor_id": str(actor_id),
        "action": action,
        "entity_type": entity_type,
        "entity_id": str(entity_id),
        "meta": safe_meta,
    }
    event_hash = compute_event_hash(prev_hash, payload)

    entry = AuditLog(
        org_id=org_id,
        seq=seq,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        meta=safe_meta,
        prev_hash=prev_hash,
        hash=event_hash,
    )
    session.add(entry)
    await session.flush()
    return entry


async def verify_audit_chain(session: AsyncSession, org_id: UUID) -> tuple[bool, str | None]:
    """Verify the cryptographic hash chain for an organisation's audit log."""
    stmt = select(AuditLog).where(AuditLog.org_id == org_id).order_by(AuditLog.seq.asc())
    rows = (await session.execute(stmt)).scalars().all()

    expected_prev = GENESIS_HASH
    for idx, row in enumerate(rows, start=1):
        if row.seq != idx:
            return False, f"Sequence gap at seq {row.seq}: expected {idx}"
        if row.prev_hash != expected_prev:
            return False, f"Break at seq {row.seq}: prev_hash mismatch"
        payload = {
            "org_id": str(row.org_id),
            "seq": row.seq,
            "actor_id": str(row.actor_id),
            "action": row.action,
            "entity_type": row.entity_type,
            "entity_id": str(row.entity_id),
            "meta": row.meta,
        }
        recomputed = compute_event_hash(row.prev_hash, payload)
        if row.hash != recomputed:
            return False, f"Break at seq {row.seq}: expected {recomputed} got {row.hash}"
        expected_prev = row.hash

    return True, None


_ = func
