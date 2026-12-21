export type IsoDateString = string; // Format: YYYY-MM-DD in Asia/Ho_Chi_Minh

export type FolderType = 'recurring' | 'thematic';

export type FolderStatus = 'active' | 'completed';

export type BusinessYearFilter = number | 'all';

export type TaskStatus = 'not_started' | 'in_progress' | 'done' | 'cancelled';

export type PreviousTaskStatus = 'not_started' | 'in_progress';

export type SubtaskStatus = 'open' | 'done' | 'cancelled';

export type EventStatus = 'scheduled' | 'completed' | 'cancelled';

export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low';

export type TaskFilterTab = 'today' | 'priority' | 'upcoming' | 'all';

export type KpiFilterKey = 'due_today' | 'in_progress' | 'overdue' | 'completed_week';

export type TaskSortOption = 'priority' | 'dueDate';

export type AgendaScope = 'selected_day' | 'full_week';

export interface FolderOpenItemsBreakdown {
  openChildThematicFoldersCount: number;
  openTasksCount: number;
  openActiveSubtasksCount: number;
  scheduledEventsCount: number;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  folderType: FolderType;
  businessYear: number | null;
  status: FolderStatus;
  completedAt: string | null;
  dueDate: IsoDateString | null;
  notes: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateFolderInput {
  name: string;
  parentId: string | null;
  folderType: FolderType;
  businessYear: number | null;
  dueDate: IsoDateString | null;
  notes: string;
}

export interface UpdateFolderInput {
  name: string;
  folderType: FolderType;
  businessYear: number | null;
  dueDate: IsoDateString | null;
  notes: string;
}

export interface Task {
  id: string;
  title: string;
  folderId: string | null;
  status: TaskStatus;
  previousStatus: PreviousTaskStatus;
  priority: TaskPriority;
  businessYear: number;
  dueDate: IsoDateString | null;
  completedAt: IsoDateString | null;
  completedAtTs?: string | null;
  cancelledAt?: string | null;
  notes: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateTaskInput {
  title: string;
  dueDate: IsoDateString | null;
  priority: TaskPriority;
  folderId: string | null;
  businessYear: number;
  notes: string;
}

export interface TaskSubtask {
  id: string;
  taskId: string;
  title: string;
  dueDate: IsoDateString;
  status: SubtaskStatus;
  completedAt: string | null;
  cancelledAt: string | null;
  position: number;
  notes: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateSubtaskInput {
  title: string;
  dueDate: IsoDateString;
  notes: string;
  position?: number;
}

export interface UpdateSubtaskInput {
  title?: string;
  dueDate?: IsoDateString;
  status?: SubtaskStatus;
  position?: number;
  notes?: string;
}

export interface SubtaskMutationResult {
  subtask: TaskSubtask;
  parentTask: Task;
}

export interface TaskProgressSummary {
  activeCount: number;
  doneCount: number;
  openCount: number;
  cancelledCount: number;
  percentage: number;
  hasOpenSubtasks: boolean;
}

export interface TaskDisplayUnit {
  kind: 'task' | 'subtask';
  unitKey: string;
  task: Task;
  subtask?: TaskSubtask;
  isDone: boolean;
  isOverdue: boolean;
  isParentOverdueSafeguard: boolean;
  dueDate: IsoDateString | null;
}

export interface UpdateTaskInput {
  title: string;
  status: TaskStatus;
  dueDate: IsoDateString | null;
  priority: TaskPriority;
  folderId: string | null;
  businessYear: number;
  notes: string;
}

export interface FolderSelectOption {
  id: string;
  label: string;
  isChild: boolean;
  folderType: FolderType;
  businessYear: number | null;
  status: FolderStatus;
  isClosedScope: boolean;
}

export interface DashboardFeedback {
  entity: 'task' | 'subtask' | 'folder' | 'event';
  action: 'created' | 'updated' | 'completed' | 'reopened' | 'cancelled' | 'restored';
  itemId: string;
  itemTitle: string;
  isVisibleInCurrentFilter: boolean;
  targetDate?: IsoDateString;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: IsoDateString;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string;
  notes: string;
  status: EventStatus;
  businessYear: number;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt?: string;
  folderId: string | null;
}

export type MutationResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      code?: string;
      details?: FolderOpenItemsBreakdown;
    };

export interface CreateEventInput {
  title: string;
  date: IsoDateString;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string;
  notes: string;
  folderId: string | null;
  businessYear: number;
}

export interface UpdateEventInput {
  title: string;
  date: IsoDateString;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string;
  notes: string;
  status: EventStatus;
  folderId: string | null;
  businessYear: number;
}

export interface DashboardDataset {
  folders: Folder[];
  tasks: Task[];
  subtasks: TaskSubtask[];
  events: CalendarEvent[];
}

export interface KpiMetrics {
  dueToday: number;
  completedDueToday: number;
  totalDueToday: number;
  inProgress: number;
  overdue: number;
  completedThisWeek: number;
  completedSubtasksThisWeek: number;
}

export interface FolderProgress {
  folder: Folder;
  completedCount: number;
  totalCount: number;
  overdueCount: number;
  percentage: number;
  completedSubtaskCount: number;
  activeSubtaskCount: number;
  completedEventCount: number;
  activeEventCount: number;
  children: FolderProgress[];
}

export interface CalendarDaySummary {
  date: IsoDateString;
  dayShortLabel: string;
  dayNumber: string;
  isToday: boolean;
  isSelected: boolean;
  taskCount: number;
  overdueTaskCount: number;
  eventCount: number;
  totalCount: number;
}

export interface AgendaItem {
  id: string;
  kind: 'task' | 'subtask' | 'event';
  parentTaskId?: string;
  date: IsoDateString;
  title: string;
  subtitle: string;
  timeLabel?: string;
  isAllDay?: boolean;
  startTime?: string | null;
  isOverdue?: boolean;
  isDone?: boolean;
  isParentOverdueSafeguard?: boolean;
  priority?: TaskPriority;
  eventStatus?: EventStatus;
}
