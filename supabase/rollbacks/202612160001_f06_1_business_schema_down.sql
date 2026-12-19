-- Rollback: 202612160001_f06_1_business_schema_down.sql
-- SAFETY GUARD:
--   - Intended ONLY for empty/staging rollback of F06.1 initial migration.
--   - Automatically ABORTS if any of folders, tasks, or events contains rows,
--     so production or real personal data cannot be accidentally destroyed.
--   - Never run automatically without explicit Project Owner authorization.

BEGIN;

DO $$
DECLARE
  v_folders_count bigint := 0;
  v_tasks_count bigint := 0;
  v_events_count bigint := 0;
BEGIN
  IF to_regclass('public.folders') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.folders' INTO v_folders_count;
  END IF;
  IF to_regclass('public.tasks') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.tasks' INTO v_tasks_count;
  END IF;
  IF to_regclass('public.events') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.events' INTO v_events_count;
  END IF;

  IF v_folders_count > 0 OR v_tasks_count > 0 OR v_events_count > 0 THEN
    RAISE EXCEPTION
      'Rollback aborted: tables contain data (folders=%, tasks=%, events=%). Backup and clear intentionally before dropping.',
      v_folders_count, v_tasks_count, v_events_count;
  END IF;
END;
$$;

DROP TABLE IF EXISTS public.events;
DROP TABLE IF EXISTS public.tasks;
DROP TABLE IF EXISTS public.folders;

DROP FUNCTION IF EXISTS public.enforce_folder_hierarchy_rules();
DROP FUNCTION IF EXISTS public.enforce_immutable_identity_and_touch_updated_at();

COMMIT;
