-- Rollback: 202612190005_f06_4_event_status_and_folder_down.sql
-- Reverts 202612190005_f06_4_event_status_and_folder.sql cleanly.

BEGIN;

DROP TRIGGER IF EXISTS trg_events_completed_time_immutable ON public.events;
DROP FUNCTION IF EXISTS public.enforce_event_completed_time_immutable();
DROP INDEX IF EXISTS public.idx_events_folder_id;

ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_status_check,
  DROP COLUMN IF EXISTS folder_id,
  DROP COLUMN IF EXISTS status;

COMMIT;
