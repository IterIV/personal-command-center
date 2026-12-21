-- Migration: 202612200006_f07_1_folder_task_hierarchy_and_lifecycle.sql
-- Scope: F07.1 — Folder lifecycle (recurring/thematic, business_year, completed),
--                2-level task hierarchy (public.task_subtasks),
--                cancelled lifecycle for tasks/events,
--                and append-only lifecycle history (public.work_lifecycle_events).
-- Reference: docs/specs/PCC_FOLDER_TASK_REPORTING_SPEC.md (FINAL v1.1 — §3.2, §3.3, §3.5, §4.1–4.5)
-- Notes:
--   - Brings total database tables from 05 (F06.1–F06.4) to exactly 07 tables.
--   - Preserves all pre-0006 data without fabricating completed_at_ts or fake completion events (R05/R07).
--   - Preserves least-privilege security model on pcc_app_runtime (NO_DELETE on all 07 tables;
--     SELECT + INSERT ONLY on public.work_lifecycle_events; zero privileges/policies for PUBLIC/anon/authenticated).

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Pre-migration Prerequisite & Existing Data Sanity Checks (§4.2)
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  v_bad_task_years integer;
  v_bad_event_years integer;
  v_blank_titles integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime') THEN
    RAISE EXCEPTION 'Required role "pcc_app_runtime" does not exist. Apply F06.1 migration 0002 first.';
  END IF;

  SELECT count(*)
    INTO v_bad_task_years
    FROM public.tasks
   WHERE COALESCE(
           EXTRACT(YEAR FROM due_date)::integer,
           EXTRACT(YEAR FROM (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh'))::integer
         ) NOT BETWEEN 2000 AND 2100;

  IF v_bad_task_years > 0 THEN
    RAISE EXCEPTION 'Migration 0006 aborted: % existing task(s) derive business_year outside 2000..2100.', v_bad_task_years
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*)
    INTO v_bad_event_years
    FROM public.events
   WHERE EXTRACT(YEAR FROM event_date)::integer NOT BETWEEN 2000 AND 2100;

  IF v_bad_event_years > 0 THEN
    RAISE EXCEPTION 'Migration 0006 aborted: % existing event(s) derive business_year outside 2000..2100.', v_bad_event_years
      USING ERRCODE = '23514';
  END IF;

  SELECT (
      (SELECT count(*) FROM public.folders WHERE char_length(btrim(name)) = 0) +
      (SELECT count(*) FROM public.tasks WHERE char_length(btrim(title)) = 0) +
      (SELECT count(*) FROM public.events WHERE char_length(btrim(title)) = 0)
    )
    INTO v_blank_titles;

  IF v_blank_titles > 0 THEN
    RAISE EXCEPTION 'Migration 0006 aborted: % existing record(s) have blank name/title.', v_blank_titles
      USING ERRCODE = '23514';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. Extend public.folders (HS-01, HS-02, HS-05, D-HTR-01, D-HTR-02, R01)
-- ---------------------------------------------------------------------------

ALTER TABLE public.folders
  ADD COLUMN folder_type text NOT NULL DEFAULT 'recurring',
  ADD COLUMN business_year smallint NULL,
  ADD COLUMN status text NOT NULL DEFAULT 'active',
  ADD COLUMN completed_at timestamptz NULL;

ALTER TABLE public.folders
  ADD CONSTRAINT folders_type_check
    CHECK (folder_type IN ('recurring', 'thematic')),
  ADD CONSTRAINT folders_business_year_check
    CHECK (business_year IS NULL OR (business_year >= 2000 AND business_year <= 2100)),
  ADD CONSTRAINT folders_recurring_year_null_check
    CHECK (folder_type <> 'recurring' OR business_year IS NULL),
  ADD CONSTRAINT folders_status_check
    CHECK (status IN ('active', 'completed')),
  ADD CONSTRAINT folders_status_completed_at_check
    CHECK (
      (status = 'completed' AND folder_type = 'thematic' AND completed_at IS NOT NULL)
      OR (status = 'active' AND completed_at IS NULL)
    );

CREATE INDEX idx_folders_type_status ON public.folders (folder_type, status);
CREATE INDEX idx_folders_business_year ON public.folders (business_year);

-- ---------------------------------------------------------------------------
-- 2. Extend public.tasks (R01, R05, R09, D-HTR-06)
--    - Preserves tasks_previous_status_check IN ('not_started', 'in_progress')
--    - Preserves original updated_at during backfill
--    - NEVER fabricates completed_at_ts for existing done rows (R05)
-- ---------------------------------------------------------------------------

ALTER TABLE public.tasks
  ADD COLUMN business_year smallint NOT NULL
    DEFAULT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Asia/Ho_Chi_Minh'))::smallint,
  ADD COLUMN completed_at_ts timestamptz NULL,
  ADD COLUMN cancelled_at timestamptz NULL;

ALTER TABLE public.tasks DISABLE TRIGGER trg_tasks_immutable_and_updated_at;

UPDATE public.tasks
   SET business_year = COALESCE(
         EXTRACT(YEAR FROM due_date)::smallint,
         EXTRACT(YEAR FROM (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh'))::smallint
       );

ALTER TABLE public.tasks ENABLE TRIGGER trg_tasks_immutable_and_updated_at;

ALTER TABLE public.tasks
  DROP CONSTRAINT tasks_status_check,
  DROP CONSTRAINT tasks_status_completed_at_check;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_business_year_check
    CHECK (business_year >= 2000 AND business_year <= 2100),
  ADD CONSTRAINT tasks_status_check
    CHECK (status IN ('not_started', 'in_progress', 'done', 'cancelled')),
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

CREATE INDEX idx_tasks_business_year ON public.tasks (business_year);
CREATE INDEX idx_tasks_status_due_date ON public.tasks (status, due_date);

-- ---------------------------------------------------------------------------
-- 3. Extend public.events (R01, R09: add business_year, cancelled, cancelled_at)
--    - Preserves original updated_at during backfill
-- ---------------------------------------------------------------------------

ALTER TABLE public.events
  ADD COLUMN business_year smallint NOT NULL
    DEFAULT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Asia/Ho_Chi_Minh'))::smallint,
  ADD COLUMN cancelled_at timestamptz NULL;

ALTER TABLE public.events DISABLE TRIGGER trg_events_immutable_and_updated_at;

UPDATE public.events
   SET business_year = EXTRACT(YEAR FROM event_date)::smallint;

ALTER TABLE public.events ENABLE TRIGGER trg_events_immutable_and_updated_at;

ALTER TABLE public.events
  DROP CONSTRAINT events_status_check;

ALTER TABLE public.events
  ADD CONSTRAINT events_business_year_check
    CHECK (business_year >= 2000 AND business_year <= 2100),
  ADD CONSTRAINT events_status_check
    CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  ADD CONSTRAINT events_status_cancelled_at_check
    CHECK (
      (status = 'cancelled' AND cancelled_at IS NOT NULL)
      OR (status IN ('scheduled', 'completed') AND cancelled_at IS NULL)
    );

CREATE INDEX idx_events_business_year ON public.events (business_year);

-- ---------------------------------------------------------------------------
-- 4. New Table: public.task_subtasks (D-HTR-03, D-HTR-06, R10)
-- ---------------------------------------------------------------------------

CREATE TABLE public.task_subtasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE RESTRICT,
  title text NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'open',
  completed_at timestamptz NULL,
  cancelled_at timestamptz NULL,
  position integer NOT NULL DEFAULT 0,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  client_request_id uuid NOT NULL UNIQUE,
  CONSTRAINT task_subtasks_title_not_blank_check
    CHECK (char_length(btrim(title)) > 0 AND char_length(title) <= 300),
  CONSTRAINT task_subtasks_notes_length_check
    CHECK (char_length(notes) <= 2000),
  CONSTRAINT task_subtasks_position_check
    CHECK (position >= 0),
  CONSTRAINT task_subtasks_status_check
    CHECK (status IN ('open', 'done', 'cancelled')),
  CONSTRAINT task_subtasks_status_timestamps_check
    CHECK (
      (status = 'open' AND completed_at IS NULL AND cancelled_at IS NULL)
      OR (status = 'done' AND completed_at IS NOT NULL AND cancelled_at IS NULL)
      OR (status = 'cancelled' AND completed_at IS NULL AND cancelled_at IS NOT NULL)
    )
);

CREATE INDEX idx_task_subtasks_task_id_position
  ON public.task_subtasks (task_id, position, created_at);
CREATE INDEX idx_task_subtasks_status_due_date
  ON public.task_subtasks (status, due_date);
CREATE INDEX idx_task_subtasks_completed_at
  ON public.task_subtasks (completed_at)
  WHERE status = 'done';

-- ---------------------------------------------------------------------------
-- 5. New Table: public.work_lifecycle_events (D-HTR-10 / 7B, R07 — Append-Only)
-- ---------------------------------------------------------------------------

CREATE TABLE public.work_lifecycle_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  parent_entity_id uuid NULL,
  event_type text NOT NULL,
  occurred_at timestamptz NOT NULL,
  entity_created_at timestamptz NULL,
  is_legacy boolean NOT NULL DEFAULT false,
  effective_date date NULL,
  completed_at_ts timestamptz NULL,
  event_completed_at timestamptz NULL,
  business_year smallint NULL,
  title_snapshot text NOT NULL,
  parent_title_snapshot text NULL,
  parent_status_snapshot text NULL,
  folder_id_snapshot uuid NULL,
  folder_name_snapshot text NULL,
  root_folder_id_snapshot uuid NULL,
  root_folder_name_snapshot text NULL,
  folder_type_snapshot text NULL,
  previous_status text NULL,
  next_status text NULL,
  CONSTRAINT wle_entity_type_check
    CHECK (entity_type IN ('system', 'folder', 'task', 'subtask', 'event')),
  CONSTRAINT wle_event_type_check
    CHECK (
      event_type IN (
        'history_started',
        'baseline',
        'created',
        'completed',
        'reopened',
        'cancelled',
        'restored',
        'reclassified',
        'snapshot_updated'
      )
    ),
  CONSTRAINT wle_marker_check
    CHECK ((entity_type = 'system') = (event_type = 'history_started')),
  CONSTRAINT wle_baseline_check
    CHECK (is_legacy = (event_type = 'baseline')),
  CONSTRAINT wle_title_check
    CHECK (char_length(btrim(title_snapshot)) > 0),
  CONSTRAINT wle_business_year_check
    CHECK (business_year IS NULL OR (business_year >= 2000 AND business_year <= 2100)),
  CONSTRAINT wle_folder_type_check
    CHECK (folder_type_snapshot IS NULL OR folder_type_snapshot IN ('recurring', 'thematic')),
  CONSTRAINT wle_item_snapshot_check
    CHECK (entity_type IN ('system', 'folder') OR business_year IS NOT NULL),
  CONSTRAINT wle_status_check
    CHECK (
      (entity_type = 'system' AND next_status IS NULL)
      OR (entity_type = 'folder' AND next_status IS NOT NULL AND next_status IN ('active', 'completed'))
      OR (entity_type = 'task' AND next_status IS NOT NULL AND next_status IN ('not_started', 'in_progress', 'done', 'cancelled'))
      OR (entity_type = 'subtask' AND next_status IS NOT NULL AND next_status IN ('open', 'done', 'cancelled'))
      OR (entity_type = 'event' AND next_status IS NOT NULL AND next_status IN ('scheduled', 'completed', 'cancelled'))
    )
);

CREATE UNIQUE INDEX idx_wle_history_marker
  ON public.work_lifecycle_events (event_type)
  WHERE event_type = 'history_started';
CREATE UNIQUE INDEX idx_wle_baseline_entity
  ON public.work_lifecycle_events (entity_type, entity_id)
  WHERE event_type = 'baseline';
CREATE INDEX idx_wle_entity_occurred
  ON public.work_lifecycle_events (entity_type, entity_id, occurred_at DESC, id DESC);
CREATE INDEX idx_wle_occurred_at
  ON public.work_lifecycle_events (occurred_at);

-- ---------------------------------------------------------------------------
-- 6. Write One history_started Marker & Baseline Snapshots for Pre-0006 Rows (§3.5.1)
--    - Uses a single observation timestamp (v_marker_ts).
--    - Preserves real pre-0006 completed_at DATE on tasks without fabricating timestamps (R05).
--    - Does NOT copy any auth_rate_limits or app_sessions data into lifecycle history.
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  v_marker_ts timestamptz := clock_timestamp();
BEGIN
  -- 6a. System marker (always exactly 1 row, even on an empty DB)
  INSERT INTO public.work_lifecycle_events (
    entity_type,
    entity_id,
    event_type,
    occurred_at,
    is_legacy,
    title_snapshot,
    next_status
  )
  VALUES (
    'system',
    '00000000-0000-0000-0000-000000000000'::uuid,
    'history_started',
    v_marker_ts,
    false,
    'Migration 0006 history started',
    NULL
  );

  -- 6b. Baseline snapshots for existing folders
  INSERT INTO public.work_lifecycle_events (
    entity_type,
    entity_id,
    parent_entity_id,
    event_type,
    occurred_at,
    entity_created_at,
    is_legacy,
    effective_date,
    completed_at_ts,
    event_completed_at,
    business_year,
    title_snapshot,
    parent_title_snapshot,
    parent_status_snapshot,
    folder_id_snapshot,
    folder_name_snapshot,
    root_folder_id_snapshot,
    root_folder_name_snapshot,
    folder_type_snapshot,
    previous_status,
    next_status
  )
  SELECT
    'folder',
    f.id,
    f.parent_id,
    'baseline',
    v_marker_ts,
    f.created_at,
    true,
    NULL,
    NULL,
    NULL,
    f.business_year,
    f.name,
    pf.name,
    pf.status,
    f.id,
    f.name,
    COALESCE(pf.id, f.id),
    COALESCE(pf.name, f.name),
    f.folder_type,
    NULL,
    f.status
  FROM public.folders AS f
  LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
  ORDER BY f.parent_id NULLS FIRST, f.id;

  -- 6c. Baseline snapshots for existing tasks (keeps real completed_at DATE, completed_at_ts = NULL)
  INSERT INTO public.work_lifecycle_events (
    entity_type,
    entity_id,
    parent_entity_id,
    event_type,
    occurred_at,
    entity_created_at,
    is_legacy,
    effective_date,
    completed_at_ts,
    event_completed_at,
    business_year,
    title_snapshot,
    parent_title_snapshot,
    parent_status_snapshot,
    folder_id_snapshot,
    folder_name_snapshot,
    root_folder_id_snapshot,
    root_folder_name_snapshot,
    folder_type_snapshot,
    previous_status,
    next_status
  )
  SELECT
    'task',
    t.id,
    NULL,
    'baseline',
    v_marker_ts,
    t.created_at,
    true,
    t.completed_at,
    NULL,
    NULL,
    t.business_year,
    t.title,
    NULL,
    NULL,
    f.id,
    f.name,
    COALESCE(pf.id, f.id),
    COALESCE(pf.name, f.name),
    f.folder_type,
    NULL,
    t.status
  FROM public.tasks AS t
  LEFT JOIN public.folders AS f ON f.id = t.folder_id
  LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
  ORDER BY t.id;

  -- 6d. Baseline snapshots for existing events (event_completed_at = NULL for legacy records)
  INSERT INTO public.work_lifecycle_events (
    entity_type,
    entity_id,
    parent_entity_id,
    event_type,
    occurred_at,
    entity_created_at,
    is_legacy,
    effective_date,
    completed_at_ts,
    event_completed_at,
    business_year,
    title_snapshot,
    parent_title_snapshot,
    parent_status_snapshot,
    folder_id_snapshot,
    folder_name_snapshot,
    root_folder_id_snapshot,
    root_folder_name_snapshot,
    folder_type_snapshot,
    previous_status,
    next_status
  )
  SELECT
    'event',
    e.id,
    NULL,
    'baseline',
    v_marker_ts,
    e.created_at,
    true,
    e.event_date,
    NULL,
    NULL,
    e.business_year,
    e.title,
    NULL,
    NULL,
    f.id,
    f.name,
    COALESCE(pf.id, f.id),
    COALESCE(pf.name, f.name),
    f.folder_type,
    NULL,
    e.status
  FROM public.events AS e
  LEFT JOIN public.folders AS f ON f.id = e.folder_id
  LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
  ORDER BY e.id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Trigger Functions & Triggers (Synchronized 100% with §3.2, §3.3, §4.3)
-- ---------------------------------------------------------------------------

-- 7a. Updated folder hierarchy & lifecycle guard (replaces 0001 function body)
CREATE OR REPLACE FUNCTION public.enforce_folder_hierarchy_rules()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_parent_parent_id uuid;
  v_parent_type text;
  v_parent_status text;
  v_open_children integer;
  v_open_tasks integer;
  v_open_subtasks integer;
  v_scheduled_events integer;
  v_recurring_children integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'active' THEN
      RAISE EXCEPTION 'New folders must be created in "active" status.'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.parent_id IS NOT NULL THEN
      IF NEW.parent_id = NEW.id THEN
        RAISE EXCEPTION 'A folder cannot reference itself as parent.'
          USING ERRCODE = '23514';
      END IF;

      SELECT f.parent_id, f.folder_type, f.status
        INTO v_parent_parent_id, v_parent_type, v_parent_status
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

      IF v_parent_status = 'completed' THEN
        RAISE EXCEPTION 'Cannot create a child folder under a completed parent folder.'
          USING ERRCODE = '23514';
      END IF;

      IF v_parent_type = 'thematic' AND NEW.folder_type = 'recurring' THEN
        RAISE EXCEPTION 'Cannot create a recurring child folder under a thematic parent folder.'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    RAISE EXCEPTION 'Column "parent_id" is immutable after folder creation.'
      USING ERRCODE = '23514';
  END IF;

  -- Pure no-op short-circuit (§3.2)
  IF (NEW.name, NEW.due_date, NEW.notes, NEW.folder_type, NEW.business_year, NEW.status, NEW.completed_at)
     IS NOT DISTINCT FROM
     (OLD.name, OLD.due_date, OLD.notes, OLD.folder_type, OLD.business_year, OLD.status, OLD.completed_at) THEN
    RETURN NEW;
  END IF;

  -- Completed folder is read-only until reopened (§3.2)
  IF OLD.status = 'completed' THEN
    IF NEW.status <> 'active' THEN
      RAISE EXCEPTION 'Completed folder is read-only; reopen the folder before modifying it.'
        USING ERRCODE = '23514';
    END IF;

    IF (NEW.name, NEW.due_date, NEW.notes, NEW.folder_type, NEW.business_year)
       IS DISTINCT FROM
       (OLD.name, OLD.due_date, OLD.notes, OLD.folder_type, OLD.business_year) THEN
      RAISE EXCEPTION 'Reopen a completed folder first before modifying its metadata.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Child folder ancestor & parent-type checks (§3.2)
  IF NEW.parent_id IS NOT NULL THEN
    SELECT f.folder_type, f.status
      INTO v_parent_type, v_parent_status
      FROM public.folders AS f
     WHERE f.id = NEW.parent_id;

    IF v_parent_status = 'completed' THEN
      RAISE EXCEPTION 'Cannot modify or reopen a child folder while its parent folder is completed.'
        USING ERRCODE = '23514';
    END IF;

    IF v_parent_type = 'thematic' AND NEW.folder_type = 'recurring' THEN
      RAISE EXCEPTION 'Child folder under a thematic parent folder cannot be recurring.'
        USING ERRCODE = '23514';
    END IF;
  ELSE
    -- Root folder switching recurring -> thematic cannot leave recurring children behind
    IF OLD.folder_type = 'recurring' AND NEW.folder_type = 'thematic' THEN
      SELECT count(*)
        INTO v_recurring_children
        FROM public.folders AS cf
       WHERE cf.parent_id = NEW.id
         AND cf.folder_type = 'recurring';

      IF v_recurring_children > 0 THEN
        RAISE EXCEPTION 'Cannot convert root folder to thematic while % recurring child folder(s) exist.', v_recurring_children
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  -- Hard-block closing thematic folder when any open items remain in scope (D-HTR-02, R09, §3.2)
  IF OLD.status = 'active' AND NEW.status = 'completed' THEN
    IF NEW.folder_type <> 'thematic' THEN
      RAISE EXCEPTION 'Only thematic folders can be marked completed.'
        USING ERRCODE = '23514';
    END IF;

    SELECT count(*)
      INTO v_open_children
      FROM public.folders AS cf
     WHERE cf.parent_id = NEW.id
       AND cf.status = 'active';

    IF v_open_children > 0 THEN
      RAISE EXCEPTION 'Cannot complete thematic folder while % active child folder(s) remain.', v_open_children
        USING ERRCODE = '23514';
    END IF;

    SELECT count(*)
      INTO v_open_tasks
      FROM public.tasks AS t
     WHERE t.folder_id IN (
             SELECT NEW.id
             UNION ALL
             SELECT cf.id FROM public.folders AS cf WHERE cf.parent_id = NEW.id
           )
       AND t.status IN ('not_started', 'in_progress');

    IF v_open_tasks > 0 THEN
      RAISE EXCEPTION 'Cannot complete thematic folder while % open task(s) remain.', v_open_tasks
        USING ERRCODE = '23514';
    END IF;

    SELECT count(*)
      INTO v_open_subtasks
      FROM public.task_subtasks AS s
      JOIN public.tasks AS t ON t.id = s.task_id
     WHERE t.folder_id IN (
             SELECT NEW.id
             UNION ALL
             SELECT cf.id FROM public.folders AS cf WHERE cf.parent_id = NEW.id
           )
       AND t.status <> 'cancelled'
       AND s.status = 'open';

    IF v_open_subtasks > 0 THEN
      RAISE EXCEPTION 'Cannot complete thematic folder while % open subtask(s) of active task(s) remain.', v_open_subtasks
        USING ERRCODE = '23514';
    END IF;

    SELECT count(*)
      INTO v_scheduled_events
      FROM public.events AS e
     WHERE e.folder_id IN (
             SELECT NEW.id
             UNION ALL
             SELECT cf.id FROM public.folders AS cf WHERE cf.parent_id = NEW.id
           )
       AND e.status = 'scheduled';

    IF v_scheduled_events > 0 THEN
      RAISE EXCEPTION 'Cannot complete thematic folder while % scheduled event(s) remain.', v_scheduled_events
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 7b. Task lifecycle & closed-folder scope guard (R08, R09, §3.2, §3.3)
CREATE OR REPLACE FUNCTION public.enforce_task_lifecycle_guards()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_folder_closed boolean;
  v_open_subtasks integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IN ('done', 'cancelled') THEN
      RAISE EXCEPTION 'New tasks must be created in an open status ("not_started" or "in_progress").'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.folder_id IS NOT NULL THEN
      SELECT (f.status = 'completed' OR COALESCE(pf.status = 'completed', false))
        INTO v_folder_closed
        FROM public.folders AS f
        LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
       WHERE f.id = NEW.folder_id;

      IF COALESCE(v_folder_closed, false) THEN
        RAISE EXCEPTION 'Cannot assign a new task to a completed folder or closed ancestor scope.'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE' no-op short-circuit
  IF (
    NEW.title, NEW.folder_id, NEW.status, NEW.previous_status, NEW.priority,
    NEW.due_date, NEW.completed_at, NEW.completed_at_ts, NEW.cancelled_at,
    NEW.notes, NEW.business_year
  ) IS NOT DISTINCT FROM (
    OLD.title, OLD.folder_id, OLD.status, OLD.previous_status, OLD.priority,
    OLD.due_date, OLD.completed_at, OLD.completed_at_ts, OLD.cancelled_at,
    OLD.notes, OLD.business_year
  ) THEN
    RETURN NEW;
  END IF;

  -- Closed folder/ancestor read-only protection on source folder (§3.2)
  IF OLD.folder_id IS NOT NULL THEN
    SELECT (f.status = 'completed' OR COALESCE(pf.status = 'completed', false))
      INTO v_folder_closed
      FROM public.folders AS f
      LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
     WHERE f.id = OLD.folder_id;

    IF COALESCE(v_folder_closed, false) THEN
      RAISE EXCEPTION 'Task belongs to a completed folder scope; reopen the folder and its ancestors first.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Closed folder/ancestor protection on target folder (§3.2)
  IF NEW.folder_id IS NOT NULL AND NEW.folder_id IS DISTINCT FROM OLD.folder_id THEN
    SELECT (f.status = 'completed' OR COALESCE(pf.status = 'completed', false))
      INTO v_folder_closed
      FROM public.folders AS f
      LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
     WHERE f.id = NEW.folder_id;

    IF COALESCE(v_folder_closed, false) THEN
      RAISE EXCEPTION 'Cannot move task into a completed folder or closed ancestor scope.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Block direct cancelled -> done jump (§3.3 T8 requires two-step restore then complete)
  IF OLD.status = 'cancelled' AND NEW.status = 'done' THEN
    RAISE EXCEPTION 'Cannot transition task directly from "cancelled" to "done"; restore first.'
      USING ERRCODE = '23514';
  END IF;

  -- Block marking task done while any open subtask remains (R08)
  IF OLD.status <> 'done' AND NEW.status = 'done' THEN
    SELECT count(*)
      INTO v_open_subtasks
      FROM public.task_subtasks AS s
     WHERE s.task_id = NEW.id
       AND s.status = 'open';

    IF v_open_subtasks > 0 THEN
      RAISE EXCEPTION 'Cannot mark task "done" while % open subtask(s) remain.', v_open_subtasks
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tasks_lifecycle_guards
  BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_task_lifecycle_guards();

-- 7c. Event lifecycle & closed-folder scope guard (replaces 0005 trigger cleanly)
DROP TRIGGER IF EXISTS trg_events_completed_time_immutable ON public.events;
DROP FUNCTION IF EXISTS public.enforce_event_completed_time_immutable();

CREATE OR REPLACE FUNCTION public.enforce_event_lifecycle_guards()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_folder_closed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'scheduled' THEN
      RAISE EXCEPTION 'New events must be created in "scheduled" status.'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.folder_id IS NOT NULL THEN
      SELECT (f.status = 'completed' OR COALESCE(pf.status = 'completed', false))
        INTO v_folder_closed
        FROM public.folders AS f
        LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
       WHERE f.id = NEW.folder_id;

      IF COALESCE(v_folder_closed, false) THEN
        RAISE EXCEPTION 'Cannot assign a new event to a completed folder or closed ancestor scope.'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE' no-op short-circuit
  IF (
    NEW.title, NEW.event_date, NEW.is_all_day, NEW.start_time, NEW.end_time,
    NEW.location, NEW.notes, NEW.status, NEW.folder_id, NEW.business_year, NEW.cancelled_at
  ) IS NOT DISTINCT FROM (
    OLD.title, OLD.event_date, OLD.is_all_day, OLD.start_time, OLD.end_time,
    OLD.location, OLD.notes, OLD.status, OLD.folder_id, OLD.business_year, OLD.cancelled_at
  ) THEN
    RETURN NEW;
  END IF;

  -- Closed folder/ancestor read-only protection on source folder (§3.2)
  IF OLD.folder_id IS NOT NULL THEN
    SELECT (f.status = 'completed' OR COALESCE(pf.status = 'completed', false))
      INTO v_folder_closed
      FROM public.folders AS f
      LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
     WHERE f.id = OLD.folder_id;

    IF COALESCE(v_folder_closed, false) THEN
      RAISE EXCEPTION 'Event belongs to a completed folder scope; reopen the folder and its ancestors first.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Closed folder/ancestor protection on target folder (§3.2)
  IF NEW.folder_id IS NOT NULL AND NEW.folder_id IS DISTINCT FROM OLD.folder_id THEN
    SELECT (f.status = 'completed' OR COALESCE(pf.status = 'completed', false))
      INTO v_folder_closed
      FROM public.folders AS f
      LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
     WHERE f.id = NEW.folder_id;

    IF COALESCE(v_folder_closed, false) THEN
      RAISE EXCEPTION 'Cannot move event into a completed folder or closed ancestor scope.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Completed or cancelled events cannot modify schedule time fields (F06.4 + R09)
  IF OLD.status IN ('completed', 'cancelled') AND (
    NEW.event_date IS DISTINCT FROM OLD.event_date
    OR NEW.is_all_day IS DISTINCT FROM OLD.is_all_day
    OR NEW.start_time IS DISTINCT FROM OLD.start_time
    OR NEW.end_time IS DISTINCT FROM OLD.end_time
  ) THEN
    RAISE EXCEPTION 'Completed or cancelled events cannot modify schedule time fields.'
      USING ERRCODE = '23514';
  END IF;

  -- Block direct cancelled -> completed jump (must restore to scheduled first)
  IF OLD.status = 'cancelled' AND NEW.status = 'completed' THEN
    RAISE EXCEPTION 'Cannot transition event directly from "cancelled" to "completed"; restore to "scheduled" first.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_events_lifecycle_guards
  BEFORE INSERT OR UPDATE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_lifecycle_guards();

-- 7d. Subtask immutability & updated_at (reuses 0001 function) + parent/state guards (R04, R09, §3.3)
CREATE TRIGGER trg_task_subtasks_immutable_and_updated_at
  BEFORE UPDATE ON public.task_subtasks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_immutable_identity_and_touch_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_task_subtask_parent_guards()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_parent_status text;
  v_parent_folder_id uuid;
  v_folder_closed boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.task_id IS DISTINCT FROM OLD.task_id THEN
      RAISE EXCEPTION 'Column "task_id" is immutable after subtask creation.'
        USING ERRCODE = '23514';
    END IF;

    -- Idempotent no-op short-circuit (supports T1b retry safely even if parent just auto-completed)
    IF (
      NEW.title, NEW.due_date, NEW.status, NEW.completed_at,
      NEW.cancelled_at, NEW.position, NEW.notes
    ) IS NOT DISTINCT FROM (
      OLD.title, OLD.due_date, OLD.status, OLD.completed_at,
      OLD.cancelled_at, OLD.position, OLD.notes
    ) THEN
      RETURN NEW;
    END IF;

    -- Block direct cancelled -> done jump (§3.3)
    IF OLD.status = 'cancelled' AND NEW.status = 'done' THEN
      RAISE EXCEPTION 'Cannot transition subtask directly from "cancelled" to "done"; restore to "open" first.'
        USING ERRCODE = '23514';
    END IF;
  ELSE
    -- TG_OP = 'INSERT'
    IF NEW.status <> 'open' THEN
      RAISE EXCEPTION 'New subtasks must be created in "open" status.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT t.status, t.folder_id
    INTO v_parent_status, v_parent_folder_id
    FROM public.tasks AS t
   WHERE t.id = NEW.task_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent task "%" does not exist.', NEW.task_id
      USING ERRCODE = '23503';
  END IF;

  IF v_parent_status = 'done' THEN
    RAISE EXCEPTION 'Parent task is completed; reopen the parent task before modifying subtasks.'
      USING ERRCODE = '23514';
  END IF;

  IF v_parent_status = 'cancelled' THEN
    RAISE EXCEPTION 'Parent task is cancelled; restore the parent task before modifying subtasks.'
      USING ERRCODE = '23514';
  END IF;

  IF v_parent_folder_id IS NOT NULL THEN
    SELECT (f.status = 'completed' OR COALESCE(pf.status = 'completed', false))
      INTO v_folder_closed
      FROM public.folders AS f
      LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
     WHERE f.id = v_parent_folder_id;

    IF COALESCE(v_folder_closed, false) THEN
      RAISE EXCEPTION 'Parent task belongs to a completed folder scope; reopen the folder first.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_task_subtasks_parent_guards
  BEFORE INSERT OR UPDATE ON public.task_subtasks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_task_subtask_parent_guards();

-- 7e. Append-only guard on public.work_lifecycle_events (D-HTR-10 / 7B, R07)
CREATE OR REPLACE FUNCTION public.enforce_work_lifecycle_events_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'public.work_lifecycle_events is append-only; UPDATE and DELETE are forbidden.'
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER trg_wle_append_only
  BEFORE UPDATE OR DELETE ON public.work_lifecycle_events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_work_lifecycle_events_append_only();

-- ---------------------------------------------------------------------------
-- 8. Row Level Security & Least-Privilege Grants (7-Table Security Contract)
--    - Zero privileges & zero policies for PUBLIC, anon, authenticated.
--    - pcc_app_runtime: SELECT/INSERT/UPDATE on task_subtasks (NO_DELETE);
--                       SELECT/INSERT ONLY on work_lifecycle_events (NO UPDATE/DELETE/TRUNCATE),
--                       with INSERT RLS policy forbidding fake system markers or baseline rows.
--    - Zero direct EXECUTE granted on new trigger functions (matching 0003/0004).
-- ---------------------------------------------------------------------------

ALTER TABLE public.task_subtasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_lifecycle_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.task_subtasks FROM PUBLIC;
REVOKE ALL ON TABLE public.work_lifecycle_events FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.work_lifecycle_events_id_seq FROM PUBLIC;

REVOKE ALL ON FUNCTION public.enforce_task_lifecycle_guards() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_event_lifecycle_guards() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_task_subtask_parent_guards() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_work_lifecycle_events_append_only() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.task_subtasks, public.work_lifecycle_events FROM anon';
    EXECUTE 'REVOKE ALL ON SEQUENCE public.work_lifecycle_events_id_seq FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_task_lifecycle_guards(), public.enforce_event_lifecycle_guards(), public.enforce_task_subtask_parent_guards(), public.enforce_work_lifecycle_events_append_only() FROM anon';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.task_subtasks, public.work_lifecycle_events FROM authenticated';
    EXECUTE 'REVOKE ALL ON SEQUENCE public.work_lifecycle_events_id_seq FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_task_lifecycle_guards(), public.enforce_event_lifecycle_guards(), public.enforce_task_subtask_parent_guards(), public.enforce_work_lifecycle_events_append_only() FROM authenticated';
  END IF;

  -- Ensure pcc_app_runtime does not receive excessive EXECUTE on new trigger functions
  EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_task_lifecycle_guards(), public.enforce_event_lifecycle_guards(), public.enforce_task_subtask_parent_guards(), public.enforce_work_lifecycle_events_append_only() FROM pcc_app_runtime';
END;
$$;

GRANT SELECT, INSERT, UPDATE ON TABLE public.task_subtasks TO pcc_app_runtime;
GRANT SELECT, INSERT ON TABLE public.work_lifecycle_events TO pcc_app_runtime;

-- Role-scoped RLS policies for public.task_subtasks
DROP POLICY IF EXISTS pcc_runtime_task_subtasks_select ON public.task_subtasks;
DROP POLICY IF EXISTS pcc_runtime_task_subtasks_insert ON public.task_subtasks;
DROP POLICY IF EXISTS pcc_runtime_task_subtasks_update ON public.task_subtasks;

CREATE POLICY pcc_runtime_task_subtasks_select
  ON public.task_subtasks FOR SELECT TO pcc_app_runtime USING (true);
CREATE POLICY pcc_runtime_task_subtasks_insert
  ON public.task_subtasks FOR INSERT TO pcc_app_runtime WITH CHECK (true);
CREATE POLICY pcc_runtime_task_subtasks_update
  ON public.task_subtasks FOR UPDATE TO pcc_app_runtime USING (true) WITH CHECK (true);

-- Role-scoped RLS policies for public.work_lifecycle_events (SELECT + INSERT ONLY; blocks marker/baseline spoofing)
DROP POLICY IF EXISTS pcc_runtime_wle_select ON public.work_lifecycle_events;
DROP POLICY IF EXISTS pcc_runtime_wle_insert ON public.work_lifecycle_events;

CREATE POLICY pcc_runtime_wle_select
  ON public.work_lifecycle_events FOR SELECT TO pcc_app_runtime USING (true);
CREATE POLICY pcc_runtime_wle_insert
  ON public.work_lifecycle_events FOR INSERT TO pcc_app_runtime
  WITH CHECK (
    entity_type <> 'system'
    AND event_type NOT IN ('history_started', 'baseline')
    AND is_legacy = false
  );

COMMIT;
