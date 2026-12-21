export type FolderType = 'recurring' | 'thematic';
export type FolderStatus = 'active' | 'completed';

export type TaskStatus = 'not_started' | 'in_progress' | 'done' | 'cancelled';
export type PreviousTaskStatus = 'not_started' | 'in_progress';
export type SubtaskStatus = 'open' | 'done' | 'cancelled';
export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low';
export type EventStatus = 'scheduled' | 'completed' | 'cancelled';

export interface FolderDto {
  id: string;
  name: string;
  parentId: string | null;
  folderType: FolderType;
  businessYear: number | null;
  status: FolderStatus;
  completedAt: string | null;
  dueDate: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface FolderOpenItemsBreakdown {
  openChildThematicFoldersCount: number;
  openTasksCount: number;
  openActiveSubtasksCount: number;
  scheduledEventsCount: number;
}

export interface TaskDto {
  id: string;
  title: string;
  folderId: string | null;
  status: TaskStatus;
  previousStatus: PreviousTaskStatus;
  priority: TaskPriority;
  businessYear: number;
  dueDate: string | null;
  completedAt: string | null;
  completedAtTs: string | null;
  cancelledAt: string | null;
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
  businessYear: number;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  folderId: string | null;
}

export interface TaskSubtaskDto {
  id: string;
  taskId: string;
  title: string;
  dueDate: string;
  status: SubtaskStatus;
  completedAt: string | null;
  cancelledAt: string | null;
  position: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubtaskMutationResultDto {
  subtask: TaskSubtaskDto;
  parentTask: TaskDto;
}

export interface DashboardSnapshotDto {
  folders: FolderDto[];
  tasks: TaskDto[];
  subtasks: TaskSubtaskDto[];
  events: CalendarEventDto[];
  serverToday: string;
}

export interface CreateFolderPayload {
  name: string;
  parentId: string | null;
  folderType: FolderType;
  businessYear: number | null;
  dueDate: string | null;
  notes: string;
  clientRequestId: string | null;
}

export interface UpdateFolderPayload {
  name: string;
  folderType?: FolderType;
  businessYear?: number | null;
  dueDate: string | null;
  notes: string;
}

export interface CreateTaskPayload {
  title: string;
  dueDate: string | null;
  priority: TaskPriority;
  folderId: string | null;
  businessYear?: number;
  notes: string;
  clientRequestId: string | null;
}

export interface UpdateTaskPayload {
  title: string;
  status: TaskStatus;
  dueDate: string | null;
  priority: TaskPriority;
  folderId: string | null;
  businessYear?: number;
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
  businessYear?: number;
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
  businessYear?: number;
}

export interface CreateSubtaskPayload {
  title: string;
  dueDate: string;
  notes: string;
  position: number;
  clientRequestId: string;
}

export interface UpdateSubtaskPayload {
  title?: string;
  dueDate?: string;
  status?: SubtaskStatus;
  position?: number;
  notes?: string;
}

export interface SessionWriteContext {
  tokenHash: string;
  pinFingerprint: string;
}
