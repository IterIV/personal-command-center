export type TaskStatus = 'not_started' | 'in_progress' | 'done';
export type PreviousTaskStatus = Exclude<TaskStatus, 'done'>;
export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low';
export type EventStatus = 'scheduled' | 'completed';

export interface FolderDto {
  id: string;
  name: string;
  parentId: string | null;
  dueDate: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDto {
  id: string;
  title: string;
  folderId: string | null;
  status: TaskStatus;
  previousStatus: PreviousTaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  completedAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEventDto {
  id: string;
  title: string;
  date: string;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string;
  notes: string;
  status: EventStatus;
  createdAt: string;
  updatedAt: string;
  folderId: string | null;
}

export interface DashboardSnapshotDto {
  folders: FolderDto[];
  tasks: TaskDto[];
  events: CalendarEventDto[];
  serverToday: string;
}

export interface CreateFolderPayload {
  name: string;
  parentId: string | null;
  dueDate: string | null;
  notes: string;
  clientRequestId: string | null;
}

export interface UpdateFolderPayload {
  name: string;
  dueDate: string | null;
  notes: string;
}

export interface CreateTaskPayload {
  title: string;
  dueDate: string | null;
  priority: TaskPriority;
  folderId: string | null;
  notes: string;
  clientRequestId: string | null;
}

export interface UpdateTaskPayload {
  title: string;
  status: TaskStatus;
  dueDate: string | null;
  priority: TaskPriority;
  folderId: string | null;
  notes: string;
}

export interface CreateEventPayload {
  title: string;
  date: string;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string;
  notes: string;
  folderId: string | null;
  clientRequestId: string | null;
}

export interface UpdateEventPayload {
  title: string;
  date: string;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string;
  notes: string;
  status: EventStatus;
  folderId: string | null;
}

export interface SessionWriteContext {
  tokenHash: string;
  pinFingerprint: string;
}
