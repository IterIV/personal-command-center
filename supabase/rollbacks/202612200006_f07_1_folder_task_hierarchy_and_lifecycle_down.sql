-- Rollback: 202612200006_f07_1_folder_task_hierarchy_and_lifecycle_down.sql
-- Reverts 202612200006_f07_1_folder_task_hierarchy_and_lifecycle.sql back to F06.4 (0005) cleanly.
-- Reference: docs/specs/PCC_FOLDER_TASK_REPORTING_SPEC.md (FINAL v1.1 — §4.5, DB-02)
--
-- SAFETY CONTRACT:
--   - Intended ONLY for verified isolated/disposable test databases or clean pre-traffic abort.
--   - Runs inside an exclusive transaction (ACCESS EXCLUSIVE locks on all business + F07 tables)
--     to prevent concurrent writes during pre-flight verification and rollback.
--   - ABORTS before any DROP if ANY post-migration F07 data, lifecycle history beyond
--     marker/baseline, modified pre-0006 records, or baseline mismatch is detected.

BEGIN;

LOCK TABLE
  public.folders,
  public.tasks,
  public.events,
  public.task_subtasks,
  public.work_lifecycle_events
IN ACCESS EXCLUSIVE MODE;

-- ---------------------------------------------------------------------------
-- 1. Pre-flight Safety Guard (§4.5) — Must pass 100% before any DROP/ALTER
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  v_marker_count integer;
  v_marker_ts timestamptz;
  v_cnt integer;
