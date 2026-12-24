import type { PoolClient } from 'pg';
import type {
  EventStatus,
  FolderStatus,
  FolderType,
  TaskStatus,
} from './types.ts';

/**
 * Documented PostgreSQL transaction-scoped advisory lock key for all F07
 * business write transactions (§4.4 of PCC_FOLDER_TASK_REPORTING_SPEC FINAL v1.1).
 * Never applied to Auth/rate-limit or read-only dashboard/report transactions.
 */
export const PCC_F07_ADVISORY_LOCK_CLASS_ID = 707001;
export const PCC_F07_ADVISORY_LOCK_OBJ_ID = 1;

export type LifecycleEntityType = 'folder' | 'task' | 'subtask' | 'event';
export type RuntimeLifecycleEventType =
  | 'created'
  | 'completed'
  | 'reopened'
  | 'cancelled'
  | 'restored'
  | 'reclassified'
  | 'snapshot_updated';

export interface WriteClock {
  occurredAt: string;
  vnToday: string;
  vnCurrentYear: number;
}

export interface FolderSnapshotSource {
  id: string;
  name: string;
  parent_id: string | null;
  folder_type: FolderType;
  business_year: number | null;
  status: FolderStatus;
  created_at: string;
}

export interface TaskSnapshotSource {
  id: string;
  title: string;
  folder_id: string | null;
  status: TaskStatus;
  business_year: number;
  completed_at: string | null;
  completed_at_ts: string | null;
  created_at: string;
}

export interface EventSnapshotSource {
  id: string;
  title: string;
  event_date: string;
  status: EventStatus;
  folder_id: string | null;
  business_year: number;
  created_at: string;
}

export interface SubtaskSnapshotSource {
  id: string;
  task_id: string;
  title: string;
  status: 'open' | 'done' | 'cancelled';
  completed_at: string | null;
  /** F08 R17: actual completion date; falls back to the VN date of completed_at (legacy). */
  completed_on?: string | null;
  created_at: string;
}

export interface FolderSnapshotContext {
  folderId: string | null;
  folderName: string | null;
  rootFolderId: string | null;
  rootFolderName: string | null;
  folderType: FolderType | null;
}

export interface LifecycleEventInsert {
  entityType: LifecycleEntityType;
  entityId: string;
  parentEntityId: string | null;
  eventType: RuntimeLifecycleEventType;
  occurredAt: string;
  entityCreatedAt: string;
  effectiveDate: string | null;
  completedAtTs: string | null;
  eventCompletedAt: string | null;
  businessYear: number | null;
  titleSnapshot: string;
  parentTitleSnapshot: string | null;
  parentStatusSnapshot: string | null;
  folderIdSnapshot: string | null;
  folderNameSnapshot: string | null;
  rootFolderIdSnapshot: string | null;
  rootFolderNameSnapshot: string | null;
  folderTypeSnapshot: FolderType | null;
  previousStatus: string | null;
  nextStatus: string;
}

const EMPTY_FOLDER_CONTEXT: FolderSnapshotContext = {
  folderId: null,
  folderName: null,
  rootFolderId: null,
  rootFolderName: null,
  folderType: null,
};

/**
 * Acquires the single documented transaction-scoped advisory lock BEFORE any
 * business row locks, then captures the authoritative DB timestamp and
 * Asia/Ho_Chi_Minh date shared by all journal rows in this operation (§4.4).
 */
export async function acquireBusinessWriteLock(
  client: PoolClient,
): Promise<WriteClock> {
  await client.query(`SELECT pg_advisory_xact_lock($1, $2)`, [
    PCC_F07_ADVISORY_LOCK_CLASS_ID,
    PCC_F07_ADVISORY_LOCK_OBJ_ID,
  ]);
  const clockRes = await client.query<{
    occurred_at: string;
    vn_today: string;
  }>(
    `SELECT clock_timestamp() AS occurred_at,
            to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS vn_today`,
  );
  const row = clockRes.rows[0];
  return {
    occurredAt: row.occurred_at,
    vnToday: row.vn_today,
    vnCurrentYear: Number(row.vn_today.slice(0, 4)),
  };
}

/**
 * Single shared append-only repository writer for public.work_lifecycle_events (§3.5.1).
 * Must always be called inside the same active write transaction as the business mutation.
 */
