import type {
  CalendarEvent,
  CreateEventInput,
  CreateFolderInput,
  CreateSubtaskInput,
  CreateTaskInput,
  EventStatus,
  Folder,
  FolderOpenItemsBreakdown,
  FolderStatus,
  FolderType,
  IsoDateString,
  PreviousTaskStatus,
  SubtaskMutationResult,
  SubtaskStatus,
  Task,
  TaskPriority,
  TaskStatus,
  TaskSubtask,
  UpdateEventInput,
  UpdateFolderInput,
  UpdateSubtaskInput,
  UpdateTaskInput,
} from '../types/dashboard';
import type { PeriodicReportDto, ReportQueryParams } from '../types/report';

export interface DashboardSnapshot {
  folders: Folder[];
  tasks: Task[];
  subtasks: TaskSubtask[];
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
  | {
      ok: false;
      kind: DashboardApiErrorKind;
      status?: number;
      code?: string;
      details?: FolderOpenItemsBreakdown;
      message: string;
    };

const SAFE_CSRF_HEADERS: Record<string, string> = {
  'X-Requested-With': 'XMLHttpRequest',
};

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_FOLDER_TYPES = new Set<FolderType>(['recurring', 'thematic']);
const VALID_FOLDER_STATUSES = new Set<FolderStatus>(['active', 'completed']);
const VALID_TASK_STATUSES = new Set<TaskStatus>([
  'not_started',
  'in_progress',
  'done',
  'cancelled',
]);
const VALID_PREVIOUS_STATUSES = new Set<PreviousTaskStatus>([
  'not_started',
  'in_progress',
]);
const VALID_SUBTASK_STATUSES = new Set<SubtaskStatus>([
  'open',
  'done',
  'cancelled',
]);
const VALID_PRIORITIES = new Set<TaskPriority>([
  'urgent',
  'high',
  'normal',
  'low',
]);
const VALID_EVENT_STATUSES = new Set<EventStatus>([
  'scheduled',
  'completed',
  'cancelled',
]);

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

function isOptionalNullableString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string';
}

function isValidYearNumber(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 2000 &&
    value <= 2100
  );
}

function isNullableYearNumber(value: unknown): value is number | null {
  return value === null || isValidYearNumber(value);
}

function isValidFolderDto(value: unknown): value is Folder {
  if (!isPlainRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isNullableString(value.parentId) &&
    typeof value.folderType === 'string' &&
    VALID_FOLDER_TYPES.has(value.folderType as FolderType) &&
    isNullableYearNumber(value.businessYear) &&
    typeof value.status === 'string' &&
    VALID_FOLDER_STATUSES.has(value.status as FolderStatus) &&
    isNullableString(value.completedAt) &&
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
    VALID_PREVIOUS_STATUSES.has(value.previousStatus as PreviousTaskStatus) &&
    typeof value.priority === 'string' &&
    VALID_PRIORITIES.has(value.priority as TaskPriority) &&
    isValidYearNumber(value.businessYear) &&
    isNullableString(value.dueDate) &&
    isNullableString(value.completedAt) &&
    isOptionalNullableString(value.completedAtTs) &&
    isOptionalNullableString(value.cancelledAt) &&
    typeof value.notes === 'string' &&
    typeof value.createdAt === 'string'
  );
}

function isValidSubtaskDto(value: unknown): value is TaskSubtask {
  if (!isPlainRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.taskId === 'string' &&
    typeof value.title === 'string' &&
    (value.dueDate === null ||
      (typeof value.dueDate === 'string' && ISO_DATE_REGEX.test(value.dueDate))) &&
    typeof value.status === 'string' &&
    VALID_SUBTASK_STATUSES.has(value.status as SubtaskStatus) &&
    isNullableString(value.completedAt) &&
    (value.completedOn === undefined ||
      value.completedOn === null ||
      (typeof value.completedOn === 'string' &&
        ISO_DATE_REGEX.test(value.completedOn))) &&
    isNullableString(value.cancelledAt) &&
    typeof value.position === 'number' &&
    typeof value.notes === 'string' &&
    typeof value.createdAt === 'string'
  );
}

