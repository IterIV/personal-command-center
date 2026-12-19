-- Migration: 202612190004_f06_2_auth_runtime_grants.sql
-- Scope: F06.2 — Least-privilege runtime grants and RLS policies for auth tables
-- Reference: F06.2-A REV01 (§2.2, §2.3, D-F06.2-07)
-- Notes:
--   - Grants ONLY SELECT, INSERT, UPDATE on app_sessions and auth_rate_limits to pcc_app_runtime.
--   - Does NOT grant DELETE, TRUNCATE, DDL, or excessive EXECUTE privileges.
--   - PostgreSQL executes table triggers without requiring direct EXECUTE privilege on
--     the trigger function for the caller role; therefore EXECUTE is NOT granted to pcc_app_runtime.
--   - Zero policies for PUBLIC, anon, or authenticated.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime') THEN
    RAISE EXCEPTION 'Required role "pcc_app_runtime" does not exist. Apply F06.1 migration 0002 first.';
  END IF;
END;
$$;

GRANT SELECT, INSERT, UPDATE ON TABLE public.app_sessions TO pcc_app_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.auth_rate_limits TO pcc_app_runtime;

-- Role-scoped RLS policies (strictly TO pcc_app_runtime; zero policies for anon/authenticated/public)
DROP POLICY IF EXISTS pcc_runtime_app_sessions_select ON public.app_sessions;
DROP POLICY IF EXISTS pcc_runtime_app_sessions_insert ON public.app_sessions;
DROP POLICY IF EXISTS pcc_runtime_app_sessions_update ON public.app_sessions;
CREATE POLICY pcc_runtime_app_sessions_select
  ON public.app_sessions FOR SELECT TO pcc_app_runtime USING (true);
CREATE POLICY pcc_runtime_app_sessions_insert
  ON public.app_sessions FOR INSERT TO pcc_app_runtime WITH CHECK (true);
CREATE POLICY pcc_runtime_app_sessions_update
  ON public.app_sessions FOR UPDATE TO pcc_app_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS pcc_runtime_auth_rate_limits_select ON public.auth_rate_limits;
DROP POLICY IF EXISTS pcc_runtime_auth_rate_limits_insert ON public.auth_rate_limits;
DROP POLICY IF EXISTS pcc_runtime_auth_rate_limits_update ON public.auth_rate_limits;
CREATE POLICY pcc_runtime_auth_rate_limits_select
  ON public.auth_rate_limits FOR SELECT TO pcc_app_runtime USING (true);
CREATE POLICY pcc_runtime_auth_rate_limits_insert
  ON public.auth_rate_limits FOR INSERT TO pcc_app_runtime WITH CHECK (true);
CREATE POLICY pcc_runtime_auth_rate_limits_update
  ON public.auth_rate_limits FOR UPDATE TO pcc_app_runtime USING (true) WITH CHECK (true);

COMMIT;