export async function appendLifecycleEvent(
  client: PoolClient,
  entry: LifecycleEventInsert,
): Promise<void> {
  await client.query(
    `INSERT INTO public.work_lifecycle_events (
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
     VALUES (
       $1, $2, $3, $4, $5, $6, false,
       $7, $8, $9, $10, $11, $12, $13,
       $14, $15, $16, $17, $18, $19, $20
     )`,
    [
      entry.entityType,
      entry.entityId,
      entry.parentEntityId,
      entry.eventType,
      entry.occurredAt,
      entry.entityCreatedAt,
      entry.effectiveDate,
      entry.completedAtTs,
      entry.eventCompletedAt,
      entry.businessYear,
      entry.titleSnapshot,
      entry.parentTitleSnapshot,
      entry.parentStatusSnapshot,
      entry.folderIdSnapshot,
      entry.folderNameSnapshot,
      entry.rootFolderIdSnapshot,
      entry.rootFolderNameSnapshot,
      entry.folderTypeSnapshot,
      entry.previousStatus,
      entry.nextStatus,
    ],
  );
}

export async function resolveFolderSnapshotContext(
  client: PoolClient,
  folderId: string | null,
): Promise<FolderSnapshotContext> {
  if (folderId === null) {
    return EMPTY_FOLDER_CONTEXT;
  }

  const res = await client.query<{
    id: string;
    name: string;
    folder_type: FolderType;
    root_id: string;
    root_name: string;
  }>(
    `SELECT f.id,
            f.name,
            f.folder_type,
            COALESCE(pf.id, f.id) AS root_id,
            COALESCE(pf.name, f.name) AS root_name
       FROM public.folders AS f
       LEFT JOIN public.folders AS pf ON pf.id = f.parent_id
      WHERE f.id = $1`,
    [folderId],
  );

  if (res.rows.length !== 1) {
    return EMPTY_FOLDER_CONTEXT;
  }

  const row = res.rows[0];
  return {
    folderId: row.id,
    folderName: row.name,
    rootFolderId: row.root_id,
    rootFolderName: row.root_name,
    folderType: row.folder_type,
  };
}

export async function getLatestEventCompletedAt(
  client: PoolClient,
  eventId: string,
): Promise<string | null> {
  const res = await client.query<{ event_completed_at: string | null }>(
    `SELECT event_completed_at
       FROM public.work_lifecycle_events
      WHERE entity_type = 'event'
        AND entity_id = $1
      ORDER BY occurred_at DESC, id DESC
      LIMIT 1`,
    [eventId],
  );
  if (res.rows.length !== 1) {
    return null;
  }
  return res.rows[0].event_completed_at;
}

export async function appendFolderLifecycleSnapshot(
  client: PoolClient,
  folder: FolderSnapshotSource,
  parentFolder: FolderSnapshotSource | null,
  eventType: RuntimeLifecycleEventType,
  previousStatus: FolderStatus | null,
  occurredAt: string,
): Promise<void> {
  await appendLifecycleEvent(client, {
    entityType: 'folder',
    entityId: folder.id,
    parentEntityId: folder.parent_id,
    eventType,
    occurredAt,
    entityCreatedAt: folder.created_at,
    effectiveDate: null,
    completedAtTs: null,
    eventCompletedAt: null,
    businessYear: folder.business_year,
    titleSnapshot: folder.name,
    parentTitleSnapshot: parentFolder?.name ?? null,
    parentStatusSnapshot: parentFolder?.status ?? null,
    folderIdSnapshot: folder.id,
    folderNameSnapshot: folder.name,
    rootFolderIdSnapshot: parentFolder?.id ?? folder.id,
    rootFolderNameSnapshot: parentFolder?.name ?? folder.name,
    folderTypeSnapshot: folder.folder_type,
    previousStatus,
    nextStatus: folder.status,
  });
}

export async function appendTaskLifecycleSnapshot(
  client: PoolClient,
  task: TaskSnapshotSource,
  folderCtx: FolderSnapshotContext,
  eventType: RuntimeLifecycleEventType,
  previousStatus: TaskStatus | null,
  occurredAt: string,
): Promise<void> {
  await appendLifecycleEvent(client, {
    entityType: 'task',
    entityId: task.id,
    parentEntityId: null,
    eventType,
    occurredAt,
    entityCreatedAt: task.created_at,
    effectiveDate: task.completed_at,
    completedAtTs: task.completed_at_ts,
    eventCompletedAt: null,
    businessYear: task.business_year,
    titleSnapshot: task.title,
    parentTitleSnapshot: null,
    parentStatusSnapshot: null,
    folderIdSnapshot: folderCtx.folderId,
    folderNameSnapshot: folderCtx.folderName,
    rootFolderIdSnapshot: folderCtx.rootFolderId,
    rootFolderNameSnapshot: folderCtx.rootFolderName,
    folderTypeSnapshot: folderCtx.folderType,
    previousStatus,
    nextStatus: task.status,
  });
}

