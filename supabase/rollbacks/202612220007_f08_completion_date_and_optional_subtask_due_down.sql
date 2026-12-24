-- Rollback: 202612220007_f08_completion_date_and_optional_subtask_due_down.sql
-- Reverts 0007 back to the 0006 shape. Intended only for verified isolated/disposable databases
-- or a clean pre-traffic abort. ABORTS before any change if data produced by F08 would be lost
-- or would violate the restored 0006 constraints.

BEGIN;

LOCK TABLE public.tasks, public.task_subtasks IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.task_subtasks WHERE due_date IS NULL) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0007: subtasks without due_date exist.'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.task_subtasks
     WHERE completed_on IS NOT NULL
       AND completed_on <> (completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
  ) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0007: subtasks with a manual actual completion date exist.'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.tasks
     WHERE status = 'done'
       AND completed_at_ts IS NOT NULL
       AND (completed_at_ts AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <> completed_at
  ) THEN
    RAISE EXCEPTION 'ABORT ROLLBACK 0007: tasks with a manual actual completion date exist.'
      USING ERRCODE = '23514';
  END IF;
END
$$;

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
          OR (completed_at_ts AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = completed_at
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

ALTER TABLE public.task_subtasks
  ALTER COLUMN due_date SET NOT NULL;

ALTER TABLE public.task_subtasks
  DROP CONSTRAINT task_subtasks_completed_on_check,
  DROP COLUMN completed_on;

COMMIT;
