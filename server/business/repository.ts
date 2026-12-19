import type { Pool, PoolClient } from 'pg';
import type {
  CalendarEventDto,
  CreateEventPayload,
  CreateFolderPayload,
  CreateTaskPayload,
  DashboardSnapshotDto,
  EventStatus,
  FolderDto,
  PreviousTaskStatus,
  SessionWriteContext,
  TaskDto,
  TaskPriority,
  TaskStatus,
  UpdateEventPayload,
  UpdateFolderPayload,
  UpdateTaskPayload,
} from './types.ts';

export class BusinessError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'BusinessError';
    this.statusCode = statusCode;
    this.code = code;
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
  due_date: string | null;
  completed_at: string | null;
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
  created_at: string;
  updated_at: string;
}

const FOLDER_COLUMNS =
  'id, name, parent_id, due_date, notes, created_at, updated_at';
const TASK_COLUMNS =
  'id, title, folder_id, status, previous_status, priority, due_date, completed_at, notes, created_at, updated_at';
const EVENT_COLUMNS =
  'id, title, event_date, is_all_day, start_time, end_time, location, notes, status, folder_id, created_at, updated_at';

function mapFolderRow(row: FolderRow): FolderDto {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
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
    dueDate: row.due_date,
    completedAt: row.completed_at,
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

async function withWriteTransaction<T>(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '2000ms'");
    await client.query("SET LOCAL statement_timeout = '10000ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '10000ms'");

    await assertSessionActiveInTransaction(client, sessionCtx);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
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
    const eventsRes = await client.query<EventRow>(
      `SELECT ${EVENT_COLUMNS}
         FROM public.events
        ORDER BY event_date ASC, is_all_day DESC, start_time ASC NULLS FIRST, created_at ASC, id ASC`,
    );

    await client.query('COMMIT');
    return {
      folders: foldersRes.rows.map(mapFolderRow),
      tasks: tasksRes.rows.map(mapTaskRow),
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
  return withWriteTransaction(pool, sessionCtx, async (client) => {
    if (payload.clientRequestId !== null) {
      const existing = await client.query<FolderRow>(
        `SELECT ${FOLDER_COLUMNS}
           FROM public.folders
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (existing.rows.length === 1) {
        return { created: false, folder: mapFolderRow(existing.rows[0]) };
      }
    }

    if (payload.parentId !== null) {
      const parentRes = await client.query<{ id: string; parent_id: string | null }>(
        `SELECT id, parent_id
           FROM public.folders
          WHERE id = $1`,
        [payload.parentId],
      );
      if (parentRes.rows.length !== 1) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Thư mục cha không tồn tại.',
        );
      }
      if (parentRes.rows[0].parent_id !== null) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Hệ thống chỉ hỗ trợ tối đa 2 cấp thư mục (thư mục cha phải là thư mục gốc).',
        );
      }
    }

    const insertRes = await client.query<FolderRow>(
      `INSERT INTO public.folders (name, parent_id, due_date, notes, client_request_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING ${FOLDER_COLUMNS}`,
      [
        payload.name,
        payload.parentId,
        payload.dueDate,
        payload.notes,
        payload.clientRequestId,
      ],
    );

    if (insertRes.rows.length === 1) {
      return { created: true, folder: mapFolderRow(insertRes.rows[0]) };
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
  return withWriteTransaction(pool, sessionCtx, async (client) => {
    const updateRes = await client.query<FolderRow>(
      `UPDATE public.folders
          SET name = $2,
              due_date = $3,
              notes = $4
        WHERE id = $1
        RETURNING ${FOLDER_COLUMNS}`,
      [folderId, payload.name, payload.dueDate, payload.notes],
    );
    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy thư mục.');
    }
    return mapFolderRow(updateRes.rows[0]);
  });
}

export async function createTaskInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  payload: CreateTaskPayload,
): Promise<{ created: boolean; task: TaskDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client) => {
    if (payload.clientRequestId !== null) {
      const existing = await client.query<TaskRow>(
        `SELECT ${TASK_COLUMNS}
           FROM public.tasks
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (existing.rows.length === 1) {
        return { created: false, task: mapTaskRow(existing.rows[0]) };
      }
    }

    if (payload.folderId !== null) {
      const folderRes = await client.query<{ id: string }>(
        `SELECT id FROM public.folders WHERE id = $1`,
        [payload.folderId],
      );
      if (folderRes.rows.length !== 1) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Thư mục tham chiếu không tồn tại.',
        );
      }
    }

    const insertRes = await client.query<TaskRow>(
      `INSERT INTO public.tasks (
         title,
         folder_id,
         status,
         previous_status,
         priority,
         due_date,
         completed_at,
         notes,
         client_request_id
       )
       VALUES ($1, $2, 'not_started', 'not_started', $3, $4, NULL, $5, $6)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING ${TASK_COLUMNS}`,
      [
        payload.title,
        payload.folderId,
        payload.priority,
        payload.dueDate,
        payload.notes,
        payload.clientRequestId,
      ],
    );

    if (insertRes.rows.length === 1) {
      return { created: true, task: mapTaskRow(insertRes.rows[0]) };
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
  return withWriteTransaction(pool, sessionCtx, async (client) => {
    if (payload.folderId !== null) {
      const folderRes = await client.query<{ id: string }>(
        `SELECT id FROM public.folders WHERE id = $1`,
        [payload.folderId],
      );
      if (folderRes.rows.length !== 1) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Thư mục tham chiếu không tồn tại.',
        );
      }
    }

    const existingRes = await client.query<{
      status: TaskStatus;
      previous_status: PreviousTaskStatus;
      completed_at: string | null;
      vn_today: string;
    }>(
      `SELECT status,
              previous_status,
              completed_at,
              to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS vn_today
         FROM public.tasks
        WHERE id = $1
        FOR UPDATE`,
      [taskId],
    );

    if (existingRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const existing = existingRes.rows[0];
    let nextPreviousStatus: PreviousTaskStatus = existing.previous_status;
    let nextCompletedAt: string | null = existing.completed_at;

    if (payload.status === 'done') {
      if (existing.status !== 'done') {
        nextPreviousStatus = existing.status;
        nextCompletedAt = existing.vn_today;
      }
    } else {
      nextPreviousStatus = payload.status;
      nextCompletedAt = null;
    }

    const updateRes = await client.query<TaskRow>(
      `UPDATE public.tasks
          SET title = $2,
              folder_id = $3,
              status = $4,
              previous_status = $5,
              priority = $6,
              due_date = $7,
              completed_at = $8,
              notes = $9
        WHERE id = $1
        RETURNING ${TASK_COLUMNS}`,
      [
        taskId,
        payload.title,
        payload.folderId,
        payload.status,
        nextPreviousStatus,
        payload.priority,
        payload.dueDate,
        nextCompletedAt,
        payload.notes,
      ],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }
    return mapTaskRow(updateRes.rows[0]);
  });
}

export async function toggleTaskCompletionInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  taskId: string,
): Promise<TaskDto> {
  return withWriteTransaction(pool, sessionCtx, async (client) => {
    const existingRes = await client.query<{
      status: TaskStatus;
      previous_status: PreviousTaskStatus;
      vn_today: string;
    }>(
      `SELECT status,
              previous_status,
              to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS vn_today
         FROM public.tasks
        WHERE id = $1
        FOR UPDATE`,
      [taskId],
    );

    if (existingRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }

    const existing = existingRes.rows[0];
    const nextStatus: TaskStatus =
      existing.status === 'done' ? existing.previous_status : 'done';
    const nextPreviousStatus: PreviousTaskStatus =
      existing.status === 'done' ? existing.previous_status : existing.status;
    const nextCompletedAt: string | null =
      existing.status === 'done' ? null : existing.vn_today;

    const updateRes = await client.query<TaskRow>(
      `UPDATE public.tasks
          SET status = $2,
              previous_status = $3,
              completed_at = $4
        WHERE id = $1
        RETURNING ${TASK_COLUMNS}`,
      [taskId, nextStatus, nextPreviousStatus, nextCompletedAt],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy công việc.');
    }
    return mapTaskRow(updateRes.rows[0]);
  });
}

export async function createEventInDb(
  pool: Pool,
  sessionCtx: SessionWriteContext,
  payload: CreateEventPayload,
): Promise<{ created: boolean; event: CalendarEventDto }> {
  return withWriteTransaction(pool, sessionCtx, async (client) => {
    if (payload.clientRequestId !== null) {
      const existing = await client.query<EventRow>(
        `SELECT ${EVENT_COLUMNS}
           FROM public.events
          WHERE client_request_id = $1`,
        [payload.clientRequestId],
      );
      if (existing.rows.length === 1) {
        return { created: false, event: mapEventRow(existing.rows[0]) };
      }
    }

    if (payload.folderId !== null) {
      const folderRes = await client.query<{ id: string }>(
        `SELECT id FROM public.folders WHERE id = $1`,
        [payload.folderId],
      );
      if (folderRes.rows.length !== 1) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Thư mục tham chiếu không tồn tại.',
        );
      }
    }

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
         client_request_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'scheduled', $8, $9)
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
        payload.clientRequestId,
      ],
    );

    if (insertRes.rows.length === 1) {
      return { created: true, event: mapEventRow(insertRes.rows[0]) };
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
  return withWriteTransaction(pool, sessionCtx, async (client) => {
    if (payload.folderId !== null) {
      const folderRes = await client.query<{ id: string }>(
        `SELECT id FROM public.folders WHERE id = $1`,
        [payload.folderId],
      );
      if (folderRes.rows.length !== 1) {
        throw new BusinessError(
          400,
          'VALIDATION_ERROR',
          'Thư mục tham chiếu không tồn tại.',
        );
      }
    }

    const existingRes = await client.query<{
      event_date: string;
      is_all_day: boolean;
      start_time: string | null;
      end_time: string | null;
      status: EventStatus;
    }>(
      `SELECT event_date,
              is_all_day,
              start_time,
              end_time,
              status
         FROM public.events
        WHERE id = $1
        FOR UPDATE`,
      [eventId],
    );

    if (existingRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy sự kiện.');
    }

    const existing = existingRes.rows[0];
    const scheduleTimeChanged =
      payload.date !== existing.event_date ||
      payload.isAllDay !== existing.is_all_day ||
      payload.startTime !== existing.start_time ||
      payload.endTime !== existing.end_time;

    if (existing.status === 'completed' && scheduleTimeChanged) {
      throw new BusinessError(
        400,
        'VALIDATION_ERROR',
        'Sự kiện đã kết thúc không cho phép điều chỉnh thời gian.',
      );
    }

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
              folder_id = $10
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
      ],
    );

    if (updateRes.rows.length !== 1) {
      throw new BusinessError(404, 'NOT_FOUND', 'Không tìm thấy sự kiện.');
    }
    return mapEventRow(updateRes.rows[0]);
  });
}
