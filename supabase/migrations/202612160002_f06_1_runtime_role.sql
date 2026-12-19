-- Migration: 202612160002_f06_1_runtime_role.sql
-- Scope: F06.1 — Least-privilege runtime role separated from migration/owner role
--
-- IMPORTANT:
--   1. This migration intentionally creates `pcc_app_runtime` with NOLOGIN and NO password.
--   2. After applying this migration, the Project Owner must set a strong password
--      directly inside Supabase SQL Editor (NEVER store passwords in Git or chat):
--
--        ALTER ROLE pcc_app_runtime WITH LOGIN PASSWORD '<STRONG_GENERATED_PASSWORD>';
--
--   3. Then configure `DATABASE_URL` in Google AI Studio Secrets using `pcc_app_runtime`
--      (via Supabase Transaction Pooler username `pcc_app_runtime.<project-ref>`).
--   4. `pcc_app_runtime` does NOT have SUPERUSER, BYPASSRLS, CREATEDB, CREATEROLE,
--      DDL, TRUNCATE, or DELETE privileges. Access is scoped strictly via RLS policies
--      bound exclusively to `pcc_app_runtime`.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime') THEN
    CREATE ROLE pcc_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO pcc_app_runtime;

GRANT SELECT, INSERT, UPDATE ON TABLE public.folders TO pcc_app_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.tasks TO pcc_app_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.events TO pcc_app_runtime;

GRANT EXECUTE ON FUNCTION public.enforce_immutable_identity_and_touch_updated_at() TO pcc_app_runtime;
GRANT EXECUTE ON FUNCTION public.enforce_folder_hierarchy_rules() TO pcc_app_runtime;

-- Role-scoped RLS policies (strictly TO pcc_app_runtime; zero policies for anon/authenticated)
DROP POLICY IF EXISTS pcc_runtime_folders_select ON public.folders;
DROP POLICY IF EXISTS pcc_runtime_folders_insert ON public.folders;
DROP POLICY IF EXISTS pcc_runtime_folders_update ON public.folders;
CREATE POLICY pcc_runtime_folders_select ON public.folders FOR SELECT TO pcc_app_runtime USING (true);
CREATE POLICY pcc_runtime_folders_insert ON public.folders FOR INSERT TO pcc_app_runtime WITH CHECK (true);
CREATE POLICY pcc_runtime_folders_update ON public.folders FOR UPDATE TO pcc_app_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS pcc_runtime_tasks_select ON public.tasks;
DROP POLICY IF EXISTS pcc_runtime_tasks_insert ON public.tasks;
DROP POLICY IF EXISTS pcc_runtime_tasks_update ON public.tasks;
CREATE POLICY pcc_runtime_tasks_select ON public.tasks FOR SELECT TO pcc_app_runtime USING (true);
CREATE POLICY pcc_runtime_tasks_insert ON public.tasks FOR INSERT TO pcc_app_runtime WITH CHECK (true);
CREATE POLICY pcc_runtime_tasks_update ON public.tasks FOR UPDATE TO pcc_app_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS pcc_runtime_events_select ON public.events;
DROP POLICY IF EXISTS pcc_runtime_events_insert ON public.events;
DROP POLICY IF EXISTS pcc_runtime_events_update ON public.events;
CREATE POLICY pcc_runtime_events_select ON public.events FOR SELECT TO pcc_app_runtime USING (true);
CREATE POLICY pcc_runtime_events_insert ON public.events FOR INSERT TO pcc_app_runtime WITH CHECK (true);
CREATE POLICY pcc_runtime_events_update ON public.events FOR UPDATE TO pcc_app_runtime USING (true) WITH CHECK (true);

COMMIT;
