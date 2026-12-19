import type {
  CreateEventPayload,
  CreateFolderPayload,
  CreateTaskPayload,
  EventStatus,
  TaskPriority,
  TaskStatus,
  UpdateEventPayload,
  UpdateFolderPayload,
  UpdateTaskPayload,
} from './types.ts';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24H_REGEX = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

const VALID_TASK_STATUSES = new Set<TaskStatus>([
  'not_started',
  'in_progress',
  'done',
]);
const VALID_TASK_PRIORITIES = new Set<TaskPriority>([
  'urgent',
  'high',
  'normal',
  'low',
]);
const VALID_EVENT_STATUSES = new Set<EventStatus>(['scheduled', 'completed']);

const ALLOWED_CREATE_FOLDER_FIELDS = new Set([
  'name',
  'parentId',
  'dueDate',
  'notes',
  'clientRequestId',
]);
const ALLOWED_UPDATE_FOLDER_FIELDS = new Set(['name', 'dueDate', 'notes']);

const ALLOWED_CREATE_TASK_FIELDS = new Set([
  'title',
  'dueDate',
  'priority',
  'folderId',
  'notes',
  'clientRequestId',
]);
const ALLOWED_UPDATE_TASK_FIELDS = new Set([
  'title',
  'status',
  'dueDate',
  'priority',
  'folderId',
  'notes',
]);

const ALLOWED_CREATE_EVENT_FIELDS = new Set([
  'title',
  'date',
  'isAllDay',
  'startTime',
  'endTime',
  'location',
  'notes',
  'folderId',
  'clientRequestId',
]);
const ALLOWED_UPDATE_EVENT_FIELDS = new Set([
  'title',
  'date',
  'isAllDay',
  'startTime',
  'endTime',
  'location',
  'notes',
  'status',
  'folderId',
]);

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rejectUnknownFields(
  record: Record<string, unknown>,
  allowedFields: ReadonlySet<string>,
): string | null {
  for (const key of Object.keys(record)) {
    if (!allowedFields.has(key)) {
      return `Trường "${key}" không được phép trong yêu cầu này.`;
    }
  }
  return null;
}

export function normalizeUuid(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed.toLowerCase();
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function isValidTime24h(value: unknown): value is string {
  return typeof value === 'string' && TIME_24H_REGEX.test(value);
}

function parseOptionalNullableUuid(
  value: unknown,
  fieldLabel: string,
): ValidationResult<string | null> {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  const normalized = normalizeUuid(value);
  if (normalized === null) {
    return { ok: false, error: `${fieldLabel} phải là UUID hợp lệ hoặc null.` };
  }
  return { ok: true, value: normalized };
}

function parseOptionalNullableDate(
  value: unknown,
  fieldLabel: string,
): ValidationResult<string | null> {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (!isValidIsoDate(value)) {
    return {
      ok: false,
      error: `${fieldLabel} phải có định dạng YYYY-MM-DD hợp lệ hoặc null.`,
    };
  }
  return { ok: true, value };
}

function parseTrimmedRequiredText(
  value: unknown,
  fieldLabel: string,
  maxLength: number,
): ValidationResult<string> {
  if (typeof value !== 'string') {
    return { ok: false, error: `${fieldLabel} phải là chuỗi ký tự.` };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: `${fieldLabel} không được để trống.` };
  }
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `${fieldLabel} không được vượt quá ${maxLength} ký tự.`,
    };
  }
  return { ok: true, value: trimmed };
}

