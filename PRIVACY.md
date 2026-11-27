# Privacy & Data Handling (DPDP Act Alignment)

- **Purpose Limitation:** Uploaded documents and extracted facts are processed solely to prepare an informational MSME delayed-payment evidence pack for the workspace owner. DuesDesk never contacts buyers or files claims automatically.
- **Data Residency:** Hosted in `ap-south-1` (Mumbai). Bedrock Claude inference uses the India Geographic Cross-Region Inference profile (`ap-south-1` / `ap-south-2`) with zero data retention so document data does not leave India.
- **Encryption:** All S3 buckets (`quarantine`, `documents`, `packs`) and RDS storage are encrypted at rest with a customer-managed AWS KMS key (automatic rotation enabled) and TLS in transit.
- **Retention & Deletion:** Workspaces configure a retention window (7, 30, or 90 days). Users can purge an entire case (`DELETE /v1/cases/{id}`) or all personal/organisation data (`DELETE /v1/me/data`), removing S3 objects, facts, calculations, and packs.
- **No Contents in Logs:** Application logs, metrics, error responses, and the `audit_log` store only IDs, states, and error codes—never document contents or PII.
