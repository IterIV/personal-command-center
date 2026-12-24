import type { Pool, PoolClient } from 'pg';
import {
  acquireBusinessWriteLock,
  appendEventLifecycleSnapshot,
  appendFolderLifecycleSnapshot,
  appendSubtaskLifecycleSnapshot,
  appendTaskLifecycleSnapshot,
  getLatestEventCompletedAt,
  isoDateInVietnamFromTimestamp,
  propagateFolderSnapshotUpdates,
  propagateTaskSubtaskSnapshots,
  resolveFolderSnapshotContext,
  type FolderSnapshotContext,
  type RuntimeLifecycleEventType,
  type WriteClock,
} from './lifecycleJournal.ts';
import type {
  CalendarEventDto,
  CreateEventPayload,
  CreateFolderPayload,
  CreateSubtaskPayload,
  CreateTaskPayload,
  DashboardSnapshotDto,
  EventStatus,
  FolderDto,
  FolderOpenItemsBreakdown,
  FolderStatus,
  FolderType,
  PreviousTaskStatus,
  SessionWriteContext,
  SubtaskMutationResultDto,
  SubtaskStatus,
  TaskDto,
  TaskPriority,
  TaskStatus,
  TaskSubtaskDto,
  ToggleTaskPayload,
  UpdateEventPayload,
  UpdateFolderPayload,
  UpdateSubtaskPayload,
  UpdateTaskPayload,
} from './types.ts';

export class BusinessError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'BusinessError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class BusinessSessionInvalidError extends BusinessError {
  constructor() {
    super(401, 'UNAUTHORIZED', 'Authentication required.');
    this.name = 'BusinessSessionInvalidError';
  }
}