function isValidSubtaskMutationResultDto(
  value: unknown,
): value is SubtaskMutationResult {
  if (!isPlainRecord(value)) {
    return false;
  }
  return isValidSubtaskDto(value.subtask) && isValidTaskDto(value.parentTask);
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
    isValidYearNumber(value.businessYear) &&
    isNullableString(value.cancelledAt) &&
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
    Array.isArray(value.subtasks) &&
    value.subtasks.every(isValidSubtaskDto) &&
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

function extractErrorCode(
  body: Record<string, unknown> | null,
): string | undefined {
  if (body !== null && typeof body.code === 'string' && body.code.length > 0) {
    return body.code;
  }
  return undefined;
}

function extractFolderOpenItemsBreakdown(
  body: Record<string, unknown> | null,
): FolderOpenItemsBreakdown | undefined {
  if (body === null || !isPlainRecord(body.details)) {
    return undefined;
  }
  const d = body.details;
  if (
    typeof d.openChildThematicFoldersCount === 'number' &&
    typeof d.openTasksCount === 'number' &&
    typeof d.openActiveSubtasksCount === 'number' &&
    typeof d.scheduledEventsCount === 'number'
  ) {
    return {
      openChildThematicFoldersCount: d.openChildThematicFoldersCount,
      openTasksCount: d.openTasksCount,
      openActiveSubtasksCount: d.openActiveSubtasksCount,
      scheduledEventsCount: d.scheduledEventsCount,
    };
  }
  return undefined;
}

function mapErrorResponse<T>(
  response: Response,
  body: Record<string, unknown> | null,
): DashboardApiResult<T> {
  const serverMessage = extractSafeErrorMessage(body);
  const code = extractErrorCode(body);
  const details = extractFolderOpenItemsBreakdown(body);

  if (response.status === 401) {
    return {
      ok: false,
      kind: 'unauthorized',
      status: 401,
      code,
      message:
        'Phiên đăng nhập đã hết hạn hoặc đã được thu hồi. Vui lòng nhập mã PIN để tiếp tục.',
    };
  }

  if (response.status === 403) {
    return {
      ok: false,
      kind: 'csrf',
      status: 403,
      code,
      message:
        'Yêu cầu không vượt qua kiểm tra bảo mật nguồn gốc. Vui lòng tải lại trang và thử lại.',
    };
  }

  if (response.status === 400 || response.status === 413) {
    return {
      ok: false,
      kind: 'validation',
      status: response.status,
      code,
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
      code,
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
      code,
      details,
      message:
        serverMessage ??
        'Xung đột dữ liệu với quy tắc nghiệp vụ. Vui lòng làm mới và thử lại.',
    };
  }

  return {
    ok: false,
    kind: 'unavailable',
    status: response.status,
    code,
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
        folderType: input.folderType,
        businessYear: input.businessYear,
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
        folderType: input.folderType,
        businessYear: input.businessYear,
        dueDate: input.dueDate,
        notes: input.notes,
      },
    },
    isValidFolderDto,
  );
}

export async function completeFolderApi(
  folderId: string,
): Promise<DashboardApiResult<Folder>> {
  return requestBusinessApi(
    `/api/folders/${encodeURIComponent(folderId)}/complete`,
    { method: 'POST' },
    isValidFolderDto,
  );
}

export async function reopenFolderApi(
  folderId: string,
): Promise<DashboardApiResult<Folder>> {
  return requestBusinessApi(
    `/api/folders/${encodeURIComponent(folderId)}/reopen`,
    { method: 'POST' },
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
        businessYear: input.businessYear,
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
        businessYear: input.businessYear,
        notes: input.notes,
        ...(input.completedOn !== undefined
          ? { completedOn: input.completedOn }
          : {}),
      },
    },
    isValidTaskDto,
  );
}

/** F08 R17.3: `completed` makes the target explicit (idempotent retry); omitted = legacy invert. */
export interface ToggleTaskOptions {
  completed?: boolean;
  completedOn?: string;
}

export async function toggleTaskCompletionApi(
  taskId: string,
  options: ToggleTaskOptions = {},
): Promise<DashboardApiResult<Task>> {
  const hasBody =
    options.completed !== undefined || options.completedOn !== undefined;
  return requestBusinessApi(
    `/api/tasks/${encodeURIComponent(taskId)}/toggle`,
    hasBody
      ? {
          method: 'POST',
          body: {
            ...(options.completed !== undefined
              ? { completed: options.completed }
              : {}),
            ...(options.completedOn !== undefined
              ? { completedOn: options.completedOn }
              : {}),
          },
        }
      : { method: 'POST' },
    isValidTaskDto,
  );
}

export async function restoreTaskApi(
  taskId: string,
): Promise<DashboardApiResult<Task>> {
  return requestBusinessApi(
    `/api/tasks/${encodeURIComponent(taskId)}/restore`,
    { method: 'POST' },
    isValidTaskDto,
  );
}

export async function createSubtaskApi(
  taskId: string,
  input: CreateSubtaskInput,
  clientRequestId: string,
): Promise<DashboardApiResult<SubtaskMutationResult>> {
  return requestBusinessApi(
    `/api/tasks/${encodeURIComponent(taskId)}/subtasks`,
    {
      method: 'POST',
      body: {
        title: input.title,
        dueDate: input.dueDate,
        notes: input.notes,
        position: input.position ?? 0,
        clientRequestId,
      },
    },
    isValidSubtaskMutationResultDto,
  );
}