export async function appendEventLifecycleSnapshot(
  client: PoolClient,
  event: EventSnapshotSource,
  folderCtx: FolderSnapshotContext,
  eventType: RuntimeLifecycleEventType,
  previousStatus: EventStatus | null,
  eventCompletedAt: string | null,
  occurredAt: string,
): Promise<void> {
  await appendLifecycleEvent(client, {
    entityType: 'event',
    entityId: event.id,
    parentEntityId: null,
    eventType,
    occurredAt,
    entityCreatedAt: event.created_at,
    effectiveDate: event.event_date,
    completedAtTs: null,
    eventCompletedAt,
    businessYear: event.business_year,
    titleSnapshot: event.title,
    parentTitleSnapshot: null,
    parentStatusSnapshot: null,
    folderIdSnapshot: folderCtx.folderId,
    folderNameSnapshot: folderCtx.folderName,
    rootFolderIdSnapshot: folderCtx.rootFolderId,
    rootFolderNameSnapshot: folderCtx.rootFolderName,
    folderTypeSnapshot: folderCtx.folderType,
    previousStatus,
    nextStatus: event.status,
  });
}

export function isoDateInVietnamFromTimestamp(isoTs: string | null): string | null {
  if (isoTs === null) {
    return null;
  }
  const date = new Date(isoTs);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return year && month && day ? `${year}-${month}-${day}` : null;
}

/**
 * Propagates snapshot_updated rows to dependent subtasks when a parent task's
 * report-affecting fields (title, folder_id, business_year, status) change (§3.5.1).
 */
export async function appendSubtaskLifecycleSnapshot(
  client: PoolClient,
  subtask: SubtaskSnapshotSource,
  parentTask: TaskSnapshotSource,
  folderCtx: FolderSnapshotContext,
  eventType: RuntimeLifecycleEventType,
  previousStatus: 'open' | 'done' | 'cancelled' | null,
  occurredAt: string,
): Promise<void> {
  await appendLifecycleEvent(client, {
    entityType: 'subtask',
    entityId: subtask.id,
    parentEntityId: parentTask.id,
    eventType,
    occurredAt,
    entityCreatedAt: subtask.created_at,
    effectiveDate:
      subtask.completed_on ?? isoDateInVietnamFromTimestamp(subtask.completed_at),
    completedAtTs: subtask.completed_at,
    eventCompletedAt: null,
    businessYear: parentTask.business_year,
    titleSnapshot: subtask.title,
    parentTitleSnapshot: parentTask.title,
    parentStatusSnapshot: parentTask.status,
    folderIdSnapshot: folderCtx.folderId,
    folderNameSnapshot: folderCtx.folderName,
    rootFolderIdSnapshot: folderCtx.rootFolderId,
    rootFolderNameSnapshot: folderCtx.rootFolderName,
    folderTypeSnapshot: folderCtx.folderType,
    previousStatus,
    nextStatus: subtask.status,
  });
}

export async function propagateTaskSubtaskSnapshots(
  client: PoolClient,
  task: TaskSnapshotSource,
  folderCtx: FolderSnapshotContext,
  occurredAt: string,
): Promise<void> {
  const subtasksRes = await client.query<SubtaskSnapshotSource>(
    `SELECT id, task_id, title, status, completed_at, completed_on, created_at
       FROM public.task_subtasks
      WHERE task_id = $1
      ORDER BY id ASC`,
    [task.id],
  );

  for (const sub of subtasksRes.rows) {
    await appendLifecycleEvent(client, {
      entityType: 'subtask',
      entityId: sub.id,
      parentEntityId: task.id,
      eventType: 'snapshot_updated',
      occurredAt,
      entityCreatedAt: sub.created_at,
      effectiveDate:
        sub.completed_on ?? isoDateInVietnamFromTimestamp(sub.completed_at),
      completedAtTs: sub.completed_at,
      eventCompletedAt: null,
      businessYear: task.business_year,
      titleSnapshot: sub.title,
      parentTitleSnapshot: task.title,
      parentStatusSnapshot: task.status,
      folderIdSnapshot: folderCtx.folderId,
      folderNameSnapshot: folderCtx.folderName,
      rootFolderIdSnapshot: folderCtx.rootFolderId,
      rootFolderNameSnapshot: folderCtx.rootFolderName,
      folderTypeSnapshot: folderCtx.folderType,
      previousStatus: sub.status,
      nextStatus: sub.status,
    });
  }
}