BEGIN
  -- 1a. Verify unique history_started marker exists
  SELECT count(*), max(occurred_at)
    INTO v_marker_count, v_marker_ts
    FROM public.work_lifecycle_events
   WHERE event_type = 'history_started'
     AND entity_type = 'system';

  IF v_marker_count <> 1 OR v_marker_ts IS NULL THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: Cannot verify unique history_started marker (count=%).', v_marker_count
      USING ERRCODE = '23514';
  END IF;

  -- 1b. Abort if any subtask exists
  IF EXISTS (SELECT 1 FROM public.task_subtasks LIMIT 1) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: public.task_subtasks contains data.'
      USING ERRCODE = '23514';
  END IF;

  -- 1c. Abort if any lifecycle event exists beyond marker + baseline
  IF EXISTS (
    SELECT 1
      FROM public.work_lifecycle_events
     WHERE event_type NOT IN ('history_started', 'baseline')
     LIMIT 1
  ) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: public.work_lifecycle_events contains post-migration lifecycle history.'
      USING ERRCODE = '23514';
  END IF;

  -- 1d. Abort if any baseline row has an occurred_at different from the migration marker
  IF EXISTS (
    SELECT 1
      FROM public.work_lifecycle_events
     WHERE event_type = 'baseline'
       AND occurred_at IS DISTINCT FROM v_marker_ts
     LIMIT 1
  ) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: Baseline lifecycle rows do not match migration marker timestamp.'
      USING ERRCODE = '23514';
  END IF;

  -- 1e. Abort if any folder has F07-only state, post-marker creation/update, or baseline mismatch
  SELECT count(*)
    INTO v_cnt
    FROM public.folders AS f
   WHERE f.folder_type <> 'recurring'
      OR f.status <> 'active'
      OR f.business_year IS NOT NULL
      OR f.completed_at IS NOT NULL
      OR f.created_at > v_marker_ts
      OR f.updated_at > v_marker_ts
      OR NOT EXISTS (
        SELECT 1
          FROM public.work_lifecycle_events AS w
         WHERE w.event_type = 'baseline'
           AND w.entity_type = 'folder'
           AND w.entity_id = f.id
           AND w.title_snapshot = f.name
           AND w.parent_entity_id IS NOT DISTINCT FROM f.parent_id
           AND w.next_status = f.status
           AND w.folder_type_snapshot = f.folder_type
           AND w.business_year IS NOT DISTINCT FROM f.business_year
      );

  IF v_cnt > 0 THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: % folder(s) contain post-0006 state, edits, or missing baseline.', v_cnt
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.work_lifecycle_events AS w
     WHERE w.event_type = 'baseline'
       AND w.entity_type = 'folder'
       AND NOT EXISTS (SELECT 1 FROM public.folders AS f WHERE f.id = w.entity_id)
     LIMIT 1
  ) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: Orphaned folder baseline snapshot detected.'
      USING ERRCODE = '23514';
  END IF;

  -- 1f. Abort if any task has F07-only state, customized business_year, post-marker creation/update, or baseline mismatch
  SELECT count(*)
    INTO v_cnt
    FROM public.tasks AS t
   WHERE t.status = 'cancelled'
      OR t.completed_at_ts IS NOT NULL
      OR t.cancelled_at IS NOT NULL
      OR t.business_year <> COALESCE(
           EXTRACT(YEAR FROM t.due_date)::smallint,
           EXTRACT(YEAR FROM (t.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh'))::smallint
         )
      OR t.created_at > v_marker_ts
      OR t.updated_at > v_marker_ts
      OR NOT EXISTS (
        SELECT 1
          FROM public.work_lifecycle_events AS w
         WHERE w.event_type = 'baseline'
           AND w.entity_type = 'task'
           AND w.entity_id = t.id
           AND w.title_snapshot = t.title
           AND w.next_status = t.status
           AND w.effective_date IS NOT DISTINCT FROM t.completed_at
           AND w.folder_id_snapshot IS NOT DISTINCT FROM t.folder_id
           AND w.business_year = t.business_year
      );

  IF v_cnt > 0 THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: % task(s) contain post-0006 state, edits, customized business_year, or missing baseline.', v_cnt
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.work_lifecycle_events AS w
     WHERE w.event_type = 'baseline'
       AND w.entity_type = 'task'
       AND NOT EXISTS (SELECT 1 FROM public.tasks AS t WHERE t.id = w.entity_id)
     LIMIT 1
  ) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: Orphaned task baseline snapshot detected.'
      USING ERRCODE = '23514';
  END IF;

  -- 1g. Abort if any event has F07-only state, customized business_year, post-marker creation/update, or baseline mismatch
  SELECT count(*)
    INTO v_cnt
    FROM public.events AS e
   WHERE e.status = 'cancelled'
      OR e.cancelled_at IS NOT NULL
      OR e.business_year <> EXTRACT(YEAR FROM e.event_date)::smallint
      OR e.created_at > v_marker_ts
      OR e.updated_at > v_marker_ts
      OR NOT EXISTS (
        SELECT 1
          FROM public.work_lifecycle_events AS w
         WHERE w.event_type = 'baseline'
           AND w.entity_type = 'event'
           AND w.entity_id = e.id
           AND w.title_snapshot = e.title
           AND w.next_status = e.status
           AND w.effective_date IS NOT DISTINCT FROM e.event_date
           AND w.folder_id_snapshot IS NOT DISTINCT FROM e.folder_id
           AND w.business_year = e.business_year
      );

  IF v_cnt > 0 THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: % event(s) contain post-0006 state, edits, customized business_year, or missing baseline.', v_cnt
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.work_lifecycle_events AS w
     WHERE w.event_type = 'baseline'
       AND w.entity_type = 'event'
       AND NOT EXISTS (SELECT 1 FROM public.events AS e WHERE e.id = w.entity_id)
     LIMIT 1
  ) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0006: Orphaned event baseline snapshot detected.'
      USING ERRCODE = '23514';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Drop F07 Tables, Policies, Triggers & Functions
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS pcc_runtime_wle_select ON public.work_lifecycle_events;
DROP POLICY IF EXISTS pcc_runtime_wle_insert ON public.work_lifecycle_events;
DROP TRIGGER IF EXISTS trg_wle_append_only ON public.work_lifecycle_events;
DROP TABLE IF EXISTS public.work_lifecycle_events;
DROP FUNCTION IF EXISTS public.enforce_work_lifecycle_events_append_only();

DROP POLICY IF EXISTS pcc_runtime_task_subtasks_select ON public.task_subtasks;
DROP POLICY IF EXISTS pcc_runtime_task_subtasks_insert ON public.task_subtasks;
DROP POLICY IF EXISTS pcc_runtime_task_subtasks_update ON public.task_subtasks;
DROP TRIGGER IF EXISTS trg_task_subtasks_immutable_and_updated_at ON public.task_subtasks;
DROP TRIGGER IF EXISTS trg_task_subtasks_parent_guards ON public.task_subtasks;
DROP TABLE IF EXISTS public.task_subtasks;
DROP FUNCTION IF EXISTS public.enforce_task_subtask_parent_guards();

