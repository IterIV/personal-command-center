-- Migration: 202612190005_f06_4_event_status_and_folder.sql
-- Scope: F06.4 — Event status ('scheduled' | 'completed'), completed time lock, and folder linking
-- Notes:
--   - Backward-compatible: existing events default to status = 'scheduled', folder_id = NULL.
--   - Preserves least-privilege security model: pcc_app_runtime already has SELECT/INSERT/UPDATE
--     on public.events; PUBLIC/anon/authenticated remain strictly revoked with zero policies.

BEGIN;

-- 1. Add status and folder_id columns to public.events
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'scheduled',
  ADD COLUMN IF NOT EXISTS folder_id uuid NULL REFERENCES public.folders(id) ON DELETE RESTRICT;

-- 2. Enforce allowed event status values ('scheduled' | 'completed')
ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_status_check;

ALTER TABLE public.events
  ADD CONSTRAINT events_status_check
    CHECK (status IN ('scheduled', 'completed'));

-- 3. Trigger function: completed events cannot modify schedule time fields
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

DROP TRIGGER IF EXISTS trg_events_completed_time_immutable ON public.events;

CREATE TRIGGER trg_events_completed_time_immutable
  BEFORE UPDATE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_completed_time_immutable();

-- 4. Index for folder-based event lookup and reporting
CREATE INDEX IF NOT EXISTS idx_events_folder_id
  ON public.events (folder_id);

-- 5. Privilege hardening (matching 0001/0002 least-privilege model)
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

COMMIT;
