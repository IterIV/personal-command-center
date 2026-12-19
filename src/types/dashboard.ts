export type IsoDateString = string; // Format: YYYY-MM-DD in Asia/Ho_Chi_Minh

export type TaskStatus = 'not_started' | 'in_progress' | 'done';

export type EventStatus = 'scheduled' | 'completed';

export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low';

export type TaskFilterTab = 'today' | 'priority' | 'upcoming' | 'all';

export type KpiFilterKey = 'due_today' | 'in_progress' | 'overdue' | 'completed_week';

export type TaskSortOption = 'priority' | 'dueDate';

export type AgendaScope = 'selected_day' | 'full_week';

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  dueDate: IsoDateString | null;
  notes: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateFolderInput {
  name: string;
  parentId: string | null;
  dueDate: IsoDateString | null;
  notes: string;
}

export interface UpdateFolderInput {
  name: string;
  dueDate: IsoDateString | null;
  notes: string;
}

export interface Task {
  id: string;
  title: string;
  folderId: string | null;
  status: TaskStatus;
  previousStatus: Exclude<TaskStatus, 'done'>;
  priority: TaskPriority;
  dueDate: IsoDateString | null;
  completedAt: IsoDateString | null;
  notes: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateTaskInput {
  title: string;
  dueDate: IsoDateString | null;
  priority: TaskPriority;
  folderId: string | null;
  notes: string;
}

export interface UpdateTaskInput {
  title: string;
  status: TaskStatus;
  dueDate: IsoDateString | null;
  priority: TaskPriority;
  folderId: string | null;
  notes: string;
}

export interface FolderSelectOption {
  id: string;
  label: string;
  isChild: boolean;
}

export interface DashboardFeedback {
  entity: 'task' | 'folder' | 'event';
  action: 'created' | 'updated';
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
  createdAt: string;
  updatedAt?: string;
  folderId: string | null;
}

export type MutationResult =
  | { ok: true }
  | { ok: false; error: string };

export interface CreateEventInput {
  title: string;
  date: IsoDateString;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string;
  notes: string;
  folderId: string | null;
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
}

export interface DashboardDataset {
  folders: Folder[];
  tasks: Task[];
  events: CalendarEvent[];
}

export interface KpiMetrics {
  dueToday: number;
  completedDueToday: number;
  totalDueToday: number;
  inProgress: number;
  overdue: number;
  completedThisWeek: number;
}

export interface FolderProgress {
  folder: Folder;
  completedCount: number;
  totalCount: number;
  overdueCount: number;
  percentage: number;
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
  kind: 'task' | 'event';
  date: IsoDateString;
  title: string;
  subtitle: string;
  timeLabel?: string;
  isAllDay?: boolean;
  startTime?: string | null;
  isOverdue?: boolean;
  isDone?: boolean;
  priority?: TaskPriority;
  eventStatus?: EventStatus;
}
