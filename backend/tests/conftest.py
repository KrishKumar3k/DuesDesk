import os
from collections.abc import AsyncGenerator
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_org_db
from app.db.models import Base, Organization
from app.db.session import get_db, set_org_context
from app.main import app
from app.security.auth import CurrentUser, get_current_user

ORG_ALPHA_ID = UUID("11111111-1111-1111-1111-111111111111")
ORG_BETA_ID = UUID("22222222-2222-2222-2222-222222222222")
USER_ALPHA_ID = UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
USER_BETA_ID = UUID("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")

TEST_DB_URL = os.environ.get("TEST_DATABASE_URL", "sqlite+aiosqlite:///:memory:")


@pytest.fixture
async def async_test_engine():
    engine = create_async_engine(TEST_DB_URL, future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield engine
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await engine.dispose()


@pytest.fixture
async def session_factory(async_test_engine):
    factory = async_sessionmaker(async_test_engine, class_=AsyncSession, expire_on_commit=False)
    async with factory() as session:
        session.add_all(
            [
                Organization(id=ORG_ALPHA_ID, name="Test Org Alpha", retention_days=30),
                Organization(id=ORG_BETA_ID, name="Test Org Beta", retention_days=30),
            ]
        )
        await session.commit()
    return factory


@pytest.fixture
async def db_session(session_factory) -> AsyncGenerator[AsyncSession, None]:
    async with session_factory() as session:
        yield session


@pytest.fixture
async def test_app(session_factory):
    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    async def override_get_org_db(
        user: CurrentUser = Depends(get_current_user),
        session: AsyncSession = Depends(override_get_db),
    ) -> AsyncGenerator[AsyncSession, None]:
        await set_org_context(session, user.org_id)
        yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_org_db] = override_get_org_db
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def client_alpha(test_app) -> AsyncGenerator[httpx.AsyncClient, None]:
    transport = httpx.ASGITransport(app=test_app)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://testserver",
        headers={"Authorization": f"Bearer mock:{ORG_ALPHA_ID}:{USER_ALPHA_ID}:owner"},
    ) as client:
        yield client


@pytest.fixture
async def client_beta(test_app) -> AsyncGenerator[httpx.AsyncClient, None]:
    transport = httpx.ASGITransport(app=test_app)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://testserver",
        headers={"Authorization": f"Bearer mock:{ORG_BETA_ID}:{USER_BETA_ID}:owner"},
    ) as client:
        yield client


@pytest.fixture
def random_uuid() -> UUID:
    return uuid4()