function parseOptionalNotesOrLocation(
  value: unknown,
  fieldLabel: string,
  maxLength: number,
): ValidationResult<string> {
  if (value === undefined) {
    return { ok: true, value: '' };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: `${fieldLabel} phải là chuỗi ký tự.` };
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `${fieldLabel} không được vượt quá ${maxLength} ký tự.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateCreateFolderPayload(
  body: unknown,
): ValidationResult<CreateFolderPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_CREATE_FOLDER_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }

  const nameRes = parseTrimmedRequiredText(body.name, 'Tên thư mục', 200);
  if (!nameRes.ok) {
    return nameRes;
  }

  const parentRes = parseOptionalNullableUuid(body.parentId, 'parentId');
  if (!parentRes.ok) {
    return parentRes;
  }

  const dueDateRes = parseOptionalNullableDate(body.dueDate, 'dueDate');
  if (!dueDateRes.ok) {
    return dueDateRes;
  }

  const notesRes = parseOptionalNotesOrLocation(body.notes, 'Ghi chú', 5000);
  if (!notesRes.ok) {
    return notesRes;
  }

  const reqIdRes = parseOptionalNullableUuid(
    body.clientRequestId,
    'clientRequestId',
  );
  if (!reqIdRes.ok) {
    return reqIdRes;
  }

  return {
    ok: true,
    value: {
      name: nameRes.value,
      parentId: parentRes.value,
      dueDate: dueDateRes.value,
      notes: notesRes.value,
      clientRequestId: reqIdRes.value,
    },
  };
}

export function validateUpdateFolderPayload(
  body: unknown,
): ValidationResult<UpdateFolderPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_UPDATE_FOLDER_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }

  const nameRes = parseTrimmedRequiredText(body.name, 'Tên thư mục', 200);
  if (!nameRes.ok) {
    return nameRes;
  }

  const dueDateRes = parseOptionalNullableDate(body.dueDate, 'dueDate');
  if (!dueDateRes.ok) {
    return dueDateRes;
  }

  const notesRes = parseOptionalNotesOrLocation(body.notes, 'Ghi chú', 5000);
  if (!notesRes.ok) {
    return notesRes;
  }

  return {
    ok: true,
    value: {
      name: nameRes.value,
      dueDate: dueDateRes.value,
      notes: notesRes.value,
    },
  };
}

export function validateCreateTaskPayload(
  body: unknown,
): ValidationResult<CreateTaskPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_CREATE_TASK_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }

  const titleRes = parseTrimmedRequiredText(body.title, 'Tên công việc', 300);
  if (!titleRes.ok) {
    return titleRes;
  }

  const rawPriority = body.priority === undefined ? 'normal' : body.priority;
  if (
    typeof rawPriority !== 'string' ||
    !VALID_TASK_PRIORITIES.has(rawPriority as TaskPriority)
  ) {
    return {
      ok: false,
      error: 'Độ ưu tiên phải thuộc tập urgent, high, normal, low.',
    };
  }

  const dueDateRes = parseOptionalNullableDate(body.dueDate, 'dueDate');
  if (!dueDateRes.ok) {
    return dueDateRes;
  }

  const folderIdRes = parseOptionalNullableUuid(body.folderId, 'folderId');
  if (!folderIdRes.ok) {
    return folderIdRes;
  }

  const notesRes = parseOptionalNotesOrLocation(body.notes, 'Ghi chú', 5000);
  if (!notesRes.ok) {
    return notesRes;
  }

  const reqIdRes = parseOptionalNullableUuid(
    body.clientRequestId,
    'clientRequestId',
  );
  if (!reqIdRes.ok) {
    return reqIdRes;
  }

  return {
    ok: true,
    value: {
      title: titleRes.value,
      dueDate: dueDateRes.value,
      priority: rawPriority as TaskPriority,
      folderId: folderIdRes.value,
      notes: notesRes.value,
      clientRequestId: reqIdRes.value,
    },
  };
}

export function validateUpdateTaskPayload(
  body: unknown,
): ValidationResult<UpdateTaskPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_UPDATE_TASK_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }

  const titleRes = parseTrimmedRequiredText(body.title, 'Tên công việc', 300);
  if (!titleRes.ok) {
    return titleRes;
  }

  if (
    typeof body.status !== 'string' ||
    !VALID_TASK_STATUSES.has(body.status as TaskStatus)
  ) {
    return {
      ok: false,
      error: 'Trạng thái phải thuộc tập not_started, in_progress, done.',
    };
  }

  if (
    typeof body.priority !== 'string' ||
    !VALID_TASK_PRIORITIES.has(body.priority as TaskPriority)
  ) {
    return {
      ok: false,
      error: 'Độ ưu tiên phải thuộc tập urgent, high, normal, low.',
    };
  }

  const dueDateRes = parseOptionalNullableDate(body.dueDate, 'dueDate');
  if (!dueDateRes.ok) {
    return dueDateRes;
  }

  const folderIdRes = parseOptionalNullableUuid(body.folderId, 'folderId');
  if (!folderIdRes.ok) {
    return folderIdRes;
  }

  const notesRes = parseOptionalNotesOrLocation(body.notes, 'Ghi chú', 5000);
  if (!notesRes.ok) {
    return notesRes;
  }

  return {
    ok: true,
    value: {
      title: titleRes.value,
      status: body.status as TaskStatus,
      dueDate: dueDateRes.value,
      priority: body.priority as TaskPriority,
      folderId: folderIdRes.value,
      notes: notesRes.value,
    },
  };
}

function validateEventFields(
  record: Record<string, unknown>,
): ValidationResult<Omit<CreateEventPayload, 'clientRequestId'>> {
  const titleRes = parseTrimmedRequiredText(record.title, 'Tên sự kiện', 300);
  if (!titleRes.ok) {
    return titleRes;
  }

  if (!isValidIsoDate(record.date)) {
    return {
      ok: false,
      error: 'Ngày sự kiện (date) phải có định dạng YYYY-MM-DD hợp lệ.',
    };
  }

  if (typeof record.isAllDay !== 'boolean') {
    return { ok: false, error: 'isAllDay phải là giá trị boolean.' };
  }

  let startTime: string | null = null;
  let endTime: string | null = null;

  if (!record.isAllDay) {
    if (!isValidTime24h(record.startTime) || !isValidTime24h(record.endTime)) {
      return {
        ok: false,
        error:
          'Sự kiện theo khung giờ phải có startTime và endTime đúng định dạng HH:mm (24h).',
      };
    }
    if (record.endTime <= record.startTime) {
      return {
        ok: false,
        error: 'Giờ kết thúc (endTime) phải lớn hơn giờ bắt đầu (startTime).',
      };
    }
    startTime = record.startTime;
    endTime = record.endTime;
  }

  const locationRes = parseOptionalNotesOrLocation(
    record.location,
    'Địa điểm',
    300,
  );
  if (!locationRes.ok) {
    return locationRes;
  }

  const notesRes = parseOptionalNotesOrLocation(record.notes, 'Ghi chú', 5000);
  if (!notesRes.ok) {
    return notesRes;
  }

  const folderIdRes = parseOptionalNullableUuid(record.folderId, 'folderId');
  if (!folderIdRes.ok) {
    return folderIdRes;
  }

  return {
    ok: true,
    value: {
      title: titleRes.value,
      date: record.date,
      isAllDay: record.isAllDay,
      startTime,
      endTime,
      location: locationRes.value,
      notes: notesRes.value,
      folderId: folderIdRes.value,
    },
  };
}

export function validateCreateEventPayload(
  body: unknown,
): ValidationResult<CreateEventPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_CREATE_EVENT_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }

  const fieldsRes = validateEventFields(body);
  if (!fieldsRes.ok) {
    return fieldsRes;
  }

  const reqIdRes = parseOptionalNullableUuid(
    body.clientRequestId,
    'clientRequestId',
  );
  if (!reqIdRes.ok) {
    return reqIdRes;
  }

  return {
    ok: true,
    value: {
      ...fieldsRes.value,
      clientRequestId: reqIdRes.value,
    },
  };
}

export function validateUpdateEventPayload(
  body: unknown,
): ValidationResult<UpdateEventPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_UPDATE_EVENT_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }

  if (
    typeof body.status !== 'string' ||
    !VALID_EVENT_STATUSES.has(body.status as EventStatus)
  ) {
    return {
      ok: false,
      error: 'Trạng thái sự kiện phải là scheduled hoặc completed.',
    };
  }

  const fieldsRes = validateEventFields(body);
  if (!fieldsRes.ok) {
    return fieldsRes;
  }

  return {
    ok: true,
    value: {
      ...fieldsRes.value,
      status: body.status as EventStatus,
    },
  };
}
