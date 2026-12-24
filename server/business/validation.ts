import type {
  CreateEventPayload,
  CreateFolderPayload,
  CreateSubtaskPayload,
  CreateTaskPayload,
  EventStatus,
  FolderType,
  SubtaskStatus,
  TaskPriority,
  TaskStatus,
  ToggleTaskPayload,
  UpdateEventPayload,
  UpdateFolderPayload,
  UpdateSubtaskPayload,
  UpdateTaskPayload,
} from './types.ts';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24H_REGEX = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

const MIN_BUSINESS_YEAR = 2000;
const MAX_BUSINESS_YEAR = 2100;

const VALID_FOLDER_TYPES = new Set<FolderType>(['recurring', 'thematic']);
const VALID_TASK_STATUSES = new Set<TaskStatus>([
  'not_started',
  'in_progress',
  'done',
  'cancelled',
]);
const VALID_SUBTASK_STATUSES = new Set<SubtaskStatus>([
  'open',
  'done',
  'cancelled',
]);
const VALID_TASK_PRIORITIES = new Set<TaskPriority>([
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

const ALLOWED_CREATE_FOLDER_FIELDS = new Set([
  'name',
  'parentId',
  'folderType',
  'businessYear',
  'dueDate',
  'notes',
  'clientRequestId',
]);
const ALLOWED_UPDATE_FOLDER_FIELDS = new Set([
  'name',
  'folderType',
  'businessYear',
  'dueDate',
  'notes',
]);

const ALLOWED_CREATE_TASK_FIELDS = new Set([
  'title',
  'dueDate',
  'priority',
  'folderId',
  'businessYear',
  'notes',
  'clientRequestId',
]);
const ALLOWED_UPDATE_TASK_FIELDS = new Set([
  'completedOn',
  'title',
  'status',
  'dueDate',
  'priority',
  'folderId',
  'businessYear',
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
  'businessYear',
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
  'businessYear',
]);

const ALLOWED_CREATE_SUBTASK_FIELDS = new Set([
  'title',
  'dueDate',
  'notes',
  'position',
  'clientRequestId',
]);
const ALLOWED_TOGGLE_TASK_FIELDS = new Set(['completed', 'completedOn']);
const ALLOWED_UPDATE_SUBTASK_FIELDS = new Set([
  'title',
  'dueDate',
  'completedOn',
  'status',
  'position',
  'notes',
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

export function isValidBusinessYear(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_BUSINESS_YEAR &&
    value <= MAX_BUSINESS_YEAR
  );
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

function parseOptionalBusinessYear(
  value: unknown,
): ValidationResult<number | undefined> {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (!isValidBusinessYear(value)) {
    return {
      ok: false,
      error: `Năm nghiệp vụ phải là số nguyên từ ${MIN_BUSINESS_YEAR} đến ${MAX_BUSINESS_YEAR}.`,
    };
  }
  return { ok: true, value };
}

function parseOptionalNullableBusinessYear(
  value: unknown,
): ValidationResult<number | null | undefined> {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (value === null) {
    return { ok: true, value: null };
  }
  if (!isValidBusinessYear(value)) {
    return {
      ok: false,
      error: `Năm nghiệp vụ phải là số nguyên từ ${MIN_BUSINESS_YEAR} đến ${MAX_BUSINESS_YEAR} hoặc null.`,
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

  const rawFolderType =
    body.folderType === undefined ? 'recurring' : body.folderType;
  if (
    typeof rawFolderType !== 'string' ||
    !VALID_FOLDER_TYPES.has(rawFolderType as FolderType)
  ) {
    return {
      ok: false,
      error: 'Loại hồ sơ (folderType) phải là recurring hoặc thematic.',
    };
  }
  const folderType = rawFolderType as FolderType;

  const yearRes = parseOptionalNullableBusinessYear(body.businessYear);
  if (!yearRes.ok) {
    return yearRes;
  }
  const businessYear = yearRes.value === undefined ? null : yearRes.value;

  if (folderType === 'recurring' && businessYear !== null) {
    return {
      ok: false,
      error: 'Hồ sơ thường xuyên không được gán năm nghiệp vụ cố định (businessYear phải là null).',
    };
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
      folderType,
      businessYear,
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

  let folderType: FolderType | undefined;
  if (body.folderType !== undefined) {
    if (
      typeof body.folderType !== 'string' ||
      !VALID_FOLDER_TYPES.has(body.folderType as FolderType)
    ) {
      return {
        ok: false,
        error: 'Loại hồ sơ (folderType) phải là recurring hoặc thematic.',
      };
    }
    folderType = body.folderType as FolderType;
  }

  const yearRes = parseOptionalNullableBusinessYear(body.businessYear);
  if (!yearRes.ok) {
    return yearRes;
  }

  if (
    folderType === 'recurring' &&
    yearRes.value !== undefined &&
    yearRes.value !== null
  ) {
    return {
      ok: false,
      error: 'Hồ sơ thường xuyên không được gán năm nghiệp vụ cố định (businessYear phải là null).',
    };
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
      folderType,
      businessYear: yearRes.value,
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

  const yearRes = parseOptionalBusinessYear(body.businessYear);
  if (!yearRes.ok) {
    return yearRes;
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
      businessYear: yearRes.value,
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
      error: 'Trạng thái phải thuộc tập not_started, in_progress, done, cancelled.',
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

  const yearRes = parseOptionalBusinessYear(body.businessYear);
  if (!yearRes.ok) {
    return yearRes;
  }

  const notesRes = parseOptionalNotesOrLocation(body.notes, 'Ghi chú', 5000);
  if (!notesRes.ok) {
    return notesRes;
  }

  let completedOnValue: string | undefined;
  if (body.completedOn !== undefined) {
    if (!isValidIsoDate(body.completedOn)) {
      return {
        ok: false,
        error: 'Ngày hoàn thành thực tế (completedOn) phải đúng định dạng YYYY-MM-DD.',
      };
    }
    completedOnValue = body.completedOn;
  }

  return {
    ok: true,
    value: {
      title: titleRes.value,
      status: body.status as TaskStatus,
      dueDate: dueDateRes.value,
      priority: body.priority as TaskPriority,
      folderId: folderIdRes.value,
      businessYear: yearRes.value,
      notes: notesRes.value,
      ...(completedOnValue !== undefined ? { completedOn: completedOnValue } : {}),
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

  const yearRes = parseOptionalBusinessYear(record.businessYear);
  if (!yearRes.ok) {
    return yearRes;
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
      businessYear: yearRes.value,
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
      error: 'Trạng thái sự kiện phải là scheduled, completed hoặc cancelled.',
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

export function validateCreateSubtaskPayload(
  body: unknown,
): ValidationResult<CreateSubtaskPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_CREATE_SUBTASK_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }

  const titleRes = parseTrimmedRequiredText(body.title, 'Tên công việc con', 300);
  if (!titleRes.ok) {
    return titleRes;
  }

  // F08 R17.5: a subtask may have no deadline (absent / null).
  let subtaskDueDate: string | null = null;
  if (body.dueDate !== undefined && body.dueDate !== null) {
    if (!isValidIsoDate(body.dueDate)) {
      return {
        ok: false,
        error: 'Thời hạn công việc con (dueDate) phải đúng định dạng YYYY-MM-DD hoặc để trống.',
      };
    }
    subtaskDueDate = body.dueDate;
  }

  const notesRes = parseOptionalNotesOrLocation(body.notes, 'Ghi chú', 2000);
  if (!notesRes.ok) {
    return notesRes;
  }

  let position = 0;
  if (body.position !== undefined) {
    if (
      typeof body.position !== 'number' ||
      !Number.isInteger(body.position) ||
      body.position < 0
    ) {
      return { ok: false, error: 'Thứ tự (position) phải là số nguyên >= 0.' };
    }
    position = body.position;
  }

  const clientRequestId = normalizeUuid(body.clientRequestId);
  if (clientRequestId === null) {
    return {
      ok: false,
      error: 'clientRequestId là bắt buộc và phải đúng định dạng UUID.',
    };
  }

  return {
    ok: true,
    value: {
      title: titleRes.value,
      dueDate: subtaskDueDate,
      notes: notesRes.value,
      position,
      clientRequestId,
    },
  };
}

export function validateUpdateSubtaskPayload(
  body: unknown,
): ValidationResult<UpdateSubtaskPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_UPDATE_SUBTASK_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }

  const keys = Object.keys(body);
  if (keys.length === 0) {
    return {
      ok: false,
      error: 'Yêu cầu cập nhật công việc con phải có ít nhất một trường.',
    };
  }

  const result: UpdateSubtaskPayload = {};

  if (body.title !== undefined) {
    const titleRes = parseTrimmedRequiredText(
      body.title,
      'Tên công việc con',
      300,
    );
    if (!titleRes.ok) {
      return titleRes;
    }
    result.title = titleRes.value;
  }

  if (body.dueDate !== undefined) {
    if (body.dueDate === null) {
      result.dueDate = null;
    } else if (!isValidIsoDate(body.dueDate)) {
      return {
        ok: false,
        error: 'Thời hạn công việc con (dueDate) phải đúng định dạng YYYY-MM-DD hoặc để trống.',
      };
    } else {
      result.dueDate = body.dueDate;
    }
  }

  if (body.completedOn !== undefined) {
    if (!isValidIsoDate(body.completedOn)) {
      return {
        ok: false,
        error: 'Ngày hoàn thành thực tế (completedOn) phải đúng định dạng YYYY-MM-DD.',
      };
    }
    result.completedOn = body.completedOn;
  }

  if (body.status !== undefined) {
    if (
      typeof body.status !== 'string' ||
      !VALID_SUBTASK_STATUSES.has(body.status as SubtaskStatus)
    ) {
      return {
        ok: false,
        error: 'Trạng thái công việc con phải là open, done hoặc cancelled.',
      };
    }
    result.status = body.status as SubtaskStatus;
  }

  if (body.position !== undefined) {
    if (
      typeof body.position !== 'number' ||
      !Number.isInteger(body.position) ||
      body.position < 0
    ) {
      return { ok: false, error: 'Thứ tự (position) phải là số nguyên >= 0.' };
    }
    result.position = body.position;
  }

  if (body.notes !== undefined) {
    const notesRes = parseOptionalNotesOrLocation(body.notes, 'Ghi chú', 2000);
    if (!notesRes.ok) {
      return notesRes;
    }
    result.notes = notesRes.value;
  }

  return { ok: true, value: result };
}

/**
 * F08 R17.3: optional body for POST /tasks/:id/toggle. An empty/absent body keeps the
 * legacy invert behaviour; `completed` makes the target explicit (idempotent retry).
 */
export function validateToggleTaskPayload(
  body: unknown,
): ValidationResult<ToggleTaskPayload> {
  if (body === undefined || body === null) {
    return { ok: true, value: {} };
  }
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Payload phải là đối tượng JSON.' };
  }
  const unknownError = rejectUnknownFields(body, ALLOWED_TOGGLE_TASK_FIELDS);
  if (unknownError !== null) {
    return { ok: false, error: unknownError };
  }
  const value: ToggleTaskPayload = {};
  if (body.completed !== undefined) {
    if (typeof body.completed !== 'boolean') {
      return { ok: false, error: 'Trường completed phải là true hoặc false.' };
    }
    value.completed = body.completed;
  }
  if (body.completedOn !== undefined) {
    if (!isValidIsoDate(body.completedOn)) {
      return {
        ok: false,
        error: 'Ngày hoàn thành thực tế (completedOn) phải đúng định dạng YYYY-MM-DD.',
      };
    }
    value.completedOn = body.completedOn;
  }
  return { ok: true, value };
}