DROP TRIGGER IF EXISTS trg_tasks_lifecycle_guards ON public.tasks;
DROP FUNCTION IF EXISTS public.enforce_task_lifecycle_guards();

DROP TRIGGER IF EXISTS trg_events_lifecycle_guards ON public.events;
DROP FUNCTION IF EXISTS public.enforce_event_lifecycle_guards();

-- ---------------------------------------------------------------------------
-- 3. Restore Exact 0001 / 0005 Trigger Functions & Grants
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_folder_hierarchy_rules()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_parent_parent_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    RAISE EXCEPTION 'Column "parent_id" is immutable after folder creation.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION 'A folder cannot reference itself as parent.'
        USING ERRCODE = '23514';
    END IF;

    SELECT f.parent_id
      INTO v_parent_parent_id
      FROM public.folders AS f
     WHERE f.id = NEW.parent_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Parent folder "%" does not exist.', NEW.parent_id
        USING ERRCODE = '23503';
    END IF;

    IF v_parent_parent_id IS NOT NULL THEN
      RAISE EXCEPTION 'Folder hierarchy is limited to two levels (parent must be a root folder).'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_event_completed_time_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF OLD.status = 'completed' AND (
    NEW.event_date IS DISTINCT FROM OLD.event_date
    OR NEW.is_all_day IS DISTINCT FROM OLD.is_all_day
    OR NEW.start_time IS DISTINCT FROM OLD.start_time
    OR NEW.end_time IS DISTINCT FROM OLD.end_time
  ) THEN
    RAISE EXCEPTION 'Completed events cannot modify schedule time fields.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_events_completed_time_immutable
  BEFORE UPDATE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_completed_time_immutable();

REVOKE ALL ON FUNCTION public.enforce_event_completed_time_immutable() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_event_completed_time_immutable() FROM anon';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_event_completed_time_immutable() FROM authenticated';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.enforce_event_completed_time_immutable() TO pcc_app_runtime';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Revert F07 Indexes, Constraints & Columns on folders, tasks, events
-- ---------------------------------------------------------------------------

DROP INDEX IF EXISTS public.idx_events_business_year;

ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_status_cancelled_at_check,
  DROP CONSTRAINT IF EXISTS events_status_check,
  DROP CONSTRAINT IF EXISTS events_business_year_check,
  DROP COLUMN IF EXISTS cancelled_at,
  DROP COLUMN IF EXISTS business_year;

ALTER TABLE public.events
  ADD CONSTRAINT events_status_check
    CHECK (status IN ('scheduled', 'completed'));

DROP INDEX IF EXISTS public.idx_tasks_status_due_date;
DROP INDEX IF EXISTS public.idx_tasks_business_year;

ALTER TABLE public.tasks
  DROP CONSTRAINT IF EXISTS tasks_status_timestamps_check,
  DROP CONSTRAINT IF EXISTS tasks_status_check,
  DROP CONSTRAINT IF EXISTS tasks_business_year_check,
  DROP COLUMN IF EXISTS cancelled_at,
  DROP COLUMN IF EXISTS completed_at_ts,
  DROP COLUMN IF EXISTS business_year;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_status_check
    CHECK (status IN ('not_started', 'in_progress', 'done')),
  ADD CONSTRAINT tasks_status_completed_at_check
    CHECK (
      (status = 'done' AND completed_at IS NOT NULL)
      OR
      (status <> 'done' AND completed_at IS NULL)
    );

DROP INDEX IF EXISTS public.idx_folders_business_year;
DROP INDEX IF EXISTS public.idx_folders_type_status;

ALTER TABLE public.folders
  DROP CONSTRAINT IF EXISTS folders_status_completed_at_check,
  DROP CONSTRAINT IF EXISTS folders_status_check,
  DROP CONSTRAINT IF EXISTS folders_recurring_year_null_check,
  DROP CONSTRAINT IF EXISTS folders_business_year_check,
  DROP CONSTRAINT IF EXISTS folders_type_check,
  DROP COLUMN IF EXISTS completed_at,
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS business_year,
  DROP COLUMN IF EXISTS folder_type;

COMMIT;
