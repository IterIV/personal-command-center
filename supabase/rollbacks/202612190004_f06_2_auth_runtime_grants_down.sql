-- Rollback: 202612190004_f06_2_auth_runtime_grants_down.sql
-- Scope: Reverts migration 202612190004_f06_2_auth_runtime_grants.sql ONLY.
-- Run ORDER: Execute this script BEFORE 202612190003_f06_2_auth_security_schema_down.sql.
-- Safety:
--   - Does NOT drop pcc_app_runtime or alter any grants/policies on F06.1 tables
--     (folders, tasks, events).
--   - Before executing in any environment with active traffic, disable dependent
--     deployments/API routes first so protected endpoints never fail open.

BEGIN;

DROP POLICY IF EXISTS pcc_runtime_app_sessions_select ON public.app_sessions;
DROP POLICY IF EXISTS pcc_runtime_app_sessions_insert ON public.app_sessions;
DROP POLICY IF EXISTS pcc_runtime_app_sessions_update ON public.app_sessions;

DROP POLICY IF EXISTS pcc_runtime_auth_rate_limits_select ON public.auth_rate_limits;
DROP POLICY IF EXISTS pcc_runtime_auth_rate_limits_insert ON public.auth_rate_limits;
DROP POLICY IF EXISTS pcc_runtime_auth_rate_limits_update ON public.auth_rate_limits;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime') THEN
    REVOKE ALL ON TABLE public.app_sessions FROM pcc_app_runtime;
    REVOKE ALL ON TABLE public.auth_rate_limits FROM pcc_app_runtime;
  END IF;
END;
$$;

COMMIT;
