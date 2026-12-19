-- Rollback: 202612190003_f06_2_auth_security_schema_down.sql
-- Scope: Reverts migration 202612190003_f06_2_auth_security_schema.sql ONLY.
-- Run ORDER: Execute 202612190004_f06_2_auth_runtime_grants_down.sql FIRST,
-- then execute this script.
-- Safety:
--   - Does NOT use CASCADE to avoid affecting anything outside F06.2 scope.
--   - Preserves F06.1 business tables (folders, tasks, events), triggers, and runtime role.
--   - Before executing, disable dependent deployments/API routes so no endpoint operates
--     without auth tables.

BEGIN;

DROP TRIGGER IF EXISTS trg_auth_rate_limits_invariants ON public.auth_rate_limits;
DROP TRIGGER IF EXISTS trg_app_sessions_invariants ON public.app_sessions;

DROP INDEX IF EXISTS public.idx_auth_rate_limits_locked_until;
DROP INDEX IF EXISTS public.idx_app_sessions_active_expires;

DROP TABLE IF EXISTS public.auth_rate_limits;
DROP TABLE IF EXISTS public.app_sessions;

DROP FUNCTION IF EXISTS public.enforce_auth_rate_limits_invariants();
DROP FUNCTION IF EXISTS public.enforce_app_sessions_invariants();

COMMIT;
