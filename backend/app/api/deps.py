from collections.abc import AsyncGenerator

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db, set_org_context
from app.security.auth import CurrentUser, get_current_user


async def get_org_db(
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> AsyncGenerator[AsyncSession, None]:
    """Yield an async DB session with RLS org_id context set from the verified JWT."""
    await set_org_context(session, user.org_id)
    yield session


__all__ = ["CurrentUser", "get_current_user", "get_org_db"]