export async function updateSubtaskApi(
  subtaskId: string,
  input: UpdateSubtaskInput,
): Promise<DashboardApiResult<SubtaskMutationResult>> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) {
    body.title = input.title;
  }
  if (input.dueDate !== undefined) {
    body.dueDate = input.dueDate;
  }
  if (input.status !== undefined) {
    body.status = input.status;
  }
  if (input.completedOn !== undefined) {
    body.completedOn = input.completedOn;
  }
  if (input.position !== undefined) {
    body.position = input.position;
  }
  if (input.notes !== undefined) {
    body.notes = input.notes;
  }
  return requestBusinessApi(
    `/api/subtasks/${encodeURIComponent(subtaskId)}`,
    {
      method: 'PATCH',
      body,
    },
    isValidSubtaskMutationResultDto,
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
        businessYear: input.businessYear,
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
        businessYear: input.businessYear,
      },
    },
    isValidCalendarEventDto,
  );
}

// ---------------------------------------------------------------------------
// Periodic report (F07.4 — GET /api/reports/summary, read-only)
// ---------------------------------------------------------------------------

function isCountsRecord(value: unknown): boolean {
  return (
    isPlainRecord(value) &&
    typeof value.completedTasksCount === 'number' &&
    typeof value.completedSubtasksCount === 'number' &&
    typeof value.completedEventsCount === 'number'
  );
}

function isNullableCount(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isValidPeriodicReportDto(value: unknown): value is PeriodicReportDto {
  if (!isPlainRecord(value)) {
    return false;
  }
  const { period, historyCoverage, periodResults, activeWorkSnapshot, currentFolderProgress } = value;
  if (
    !isPlainRecord(period) ||
    (period.filterKind !== 'date_range' && period.filterKind !== 'business_year') ||
    typeof period.label !== 'string' ||
    typeof period.isPastPeriod !== 'boolean' ||
    (period.filterKind === 'date_range' &&
      !(typeof period.fromDate === 'string' && typeof period.toDate === 'string')) ||
    (period.filterKind === 'business_year' &&
      !(period.fromDate === null && period.toDate === null && isValidYearNumber(period.businessYear)))
  ) {
    return false;
  }
  if (
    typeof value.asOfDate !== 'string' ||
    !ISO_DATE_REGEX.test(value.asOfDate) ||
    typeof value.reportAsOfTs !== 'string' ||
    typeof value.cutoffAt !== 'string'
  ) {
    return false;
  }
  if (
    !isPlainRecord(historyCoverage) ||
    typeof historyCoverage.includesLegacyBaseline !== 'boolean' ||
    !isNullableString(historyCoverage.legacyNotice) ||
    typeof historyCoverage.historyStartDate !== 'string'
  ) {
    return false;
  }
  if (!isPlainRecord(periodResults) || !isPlainRecord(periodResults.summary)) {
    return false;
  }
  const summary = periodResults.summary;
  if (
    !isCountsRecord(summary) ||
    !isNullableCount(summary.scheduledEventsInPeriodCount) ||
    !isNullableCount(summary.cancelledEventsInPeriodCount) ||
    !isNullableCount(summary.lateConfirmedEventsCount)
  ) {
    return false;
  }
  const details = periodResults.details;
  if (
    !Array.isArray(periodResults.byFolder) ||
    !isPlainRecord(periodResults.unassigned) ||
    !isCountsRecord(periodResults.unassigned.counts) ||
    !isPlainRecord(details) ||
    !Array.isArray(details.completedTasks) ||
    !Array.isArray(details.completedSubtasks) ||
    !Array.isArray(details.events) ||
    !Array.isArray(details.lateConfirmedEvents)
  ) {
    return false;
  }
  return (
    isPlainRecord(activeWorkSnapshot) &&
    typeof activeWorkSnapshot.inProgressTasksCount === 'number' &&
    typeof activeWorkSnapshot.openOverdueLeafCount === 'number' &&
    Array.isArray(activeWorkSnapshot.inProgressTasks) &&
    Array.isArray(activeWorkSnapshot.overdueLeafItems) &&
    isPlainRecord(currentFolderProgress) &&
    typeof currentFolderProgress.asOfDate === 'string' &&
    Array.isArray(currentFolderProgress.nodes)
  );
}

export function buildReportQueryString(query: ReportQueryParams): string {
  const params = new URLSearchParams();
  params.set('periodType', query.periodType);
  if (query.from !== undefined) params.set('from', query.from);
  if (query.to !== undefined) params.set('to', query.to);
  if (query.businessYear !== undefined) params.set('businessYear', String(query.businessYear));
  if (query.yearMode !== undefined) params.set('yearMode', query.yearMode);
  if (query.folderId !== undefined) params.set('folderId', query.folderId);
  if (query.folderType !== undefined && query.folderType !== 'all') {
    params.set('folderType', query.folderType);
  }
  if (query.includeCompletedFolders === false) {
    params.set('includeCompletedFolders', 'false');
  }
  return params.toString();
}

export async function fetchPeriodicReportApi(
  query: ReportQueryParams,
  signal?: AbortSignal,
): Promise<DashboardApiResult<PeriodicReportDto>> {
  return requestBusinessApi(
    `/api/reports/summary?${buildReportQueryString(query)}`,
    { method: 'GET', signal },
    isValidPeriodicReportDto,
  );
}
