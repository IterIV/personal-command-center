-- Migration: 202612220007_f08_completion_date_and_optional_subtask_due.sql
-- Scope: F08-01 (Addendum v1.3-F08, R17) — actual completion date vs server confirmation time,
--        subtasks without a due date.
-- LOCAL / ISOLATED ONLY until the Owner authorises a remote apply.
--
-- Changes:
--   1. public.task_subtasks.completed_on date NULL  (actual completion date, Asia/Ho_Chi_Minh).
--      completed_at (timestamptz) keeps its meaning: server confirmation timestamp.
--      Backfilled from the existing confirmation timestamp for done rows (no fabrication).
--   2. public.task_subtasks.due_date becomes nullable (subtasks may have no deadline).
--   3. public.tasks: replaces the "completed_at must equal the VN date of completed_at_ts"
--      rule with "completed_at (actual) must not be later than the confirmation date".
--
-- Preserved: NO_DELETE, append-only work_lifecycle_events (untouched), grants (table-level).

BEGIN;

LOCK TABLE public.tasks, public.task_subtasks IN ACCESS EXCLUSIVE MODE;

-- 1. task_subtasks.completed_on -------------------------------------------------------------

ALTER TABLE public.task_subtasks
  ADD COLUMN completed_on date NULL;

ALTER TABLE public.task_subtasks DISABLE TRIGGER trg_task_subtasks_immutable_and_updated_at;
ALTER TABLE public.task_subtasks DISABLE TRIGGER trg_task_subtasks_parent_guards;

UPDATE public.task_subtasks
   SET completed_on = (completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
 WHERE status = 'done'
   AND completed_at IS NOT NULL
   AND completed_on IS NULL;

ALTER TABLE public.task_subtasks ENABLE TRIGGER trg_task_subtasks_immutable_and_updated_at;
ALTER TABLE public.task_subtasks ENABLE TRIGGER trg_task_subtasks_parent_guards;

ALTER TABLE public.task_subtasks
  ADD CONSTRAINT task_subtasks_completed_on_check
    CHECK (
      completed_on IS NULL
      OR (
        status = 'done'
        AND completed_at IS NOT NULL
        AND completed_on <= (completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      )
    );

-- 2. Optional subtask due date --------------------------------------------------------------

ALTER TABLE public.task_subtasks
  ALTER COLUMN due_date DROP NOT NULL;

-- 3. tasks: actual completion date may differ from the confirmation date --------------------

ALTER TABLE public.tasks
  DROP CONSTRAINT tasks_status_timestamps_check;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_status_timestamps_check
    CHECK (
      (
        status = 'done'
        AND completed_at IS NOT NULL
        AND cancelled_at IS NULL
        AND (
          completed_at_ts IS NULL
          OR completed_at <= (completed_at_ts AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
        )
      )
      OR (
        status = 'cancelled'
        AND completed_at IS NULL
        AND completed_at_ts IS NULL
        AND cancelled_at IS NOT NULL
      )
      OR (
        status IN ('not_started', 'in_progress')
        AND completed_at IS NULL
        AND completed_at_ts IS NULL
        AND cancelled_at IS NULL
      )
    );

COMMIT;
