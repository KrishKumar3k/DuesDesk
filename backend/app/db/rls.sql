-- Row-Level Security (RLS) policies for all tenant-scoped tables.
-- Requires `SELECT set_config('app.org_id', '<uuid>', true)` per transaction.

DO $$
DECLARE
    tbl text;
    tenant_tables text[] := ARRAY[
        'users',
        'cases',
        'parties',
        'udyam_profiles',
        'documents',
        'document_pages',
        'invoices',
        'facts',
        'acceptance_events',
        'payment_events',
        'interest_calcs',
        'review_items',
        'conflicts',
        'evidence_links',
        'packs',
        'audit_log'
    ];
BEGIN
    FOREACH tbl IN ARRAY tenant_tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I;', tbl || '_org_isolation', tbl);
        EXECUTE format(
            'CREATE POLICY %I ON %I USING (org_id = NULLIF(current_setting(''app.org_id'', true), '''')::uuid) WITH CHECK (org_id = NULLIF(current_setting(''app.org_id'', true), '''')::uuid);',
            tbl || '_org_isolation',
            tbl
        );
    END LOOP;
END $$;

-- Append-only enforcement for audit_log (revoke UPDATE/DELETE from public/app roles).
REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC;
