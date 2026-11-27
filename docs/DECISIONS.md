# Architecture & Engineering Decisions

## 1. VPC with VPC Endpoints vs Aurora Data API (Phase 0)
- **Decision:** Use a private **VPC with VPC Endpoints** (S3, SQS, Secrets Manager, Textract, Bedrock) and RDS Proxy rather than Aurora Data API or a NAT Gateway.
- **Rationale:** PostgreSQL Row-Level Security (RLS) relies on `SET LOCAL app.org_id` per transaction. Aurora Data API executes stateless HTTP calls where `SET LOCAL` does not reliably persist across ORM statements, and it prevents using standard SQLAlchemy 2.x `asyncpg` / `psycopg2` drivers and Alembic cleanly. Using VPC Endpoints avoids NAT Gateway costs while keeping traffic off the public internet.

## 2. AWS Region & AI/OCR Availability (`ap-south-1`) (Phase 0)
- **Region:** `ap-south-1` (Mumbai).
- **Bedrock Claude:** Available via **India Geographic Cross-Region Inference** (routes strictly between `ap-south-1` Mumbai and `ap-south-2` Hyderabad under zero-data-retention), keeping document inference within India for DPDP compliance.
- **Amazon Textract:** `AnalyzeExpense` is available at `textract.ap-south-1.amazonaws.com` for local processing.

## 3. Audit of `frontend/src/calculations.ts` vs `BUILD_SPEC.md` §2 (Phase 0)
Seven discrepancies were identified between the Figma Make prototype's client-side `calculations.ts` and the authoritative domain rules in §2:
1. **Acceptance date shortcut:** Uses `delivery_date` directly as the start date without handling written buyer objections within 15 days or objection removal dates.
2. **Floating-point arithmetic:** Uses IEEE 754 `Number` for all currency and interest math instead of `decimal.Decimal`.
3. **Hard-coded bank rate:** Uses a fixed 6% bank rate (18% annual) instead of querying the versioned `rate_entries` table per day.
4. **Compounding boundary:** Accumulates daily interest by calendar month label rather than strict month-end capitalisation rests.
5. **Missing default 15-day term:** Requires a `"X days"` string instead of defaulting to `acceptance + 15 days` when no written agreement exists.
6. **Payment allocation order:** Reduces principal directly rather than applying partial payments to interest first, then principal.
7. **No `NeedsReview` exceptions:** Returns UI strings instead of structured `NeedsReview` codes.

**Resolution:** In Phase 3, client-side interest calculation and client-side PDF pack generation (`pdf.ts`) will be removed; the backend `duesdesk_rules.py` engine is the sole authoritative source.

## 4. LFS Pointer Assets Check (Phase 0)
- Verified `frontend/.figma` / `frontend/public/duesdesk-icon-transparent.png` (~170 KB) and `duesdesk-logo-transparent.png` (~247 KB) and `.figma/make/favicon.png` (~8.5 KB) are actual binary PNGs on disk, not broken LFS text pointers.

## 5. Monorepo Structure (Phase 0)
- Moved the Figma Make Vite prototype into `frontend/` via `git mv` to preserve history, while keeping `.figma/` at the repo root for Figma Make preview compatibility.
