-- Migration: 202612160001_f06_1_business_schema.sql
-- Scope: F06.1 — Personal Command Center core business schema (folders, tasks, events)
-- Notes:
--   - Does NOT create app_sessions or auth_rate_limits (deferred to F06.2).
--   - Does NOT create public/anon/authenticated policies.
--   - Preserves all F01-F05 domain invariants at the PostgreSQL layer.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Business Tables
-- ---------------------------------------------------------------------------

CREATE TABLE public.folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  parent_id uuid NULL REFERENCES public.folders(id) ON DELETE RESTRICT,
  due_date date NULL,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  client_request_id uuid NULL UNIQUE,
  CONSTRAINT folders_name_not_blank_check
    CHECK (char_length(btrim(name)) > 0 AND char_length(name) <= 200),
  CONSTRAINT folders_notes_length_check
    CHECK (char_length(notes) <= 5000),
  CONSTRAINT folders_no_self_reference_check
    CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  folder_id uuid NULL REFERENCES public.folders(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'not_started',
  previous_status text NOT NULL DEFAULT 'not_started',
  priority text NOT NULL DEFAULT 'normal',
  due_date date NULL,
  completed_at date NULL,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  client_request_id uuid NULL UNIQUE,
  CONSTRAINT tasks_title_not_blank_check
    CHECK (char_length(btrim(title)) > 0 AND char_length(title) <= 300),
  CONSTRAINT tasks_notes_length_check
    CHECK (char_length(notes) <= 5000),
  CONSTRAINT tasks_status_check
    CHECK (status IN ('not_started', 'in_progress', 'done')),
  CONSTRAINT tasks_previous_status_check
    CHECK (previous_status IN ('not_started', 'in_progress')),
  CONSTRAINT tasks_priority_check
    CHECK (priority IN ('urgent', 'high', 'normal', 'low')),
  CONSTRAINT tasks_status_completed_at_check
    CHECK (
      (status = 'done' AND completed_at IS NOT NULL)
      OR
      (status <> 'done' AND completed_at IS NULL)
    )
);

CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  event_date date NOT NULL,
  is_all_day boolean NOT NULL DEFAULT false,
  start_time text NULL,
  end_time text NULL,
  location text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  client_request_id uuid NULL UNIQUE,
  CONSTRAINT events_title_not_blank_check
    CHECK (char_length(btrim(title)) > 0 AND char_length(title) <= 300),
  CONSTRAINT events_location_length_check
    CHECK (char_length(location) <= 300),
  CONSTRAINT events_notes_length_check
    CHECK (char_length(notes) <= 5000),
  CONSTRAINT events_time_contract_check
    CHECK (
      (is_all_day = true AND start_time IS NULL AND end_time IS NULL)
      OR
      (
        is_all_day = false
        AND start_time IS NOT NULL
        AND end_time IS NOT NULL
        AND start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        AND end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        AND end_time > start_time
      )
    )
);

-- ---------------------------------------------------------------------------
-- 2. Trigger Functions (Immutability, updated_at, and 2-Level Folder Hierarchy)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_immutable_identity_and_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Column "id" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Column "created_at" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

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

CREATE TRIGGER trg_folders_immutable_and_updated_at
  BEFORE UPDATE ON public.folders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_immutable_identity_and_touch_updated_at();

CREATE TRIGGER trg_folders_hierarchy_rules
  BEFORE INSERT OR UPDATE ON public.folders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_folder_hierarchy_rules();

CREATE TRIGGER trg_tasks_immutable_and_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_immutable_identity_and_touch_updated_at();

CREATE TRIGGER trg_events_immutable_and_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_immutable_identity_and_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Indexes (Foreign Keys & Actual Query Patterns)
-- ---------------------------------------------------------------------------

CREATE INDEX idx_folders_parent_id
  ON public.folders (parent_id);

CREATE INDEX idx_tasks_folder_id
  ON public.tasks (folder_id);

CREATE INDEX idx_tasks_due_date
  ON public.tasks (due_date);

CREATE INDEX idx_tasks_status_completed_at
  ON public.tasks (status, completed_at);

CREATE INDEX idx_events_event_date
  ON public.events (event_date);

-- ---------------------------------------------------------------------------
-- 4. Row Level Security & Privilege Hardening
--    - RLS enabled on all 3 tables.
--    - Zero policies for anon or authenticated.
--    - Revoke all table & function privileges from PUBLIC, anon, authenticated.
-- ---------------------------------------------------------------------------

ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.folders FROM PUBLIC;
REVOKE ALL ON TABLE public.tasks FROM PUBLIC;
REVOKE ALL ON TABLE public.events FROM PUBLIC;

REVOKE ALL ON FUNCTION public.enforce_immutable_identity_and_touch_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_folder_hierarchy_rules() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.folders, public.tasks, public.events FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_immutable_identity_and_touch_updated_at(), public.enforce_folder_hierarchy_rules() FROM anon';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.folders, public.tasks, public.events FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_immutable_identity_and_touch_updated_at(), public.enforce_folder_hierarchy_rules() FROM authenticated';
  END IF;
END;
$$;

COMMIT;
