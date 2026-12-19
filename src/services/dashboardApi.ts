import type {
  CalendarEvent,
  CreateEventInput,
  CreateFolderInput,
  CreateTaskInput,
  EventStatus,
  Folder,
  IsoDateString,
  Task,
  TaskPriority,
  TaskStatus,
  UpdateEventInput,
  UpdateFolderInput,
  UpdateTaskInput,
} from '../types/dashboard';

export interface DashboardSnapshot {
  folders: Folder[];
  tasks: Task[];
  events: CalendarEvent[];
  serverToday: IsoDateString;
}

export type DashboardApiErrorKind =
  | 'unauthorized'
  | 'validation'
  | 'not_found'
  | 'conflict'
  | 'csrf'
  | 'unavailable'
  | 'network';

export type DashboardApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; kind: DashboardApiErrorKind; status?: number; message: string };

const SAFE_CSRF_HEADERS: Record<string, string> = {
  'X-Requested-With': 'XMLHttpRequest',
};

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TASK_STATUSES = new Set<TaskStatus>([
  'not_started',
  'in_progress',
  'done',
]);
const VALID_PREVIOUS_STATUSES = new Set<Exclude<TaskStatus, 'done'>>([
  'not_started',
  'in_progress',
]);
const VALID_PRIORITIES = new Set<TaskPriority>([
  'urgent',
  'high',
  'normal',
  'low',
]);
const VALID_EVENT_STATUSES = new Set<EventStatus>(['scheduled', 'completed']);

export function generateClientRequestId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }

  // RFC 4122 v4 fallback using crypto.getRandomValues (e.g. non-HTTPS local test context)
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isValidFolderDto(value: unknown): value is Folder {
  if (!isPlainRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isNullableString(value.parentId) &&
    isNullableString(value.dueDate) &&
    typeof value.notes === 'string' &&
    typeof value.createdAt === 'string'
  );
}

function isValidTaskDto(value: unknown): value is Task {
  if (!isPlainRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    isNullableString(value.folderId) &&
    typeof value.status === 'string' &&
    VALID_TASK_STATUSES.has(value.status as TaskStatus) &&
    typeof value.previousStatus === 'string' &&
    VALID_PREVIOUS_STATUSES.has(
      value.previousStatus as Exclude<TaskStatus, 'done'>,
    ) &&
    typeof value.priority === 'string' &&
    VALID_PRIORITIES.has(value.priority as TaskPriority) &&
    isNullableString(value.dueDate) &&
    isNullableString(value.completedAt) &&
    typeof value.notes === 'string' &&
    typeof value.createdAt === 'string'
  );
}

function isValidCalendarEventDto(value: unknown): value is CalendarEvent {
  if (!isPlainRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.date === 'string' &&
    typeof value.isAllDay === 'boolean' &&
    isNullableString(value.startTime) &&
    isNullableString(value.endTime) &&
    typeof value.location === 'string' &&
    typeof value.notes === 'string' &&
    typeof value.status === 'string' &&
    VALID_EVENT_STATUSES.has(value.status as EventStatus) &&
    typeof value.createdAt === 'string' &&
    isNullableString(value.folderId)
  );
}

function isValidDashboardSnapshotDto(
  value: unknown,
): value is DashboardSnapshot {
  if (!isPlainRecord(value)) {
    return false;
  }
  return (
    Array.isArray(value.folders) &&
    value.folders.every(isValidFolderDto) &&
    Array.isArray(value.tasks) &&
    value.tasks.every(isValidTaskDto) &&
    Array.isArray(value.events) &&
    value.events.every(isValidCalendarEventDto) &&
    typeof value.serverToday === 'string' &&
    ISO_DATE_REGEX.test(value.serverToday)
  );
}

async function safeParseJson(
  response: Response,
): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await response.json();
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractSafeErrorMessage(
  body: Record<string, unknown> | null,
): string | null {
  if (
    body !== null &&
    typeof body.error === 'string' &&
    body.error.trim().length > 0
  ) {
    return body.error.trim();
  }
  return null;
}

function mapErrorResponse<T>(
  response: Response,
  body: Record<string, unknown> | null,
): DashboardApiResult<T> {
  const serverMessage = extractSafeErrorMessage(body);

  if (response.status === 401) {
    return {
      ok: false,
      kind: 'unauthorized',
      status: 401,
      message:
        'Phiên đăng nhập đã hết hạn hoặc đã được thu hồi. Vui lòng nhập mã PIN để tiếp tục.',
    };
  }

  if (response.status === 403) {
    return {
      ok: false,
      kind: 'csrf',
      status: 403,
      message:
        'Yêu cầu không vượt qua kiểm tra bảo mật nguồn gốc. Vui lòng tải lại trang và thử lại.',
    };
  }

  if (response.status === 400 || response.status === 413) {
    return {
      ok: false,
      kind: 'validation',
      status: response.status,
      message:
        serverMessage ??
        'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường thông tin.',
    };
  }

  if (response.status === 404) {
    return {
      ok: false,
      kind: 'not_found',
      status: 404,
      message:
        serverMessage ??
        'Bản ghi không còn tồn tại trên máy chủ. Hãy làm mới dữ liệu để đồng bộ.',
    };
  }

  if (response.status === 409) {
    return {
      ok: false,
      kind: 'conflict',
      status: 409,
      message:
        serverMessage ??
        'Xung đột dữ liệu với quy tắc nghiệp vụ. Vui lòng làm mới và thử lại.',
    };
  }

  return {
    ok: false,
    kind: 'unavailable',
    status: response.status,
    message:
      'Dịch vụ dữ liệu tạm thời không khả dụng. Vui lòng thử lại sau ít phút.',
  };
}

