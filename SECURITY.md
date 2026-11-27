# Security Policy & Threat Model

## Threat Table

| Threat | Control | Verification / Test |
|---|---|---|
| Cross-tenant data access (IDOR / SQL) | PostgreSQL Row-Level Security (`app.org_id`) + `org_id` filter on all queries | `test_tenant_isolation.py` (API + SQL) |
| Forged or expired JWT | Cognito RS256 JWKS signature, issuer, audience, and expiry verification | `security/auth.py` unit tests |
| Malicious file upload (polyglot, encrypted PDF, bomb) | Presigned POST limits → quarantine → magic-byte check, PDF structure/page/size validation, malware scan | `pipeline` upload validation tests |
| Prompt injection via document text | `<document>` delimiters, temperature 0, no tools, strict Pydantic schema | Injection corpus tests |
| SSRF via user-supplied URLs | No outbound user-URL fetching; S3 access via internal IAM only | Static analysis + SSRF tests |
| Audit log tampering | Append-only `audit_log` (UPDATE/DELETE revoked) + SHA-256 hash chain | `test_audit.py` (`verify_audit_chain`) |
| PII / document leakage in logs | Log only UUIDs, states, and error codes; forbidden keys blocked in `audit.py` | `test_audit.py` + log inspection |
| XSS / token theft in browser | CSP without `unsafe-inline` scripts, no `dangerouslySetInnerHTML`, tokens in memory only | Amplify headers + ESLint/CodeQL |
| Supply-chain vulnerabilities | `pip-audit`, `npm audit`, Dependabot, CodeQL | `.github/workflows/ci.yml` & `security.yml` |
| Unbounded AI/OCR cost | Per-case caps (40 docs, 30 pages, 15 MB), SQS DLQ, AWS Budgets alarm | SAM template + pipeline circuit breaker |

## Incident Response Checklist (One-Page)
1. **Contain:** Revoke affected Cognito sessions, disable compromised IAM credentials, and isolate affected S3 prefixes.
2. **Preserve:** Snapshot RDS (PITR) and export CloudTrail + `audit_log` (`verify_audit_chain()`).
3. **Assess:** Identify affected `org_id`s using CloudTrail and `audit_log` (no document contents are logged).
4. **Remediate:** Patch vulnerability, rotate KMS/DB secrets if exposed, verify CI security gates pass.
5. **Notify:** Follow DPDP Act breach notification obligations for affected workspace owners.
