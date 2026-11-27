"""Amazon Cognito JWT verification and role-based access control."""

from __future__ import annotations

from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from typing import Any
from uuid import UUID

import httpx
from fastapi import Depends, HTTPException, Request, status
from jose import JWTError, jwt

from app.config import settings


@dataclass(frozen=True)
class CurrentUser:
    user_id: UUID
    org_id: UUID
    email: str
    role: str


class CognitoJWTVerifier:
    """Verifies Cognito RS256 JWTs against the User Pool JWKS endpoint."""

    def __init__(self, region: str, user_pool_id: str, app_client_id: str) -> None:
        self.region = region
        self.user_pool_id = user_pool_id
        self.app_client_id = app_client_id
        self._jwks_cache: dict[str, Any] | None = None

    @property
    def issuer(self) -> str:
        return f"https://cognito-idp.{self.region}.amazonaws.com/{self.user_pool_id}"

    @property
    def jwks_url(self) -> str:
        return f"{self.issuer}/.well-known/jwks.json"

    async def _get_jwks(self) -> dict[str, Any]:
        if self._jwks_cache is None:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(self.jwks_url)
                resp.raise_for_status()
                self._jwks_cache = resp.json()
        return self._jwks_cache

    async def verify(self, token: str) -> dict[str, Any]:
        jwks = await self._get_jwks()
        headers = jwt.get_unverified_header(token)
        kid = headers.get("kid")
        keys = jwks.get("keys", [])
        key = next((k for k in keys if k.get("kid") == kid), None)
        if key is None:
            raise JWTError("Signing key not found in JWKS")

        claims: dict[str, Any] = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            audience=self.app_client_id,
            issuer=self.issuer,
        )
        return claims


_verifier: CognitoJWTVerifier | None = None


def get_verifier() -> CognitoJWTVerifier:
    global _verifier
    if _verifier is None:
        _verifier = CognitoJWTVerifier(
            region=settings.AWS_REGION,
            user_pool_id=settings.COGNITO_USER_POOL_ID,
            app_client_id=settings.COGNITO_APP_CLIENT_ID,
        )
    return _verifier


def _parse_mock_token(token: str) -> CurrentUser:
    """Parse local dev/test mock token: ``mock:<org_id>:<user_id>:<role>``."""
    parts = token.split(":")
    if len(parts) != 4 or parts[0] != "mock":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Invalid authentication token."},
        )
    try:
        org_id = UUID(parts[1])
        user_id = UUID(parts[2])
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Malformed token identifiers."},
        ) from exc
    role = parts[3]
    if role not in {"owner", "member", "viewer"}:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_ROLE", "message": "Invalid user role."},
        )
    return CurrentUser(user_id=user_id, org_id=org_id, email="mock@duesdesk.local", role=role)


async def get_current_user(request: Request) -> CurrentUser:
    """FastAPI dependency that verifies Bearer JWT and populates request.state.user."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "Missing Bearer token."},
        )
    token = auth_header.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "Empty Bearer token."},
        )

    if settings.ALLOW_MOCK_AUTH and settings.LLM_PROVIDER == "mock" and token.startswith("mock:"):
        user = _parse_mock_token(token)
        request.state.user = user
        return user

    if not settings.COGNITO_USER_POOL_ID or not settings.COGNITO_APP_CLIENT_ID:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "AUTH_NOT_CONFIGURED", "message": "Cognito authentication is not configured."},
        )

    try:
        claims = await get_verifier().verify(token)
        org_raw = claims.get("custom:org_id")
        sub_raw = claims.get("sub")
        if not org_raw or not sub_raw:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "MISSING_CLAIMS", "message": "Required organisation claims are missing."},
            )
        user = CurrentUser(
            user_id=UUID(str(sub_raw)),
            org_id=UUID(str(org_raw)),
            email=str(claims.get("email", "")),
            role=str(claims.get("custom:role", "member")),
        )
    except (JWTError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Token verification failed."},
        ) from exc

    request.state.user = user
    return user


def require_role(*allowed_roles: str) -> Callable[[CurrentUser], Coroutine[Any, Any, CurrentUser]]:
    """Dependency factory enforcing RBAC roles."""

    async def _check(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FORBIDDEN", "message": "Insufficient permissions for this action."},
            )
        return user

    return _check
