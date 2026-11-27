"""Hash-chained append-only audit log tests."""

from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.security.audit import record_event, verify_audit_chain
from tests.conftest import ORG_ALPHA_ID, USER_ALPHA_ID


async def test_audit_chain_valid_after_multiple_events(db_session: AsyncSession) -> None:
    e1 = uuid4()
    e2 = uuid4()
    await record_event(db_session, ORG_ALPHA_ID, USER_ALPHA_ID, "case.created", "case", e1, {"status": "draft"})
    await record_event(
        db_session, ORG_ALPHA_ID, USER_ALPHA_ID, "document.uploaded", "document", e2, {"state": "UPLOADED"}
    )
    await record_event(db_session, ORG_ALPHA_ID, USER_ALPHA_ID, "fact.confirmed", "fact", uuid4(), {"field": "amount"})
    await db_session.commit()

    ok, err = await verify_audit_chain(db_session, ORG_ALPHA_ID)
    assert ok is True
    assert err is None


async def test_audit_chain_detects_tampering(db_session: AsyncSession) -> None:
    entry = await record_event(
        db_session, ORG_ALPHA_ID, USER_ALPHA_ID, "case.created", "case", uuid4(), {"status": "draft"}
    )
    await record_event(
        db_session, ORG_ALPHA_ID, USER_ALPHA_ID, "case.updated", "case", uuid4(), {"status": "ready"}
    )
    await db_session.commit()

    # Simulate tampering with stored meta
    entry.meta = {"status": "tampered"}
    await db_session.commit()

    ok, err = await verify_audit_chain(db_session, ORG_ALPHA_ID)
    assert ok is False
    assert err is not None
    assert "Break at seq 1" in err


async def test_audit_rejects_forbidden_content_keys(db_session: AsyncSession) -> None:
    with pytest.raises(ValueError, match="must not contain sensitive"):
        await record_event(
            db_session,
            ORG_ALPHA_ID,
            USER_ALPHA_ID,
            "document.uploaded",
            "document",
            uuid4(),
            {"raw_text": "secret invoice text"},
        )
