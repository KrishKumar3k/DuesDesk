# DuesDesk

**Informational Evidence Pack Builder for MSME Delayed Payments (India)**

> This tool is an informational evidence-preparation application. It does not constitute legal advice, determine statutory eligibility, or guarantee recovery of any amount.

## Architecture

```
Browser (React 19 + Vite + Tailwind v4)
   │  Bearer JWT (Cognito)
   ▼
API Gateway (HTTP API + WAF) ──▶ FastAPI Lambda (Mangum) ──▶ RDS PostgreSQL (RLS)
   │                                    │
   │ Presigned POST                     ▼
   ▼                               SQS + DLQ ──▶ Scan / Classify / Extract Workers
S3 Quarantine ──▶ GuardDuty ──▶ S3 Documents        (Textract + Bedrock Claude)
                                        │
                                        ▼
                            Server-side Pack Builder (ReportLab + pypdf) ──▶ S3 Packs
```

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS v4, TypeScript |
| Backend | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic |
| Database | PostgreSQL 16 with Row-Level Security (`app.org_id`) |
| Rules Engine | Deterministic Python (`decimal.Decimal` only) |
| Cloud / IaC | AWS SAM (`ap-south-1`), Cognito (MFA), S3 (SSE-KMS), SQS + DLQ |

## Local Quick Start

```bash
# 1. Start PostgreSQL + LocalStack
docker compose up -d

# 2. Backend setup & tests
cd backend
uv venv && source .venv/bin/activate  # or .venv\Scripts\activate on Windows
uv pip install -e ".[dev]"
pytest -v

# 3. Frontend
cd ../frontend
pnpm install
pnpm run dev
```

## Build Phases
- **Phase 0 (Complete):** Monorepo restructure, database schema + RLS + seed, deterministic rules engine, Cognito auth + hash-chained audit log, tenant isolation tests, SAM + CI skeleton, docs.
- **Phase 1:** Presigned upload, quarantine scan worker, document state machine, Textract/Bedrock extraction (mock + real), Intake UI polling.
- **Phase 2:** FactReview document viewer + bbox highlights, forced manual re-entry, conflict detector/resolver, timeline API.
- **Phase 3:** Full rules integration, gap detector, manual payment reconciliation, server-side PDF pack with exhibits + SHA-256 manifest.
- **Phase 4:** Security hardening suite, retention jobs, synthetic eval harness, demo.