interface FolderRow {
  id: string;
  name: string;
  parent_id: string | null;
  folder_type: FolderType;
  business_year: number | null;
  status: FolderStatus;
  completed_at: string | null;
  due_date: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface TaskRow {
  id: string;
  title: string;
  folder_id: string | null;
  status: TaskStatus;
  previous_status: PreviousTaskStatus;
  priority: TaskPriority;
  business_year: number;
  due_date: string | null;
  completed_at: string | null;
  completed_at_ts: string | null;
  cancelled_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface EventRow {
  id: string;
  title: string;
  event_date: string;
  is_all_day: boolean;
  start_time: string | null;
  end_time: string | null;
  location: string;
  notes: string;
  status: EventStatus;
  folder_id: string | null;
  business_year: number;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SubtaskRow {
  id: string;
  task_id: string;
  title: string;
  due_date: string | null;
  status: SubtaskStatus;
  completed_at: string | null;
  completed_on: string | null;
  cancelled_at: string | null;
  position: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

const FOLDER_COLUMNS =
  'id, name, parent_id, folder_type, business_year, status, completed_at, due_date, notes, created_at, updated_at';
const TASK_COLUMNS =
  'id, title, folder_id, status, previous_status, priority, business_year, due_date, completed_at, completed_at_ts, cancelled_at, notes, created_at, updated_at';
const SUBTASK_COLUMNS =
  'id, task_id, title, due_date, status, completed_at, completed_on, cancelled_at, position, notes, created_at, updated_at';
const EVENT_COLUMNS =
  'id, title, event_date, is_all_day, start_time, end_time, location, notes, status, folder_id, business_year, cancelled_at, created_at, updated_at';

function mapFolderRow(row: FolderRow): FolderDto {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    folderType: row.folder_type,
    businessYear: row.business_year === null ? null : Number(row.business_year),
    status: row.status,
    completedAt: row.completed_at,
    dueDate: row.due_date,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTaskRow(row: TaskRow): TaskDto {
  return {
    id: row.id,
    title: row.title,
    folderId: row.folder_id,
    status: row.status,
    previousStatus: row.previous_status,
    priority: row.priority,
    businessYear: Number(row.business_year),
    dueDate: row.due_date,
    completedAt: row.completed_at,
    completedAtTs: row.completed_at_ts,
    cancelledAt: row.cancelled_at,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSubtaskRow(row: SubtaskRow): TaskSubtaskDto {
  return {
    id: row.id,
    taskId: row.task_id,
    title: row.title,
    dueDate: row.due_date,
    status: row.status,
    completedAt: row.completed_at,
    completedOn: row.completed_on,
    cancelledAt: row.cancelled_at,
    position: Number(row.position),
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEventRow(row: EventRow): CalendarEventDto {
  return {
    id: row.id,
    title: row.title,
    date: row.event_date,
    isAllDay: row.is_all_day,
    startTime: row.start_time,
    endTime: row.end_time,
    location: row.location,
    notes: row.notes,
    status: row.status,
    businessYear: Number(row.business_year),
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    folderId: row.folder_id,
  };
}

export function mapPgErrorToBusinessError(err: unknown): BusinessError | null {
  if (err instanceof BusinessError) {
    return err;
  }
  if (typeof err !== 'object' || err === null || !('code' in err)) {
    return null;
  }
  const pgCode = (err as { code?: unknown }).code;
  if (typeof pgCode !== 'string') {
    return null;
  }

  switch (pgCode) {
    case '55P03':
    case '40P01':
      return new BusinessError(
        409,
        'CONCURRENT_MODIFICATION',
        'Hệ thống đang xử lý thao tác đồng thời khác. Vui lòng thử lại.',
      );
    case '23503':
      return new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Thư mục tham chiếu không tồn tại.',
      );
    case '23514':
      return new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Dữ liệu không hợp lệ theo quy tắc nghiệp vụ.',
      );
    case '22P02':
      return new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Định dạng mã định danh hoặc ngày không hợp lệ.',
      );
    case '23505':
      return new BusinessError(
        409,
        'CONFLICT',
        'Yêu cầu trùng lặp hoặc xung đột dữ liệu.',
      );
    default:
      return null;
  }
}

/**
 * Re-verifies inside the write transaction that the calling session is still
 * active, unrevoked, unexpired, and matches the current APP_PIN_HASH fingerprint
 * (F06.2-A §1.3 / F06.3-A §2.4). Prevents a just-revoked session from committing.
 */
async function assertSessionActiveInTransaction(
  client: PoolClient,
  sessionCtx: SessionWriteContext,
): Promise<void> {
  const res = await client.query<{ id: string }>(
    `SELECT id
       FROM public.app_sessions
      WHERE token_hash = $1
        AND pin_fingerprint = $2
        AND revoked_at IS NULL
        AND expires_at > clock_timestamp()
        AND absolute_expires_at > clock_timestamp()
      FOR SHARE`,
    [sessionCtx.tokenHash, sessionCtx.pinFingerprint],
  );
  if (res.rows.length !== 1) {
    throw new BusinessSessionInvalidError();
  }
}

/**
 * Standard F07 business write transaction wrapper (§4.4):
 * 1. BEGIN + finite timeouts (lock_timeout 2s, statement_timeout 10s, idle_in_transaction 10s)
 * 2. Re-verify active session inside transaction
 * 3. Acquire documented transaction-scoped advisory lock BEFORE any business row locks
 * 4. Capture authoritative server occurred_at / vnToday after lock acquisition
 * 5. Commit atomically (or rollback both business state and lifecycle journal on any error)
 */
async function withWriteTransaction<T>(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  work: (client: PoolClient, clock: WriteClock) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '2000ms'");
    await client.query("SET LOCAL statement_timeout = '10000ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '10000ms'");

    await assertSessionActiveInTransaction(client, sessionCtx);
    const clock = await acquireBusinessWriteLock(client);
    const result = await work(client, clock);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Locks a set of folder IDs (plus their parent folders if any) in ascending ID
 * order to guarantee deterministic row-lock ordering (§4.4).
 */
async function lockFoldersWithAncestors(
  client: PoolClient,
  folderIds: ReadonlyArray<string | null>,
  lockMode: 'UPDATE' | 'SHARE',
): Promise<Map<string, FolderRow>> {
  const uniqueIds = Array.from(
    new Set(folderIds.filter((id): id is string => id !== null)),
  ).sort();

  const map = new Map<string, FolderRow>();
  if (uniqueIds.length === 0) {
    return map;
  }

  const lockClause = lockMode === 'UPDATE' ? 'FOR UPDATE' : 'FOR SHARE';
  const res = await client.query<FolderRow>(
    `SELECT ${FOLDER_COLUMNS}
       FROM public.folders
      WHERE id = ANY($1::uuid[])
      ORDER BY id ASC
      ${lockClause}`,
    [uniqueIds],
  );

  const missingParentIds: string[] = [];
  for (const row of res.rows) {
    map.set(row.id, row);
  }
  for (const row of res.rows) {
    if (row.parent_id !== null && !map.has(row.parent_id)) {
      missingParentIds.push(row.parent_id);
    }
  }

  if (missingParentIds.length > 0) {
    const sortedParents = Array.from(new Set(missingParentIds)).sort();
    const parentRes = await client.query<FolderRow>(
      `SELECT ${FOLDER_COLUMNS}
         FROM public.folders
        WHERE id = ANY($1::uuid[])
        ORDER BY id ASC
        FOR SHARE`,
      [sortedParents],
    );
    for (const parentRow of parentRes.rows) {
      map.set(parentRow.id, parentRow);
    }
  }

  return map;
}

function isFolderScopeClosed(
  folderMap: ReadonlyMap<string, FolderRow>,
  folderId: string | null,
): boolean {
  if (folderId === null) {
    return false;
  }
  const folder = folderMap.get(folderId);
  if (!folder) {
    return false;
  }
  if (folder.status === 'completed') {
    return true;
  }
  if (folder.parent_id !== null) {
    const parent = folderMap.get(folder.parent_id);
    if (parent && parent.status === 'completed') {
      return true;
    }
  }
  return false;
}

function buildFolderSnapshotContextFromMap(
  folderMap: ReadonlyMap<string, FolderRow>,
  folderId: string | null,
): FolderSnapshotContext {
  if (folderId === null) {
    return {
      folderId: null,
      folderName: null,
      rootFolderId: null,
      rootFolderName: null,
      folderType: null,
    };
  }
  const folder = folderMap.get(folderId);
  if (!folder) {
    return {
      folderId: null,
      folderName: null,
      rootFolderId: null,
      rootFolderName: null,
      folderType: null,
    };
  }
  const parent =
    folder.parent_id !== null ? (folderMap.get(folder.parent_id) ?? null) : null;
  return {
    folderId: folder.id,
    folderName: folder.name,
    rootFolderId: parent?.id ?? folder.id,
    rootFolderName: parent?.name ?? folder.name,
    folderType: folder.folder_type,
  };
}

function deriveDefaultTaskBusinessYear(
  folder: FolderRow | undefined,
  dueDate: string | null,
  vnCurrentYear: number,
): number {
  if (folder && folder.business_year !== null) {
    return Number(folder.business_year);
  }
  if (dueDate !== null) {
    return Number(dueDate.slice(0, 4));
  }
  return vnCurrentYear;
}

function deriveDefaultEventBusinessYear(
  folder: FolderRow | undefined,
  eventDate: string,
): number {
  if (folder && folder.business_year !== null) {
    return Number(folder.business_year);
  }
  return Number(eventDate.slice(0, 4));
}

export async function fetchDashboardSnapshot(
  pool: Pool,
): Promise<DashboardSnapshotDto> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '10000ms'");

    const todayRes = await client.query<{ server_today: string }>(
      `SELECT to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS server_today`,
    );
    const foldersRes = await client.query<FolderRow>(
      `SELECT ${FOLDER_COLUMNS}
         FROM public.folders
        ORDER BY created_at ASC, id ASC`,
    );
    const tasksRes = await client.query<TaskRow>(
      `SELECT ${TASK_COLUMNS}
         FROM public.tasks
        ORDER BY created_at DESC, id DESC`,
    );
    const subtasksRes = await client.query<SubtaskRow>(
      `SELECT ${SUBTASK_COLUMNS}
         FROM public.task_subtasks
        ORDER BY task_id ASC, position ASC, created_at ASC, id ASC`,
    );
    const eventsRes = await client.query<EventRow>(
      `SELECT ${EVENT_COLUMNS}
         FROM public.events
        ORDER BY event_date ASC, is_all_day DESC, start_time ASC NULLS FIRST, created_at ASC, id ASC`,
    );

    await client.query('COMMIT');
    return {
      folders: foldersRes.rows.map(mapFolderRow),
      tasks: tasksRes.rows.map(mapTaskRow),
      subtasks: subtasksRes.rows.map(mapSubtaskRow),
      events: eventsRes.rows.map(mapEventRow),
      serverToday: todayRes.rows[0].server_today,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function listFolders(pool: Pool): Promise<FolderDto[]> {
  const res = await pool.query<FolderRow>(
    `SELECT ${FOLDER_COLUMNS}
       FROM public.folders
      ORDER BY created_at ASC, id ASC`,
  );
  return res.rows.map(mapFolderRow);
}

export async function listTasks(pool: Pool): Promise<TaskDto[]> {
  const res = await pool.query<TaskRow>(
    `SELECT ${TASK_COLUMNS}
       FROM public.tasks
      ORDER BY created_at DESC, id DESC`,
  );
  return res.rows.map(mapTaskRow);
}

export async function listSubtasks(pool: Pool): Promise<TaskSubtaskDto[]> {
  const res = await pool.query<SubtaskRow>(
    `SELECT ${SUBTASK_COLUMNS}
       FROM public.task_subtasks
      ORDER BY task_id ASC, position ASC, created_at ASC, id ASC`,
  );
  return res.rows.map(mapSubtaskRow);
}

export async function listEvents(pool: Pool): Promise<CalendarEventDto[]> {
  const res = await pool.query<EventRow>(
    `SELECT ${EVENT_COLUMNS}
       FROM public.events
      ORDER BY event_date ASC, is_all_day DESC, start_time ASC NULLS FIRST, created_at ASC, id ASC`,
  );
  return res.rows.map(mapEventRow);
}

export async function createFolderInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  payload: CreateFolderPayload,
): Promise<{ created: boolean; folder: FolderDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    // §5: Check idempotency BEFORE parent/status guards so retries succeed even if parent closed later
    if (payload.clientRequestId !== null) {
      const existing = await client.query<FolderRow>(
        `SELECT ${FOLDER_COLUMNS}
           FROM public.folders
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (existing.rows.length === 1) {
        const row = existing.rows[0];
        const existingYear =
          row.business_year === null ? null : Number(row.business_year);
        const matchesPayload =
          row.name === payload.name &&
          row.parent_id === payload.parentId &&
          row.folder_type === payload.folderType &&
          existingYear === payload.businessYear &&
          row.due_date === payload.dueDate &&
          row.notes === payload.notes;
        if (!matchesPayload) {
          throw new BusinessError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'clientRequestId đã được sử dụng cho một hồ sơ khác.',
          );
        }
        return { created: false, folder: mapFolderRow(row) };
      }
    }

    let parentRow: FolderRow | null = null;
    if (payload.parentId !== null) {
      const folderMap = await lockFoldersWithAncestors(
        client,
        [payload.parentId],
        'SHARE',
      );
      const lockedParent = folderMap.get(payload.parentId);
      if (!lockedParent) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Thư mục cha không tồn tại.',
        );
      }
      if (lockedParent.parent_id !== null) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Hệ thống chỉ hỗ trợ tối đa 2 cấp thư mục (thư mục cha phải là thư mục gốc).',
        );
      }
      if (lockedParent.status === 'completed') {
        throw new BusinessError(
          409,
          'PARENT_FOLDER_COMPLETED',
          'Không thể tạo hồ sơ con dưới hồ sơ lớn đã kết thúc. Vui lòng mở lại hồ sơ lớn trước.',
        );
      }
      if (
        lockedParent.folder_type === 'thematic' &&
        payload.folderType === 'recurring'
      ) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Hồ sơ con thuộc hồ sơ chuyên đề bắt buộc phải là hồ sơ chuyên đề.',
        );
      }
      parentRow = lockedParent;
    }

    const insertRes = await client.query<FolderRow>(
      `INSERT INTO public.folders (
         name,
         parent_id,
         folder_type,
         business_year,
         status,
         completed_at,
         due_date,
         notes,
         client_request_id
       )
       VALUES ($1, $2, $3, $4, 'active', NULL, $5, $6, $7)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING ${FOLDER_COLUMNS}`,
      [
        payload.name,
        payload.parentId,
        payload.folderType,
        payload.businessYear,
        payload.dueDate,
        payload.notes,
        payload.clientRequestId,
      ],
    );

    if (insertRes.rows.length === 1) {
      const createdRow = insertRes.rows[0];
      await appendFolderLifecycleSnapshot(
        client,
        createdRow,
        parentRow,
        'created',
        null,
        clock.occurredAt,
      );
      return { created: true, folder: mapFolderRow(createdRow) };
    }

    if (payload.clientRequestId !== null) {
      const raced = await client.query<FolderRow>(
        `SELECT ${FOLDER_COLUMNS}
           FROM public.folders
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (raced.rows.length === 1) {
        return { created: false, folder: mapFolderRow(raced.rows[0]) };
      }
    }

    throw new BusinessError(500, 'INTERNAL_ERROR', 'Không thể tạo thư mục.');
  });
}

export async function updateFolderInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  folderId: string,
  payload: UpdateFolderPayload,
): Promise<FolderDto> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    const folderMap = await lockFoldersWithAncestors(
      client,
      [folderId],
      'UPDATE',
    );
    const existing = folderMap.get(folderId);
    if (!existing) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy thư mục.');
    }

    const parentRow =
      existing.parent_id !== null
        ? (folderMap.get(existing.parent_id) ?? null)
        : null;

    const nextFolderType: FolderType =
      payload.folderType ?? existing.folder_type;
    const existingYear =
      existing.business_year === null ? null : Number(existing.business_year);
    const nextBusinessYear: number | null =
      nextFolderType === 'recurring'
        ? null
        : payload.businessYear !== undefined
          ? payload.businessYear
          : existingYear;

    if (nextFolderType === 'recurring' && payload.businessYear !== undefined && payload.businessYear !== null) {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Hồ sơ thường xuyên không được gán năm nghiệp vụ cố định.',
      );
    }

    // Pure no-op short-circuit (§3.2, §3.5.1): no DB write, no journal entry
    const isNoOp =
      existing.name === payload.name &&
      existing.folder_type === nextFolderType &&
      existingYear === nextBusinessYear &&
      existing.due_date === payload.dueDate &&
      existing.notes === payload.notes;
    if (isNoOp) {
      return mapFolderRow(existing);
    }

    if (existing.status === 'completed') {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ đã kết thúc ở chế độ chỉ đọc. Vui lòng mở lại hồ sơ trước khi chỉnh sửa.',
      );
    }

    if (parentRow !== null && parentRow.status === 'completed') {
      throw new BusinessError(
        409,
        'PARENT_FOLDER_COMPLETED',
        'Hồ sơ lớn đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ lớn trước.',
      );
    }

    if (
      parentRow !== null &&
      parentRow.folder_type === 'thematic' &&
      nextFolderType === 'recurring'
    ) {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Hồ sơ con thuộc hồ sơ chuyên đề không thể chuyển sang hồ sơ thường xuyên.',
      );
    }