/**
 * Propagates snapshot_updated rows to dependent child folders, tasks, subtasks,
 * and events when a folder's name or folder_type changes (§3.5.1).
 * Preserves each dependent record's own status, completed_at_ts, and event_completed_at.
 */
export async function propagateFolderSnapshotUpdates(
  client: PoolClient,
  updatedFolder: FolderSnapshotSource,
  parentFolder: FolderSnapshotSource | null,
  options: { nameChanged: boolean; folderTypeChanged: boolean },
  occurredAt: string,
): Promise<void> {
  if (!options.nameChanged && !options.folderTypeChanged) {
    return;
  }

  const isRoot = updatedFolder.parent_id === null;
  const childFolders: FolderSnapshotSource[] = [];

  if (isRoot && options.nameChanged) {
    const childRes = await client.query<FolderSnapshotSource>(
      `SELECT id, name, parent_id, folder_type, business_year, status, created_at
         FROM public.folders
        WHERE parent_id = $1
        ORDER BY id ASC`,
      [updatedFolder.id],
    );
    for (const child of childRes.rows) {
      childFolders.push(child);
      await appendFolderLifecycleSnapshot(
        client,
        child,
        updatedFolder,
        'snapshot_updated',
        child.status,
        occurredAt,
      );
    }
  }

  // Scope of folders whose directly linked tasks/subtasks/events need fresh snapshots:
  // - If root renamed: root + all its children (root_folder_name_snapshot changed on all).
  // - If only root folder_type changed (name unchanged): direct items on root only
  //   (folder_type_snapshot reflects direct folder's folder_type).
  // - If child renamed or folder_type changed: direct items on that child only.
  const affectedFolders: Array<{
    folder: FolderSnapshotSource;
    ctx: FolderSnapshotContext;
  }> = [
    {
      folder: updatedFolder,
      ctx: {
        folderId: updatedFolder.id,
        folderName: updatedFolder.name,
        rootFolderId: parentFolder?.id ?? updatedFolder.id,
        rootFolderName: parentFolder?.name ?? updatedFolder.name,
        folderType: updatedFolder.folder_type,
      },
    },
  ];

  if (isRoot && options.nameChanged) {
    for (const child of childFolders) {
      affectedFolders.push({
        folder: child,
        ctx: {
          folderId: child.id,
          folderName: child.name,
          rootFolderId: updatedFolder.id,
          rootFolderName: updatedFolder.name,
          folderType: child.folder_type,
        },
      });
    }
  }

  for (const { folder, ctx } of affectedFolders) {
    const tasksRes = await client.query<TaskSnapshotSource>(
      `SELECT id, title, folder_id, status, business_year, completed_at, completed_at_ts, created_at
         FROM public.tasks
        WHERE folder_id = $1
        ORDER BY id ASC`,
      [folder.id],
    );

    for (const task of tasksRes.rows) {
      await appendTaskLifecycleSnapshot(
        client,
        task,
        ctx,
        'snapshot_updated',
        task.status,
        occurredAt,
      );
      await propagateTaskSubtaskSnapshots(client, task, ctx, occurredAt);
    }

    const eventsRes = await client.query<EventSnapshotSource>(
      `SELECT id, title, event_date, status, folder_id, business_year, created_at
         FROM public.events
        WHERE folder_id = $1
        ORDER BY id ASC`,
      [folder.id],
    );

    for (const ev of eventsRes.rows) {
      const preservedEventCompletedAt =
        ev.status === 'completed'
          ? await getLatestEventCompletedAt(client, ev.id)
          : null;
      await appendEventLifecycleSnapshot(
        client,
        ev,
        ctx,
        'snapshot_updated',
        ev.status,
        preservedEventCompletedAt,
        occurredAt,
      );
    }
  }
}
