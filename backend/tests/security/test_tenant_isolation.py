"""Tenant isolation tests at API and SQL levels."""

import os
from uuid import UUID

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Case
from tests.conftest import ORG_ALPHA_ID, ORG_BETA_ID, USER_ALPHA_ID, USER_BETA_ID


async def test_api_tenant_isolation_create_and_list(
    client_alpha: httpx.AsyncClient,
    client_beta: httpx.AsyncClient,
) -> None:
    resp_a = await client_alpha.post("/v1/cases", json={"title": "Alpha Meridian Claim"})
    assert resp_a.status_code == 201
    case_a_id = resp_a.json()["id"]

    resp_b = await client_beta.post("/v1/cases", json={"title": "Beta Sunrise Claim"})
    assert resp_b.status_code == 201
    case_b_id = resp_b.json()["id"]

    list_a = await client_alpha.get("/v1/cases")
    assert list_a.status_code == 200
    ids_a = {item["id"] for item in list_a.json()}
    assert case_a_id in ids_a
    assert case_b_id not in ids_a

    list_b = await client_beta.get("/v1/cases")
    assert list_b.status_code == 200
    ids_b = {item["id"] for item in list_b.json()}
    assert case_b_id in ids_b
    assert case_a_id not in ids_b


async def test_api_cross_tenant_get_returns_404(
    client_alpha: httpx.AsyncClient,
    client_beta: httpx.AsyncClient,
) -> None:
    resp_b = await client_beta.post("/v1/cases", json={"title": "Beta Secret Case"})
    assert resp_b.status_code == 201
    case_b_id = resp_b.json()["id"]

    # Alpha attempting to read Beta's case must get 404 (never 403 leaking existence)
    get_resp = await client_alpha.get(f"/v1/cases/{case_b_id}")
    assert get_resp.status_code == 404


async def test_api_cross_tenant_delete_returns_404(
    client_alpha: httpx.AsyncClient,
    client_beta: httpx.AsyncClient,
) -> None:
    resp_b = await client_beta.post("/v1/cases", json={"title": "Beta Protected Case"})
    assert resp_b.status_code == 201
    case_b_id = resp_b.json()["id"]

    del_resp = await client_alpha.delete(f"/v1/cases/{case_b_id}")
    assert del_resp.status_code == 404

    # Confirm Beta's case is still intact
    check_b = await client_beta.get(f"/v1/cases/{case_b_id}")
    assert check_b.status_code == 200


async def test_sql_org_scoped_isolation(db_session: AsyncSession) -> None:
    case_alpha = Case(org_id=ORG_ALPHA_ID, title="SQL Alpha", status="draft", created_by=USER_ALPHA_ID)
    case_beta = Case(org_id=ORG_BETA_ID, title="SQL Beta", status="draft", created_by=USER_BETA_ID)
    db_session.add_all([case_alpha, case_beta])
    await db_session.commit()

    alpha_rows = (
        await db_session.execute(select(Case).where(Case.org_id == ORG_ALPHA_ID))
    ).scalars().all()
    beta_rows = (
        await db_session.execute(select(Case).where(Case.org_id == ORG_BETA_ID))
    ).scalars().all()

    assert {c.title for c in alpha_rows} == {"SQL Alpha"}
    assert {c.title for c in beta_rows} == {"SQL Beta"}


@pytest.mark.skipif(
    not os.environ.get("TEST_DATABASE_URL", "").startswith("postgresql"),
    reason="PostgreSQL RLS test requires TEST_DATABASE_URL pointing to PostgreSQL",
)
async def test_postgres_rls_enforced_at_sql_level(db_session: AsyncSession) -> None:
    await db_session.execute(text("SELECT set_config('app.org_id', :org, true)"), {"org": str(ORG_ALPHA_ID)})
    rows = (await db_session.execute(select(Case))).scalars().all()
    assert all(UUID(str(r.org_id)) == ORG_ALPHA_ID for r in rows)
