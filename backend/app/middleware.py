from uuid import UUID

from fastapi import HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import set_org_context


def get_org_id(request: Request) -> UUID:
    """Extract verified org_id from request state."""
    user = getattr(request.state, "user", None)
    if user is None or not getattr(user, "org_id", None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "ORG_CONTEXT_MISSING", "message": "Organisation context is missing."},
        )
    return UUID(str(user.org_id))


async def apply_rls_context(session: AsyncSession, org_id: UUID) -> None:
    """Apply tenant RLS context to the active database session."""
    await set_org_context(session, org_id)