    if (
      existing.parent_id === null &&
      existing.folder_type === 'recurring' &&
      nextFolderType === 'thematic'
    ) {
      const recurringChildRes = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count
           FROM public.folders
          WHERE parent_id = $1
            AND folder_type = 'recurring'`,
        [folderId],
      );
      const recurringChildCount = Number(recurringChildRes.rows[0].count);
      if (recurringChildCount > 0) {
        throw new BusinessError(
          409,
          'CONFLICT',
          `Không thể chuyển sang hồ sơ chuyên đề khi còn ${recurringChildCount} hồ sơ con thường xuyên.`,
        );
      }
    }

    const updateRes = await client.query<FolderRow>(
      `UPDATE public.folders
          SET name = $2,
              folder_type = $3,
              business_year = $4,
              due_date = $5,
              notes = $6
        WHERE id = $1
        RETURNING ${FOLDER_COLUMNS}`,
      [
        folderId,
        payload.name,
        nextFolderType,
        nextBusinessYear,
        payload.dueDate,
        payload.notes,
      ],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy thư mục.');
    }

    const updated = updateRes.rows[0];
    const nameChanged = existing.name !== updated.name;
    const folderTypeChanged = existing.folder_type !== updated.folder_type;
    const businessYearChanged = existingYear !== nextBusinessYear;

    if (folderTypeChanged || businessYearChanged) {
      await appendFolderLifecycleSnapshot(
        client,
        updated,
        parentRow,
        'reclassified',
        existing.status,
        clock.occurredAt,
      );
    } else if (nameChanged) {
      await appendFolderLifecycleSnapshot(
        client,
        updated,
        parentRow,
        'snapshot_updated',
        existing.status,
        clock.occurredAt,
      );
    }

    if (nameChanged || folderTypeChanged) {
      await propagateFolderSnapshotUpdates(
        client,
        updated,
        parentRow,
        { nameChanged, folderTypeChanged },
        clock.occurredAt,
      );
    }

    return mapFolderRow(updated);
  });
}

export async function completeFolderInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  folderId: string,
): Promise<{ completed: boolean; folder: FolderDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    // Lock target folder + ancestor + all children in deterministic ascending ID order (§4.4)
    const childIdsRes = await client.query<{ id: string }>(
      `SELECT id
         FROM public.folders
        WHERE parent_id = $1
        ORDER BY id ASC`,
      [folderId],
    );
    const scopeIds = [folderId, ...childIdsRes.rows.map((r) => r.id)];
    const folderMap = await lockFoldersWithAncestors(client, scopeIds, 'UPDATE');

    const target = folderMap.get(folderId);
    if (!target) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy thư mục.');
    }

    const parentRow =
      target.parent_id !== null
        ? (folderMap.get(target.parent_id) ?? null)
        : null;

    if (target.folder_type !== 'thematic') {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Chỉ hồ sơ chuyên đề mới có thể kết thúc.',
      );
    }

    // Idempotent no-op if already completed
    if (target.status === 'completed') {
      return { completed: false, folder: mapFolderRow(target) };
    }

    if (parentRow !== null && parentRow.status === 'completed') {
      throw new BusinessError(
        409,
        'PARENT_FOLDER_COMPLETED',
        'Hồ sơ lớn đang ở trạng thái đã kết thúc.',
      );
    }

    // Re-read child folders after lock to ensure zero missed children (§4.4)
    const lockedChildrenRes = await client.query<FolderRow>(
      `SELECT ${FOLDER_COLUMNS}
         FROM public.folders
        WHERE parent_id = $1
        ORDER BY id ASC
        FOR UPDATE`,
      [folderId],
    );
    const fullScopeIds = [folderId, ...lockedChildrenRes.rows.map((r) => r.id)];

    const openChildThematicFoldersCount = lockedChildrenRes.rows.filter(
      (child) => child.status === 'active',
    ).length;

    // Lock tasks in scope ascending (FOR SHARE)
    const tasksRes = await client.query<{ id: string; status: TaskStatus }>(
      `SELECT id, status
         FROM public.tasks
        WHERE folder_id = ANY($1::uuid[])
        ORDER BY id ASC
        FOR SHARE`,
      [fullScopeIds],
    );
    const openTasksCount = tasksRes.rows.filter(
      (t) => t.status === 'not_started' || t.status === 'in_progress',
    ).length;

    const nonCancelledTaskIds = tasksRes.rows
      .filter((t) => t.status !== 'cancelled')
      .map((t) => t.id);

    let openActiveSubtasksCount = 0;
    if (nonCancelledTaskIds.length > 0) {
      const subtasksRes = await client.query<{ id: string }>(
        `SELECT id
           FROM public.task_subtasks
          WHERE task_id = ANY($1::uuid[])
            AND status = 'open'
          ORDER BY id ASC
          FOR SHARE`,
        [nonCancelledTaskIds],
      );
      openActiveSubtasksCount = subtasksRes.rows.length;
    }

    // Lock events in scope ascending (FOR SHARE)
    const eventsRes = await client.query<{ id: string; status: EventStatus }>(
      `SELECT id, status
         FROM public.events
        WHERE folder_id = ANY($1::uuid[])
        ORDER BY id ASC
        FOR SHARE`,
      [fullScopeIds],
    );
    const scheduledEventsCount = eventsRes.rows.filter(
      (e) => e.status === 'scheduled',
    ).length;

    const breakdown: FolderOpenItemsBreakdown = {
      openChildThematicFoldersCount,
      openTasksCount,
      openActiveSubtasksCount,
      scheduledEventsCount,
    };

    if (
      openChildThematicFoldersCount > 0 ||
      openTasksCount > 0 ||
      openActiveSubtasksCount > 0 ||
      scheduledEventsCount > 0
    ) {
      throw new BusinessError(
        409,
        'FOLDER_HAS_OPEN_ITEMS',
        'Không thể kết thúc hồ sơ chuyên đề khi vẫn còn mục chưa hoàn tất trong phạm vi hồ sơ.',
        { ...breakdown },
      );
    }

    const updateRes = await client.query<FolderRow>(
      `UPDATE public.folders
          SET status = 'completed',
              completed_at = $2
        WHERE id = $1
        RETURNING ${FOLDER_COLUMNS}`,
      [folderId, clock.occurredAt],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy thư mục.');
    }

    const completedRow = updateRes.rows[0];
    await appendFolderLifecycleSnapshot(
      client,
      completedRow,
      parentRow,
      'completed',
      'active',
      clock.occurredAt,
    );

    return { completed: true, folder: mapFolderRow(completedRow) };
  });
}

export async function reopenFolderInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  folderId: string,
): Promise<{ reopened: boolean; folder: FolderDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    const folderMap = await lockFoldersWithAncestors(
      client,
      [folderId],
      'UPDATE',
    );
    const target = folderMap.get(folderId);
    if (!target) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy thư mục.');
    }

    const parentRow =
      target.parent_id !== null
        ? (folderMap.get(target.parent_id) ?? null)
        : null;

    if (target.status === 'active') {
      return { reopened: false, folder: mapFolderRow(target) };
    }

    if (parentRow !== null && parentRow.status === 'completed') {
      throw new BusinessError(
        409,
        'PARENT_FOLDER_COMPLETED',
        'Hồ sơ lớn đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ lớn trước.',
      );
    }

    const updateRes = await client.query<FolderRow>(
      `UPDATE public.folders
          SET status = 'active',
              completed_at = NULL
        WHERE id = $1
        RETURNING ${FOLDER_COLUMNS}`,
      [folderId],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy thư mục.');
    }

    const reopenedRow = updateRes.rows[0];
    await appendFolderLifecycleSnapshot(
      client,
      reopenedRow,
      parentRow,
      'reopened',
      'completed',
      clock.occurredAt,
    );

    return { reopened: true, folder: mapFolderRow(reopenedRow) };
  });
}

export async function createTaskInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  payload: CreateTaskPayload,
): Promise<{ created: boolean; task: TaskDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    // §5: Check idempotency BEFORE folder-closed guards
    if (payload.clientRequestId !== null) {
      const existing = await client.query<TaskRow>(
        `SELECT ${TASK_COLUMNS}
           FROM public.tasks
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (existing.rows.length === 1) {
        const row = existing.rows[0];
        const yearMatches =
          payload.businessYear === undefined ||
          Number(row.business_year) === payload.businessYear;
        const matchesPayload =
          row.title === payload.title &&
          row.folder_id === payload.folderId &&
          row.priority === payload.priority &&
          row.due_date === payload.dueDate &&
          row.notes === payload.notes &&
          yearMatches;
        if (!matchesPayload) {
          throw new BusinessError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'clientRequestId đã được sử dụng cho một công việc khác.',
          );
        }
        return { created: false, task: mapTaskRow(row) };
      }
    }

    const folderMap = await lockFoldersWithAncestors(
      client,
      [payload.folderId],
      'SHARE',
    );
    if (payload.folderId !== null && !folderMap.has(payload.folderId)) {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Thư mục tham chiếu không tồn tại.',
      );
    }

    if (isFolderScopeClosed(folderMap, payload.folderId)) {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ gắn kết đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ trước.',
      );
    }

    const linkedFolder =
      payload.folderId !== null ? folderMap.get(payload.folderId) : undefined;
    const resolvedBusinessYear =
      payload.businessYear ??
      deriveDefaultTaskBusinessYear(
        linkedFolder,
        payload.dueDate,
        clock.vnCurrentYear,
      );

    const insertRes = await client.query<TaskRow>(
      `INSERT INTO public.tasks (
         title,
         folder_id,
         status,
         previous_status,
         priority,
         business_year,
         due_date,
         completed_at,
         completed_at_ts,
         cancelled_at,
         notes,
         client_request_id
       )
       VALUES ($1, $2, 'not_started', 'not_started', $3, $4, $5, NULL, NULL, NULL, $6, $7)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING ${TASK_COLUMNS}`,
      [
        payload.title,
        payload.folderId,
        payload.priority,
        resolvedBusinessYear,
        payload.dueDate,
        payload.notes,
        payload.clientRequestId,
      ],
    );

    if (insertRes.rows.length === 1) {
      const createdRow = insertRes.rows[0];
      const folderCtx = buildFolderSnapshotContextFromMap(
        folderMap,
        createdRow.folder_id,
      );
      await appendTaskLifecycleSnapshot(
        client,
        createdRow,
        folderCtx,
        'created',
        null,
        clock.occurredAt,
      );
      return { created: true, task: mapTaskRow(createdRow) };
    }

    if (payload.clientRequestId !== null) {
      const raced = await client.query<TaskRow>(
        `SELECT ${TASK_COLUMNS}
           FROM public.tasks
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (raced.rows.length === 1) {
        return { created: false, task: mapTaskRow(raced.rows[0]) };
      }
    }

    throw new BusinessError(500, 'INTERNAL_ERROR', 'Không thể tạo công việc.');
  });
}

export async function updateTaskInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  taskId: string,
  payload: UpdateTaskPayload,
): Promise<TaskDto> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    // Peek current folder_id so we lock source + target folders BEFORE task row (§4.4)
    const peekRes = await client.query<{ folder_id: string | null }>(
      `SELECT folder_id FROM public.tasks WHERE id = $1`,
      [taskId],
    );
    if (peekRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const folderMap = await lockFoldersWithAncestors(
      client,
      [peekRes.rows[0].folder_id, payload.folderId],
      'SHARE',
    );
    if (payload.folderId !== null && !folderMap.has(payload.folderId)) {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Thư mục tham chiếu không tồn tại.',
      );
    }

    const existingRes = await client.query<TaskRow>(
      `SELECT ${TASK_COLUMNS}
         FROM public.tasks
        WHERE id = $1
        FOR UPDATE`,
      [taskId],
    );
    if (existingRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const existing = existingRes.rows[0];
    // Re-check folder_id consistency in case changed before lock (§4.4)
    if (existing.folder_id !== peekRes.rows[0].folder_id) {
      throw new BusinessError(
        409,
        'CONCURRENT_MODIFICATION',
        'Công việc vừa được cập nhật đồng thời. Vui lòng thử lại.',
      );
    }

    const existingYear = Number(existing.business_year);
    const nextBusinessYear = payload.businessYear ?? existingYear;

    // Pure no-op short-circuit
    const isNoOp =
      existing.title === payload.title &&
      existing.folder_id === payload.folderId &&
      existing.status === payload.status &&
      existing.priority === payload.priority &&
      existing.due_date === payload.dueDate &&
      existing.notes === payload.notes &&
      existingYear === nextBusinessYear;
    if (isNoOp) {
      return mapTaskRow(existing);
    }

    if (
      isFolderScopeClosed(folderMap, existing.folder_id) ||
      isFolderScopeClosed(folderMap, payload.folderId)
    ) {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ gắn kết đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ trước.',
      );
    }

    if (existing.status === 'cancelled') {
      throw new BusinessError(
        409,
        'TASK_CANCELLED',
        'Công việc đã hủy. Vui lòng khôi phục công việc trước khi chỉnh sửa.',
      );
    }

    if (payload.status === 'done' && existing.status !== 'done') {
      const openSubRes = await client.query<{ id: string }>(
        `SELECT id
           FROM public.task_subtasks
          WHERE task_id = $1
            AND status = 'open'
          ORDER BY id ASC
          FOR SHARE`,
        [taskId],
      );
      if (openSubRes.rows.length > 0) {
        throw new BusinessError(
          409,
          'TASK_HAS_OPEN_SUBTASKS',
          `Không thể đánh dấu hoàn thành công việc lớn khi vẫn còn ${openSubRes.rows.length} công việc con chưa xong.`,
        );
      }
    }

    let nextPreviousStatus: PreviousTaskStatus = existing.previous_status;
    let nextCompletedAt: string | null = existing.completed_at;
    let nextCompletedAtTs: string | null = existing.completed_at_ts;
    let nextCancelledAt: string | null = existing.cancelled_at;

    if (payload.status === 'done') {
      if (existing.status !== 'done') {
        nextPreviousStatus = existing.status;
        nextCompletedAt = resolveCompletionDate(payload.completedOn, clock);
        nextCompletedAtTs = clock.occurredAt;
        nextCancelledAt = null;
      }
    } else if (payload.status === 'cancelled') {
      if (existing.status === 'not_started' || existing.status === 'in_progress') {
        nextPreviousStatus = existing.status;
      }
      // If existing.status === 'done', preserve OLD.previous_status (§3.3 matrix)
      nextCompletedAt = null;
      nextCompletedAtTs = null;
      nextCancelledAt = clock.occurredAt;
    } else if (payload.status === 'not_started' || payload.status === 'in_progress') {
      nextPreviousStatus = payload.status;
      nextCompletedAt = null;
      nextCompletedAtTs = null;
      nextCancelledAt = null;
    }

    const updateRes = await client.query<TaskRow>(
      `UPDATE public.tasks
          SET title = $2,
              folder_id = $3,
              status = $4,
              previous_status = $5,
              priority = $6,
              business_year = $7,
              due_date = $8,
              completed_at = $9,
              completed_at_ts = $10,
              cancelled_at = $11,
              notes = $12
        WHERE id = $1
        RETURNING ${TASK_COLUMNS}`,
      [
        taskId,
        payload.title,
        payload.folderId,
        payload.status,
        nextPreviousStatus,
        payload.priority,
        nextBusinessYear,
        payload.dueDate,
        nextCompletedAt,
        nextCompletedAtTs,
        nextCancelledAt,
        payload.notes,
      ],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const updated = updateRes.rows[0];
    const folderCtx = buildFolderSnapshotContextFromMap(
      folderMap,
      updated.folder_id,
    );

    const statusChanged = existing.status !== updated.status;
    const titleChanged = existing.title !== updated.title;
    const folderChanged = existing.folder_id !== updated.folder_id;
    const yearChanged = existingYear !== nextBusinessYear;

    let journalEventType: RuntimeLifecycleEventType | null = null;
    if (statusChanged) {
      if (updated.status === 'done') {
        journalEventType = 'completed';
      } else if (updated.status === 'cancelled') {
        journalEventType = 'cancelled';
      } else if (existing.status === 'done') {
        journalEventType = 'reopened';
      } else {
        journalEventType = 'snapshot_updated';
      }
    } else if (folderChanged || yearChanged) {
      journalEventType = 'reclassified';
    } else if (titleChanged) {
      journalEventType = 'snapshot_updated';
    }

    if (journalEventType !== null) {
      await appendTaskLifecycleSnapshot(
        client,
        updated,
        folderCtx,
        journalEventType,
        existing.status,
        clock.occurredAt,
      );
    }

    if (titleChanged || folderChanged || yearChanged || statusChanged) {
      await propagateTaskSubtaskSnapshots(
        client,
        updated,
        folderCtx,
        clock.occurredAt,
      );
    }

    return mapTaskRow(updated);
  });
}

/**
 * F08 R17.4: auto-completed parent takes the LATEST actual completion date of its
 * eligible (active, done) subtasks; falls back to the confirmation VN date for legacy rows.
 */
function latestSubtaskCompletionDate(
  activeSubs: Array<{
    status: SubtaskStatus;
    completed_on: string | null;
    completed_at: string | null;
  }>,
  fallbackVnToday: string,
): string {
  let latest: string | null = null;
  for (const sub of activeSubs) {
    if (sub.status !== 'done') {
      continue;
    }
    const on =
      sub.completed_on ?? isoDateInVietnamFromTimestamp(sub.completed_at);
    if (on !== null && (latest === null || on > latest)) {
      latest = on;
    }
  }
  return latest ?? fallbackVnToday;
}

/**
 * F08 R17.2: resolves the actual completion date. Absent -> server VN date.
 * A date after the server's VN date is rejected (never trust the client clock).
 */
function resolveCompletionDate(
  requested: string | undefined,
  clock: WriteClock,
): string {
  if (requested === undefined) {
    return clock.vnToday;
  }
  if (requested > clock.vnToday) {
    throw new BusinessError(
      400,
      'COMPLETION_DATE_FUTURE',
      'Ngày hoàn thành thực tế không được ở tương lai.',
    );
  }
  return requested;
}

export async function toggleTaskCompletionInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  taskId: string,
  options: ToggleTaskPayload = {},
): Promise<TaskDto> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    const peekRes = await client.query<{ folder_id: string | null }>(
      `SELECT folder_id FROM public.tasks WHERE id = $1`,
      [taskId],
    );
    if (peekRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const folderMap = await lockFoldersWithAncestors(
      client,
      [peekRes.rows[0].folder_id],
      'SHARE',
    );

    const existingRes = await client.query<TaskRow>(
      `SELECT ${TASK_COLUMNS}
         FROM public.tasks
        WHERE id = $1
        FOR UPDATE`,
      [taskId],
    );
    if (existingRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const existing = existingRes.rows[0];
    if (existing.folder_id !== peekRes.rows[0].folder_id) {
      throw new BusinessError(
        409,
        'CONCURRENT_MODIFICATION',
        'Công việc vừa được cập nhật đồng thời. Vui lòng thử lại.',
      );
    }

    if (isFolderScopeClosed(folderMap, existing.folder_id)) {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ gắn kết đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ trước.',
      );
    }

    if (existing.status === 'cancelled') {
      throw new BusinessError(
        409,
        'TASK_CANCELLED',
        'Công việc đã hủy không thể đánh dấu hoàn thành nhanh.',
      );
    }

    // F08 R17.3: explicit target equal to the current state is an idempotent no-op.
    if (options.completed !== undefined) {
      if (options.completed === (existing.status === 'done')) {
        return mapTaskRow(existing);
      }
    }

    const isCompleting = existing.status !== 'done';
    if (isCompleting) {
      const openSubRes = await client.query<{ id: string }>(
        `SELECT id
           FROM public.task_subtasks
          WHERE task_id = $1
            AND status = 'open'
          ORDER BY id ASC
          FOR SHARE`,
        [taskId],
      );
      if (openSubRes.rows.length > 0) {
        throw new BusinessError(
          409,
          'TASK_HAS_OPEN_SUBTASKS',
          `Không thể đánh dấu hoàn thành công việc lớn khi vẫn còn ${openSubRes.rows.length} công việc con chưa xong.`,
        );
      }
    }

    const nextStatus: TaskStatus = isCompleting ? 'done' : existing.previous_status;
    const nextPreviousStatus: PreviousTaskStatus = isCompleting
      ? (existing.status as PreviousTaskStatus)
      : existing.previous_status;
    const nextCompletedAt: string | null = isCompleting
      ? resolveCompletionDate(options.completedOn, clock)
      : null;
    const nextCompletedAtTs: string | null = isCompleting
      ? clock.occurredAt
      : null;

    const updateRes = await client.query<TaskRow>(
      `UPDATE public.tasks
          SET status = $2,
              previous_status = $3,
              completed_at = $4,
              completed_at_ts = $5
        WHERE id = $1
        RETURNING ${TASK_COLUMNS}`,
      [taskId, nextStatus, nextPreviousStatus, nextCompletedAt, nextCompletedAtTs],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const updated = updateRes.rows[0];
    const folderCtx = buildFolderSnapshotContextFromMap(
      folderMap,
      updated.folder_id,
    );
    await appendTaskLifecycleSnapshot(
      client,
      updated,
      folderCtx,
      isCompleting ? 'completed' : 'reopened',
      existing.status,
      clock.occurredAt,
    );
    await propagateTaskSubtaskSnapshots(
      client,
      updated,
      folderCtx,
      clock.occurredAt,
    );

    return mapTaskRow(updated);
  });
}

/**
 * Restores a cancelled parent task following T8 (§3.3, R09):
 * - If active subtasks == 0 or done subtasks == 0 -> restore to previous_status ('not_started' | 'in_progress')
 * - If 0 < done < active -> restore to 'in_progress' (previous_status = 'in_progress')
 * - If done == active > 0 -> TWO-STEP restore ('cancelled' -> 'in_progress' -> 'done')
 *   inside the same transaction to obey the DB trigger forbidding direct 'cancelled -> done'.
 */
export async function restoreTaskInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  taskId: string,
): Promise<{ restored: boolean; task: TaskDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    const peekRes = await client.query<{ folder_id: string | null }>(
      `SELECT folder_id FROM public.tasks WHERE id = $1`,
      [taskId],
    );
    if (peekRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const folderMap = await lockFoldersWithAncestors(
      client,
      [peekRes.rows[0].folder_id],
      'SHARE',
    );

    const existingRes = await client.query<TaskRow>(
      `SELECT ${TASK_COLUMNS}
         FROM public.tasks
        WHERE id = $1
        FOR UPDATE`,
      [taskId],
    );
    if (existingRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const existing = existingRes.rows[0];
    if (existing.folder_id !== peekRes.rows[0].folder_id) {
      throw new BusinessError(
        409,
        'CONCURRENT_MODIFICATION',
        'Công việc vừa được cập nhật đồng thời. Vui lòng thử lại.',
      );
    }

    // Idempotent no-op if not cancelled
    if (existing.status !== 'cancelled') {
      return { restored: false, task: mapTaskRow(existing) };
    }

    if (isFolderScopeClosed(folderMap, existing.folder_id)) {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ gắn kết đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ trước.',
      );
    }

    const subRes = await client.query<{
      id: string;
      status: SubtaskStatus;
      completed_on: string | null;
      completed_at: string | null;
    }>(
      `SELECT id, status, completed_on, completed_at
         FROM public.task_subtasks
        WHERE task_id = $1
        ORDER BY id ASC
        FOR SHARE`,
      [taskId],
    );
    const activeSubs = subRes.rows.filter((s) => s.status !== 'cancelled');
    const doneCount = activeSubs.filter((s) => s.status === 'done').length;

    const folderCtx = buildFolderSnapshotContextFromMap(
      folderMap,
      existing.folder_id,
    );

    if (activeSubs.length > 0 && doneCount === activeSubs.length) {
      // Step 1: cancelled -> intermediate active status (preserving previous_status)
      const step1Res = await client.query<TaskRow>(
        `UPDATE public.tasks
            SET status = 'in_progress',
                previous_status = $2,
                completed_at = NULL,
                completed_at_ts = NULL,
                cancelled_at = NULL
          WHERE id = $1
          RETURNING ${TASK_COLUMNS}`,
        [taskId, existing.previous_status],
      );
      const step1Row = step1Res.rows[0];
      await appendTaskLifecycleSnapshot(
        client,
        step1Row,
        folderCtx,
        'restored',
        'cancelled',
        clock.occurredAt,
      );

      // Step 2: intermediate active -> done (preserving previous_status per §3.3 matrix)
      const step2Res = await client.query<TaskRow>(
        `UPDATE public.tasks
            SET status = 'done',
                previous_status = $2,
                completed_at = $3,
                completed_at_ts = $4,
                cancelled_at = NULL
          WHERE id = $1
          RETURNING ${TASK_COLUMNS}`,
        [
          taskId,
          existing.previous_status,
          latestSubtaskCompletionDate(activeSubs, clock.vnToday),
          clock.occurredAt,
        ],
      );
      const finalRow = step2Res.rows[0];
      await appendTaskLifecycleSnapshot(
        client,
        finalRow,
        folderCtx,
        'completed',
        'in_progress',
        clock.occurredAt,
      );
      await propagateTaskSubtaskSnapshots(
        client,
        finalRow,
        folderCtx,
        clock.occurredAt,
      );
      return { restored: true, task: mapTaskRow(finalRow) };
    }

    const targetStatus: PreviousTaskStatus =
      doneCount > 0 && doneCount < activeSubs.length
        ? 'in_progress'
        : existing.previous_status;

    const restoreRes = await client.query<TaskRow>(
      `UPDATE public.tasks
          SET status = $2,
              previous_status = $2,
              completed_at = NULL,
              completed_at_ts = NULL,
              cancelled_at = NULL
        WHERE id = $1
        RETURNING ${TASK_COLUMNS}`,
      [taskId, targetStatus],
    );
    const restoredRow = restoreRes.rows[0];
    await appendTaskLifecycleSnapshot(
      client,
      restoredRow,
      folderCtx,
      'restored',
      'cancelled',
      clock.occurredAt,
    );
    await propagateTaskSubtaskSnapshots(
      client,
      restoredRow,
      folderCtx,
      clock.occurredAt,
    );
    return { restored: true, task: mapTaskRow(restoredRow) };
  });
}

export async function createSubtaskInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  taskId: string,
  payload: CreateSubtaskPayload,
): Promise<{ created: boolean; data: SubtaskMutationResultDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    // §5: Check idempotency BEFORE parent/folder status guards
    const existingByReqId = await client.query<SubtaskRow>(
      `SELECT ${SUBTASK_COLUMNS}
         FROM public.task_subtasks
        WHERE client_request_id = $1`,
      [payload.clientRequestId],
    );
    if (existingByReqId.rows.length === 1) {
      const subRow = existingByReqId.rows[0];
      const matchesPayload =
        subRow.task_id === taskId &&
        subRow.title === payload.title &&
        subRow.due_date === payload.dueDate &&
        subRow.notes === payload.notes &&
        Number(subRow.position) === payload.position;
      if (!matchesPayload) {
        throw new BusinessError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'clientRequestId đã được sử dụng cho một công việc con khác.',
        );
      }
      const parentRes = await client.query<TaskRow>(
        `SELECT ${TASK_COLUMNS} FROM public.tasks WHERE id = $1`,
        [subRow.task_id],
      );
      if (parentRes.rows.length !== 1) {
        throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc lớn.');
      }
      return {
        created: false,
        data: {
          subtask: mapSubtaskRow(subRow),
          parentTask: mapTaskRow(parentRes.rows[0]),
        },
      };
    }

    const peekTask = await client.query<{ folder_id: string | null }>(
      `SELECT folder_id FROM public.tasks WHERE id = $1`,
      [taskId],
    );
    if (peekTask.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc lớn.');
    }

    const folderMap = await lockFoldersWithAncestors(
      client,
      [peekTask.rows[0].folder_id],
      'SHARE',
    );

    const parentRes = await client.query<TaskRow>(
      `SELECT ${TASK_COLUMNS}
         FROM public.tasks
        WHERE id = $1
        FOR UPDATE`,
      [taskId],
    );
    if (parentRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc lớn.');
    }
    const parentTask = parentRes.rows[0];
    if (parentTask.folder_id !== peekTask.rows[0].folder_id) {
      throw new BusinessError(
        409,
        'CONCURRENT_MODIFICATION',
        'Công việc lớn vừa được cập nhật đồng thời. Vui lòng thử lại.',
      );
    }

    if (isFolderScopeClosed(folderMap, parentTask.folder_id)) {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ gắn kết đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ trước.',
      );
    }

    if (parentTask.status === 'done') {
      throw new BusinessError(
        409,
        'PARENT_TASK_COMPLETED',
        'Công việc lớn đã hoàn thành. Vui lòng mở lại công việc lớn trước khi thêm công việc con.',
      );
    }

    if (parentTask.status === 'cancelled') {
      throw new BusinessError(
        409,
        'PARENT_TASK_CANCELLED',
        'Công việc lớn đã bị hủy. Vui lòng khôi phục công việc lớn trước khi thêm công việc con.',
      );
    }

    const insertRes = await client.query<SubtaskRow>(
      `INSERT INTO public.task_subtasks (
         task_id,
         title,
         due_date,
         status,
         completed_at,
         cancelled_at,
         position,
         notes,
         client_request_id
       )
       VALUES ($1, $2, $3, 'open', NULL, NULL, $4, $5, $6)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING ${SUBTASK_COLUMNS}`,
      [
        taskId,
        payload.title,
        payload.dueDate,
        payload.position,
        payload.notes,
        payload.clientRequestId,
      ],
    );

    if (insertRes.rows.length === 1) {
      const createdSub = insertRes.rows[0];
      const folderCtx = buildFolderSnapshotContextFromMap(
        folderMap,
        parentTask.folder_id,
      );
      await appendSubtaskLifecycleSnapshot(
        client,
        createdSub,
        parentTask,
        folderCtx,
        'created',
        null,
        clock.occurredAt,
      );
      return {
        created: true,
        data: {
          subtask: mapSubtaskRow(createdSub),
          parentTask: mapTaskRow(parentTask),
        },
      };
    }

    const raced = await client.query<SubtaskRow>(
      `SELECT ${SUBTASK_COLUMNS} FROM public.task_subtasks WHERE client_request_id = $1`,
      [payload.clientRequestId],
    );
    if (raced.rows.length === 1) {
      return {
        created: false,
        data: {
          subtask: mapSubtaskRow(raced.rows[0]),
          parentTask: mapTaskRow(parentTask),
        },
      };
    }

    throw new BusinessError(500, 'INTERNAL_ERROR', 'Không thể tạo công việc con.');
  });
}

/**
 * Updates a subtask with explicit target states (T1–T4b, T1b idempotent retry no-op).
 * Never blindly toggles; atomically syncs parentTask & appends work_lifecycle_events.
 */
export async function updateSubtaskInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  subtaskId: string,
  payload: UpdateSubtaskPayload,
): Promise<SubtaskMutationResultDto> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    const peekSub = await client.query<{ task_id: string }>(
      `SELECT task_id FROM public.task_subtasks WHERE id = $1`,
      [subtaskId],
    );
    if (peekSub.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc con.');
    }

    const peekTask = await client.query<{ folder_id: string | null }>(
      `SELECT folder_id FROM public.tasks WHERE id = $1`,
      [peekSub.rows[0].task_id],
    );
    if (peekTask.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc lớn.');
    }

    // Lock order (§4.4): folders -> parent task -> subtask
    const folderMap = await lockFoldersWithAncestors(
      client,
      [peekTask.rows[0].folder_id],
      'SHARE',
    );

    const parentRes = await client.query<TaskRow>(
      `SELECT ${TASK_COLUMNS}
         FROM public.tasks
        WHERE id = $1
        FOR UPDATE`,
      [peekSub.rows[0].task_id],
    );
    if (parentRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc lớn.');
    }
    const parentTask = parentRes.rows[0];
    if (parentTask.folder_id !== peekTask.rows[0].folder_id) {
      throw new BusinessError(
        409,
        'CONCURRENT_MODIFICATION',
        'Công việc lớn vừa được cập nhật đồng thời. Vui lòng thử lại.',
      );
    }

    const subRes = await client.query<SubtaskRow>(
      `SELECT ${SUBTASK_COLUMNS}
         FROM public.task_subtasks
        WHERE id = $1
        FOR UPDATE`,
      [subtaskId],
    );
    if (subRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc con.');
    }
    const existing = subRes.rows[0];
    if (existing.task_id !== peekSub.rows[0].task_id) {
      throw new BusinessError(
        409,
        'CONCURRENT_MODIFICATION',
        'Công việc con vừa được cập nhật đồng thời. Vui lòng thử lại.',
      );
    }

    const nextTitle = payload.title ?? existing.title;
    const nextDueDate =
      payload.dueDate === undefined ? existing.due_date : payload.dueDate;
    const nextStatus: SubtaskStatus = payload.status ?? existing.status;
    const nextPosition = payload.position ?? Number(existing.position);
    const nextNotes = payload.notes ?? existing.notes;

    const isStatusOnlyPayload =
      payload.status !== undefined &&
      payload.title === undefined &&
      payload.dueDate === undefined &&
      payload.position === undefined &&
      payload.notes === undefined;

    // T1b: Idempotent retry / double-submit with matching target status returns 200 OK
    // immediately even if the first submit just auto-completed the parent task!
    if (isStatusOnlyPayload && existing.status === payload.status) {
      return {
        subtask: mapSubtaskRow(existing),
        parentTask: mapTaskRow(parentTask),
      };
    }

    // Pure no-op short-circuit
    const isNoOp =
      existing.title === nextTitle &&
      existing.due_date === nextDueDate &&
      existing.status === nextStatus &&
      Number(existing.position) === nextPosition &&
      existing.notes === nextNotes;
    if (isNoOp) {
      return {
        subtask: mapSubtaskRow(existing),
        parentTask: mapTaskRow(parentTask),
      };
    }

    if (isFolderScopeClosed(folderMap, parentTask.folder_id)) {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ gắn kết đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ trước.',
      );
    }

    if (parentTask.status === 'done') {
      throw new BusinessError(
        409,
        'PARENT_TASK_COMPLETED',
        'Công việc lớn đã hoàn thành. Vui lòng mở lại công việc lớn trước khi thay đổi công việc con.',
      );
    }

    if (parentTask.status === 'cancelled') {
      throw new BusinessError(
        409,
        'PARENT_TASK_CANCELLED',
        'Công việc lớn đã bị hủy. Vui lòng khôi phục công việc lớn trước khi thay đổi công việc con.',
      );
    }

    if (existing.status === 'cancelled' && nextStatus === 'done') {
      throw new BusinessError(
        409,
        'SUBTASK_CANCELLED',
        'Không thể chuyển công việc con trực tiếp từ Đã hủy sang Hoàn thành. Vui lòng khôi phục về Chưa xong trước.',
      );
    }

    let nextCompletedAt: string | null = existing.completed_at;
    let nextCompletedOn: string | null = existing.completed_on;
    let nextCancelledAt: string | null = existing.cancelled_at;
    if (nextStatus === 'done') {
      if (existing.status === 'done') {
        nextCompletedAt = existing.completed_at;
        nextCompletedOn = existing.completed_on;
      } else {
        nextCompletedAt = clock.occurredAt;
        nextCompletedOn = resolveCompletionDate(payload.completedOn, clock);
      }
      nextCancelledAt = null;
    } else if (nextStatus === 'open') {
      nextCompletedAt = null;
      nextCompletedOn = null;
      nextCancelledAt = null;
    } else if (nextStatus === 'cancelled') {
      nextCompletedAt = null;
      nextCompletedOn = null;
      nextCancelledAt =
        existing.status === 'cancelled'
          ? existing.cancelled_at
          : clock.occurredAt;
    }

    const updatedSubRes = await client.query<SubtaskRow>(
      `UPDATE public.task_subtasks
          SET title = $2,
              due_date = $3,
              status = $4,
              completed_at = $5,
              completed_on = $9,
              cancelled_at = $6,
              position = $7,
              notes = $8
        WHERE id = $1
        RETURNING ${SUBTASK_COLUMNS}`,
      [
        subtaskId,
        nextTitle,
        nextDueDate,
        nextStatus,
        nextCompletedAt,
        nextCancelledAt,
        nextPosition,
        nextNotes,
        nextCompletedOn,
      ],
    );
    const updatedSub = updatedSubRes.rows[0];
    const folderCtx = buildFolderSnapshotContextFromMap(
      folderMap,
      parentTask.folder_id,
    );

    const statusChanged = existing.status !== updatedSub.status;
    const titleChanged = existing.title !== updatedSub.title;

    let subEventType: RuntimeLifecycleEventType | null = null;
    if (statusChanged) {
      if (updatedSub.status === 'done') {
        subEventType = 'completed';
      } else if (updatedSub.status === 'cancelled') {
        subEventType = 'cancelled';
      } else if (existing.status === 'done') {
        subEventType = 'reopened';
      } else {
        subEventType = 'restored';
      }
    } else if (titleChanged) {
      subEventType = 'snapshot_updated';
    }

    let finalParentTask: TaskRow = parentTask;
    if (statusChanged) {
      const siblingRes = await client.query<SubtaskRow>(
        `SELECT ${SUBTASK_COLUMNS}
           FROM public.task_subtasks
          WHERE task_id = $1
          ORDER BY id ASC`,
        [parentTask.id],
      );
      const activeSubs = siblingRes.rows.filter((s) => s.status !== 'cancelled');
      const doneCount = activeSubs.filter((s) => s.status === 'done').length;

      // D-HTR-04 / R03: Auto-complete parent ONLY when |S_active| > 0 and all are done
      if (activeSubs.length > 0 && doneCount === activeSubs.length) {
        const parentUpdateRes = await client.query<TaskRow>(
          `UPDATE public.tasks
              SET status = 'done',
                  previous_status = $2,
                  completed_at = $3,
                  completed_at_ts = $4,
                  cancelled_at = NULL
            WHERE id = $1
            RETURNING ${TASK_COLUMNS}`,
          [
            parentTask.id,
            parentTask.status as PreviousTaskStatus,
            latestSubtaskCompletionDate(activeSubs, clock.vnToday),
            clock.occurredAt,
          ],
        );
        finalParentTask = parentUpdateRes.rows[0];

        if (subEventType !== null) {
          await appendSubtaskLifecycleSnapshot(
            client,
            updatedSub,
            finalParentTask,
            folderCtx,
            subEventType,
            existing.status,
            clock.occurredAt,
          );
        }
        await appendTaskLifecycleSnapshot(
          client,
          finalParentTask,
          folderCtx,
          'completed',
          parentTask.status,
          clock.occurredAt,
        );
        // Update sibling snapshots with parent_status_snapshot = 'done'
        for (const sib of siblingRes.rows) {
          if (sib.id === updatedSub.id) {
            continue;
          }
          await appendSubtaskLifecycleSnapshot(
            client,
            sib,
            finalParentTask,
            folderCtx,
            'snapshot_updated',
            sib.status,
            clock.occurredAt,
          );
        }
      } else if (
        doneCount > 0 &&
        doneCount < activeSubs.length &&
        parentTask.status === 'not_started'
      ) {
        // T1: auto-transition parent not_started -> in_progress when first subtask completes
        const parentUpdateRes = await client.query<TaskRow>(
          `UPDATE public.tasks
              SET status = 'in_progress',
                  previous_status = 'in_progress'
            WHERE id = $1
            RETURNING ${TASK_COLUMNS}`,
          [parentTask.id],
        );
        finalParentTask = parentUpdateRes.rows[0];

        if (subEventType !== null) {
          await appendSubtaskLifecycleSnapshot(
            client,
            updatedSub,
            finalParentTask,
            folderCtx,
            subEventType,
            existing.status,
            clock.occurredAt,
          );
        }
        await appendTaskLifecycleSnapshot(
          client,
          finalParentTask,
          folderCtx,
          'snapshot_updated',
          parentTask.status,
          clock.occurredAt,
        );
        for (const sib of siblingRes.rows) {
          if (sib.id === updatedSub.id) {
            continue;
          }
          await appendSubtaskLifecycleSnapshot(
            client,
            sib,
            finalParentTask,
            folderCtx,
            'snapshot_updated',
            sib.status,
            clock.occurredAt,
          );
        }
      } else if (subEventType !== null) {
        await appendSubtaskLifecycleSnapshot(
          client,
          updatedSub,
          finalParentTask,
          folderCtx,
          subEventType,
          existing.status,
          clock.occurredAt,
        );
      }
    } else if (subEventType !== null) {
      await appendSubtaskLifecycleSnapshot(
        client,
        updatedSub,
        finalParentTask,
        folderCtx,
        subEventType,
        existing.status,
        clock.occurredAt,
      );
    }

    return {
      subtask: mapSubtaskRow(updatedSub),
      parentTask: mapTaskRow(finalParentTask),
    };
  });
}

export async function createEventInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  payload: CreateEventPayload,
): Promise<{ created: boolean; event: CalendarEventDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    // §5: Check idempotency BEFORE folder-closed guards
    if (payload.clientRequestId !== null) {
      const existing = await client.query<EventRow>(
        `SELECT ${EVENT_COLUMNS}
           FROM public.events
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (existing.rows.length === 1) {
        const row = existing.rows[0];
        const yearMatches =
          payload.businessYear === undefined ||
          Number(row.business_year) === payload.businessYear;
        const matchesPayload =
          row.title === payload.title &&
          row.event_date === payload.date &&
          row.is_all_day === payload.isAllDay &&
          row.start_time === payload.startTime &&
          row.end_time === payload.endTime &&
          row.location === payload.location &&
          row.notes === payload.notes &&
          row.folder_id === payload.folderId &&
          yearMatches;
        if (!matchesPayload) {
          throw new BusinessError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'clientRequestId đã được sử dụng cho một sự kiện khác.',
          );
        }
        return { created: false, event: mapEventRow(row) };
      }
    }

    const folderMap = await lockFoldersWithAncestors(
      client,
      [payload.folderId],
      'SHARE',
    );
    if (payload.folderId !== null && !folderMap.has(payload.folderId)) {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Thư mục tham chiếu không tồn tại.',
      );
    }

    if (isFolderScopeClosed(folderMap, payload.folderId)) {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ gắn kết đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ trước.',
      );
    }

    const linkedFolder =
      payload.folderId !== null ? folderMap.get(payload.folderId) : undefined;
    const resolvedBusinessYear =
      payload.businessYear ??
      deriveDefaultEventBusinessYear(linkedFolder, payload.date);

    const insertRes = await client.query<EventRow>(
      `INSERT INTO public.events (
         title,
         event_date,
         is_all_day,
         start_time,
         end_time,
         location,
         notes,
         status,
         folder_id,
         business_year,
         cancelled_at,
         client_request_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'scheduled', $8, $9, NULL, $10)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING ${EVENT_COLUMNS}`,
      [
        payload.title,
        payload.date,
        payload.isAllDay,
        payload.startTime,
        payload.endTime,
        payload.location,
        payload.notes,
        payload.folderId,
        resolvedBusinessYear,
        payload.clientRequestId,
      ],
    );

    if (insertRes.rows.length === 1) {
      const createdRow = insertRes.rows[0];
      const folderCtx = buildFolderSnapshotContextFromMap(
        folderMap,
        createdRow.folder_id,
      );
      await appendEventLifecycleSnapshot(
        client,
        createdRow,
        folderCtx,
        'created',
        null,
        null,
        clock.occurredAt,
      );
      return { created: true, event: mapEventRow(createdRow) };
    }

    if (payload.clientRequestId !== null) {
      const raced = await client.query<EventRow>(
        `SELECT ${EVENT_COLUMNS}
           FROM public.events
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (raced.rows.length === 1) {
        return { created: false, event: mapEventRow(raced.rows[0]) };
      }
    }

    throw new BusinessError(500, 'INTERNAL_ERROR', 'Không thể tạo sự kiện.');
  });
}

export async function updateEventInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  eventId: string,
  payload: UpdateEventPayload,
): Promise<CalendarEventDto> {
  return withWriteTransaction(pool, sessionCtx, async (client, clock) => {
    const peekRes = await client.query<{ folder_id: string | null }>(
      `SELECT folder_id FROM public.events WHERE id = $1`,
      [eventId],
    );
    if (peekRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy sự kiện.');
    }

    const folderMap = await lockFoldersWithAncestors(
      client,
      [peekRes.rows[0].folder_id, payload.folderId],
      'SHARE',
    );
    if (payload.folderId !== null && !folderMap.has(payload.folderId)) {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Thư mục tham chiếu không tồn tại.',
      );
    }

    const existingRes = await client.query<EventRow>(
      `SELECT ${EVENT_COLUMNS}
         FROM public.events
        WHERE id = $1
        FOR UPDATE`,
      [eventId],
    );

    if (existingRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy sự kiện.');
    }

    const existing = existingRes.rows[0];
    if (existing.folder_id !== peekRes.rows[0].folder_id) {
      throw new BusinessError(
        409,
        'CONCURRENT_MODIFICATION',
        'Sự kiện vừa được cập nhật đồng thời. Vui lòng thử lại.',
      );
    }

    const existingYear = Number(existing.business_year);
    const nextBusinessYear = payload.businessYear ?? existingYear;

    // Pure no-op short-circuit (§3.5.1)
    const isNoOp =
      existing.title === payload.title &&
      existing.event_date === payload.date &&
      existing.is_all_day === payload.isAllDay &&
      existing.start_time === payload.startTime &&
      existing.end_time === payload.endTime &&
      existing.location === payload.location &&
      existing.notes === payload.notes &&
      existing.status === payload.status &&
      existing.folder_id === payload.folderId &&
      existingYear === nextBusinessYear;
    if (isNoOp) {
      return mapEventRow(existing);
    }

    if (
      isFolderScopeClosed(folderMap, existing.folder_id) ||
      isFolderScopeClosed(folderMap, payload.folderId)
    ) {
      throw new BusinessError(
        409,
        'FOLDER_COMPLETED',
        'Hồ sơ gắn kết đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ trước.',
      );
    }

    if (existing.status === 'cancelled' && payload.status === 'completed') {
      throw new BusinessError(
        409,
        'EVENT_CANCELLED',
        'Sự kiện đã hủy không thể chuyển trực tiếp sang Đã kết thúc. Vui lòng khôi phục về Đã lên lịch trước.',
      );
    }

    const scheduleTimeChanged =
      payload.date !== existing.event_date ||
      payload.isAllDay !== existing.is_all_day ||
      payload.startTime !== existing.start_time ||
      payload.endTime !== existing.end_time;

    if (
      (existing.status === 'completed' || existing.status === 'cancelled') &&
      scheduleTimeChanged
    ) {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Sự kiện đã kết thúc hoặc đã hủy không cho phép điều chỉnh thời gian.',
      );
    }

    const nextCancelledAt: string | null =
      payload.status === 'cancelled'
        ? existing.status === 'cancelled'
          ? existing.cancelled_at
          : clock.occurredAt
        : null;

    const updateRes = await client.query<EventRow>(
      `UPDATE public.events
          SET title = $2,
              event_date = $3,
              is_all_day = $4,
              start_time = $5,
              end_time = $6,
              location = $7,
              notes = $8,
              status = $9,
              folder_id = $10,
              business_year = $11,
              cancelled_at = $12
        WHERE id = $1
        RETURNING ${EVENT_COLUMNS}`,
      [
        eventId,
        payload.title,
        payload.date,
        payload.isAllDay,
        payload.startTime,
        payload.endTime,
        payload.location,
        payload.notes,
        payload.status,
        payload.folderId,
        nextBusinessYear,
        nextCancelledAt,
      ],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy sự kiện.');
    }

    const updated = updateRes.rows[0];
    const statusChanged = existing.status !== updated.status;
    const titleChanged = existing.title !== updated.title;
    const dateChanged = existing.event_date !== updated.event_date;
    const folderChanged = existing.folder_id !== updated.folder_id;
    const yearChanged = existingYear !== nextBusinessYear;

    let journalEventType: RuntimeLifecycleEventType | null = null;
    let nextEventCompletedAt: string | null = null;

    if (statusChanged) {
      if (updated.status === 'completed') {
        journalEventType = 'completed';
        nextEventCompletedAt = clock.occurredAt;
      } else if (updated.status === 'cancelled') {
        journalEventType = 'cancelled';
        nextEventCompletedAt = null;
      } else if (existing.status === 'completed') {
        journalEventType = 'reopened';
        nextEventCompletedAt = null;
      } else {
        // cancelled -> scheduled
        journalEventType = 'restored';
        nextEventCompletedAt = null;
      }
    } else if (folderChanged || yearChanged) {
      journalEventType = 'reclassified';
      nextEventCompletedAt =
        updated.status === 'completed'
          ? await getLatestEventCompletedAt(client, updated.id)
          : null;
    } else if (titleChanged || dateChanged) {
      journalEventType = 'snapshot_updated';
      nextEventCompletedAt =
        updated.status === 'completed'
          ? await getLatestEventCompletedAt(client, updated.id)
          : null;
    }

    if (journalEventType !== null) {
      const folderCtx =
        updated.folder_id !== null
          ? buildFolderSnapshotContextFromMap(folderMap, updated.folder_id)
          : await resolveFolderSnapshotContext(client, null);
      await appendEventLifecycleSnapshot(
        client,
        updated,
        folderCtx,
        journalEventType,
        existing.status,
        nextEventCompletedAt,
        clock.occurredAt,
      );
    }

    return mapEventRow(updated);
  });
}
