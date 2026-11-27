# Legal Rules & Assumptions Register

All assumptions below are named constants or database configuration rows and must be reviewed by a qualified professional before production use.

| Assumption | Value / Convention | Source / Statutory Note | Flagged for Review |
|---|---|---|---|
| Acceptance date | Delivery date; if written objection within 15 days, date objection removed | MSMED Act 2006, Section 2(b) | Unresolved or late (>15d) objections raise `NeedsReview` |
| Due date | Written agreement: `acceptance + min(agreed_days, 45)`. No agreement: `acceptance + 15` | MSMED Act 2006, Section 15 | 45-day statutory cap |
| Interest start date | Day after due date | MSMED Act 2006, Section 16 | Day-counting of acceptance |
| Interest rate | `3 × RBI Bank Rate` in force on each day | MSMED Act 2006, Section 16 | Versioned `rate_entries` table; `TEST RATES` banner until verified RBI rates loaded |
| Day-count basis | Actual / 365 | Working assumption | Confirm 365 vs 365/366 leap-year convention |
| Compounding | Monthly rests at calendar month-end | MSMED Act 2006, Section 16 | Confirm calendar month-end vs anniversary month rests |
| Partial payments | Interest first, then principal | Configurable default | Flagged for professional confirmation |
| MSMED (Amendment) Act 2026 | Sections 2–7, 11, 13–17 in force 15 Oct 2026; Section 12 from 15 Dec 2026 | Notification S.O. 5575(E), 12 Oct 2026 | Open question for counsel: impact on calculation conventions |
| 90-day mediation clock | Sections 8, 9, 10 **not commenced** | `legal_provisions` registry | Disabled (`PROVISION_NOT_COMMENCED`) |
