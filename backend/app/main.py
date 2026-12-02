from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from mangum import Mangum
from sqlalchemy import text

from app.api.cases import router as cases_router
from app.api.documents import router as documents_router
from app.api.evidence import router as evidence_router
from app.api.invoices import router as invoices_router
from app.api.packs import router as packs_router
from app.config import settings
from app.db.session import async_engine


@asynccontextmanager
async def lifespan(_: FastAPI) -> Any:
    """Verify database connectivity on startup when running against a live DB."""
    if settings.APP_ENV != "local":
        async with async_engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    yield


app = FastAPI(
    title="DuesDesk API",
    version="0.1.0",
    description="Informational evidence-preparation tool for MSME delayed payments. Not legal advice.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_: Request, exc: HTTPException) -> JSONResponse:
    """Return consistent {code, message, details?} errors without echoing document contents."""
    detail = exc.detail
    if isinstance(detail, dict) and "code" in detail and "message" in detail:
        payload = detail
    else:
        payload = {"code": f"HTTP_{exc.status_code}", "message": str(detail)}
    return JSONResponse(status_code=exc.status_code, content=payload)


@app.get("/health")
async def health() -> dict[str, str]:
    """Basic health probe."""
    return {"status": "ok", "region": settings.AWS_REGION}


app.include_router(cases_router, prefix="/v1")
app.include_router(documents_router, prefix="/v1")
app.include_router(evidence_router, prefix="/v1")
app.include_router(invoices_router, prefix="/v1")
app.include_router(packs_router, prefix="/v1")

handler = Mangum(app)