async function requestBusinessApi<T>(
  url: string,
  options: {
    method: 'GET' | 'POST' | 'PATCH';
    body?: Record<string, unknown>;
    signal?: AbortSignal;
  },
  validator: (value: unknown) => value is T,
): Promise<DashboardApiResult<T>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.method !== 'GET') {
    Object.assign(headers, SAFE_CSRF_HEADERS);
  }

  let serializedBody: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      body: serializedBody,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    return {
      ok: false,
      kind: 'network',
      message:
        'Không thể kết nối tới máy chủ dữ liệu. Vui lòng kiểm tra kết nối mạng và thử lại.',
    };
  }

  const parsedBody = await safeParseJson(response);

  if (!response.ok) {
    return mapErrorResponse<T>(response, parsedBody);
  }

  if (
    parsedBody === null ||
    parsedBody.ok !== true ||
    !validator(parsedBody.data)
  ) {
    return {
      ok: false,
      kind: 'unavailable',
      status: response.status,
      message:
        'Phản hồi từ máy chủ dữ liệu không đúng định dạng. Vui lòng thử lại.',
    };
  }

  return {
    ok: true,
    data: parsedBody.data,
  };
}

export async function fetchDashboardSnapshot(
  signal?: AbortSignal,
): Promise<DashboardApiResult<DashboardSnapshot>> {
  return requestBusinessApi(
    '/api/dashboard',
    { method: 'GET', signal },
    isValidDashboardSnapshotDto,
  );
}

export async function createFolderApi(
  input: CreateFolderInput,
  clientRequestId: string,
): Promise<DashboardApiResult<Folder>> {
  return requestBusinessApi(
    '/api/folders',
    {
      method: 'POST',
      body: {
        name: input.name,
        parentId: input.parentId,
        dueDate: input.dueDate,
        notes: input.notes,
        clientRequestId,
      },
    },
    isValidFolderDto,
  );
}

export async function updateFolderApi(
  folderId: string,
  input: UpdateFolderInput,
): Promise<DashboardApiResult<Folder>> {
  return requestBusinessApi(
    `/api/folders/${encodeURIComponent(folderId)}`,
    {
      method: 'PATCH',
      body: {
        name: input.name,
        dueDate: input.dueDate,
        notes: input.notes,
      },
    },
    isValidFolderDto,
  );
}

export async function createTaskApi(
  input: CreateTaskInput,
  clientRequestId: string,
): Promise<DashboardApiResult<Task>> {
  return requestBusinessApi(
    '/api/tasks',
    {
      method: 'POST',
      body: {
        title: input.title,
        dueDate: input.dueDate,
        priority: input.priority,
        folderId: input.folderId,
        notes: input.notes,
        clientRequestId,
      },
    },
    isValidTaskDto,
  );
}

export async function updateTaskApi(
  taskId: string,
  input: UpdateTaskInput,
): Promise<DashboardApiResult<Task>> {
  return requestBusinessApi(
    `/api/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      body: {
        title: input.title,
        status: input.status,
        dueDate: input.dueDate,
        priority: input.priority,
        folderId: input.folderId,
        notes: input.notes,
      },
    },
    isValidTaskDto,
  );
}

export async function toggleTaskCompletionApi(
  taskId: string,
): Promise<DashboardApiResult<Task>> {
  return requestBusinessApi(
    `/api/tasks/${encodeURIComponent(taskId)}/toggle`,
    {
      method: 'POST',
    },
    isValidTaskDto,
  );
}

export async function createEventApi(
  input: CreateEventInput,
  clientRequestId: string,
): Promise<DashboardApiResult<CalendarEvent>> {
  return requestBusinessApi(
    '/api/events',
    {
      method: 'POST',
      body: {
        title: input.title,
        date: input.date,
        isAllDay: input.isAllDay,
        startTime: input.startTime,
        endTime: input.endTime,
        location: input.location,
        notes: input.notes,
        folderId: input.folderId,
        clientRequestId,
      },
    },
    isValidCalendarEventDto,
  );
}

export async function updateEventApi(
  eventId: string,
  input: UpdateEventInput,
): Promise<DashboardApiResult<CalendarEvent>> {
  return requestBusinessApi(
    `/api/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      body: {
        title: input.title,
        date: input.date,
        isAllDay: input.isAllDay,
        startTime: input.startTime,
        endTime: input.endTime,
        location: input.location,
        notes: input.notes,
        status: input.status,
        folderId: input.folderId,
      },
    },
    isValidCalendarEventDto,
  );
}
