-- Rollback: 202612160002_f06_1_runtime_role_down.sql
-- Order: Execute BEFORE 202612160001_f06_1_business_schema_down.sql (0002 -> 0001).
-- Scope: Removes RLS policies, revokes privileges, and drops pcc_app_runtime role.
-- Safety: Does NOT drop or delete any business data. Never run automatically
--         without explicit Project Owner authorization.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.folders') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_folders_select ON public.folders';
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_folders_insert ON public.folders';
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_folders_update ON public.folders';
  END IF;

  IF to_regclass('public.tasks') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_tasks_select ON public.tasks';
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_tasks_insert ON public.tasks';
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_tasks_update ON public.tasks';
  END IF;

  IF to_regclass('public.events') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_events_select ON public.events';
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_events_insert ON public.events';
    EXECUTE 'DROP POLICY IF EXISTS pcc_runtime_events_update ON public.events';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime') THEN
    IF to_regclass('public.folders') IS NOT NULL THEN
      EXECUTE 'REVOKE ALL ON TABLE public.folders FROM pcc_app_runtime';
    END IF;
    IF to_regclass('public.tasks') IS NOT NULL THEN
      EXECUTE 'REVOKE ALL ON TABLE public.tasks FROM pcc_app_runtime';
    END IF;
    IF to_regclass('public.events') IS NOT NULL THEN
      EXECUTE 'REVOKE ALL ON TABLE public.events FROM pcc_app_runtime';
    END IF;

    IF to_regprocedure('public.enforce_immutable_identity_and_touch_updated_at()') IS NOT NULL THEN
      EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_immutable_identity_and_touch_updated_at() FROM pcc_app_runtime';
    END IF;
    IF to_regprocedure('public.enforce_folder_hierarchy_rules()') IS NOT NULL THEN
      EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_folder_hierarchy_rules() FROM pcc_app_runtime';
    END IF;

    EXECUTE 'REVOKE USAGE ON SCHEMA public FROM pcc_app_runtime';
    EXECUTE 'DROP ROLE pcc_app_runtime';
  END IF;
END;
$$;

COMMIT;
