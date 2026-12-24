import { businessYearOf } from '../utils/businessCalendar.ts';
import type {
  AgendaItem,
  AgendaScope,
  BusinessYearFilter,
  CalendarDaySummary,
  CalendarEvent,
  CalendarTaskEntry,
  EventStatus,
  Folder,
  FolderProgress,
  FolderSelectOption,
  FolderStatus,
  FolderType,
  IsoDateString,
  KpiFilterKey,
  KpiMetrics,
  SubtaskStatus,
  Task,
  TaskDisplayUnit,
  TaskFilterTab,
  TaskPriority,
  TaskProgressSummary,
  TaskSortOption,
  TaskStatus,
  TaskSubtask,
} from '../types/dashboard';
import {
  addDays,
  formatDayNumber,
  getShortWeekdayLabel,
  getTodayIsoInVietnam,
  getWeekDates,
  getWeekStartMonday,
  isDateInRange,
} from '../utils/dateUtils.ts';

export const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  urgent: 'Khẩn',
  high: 'Cao',
  normal: 'Bình thường',
  low: 'Thấp',
};

export const STATUS_LABEL: Record<TaskStatus, string> = {
  not_started: 'Chưa bắt đầu',
  in_progress: 'Đang xử lý',
  done: 'Hoàn thành',
  cancelled: 'Đã hủy',
};

export const SUBTASK_STATUS_LABEL: Record<SubtaskStatus, string> = {
  open: 'Chưa xong',
  done: 'Đã xong',
  cancelled: 'Đã hủy',
};

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  scheduled: 'Đã lên lịch',
  completed: 'Đã kết thúc',
  cancelled: 'Đã hủy',
};

export const FOLDER_TYPE_LABEL: Record<FolderType, string> = {
  recurring: 'Thường xuyên',
  thematic: 'Chuyên đề',
};

export const FOLDER_STATUS_LABEL: Record<FolderStatus, string> = {
  active: 'Đang hoạt động',
  completed: 'Đã kết thúc',
};

export const KPI_FILTER_LABEL: Record<KpiFilterKey, string> = {
  due_today: 'Cần hoàn thành hôm nay',
  in_progress: 'Đang xử lý',
  overdue: 'Quá hạn',
  completed_week: 'Xong trong tuần',
};

export function isFolderInClosedScope(
  folders: Folder[],
  folderId: string | null,
): boolean {
  if (folderId === null) {
    return false;
  }
  const byId = new Map<string, Folder>();
  for (const folder of folders) {
    byId.set(folder.id, folder);
  }
  const folder = byId.get(folderId);
  if (!folder) {
    return false;
  }
  if (folder.status === 'completed') {
    return true;
  }
  if (folder.parentId !== null) {
    const parent = byId.get(folder.parentId);
    if (parent && parent.status === 'completed') {
      return true;
    }
  }
  return false;
}

export function buildAvailableBusinessYears(
  folders: Folder[],
  tasks: Task[],
  events: CalendarEvent[],
  today: IsoDateString,
): number[] {
  const currentYear = businessYearOf(today);
  const years = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
  for (const folder of folders) {
    if (folder.businessYear !== null) {
      years.add(folder.businessYear);
    }
  }
  for (const task of tasks) {
    years.add(task.businessYear);
  }
  for (const event of events) {
    years.add(event.businessYear);
  }
  return Array.from(years).sort((a, b) => b - a);
}

/**
 * Filters folders, tasks, and events according to §3.1 Business Year filtering rules:
 * - Cancelled tasks are excluded from active Dashboard panels & KPIs.
 * - Recurring folders are always visible (metrics inside reflect selected year Y).
 * - Thematic folders are visible if folder.businessYear === Y, folder.businessYear === null (Liên năm),
 *   or at least 1 task/event in year Y belongs to the folder (or its children).
 */
export function filterDataByBusinessYear(
  folders: Folder[],
  tasks: Task[],
  events: CalendarEvent[],
  selectedYear: BusinessYearFilter,
): {
  folders: Folder[];
  tasks: Task[];
  events: CalendarEvent[];
} {
  const activeTasks = tasks.filter((task) => task.status !== 'cancelled');

  if (selectedYear === 'all') {
    return {
      folders,
      tasks: activeTasks,
      events,
    };
  }

  const yearTasks = activeTasks.filter(
    (task) => task.businessYear === selectedYear,
  );
  const yearEvents = events.filter(
    (event) => event.businessYear === selectedYear,
  );

  const folderIdsWithItemsInYear = new Set<string>();
  for (const task of yearTasks) {
    if (task.folderId !== null) {
      folderIdsWithItemsInYear.add(task.folderId);
    }
  }
  for (const event of yearEvents) {
    if (event.folderId !== null) {
      folderIdsWithItemsInYear.add(event.folderId);
    }
  }

  const childrenByParentId = new Map<string, Folder[]>();
  for (const folder of folders) {
    if (folder.parentId !== null) {
      const list = childrenByParentId.get(folder.parentId) ?? [];
      list.push(folder);
      childrenByParentId.set(folder.parentId, list);
    }
  }

  const matchesDirectly = (folder: Folder): boolean => {
    if (folder.folderType === 'recurring') {
      return true;
    }
    if (folder.businessYear === null || folder.businessYear === selectedYear) {
      return true;
    }
    return folderIdsWithItemsInYear.has(folder.id);
  };

  const visibleFolderIds = new Set<string>();
  for (const folder of folders) {
    if (folder.parentId === null) {
      const children = childrenByParentId.get(folder.id) ?? [];
      const matchingChildren = children.filter(matchesDirectly);
      if (matchesDirectly(folder) || matchingChildren.length > 0) {
        visibleFolderIds.add(folder.id);
        for (const child of matchingChildren) {
          visibleFolderIds.add(child.id);
        }
      }
    }
  }

  return {
    folders: folders.filter((folder) => visibleFolderIds.has(folder.id)),
    tasks: yearTasks,
    events: yearEvents,
  };
}

export function countPriorYearOverdueTasks(
  tasks: Task[],
  today: IsoDateString,
  selectedYear: BusinessYearFilter,
): number {
  const currentYear = businessYearOf(today);
  if (selectedYear !== currentYear) {
    return 0;
  }
  const priorYear = currentYear - 1;
  let count = 0;
  for (const task of tasks) {
    if (
      task.businessYear === priorYear &&
      task.status !== 'done' &&
      task.status !== 'cancelled' &&
      task.dueDate !== null &&
      task.dueDate < today
    ) {
      count += 1;
    }
  }
  return count;
}

function compareDueDates(a: IsoDateString | null, b: IsoDateString | null): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return a.localeCompare(b);
}

export function sortTasksList(tasks: Task[], sortBy: TaskSortOption): Task[] {
  return [...tasks].sort((a, b) => {
    const aDone = a.status === 'done' ? 1 : 0;
    const bDone = b.status === 'done' ? 1 : 0;
    if (aDone !== bDone) {
      return aDone - bDone;
    }

    if (sortBy === 'priority') {
      const priorityDiff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
      if (priorityDiff !== 0) {
        return priorityDiff;
      }
      const dateDiff = compareDueDates(a.dueDate, b.dueDate);
      if (dateDiff !== 0) {
        return dateDiff;
      }
      return a.title.localeCompare(b.title, 'vi');
    }

    const dateDiff = compareDueDates(a.dueDate, b.dueDate);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    const priorityDiff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
    if (priorityDiff !== 0) {
      return priorityDiff;
    }
    return a.title.localeCompare(b.title, 'vi');
  });
}

export function groupSubtasksByTaskId(
  subtasks: TaskSubtask[],
): Map<string, TaskSubtask[]> {
  const map = new Map<string, TaskSubtask[]>();
  for (const sub of subtasks) {
    const list = map.get(sub.taskId) ?? [];
    list.push(sub);
    map.set(sub.taskId, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => {
      if (a.position !== b.position) {
        return a.position - b.position;
      }
      return a.createdAt.localeCompare(b.createdAt);
    });
  }
  return map;
}

export function computeTaskProgress(
  task: Task,
  taskSubtasks: TaskSubtask[],
): TaskProgressSummary {
  let activeCount = 0;
  let doneCount = 0;
  let openCount = 0;
  let cancelledCount = 0;

  for (const sub of taskSubtasks) {
    if (sub.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }
    activeCount += 1;
    if (sub.status === 'done') {
      doneCount += 1;
    } else {
      openCount += 1;
    }
  }

  let percentage = 0;
  if (task.status === 'cancelled') {
    percentage = 0;
  } else if (activeCount === 0) {
    percentage = task.status === 'done' ? 100 : 0;
  } else {
    percentage = Math.round((doneCount / activeCount) * 100);
  }

  return {
    activeCount,
    doneCount,
    openCount,
    cancelledCount,
    percentage,
    hasOpenSubtasks: openCount > 0,
  };
}

/**
 * Leaf-Unit Day Set U(T, D) (§3.4, R11):
 * - Includes BOTH open and done non-cancelled subtasks matching date D so
 *   totalDueToday (Y) stays invariant when only ticking/unticking checklist.
 * - Falls back to parent task T if no active subtask falls on D and T.dueDate === D.
 */
export function buildDayUnits(
  tasks: Task[],
  subtasksByTaskId: Map<string, TaskSubtask[]>,
  targetDate: IsoDateString,
  today: IsoDateString,
): TaskDisplayUnit[] {
  const units: TaskDisplayUnit[] = [];
  for (const task of tasks) {
    if (task.status === 'cancelled') {
      continue;
    }
    const taskSubs = subtasksByTaskId.get(task.id) ?? [];
    const matchingActiveSubs = taskSubs.filter(
      (sub) => sub.status !== 'cancelled' && sub.dueDate === targetDate,
    );
    if (matchingActiveSubs.length > 0) {
      for (const sub of matchingActiveSubs) {
        const isDone = sub.status === 'done';
        units.push({
          kind: 'subtask',
          unitKey: `subtask:${sub.id}`,
          task,
          subtask: sub,
          isDone,
          isOverdue: !isDone && targetDate < today,
          isParentOverdueSafeguard: false,
          dueDate: sub.dueDate,
        });
      }
    } else if (task.dueDate === targetDate) {
      const isDone = task.status === 'done';
      units.push({
        kind: 'task',
        unitKey: `task:${task.id}`,
        task,
        isDone,
        isOverdue: !isDone && task.dueDate < today,
        isParentOverdueSafeguard: false,
        dueDate: task.dueDate,
      });
    }
  }
  return units;
}

/**
 * Overdue Leaf-Unit set with R02 Parent Overdue Safeguard (§3.4):
 * - Only considers open parent tasks (not_started / in_progress).
 * - If any active subtask is open & overdue, contributes those subtasks (no double-count).
 * - If NO subtask is overdue AND parent.dueDate < today, contributes the parent task (+1).
 */
export function buildOverdueUnits(
  tasks: Task[],
  subtasksByTaskId: Map<string, TaskSubtask[]>,
  today: IsoDateString,
): TaskDisplayUnit[] {
  const units: TaskDisplayUnit[] = [];
  for (const task of tasks) {
    if (task.status === 'cancelled' || task.status === 'done') {
      continue;
    }
    const taskSubs = subtasksByTaskId.get(task.id) ?? [];
    const overdueSubs = taskSubs.filter(
      (sub) =>
        sub.status === 'open' && sub.dueDate !== null && sub.dueDate < today,
    );
    if (overdueSubs.length > 0) {
      for (const sub of overdueSubs) {
        units.push({
          kind: 'subtask',
          unitKey: `subtask:${sub.id}`,
          task,
          subtask: sub,
          isDone: false,
          isOverdue: true,
          isParentOverdueSafeguard: false,
          dueDate: sub.dueDate,
        });
      }
    } else if (task.dueDate !== null && task.dueDate < today) {
      units.push({
        kind: 'task',
        unitKey: `task:${task.id}`,
        task,
        isDone: false,
        isOverdue: true,
        isParentOverdueSafeguard: true,
        dueDate: task.dueDate,
      });
    }
  }
  return units;
}

/**
 * Upcoming Leaf-Unit set (today < d <= today + 7) (§3.4).
 */
export function buildUpcomingUnits(
  tasks: Task[],
  subtasksByTaskId: Map<string, TaskSubtask[]>,
  today: IsoDateString,
): TaskDisplayUnit[] {
  const upcomingEnd = addDays(today, 7);
  const units: TaskDisplayUnit[] = [];
  for (const task of tasks) {
    if (task.status === 'cancelled' || task.status === 'done') {
      continue;
    }
    const taskSubs = subtasksByTaskId.get(task.id) ?? [];
    const upcomingSubs = taskSubs.filter(
      (sub) =>
        sub.status === 'open' &&
        sub.dueDate !== null &&
        sub.dueDate > today &&
        sub.dueDate <= upcomingEnd,
    );
    if (upcomingSubs.length > 0) {
      for (const sub of upcomingSubs) {
        units.push({
          kind: 'subtask',
          unitKey: `subtask:${sub.id}`,
          task,
          subtask: sub,
          isDone: false,
          isOverdue: false,
          isParentOverdueSafeguard: false,
          dueDate: sub.dueDate,
        });
      }
    } else if (
      task.dueDate !== null &&
      task.dueDate > today &&
      task.dueDate <= upcomingEnd
    ) {
      units.push({
        kind: 'task',
        unitKey: `task:${task.id}`,
        task,
        isDone: false,
        isOverdue: false,
        isParentOverdueSafeguard: false,
        dueDate: task.dueDate,
      });
    }
  }
  return units;
}

function getSubtaskCompletedIsoDateInVietnam(
  completedAtTs: string | null,
): IsoDateString | null {
  if (completedAtTs === null) {
    return null;
  }
  const date = new Date(completedAtTs);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return getTodayIsoInVietnam(date);
}

/**
 * F08 R17: ACTUAL completion date of a subtask. `completedOn` is authoritative; rows without
 * it (legacy / older server) fall back to the VN date of the confirmation timestamp.
 */
export function getSubtaskCompletionDate(
  subtask: TaskSubtask,
): IsoDateString | null {
  if (subtask.status !== 'done') {
    return null;
  }
  return (
    subtask.completedOn ?? getSubtaskCompletedIsoDateInVietnam(subtask.completedAt)
  );
}

export function sortDisplayUnits(
  units: TaskDisplayUnit[],
  sortBy: TaskSortOption,
): TaskDisplayUnit[] {
  return [...units].sort((a, b) => {
    const aDone = a.isDone ? 1 : 0;
    const bDone = b.isDone ? 1 : 0;
    if (aDone !== bDone) {
      return aDone - bDone;
    }

    if (sortBy === 'priority') {
      const priorityDiff =
        PRIORITY_WEIGHT[a.task.priority] - PRIORITY_WEIGHT[b.task.priority];
      if (priorityDiff !== 0) {
        return priorityDiff;
      }
      const dateDiff = compareDueDates(a.dueDate, b.dueDate);
      if (dateDiff !== 0) {
        return dateDiff;
      }
    } else {
      const dateDiff = compareDueDates(a.dueDate, b.dueDate);
      if (dateDiff !== 0) {
        return dateDiff;
      }
      const priorityDiff =
        PRIORITY_WEIGHT[a.task.priority] - PRIORITY_WEIGHT[b.task.priority];
      if (priorityDiff !== 0) {
        return priorityDiff;
      }
    }

    const aTitle = a.subtask ? a.subtask.title : a.task.title;
    const bTitle = b.subtask ? b.subtask.title : b.task.title;
    return aTitle.localeCompare(bTitle, 'vi');
  });
}

export function computeKpiMetrics(
  tasks: Task[],
  today: IsoDateString,
  subtasks: TaskSubtask[] = [],
): KpiMetrics {
  const currentWeekStart = getWeekStartMonday(today);
  const currentWeekEnd = addDays(currentWeekStart, 6);
  const subtasksByTaskId = groupSubtasksByTaskId(subtasks);

  const todayUnits = buildDayUnits(tasks, subtasksByTaskId, today, today);
  const totalDueToday = todayUnits.length;
  const completedDueToday = todayUnits.filter((u) => u.isDone).length;
  const dueToday = totalDueToday - completedDueToday;

  const overdue = buildOverdueUnits(tasks, subtasksByTaskId, today).length;

  let inProgress = 0;
  let completedThisWeek = 0;
  let completedSubtasksThisWeek = 0;

  for (const task of tasks) {
    if (task.status === 'cancelled') {
      continue;
    }
    if (task.status === 'in_progress') {
      inProgress += 1;
    }
    if (
      task.status === 'done' &&
      task.completedAt !== null &&
      isDateInRange(task.completedAt, currentWeekStart, currentWeekEnd)
    ) {
      completedThisWeek += 1;
    }
    const taskSubs = subtasksByTaskId.get(task.id) ?? [];
    for (const sub of taskSubs) {
      if (sub.status === 'done') {
        const subDoneDate = getSubtaskCompletionDate(sub);
        if (
          subDoneDate !== null &&
          isDateInRange(subDoneDate, currentWeekStart, currentWeekEnd)
        ) {
          completedSubtasksThisWeek += 1;
        }
      }
    }
  }

  return {
    dueToday,
    completedDueToday,
    totalDueToday,
    inProgress,
    overdue,
    completedThisWeek,
    completedSubtasksThisWeek,
  };
}

export function filterAndSortTaskDisplayUnits(
  tasks: Task[],
  subtasks: TaskSubtask[],
  today: IsoDateString,
  activeTab: TaskFilterTab,
  activeKpiFilter: KpiFilterKey | null,
  sortBy: TaskSortOption,
): TaskDisplayUnit[] {
  const subtasksByTaskId = groupSubtasksByTaskId(subtasks);
  const currentWeekStart = getWeekStartMonday(today);
  const currentWeekEnd = addDays(currentWeekStart, 6);

  if (activeKpiFilter !== null) {
    switch (activeKpiFilter) {
      case 'due_today':
        return sortDisplayUnits(
          buildDayUnits(tasks, subtasksByTaskId, today, today).filter(
            (u) => !u.isDone,
          ),
          sortBy,
        );
      case 'in_progress':
        return sortDisplayUnits(
          tasks
            .filter((task) => task.status === 'in_progress')
            .map((task) => ({
              kind: 'task' as const,
              unitKey: `task:${task.id}`,
              task,
              isDone: false,
              isOverdue: task.dueDate !== null && task.dueDate < today,
              isParentOverdueSafeguard: false,
              dueDate: task.dueDate,
            })),
          sortBy,
        );
      case 'overdue':
        return sortDisplayUnits(
          buildOverdueUnits(tasks, subtasksByTaskId, today),
          sortBy,
        );
      case 'completed_week':
        return sortDisplayUnits(
          tasks
            .filter(
              (task) =>
                task.status === 'done' &&
                task.completedAt !== null &&
                isDateInRange(task.completedAt, currentWeekStart, currentWeekEnd),
            )
            .map((task) => ({
              kind: 'task' as const,
              unitKey: `task:${task.id}`,
              task,
              isDone: true,
              isOverdue: false,
              isParentOverdueSafeguard: false,
              dueDate: task.dueDate,
            })),
          sortBy,
        );
    }
  }

  switch (activeTab) {
    case 'today':
      // R16 (UAT-05): completed units stay in U_today for the KPI (X/Y) but are
      // not displayed; computeKpiMetrics reads buildDayUnits directly.
      return sortDisplayUnits(
        buildDayUnits(tasks, subtasksByTaskId, today, today).filter(
          (u) => !u.isDone,
        ),
        sortBy,
      );
    case 'priority':
      return sortDisplayUnits(
        tasks
          .filter(
            (task) =>
              task.status !== 'cancelled' &&
              task.status !== 'done' &&
              (task.priority === 'urgent' || task.priority === 'high'),
          )
          .map((task) => ({
            kind: 'task' as const,
            unitKey: `task:${task.id}`,
            task,
            isDone: false,
            isOverdue: task.dueDate !== null && task.dueDate < today,
            isParentOverdueSafeguard: false,
            dueDate: task.dueDate,
          })),
        sortBy,
      );
    case 'upcoming':
      return sortDisplayUnits(
        buildUpcomingUnits(tasks, subtasksByTaskId, today),
        sortBy,
      );
    case 'all':
      return sortDisplayUnits(
        tasks
          .filter((task) => task.status !== 'cancelled')
          .map((task) => ({
            kind: 'task' as const,
            unitKey: `task:${task.id}`,
            task,
            isDone: task.status === 'done',
            isOverdue:
              task.status !== 'done' &&
              task.dueDate !== null &&
              task.dueDate < today,
            isParentOverdueSafeguard: false,
            dueDate: task.dueDate,
          })),
        sortBy,
      );
  }
}

export function doesTaskMatchCurrentFilter(
  task: Task,
  today: IsoDateString,
  activeTab: TaskFilterTab,
  activeKpiFilter: KpiFilterKey | null,
): boolean {
  if (task.status === 'cancelled') {
    return false;
  }

  const currentWeekStart = getWeekStartMonday(today);
  const currentWeekEnd = addDays(currentWeekStart, 6);
  const upcomingEnd = addDays(today, 7);

  if (activeKpiFilter !== null) {
    switch (activeKpiFilter) {
      case 'due_today':
        return task.status !== 'done' && task.dueDate === today;
      case 'in_progress':
        return task.status === 'in_progress';
      case 'overdue':
        return task.status !== 'done' && task.dueDate !== null && task.dueDate < today;
      case 'completed_week':
        return (
          task.status === 'done' &&
          task.completedAt !== null &&
          isDateInRange(task.completedAt, currentWeekStart, currentWeekEnd)
        );
    }
  }

  switch (activeTab) {
    case 'today':
      return task.status !== 'done' && task.dueDate === today;
    case 'priority':
      return (
        task.status !== 'done' &&
        (task.priority === 'urgent' || task.priority === 'high')
      );
    case 'upcoming':
      return (
        task.status !== 'done' &&
        task.dueDate !== null &&
        task.dueDate > today &&
        task.dueDate <= upcomingEnd
      );
    case 'all':
      return true;
  }
}

/**
 * Validates folder hierarchy rules (strictly max 2 levels):
 * - Root folder: parentId === null
 * - Child folder: parentId must reference an existing root folder (parent.parentId === null)
 * - No self-reference, no 3rd-level nesting, no non-existent parent, no cycles.
 */
export function validateFolderParentRelation(
  folders: Folder[],
  parentId: string | null,
  candidateFolderId?: string,
): { valid: boolean; reason?: string } {
  if (parentId === null) {
    return { valid: true };
  }

  if (candidateFolderId !== undefined && parentId === candidateFolderId) {
    return { valid: false, reason: 'Hồ sơ không thể tham chiếu đến chính nó.' };
  }

  const parent = folders.find((folder) => folder.id === parentId);
  if (!parent) {
    return { valid: false, reason: 'Hồ sơ cấp trên không tồn tại.' };
  }

  if (parent.parentId !== null) {
    return {
      valid: false,
      reason: 'Chỉ hỗ trợ tối đa hai cấp hồ sơ (không thể tạo hồ sơ con dưới hồ sơ con).',
    };
  }

  if (parent.status === 'completed') {
    return {
      valid: false,
      reason: 'Hồ sơ lớn đang ở trạng thái đã kết thúc. Vui lòng mở lại hồ sơ lớn trước.',
    };
  }

  return { valid: true };
}

export function buildFolderLabelMap(folders: Folder[]): Record<string, string> {
  const folderById = new Map<string, Folder>();
  for (const folder of folders) {
    folderById.set(folder.id, folder);
  }

  const labels: Record<string, string> = {};
  for (const folder of folders) {
    if (folder.parentId !== null) {
      const parent = folderById.get(folder.parentId);
      labels[folder.id] = parent ? `${parent.name} / ${folder.name}` : folder.name;
    } else {
      labels[folder.id] = folder.name;
    }
  }
  return labels;
}

export function buildRootFolderOptions(folders: Folder[]): FolderSelectOption[] {
  return folders
    .filter((folder) => folder.parentId === null)
    .map((folder) => ({
      id: folder.id,
      label: folder.status === 'completed' ? `${folder.name} (Đã kết thúc)` : folder.name,
      isChild: false,
      folderType: folder.folderType,
      businessYear: folder.businessYear,
      status: folder.status,
      isClosedScope: folder.status === 'completed',
    }));
}

export function buildHierarchicalFolderOptions(
  folders: Folder[],
): FolderSelectOption[] {
  const childrenByParentId = new Map<string, Folder[]>();
  const rootFolders: Folder[] = [];

  for (const folder of folders) {
    if (folder.parentId === null) {
      rootFolders.push(folder);
    } else {
      const list = childrenByParentId.get(folder.parentId) ?? [];
      list.push(folder);
      childrenByParentId.set(folder.parentId, list);
    }
  }

  const options: FolderSelectOption[] = [];
  for (const root of rootFolders) {
    const rootClosed = root.status === 'completed';
    options.push({
      id: root.id,
      label: rootClosed ? `${root.name} (Đã kết thúc)` : root.name,
      isChild: false,
      folderType: root.folderType,
      businessYear: root.businessYear,
      status: root.status,
      isClosedScope: rootClosed,
    });
    const children = childrenByParentId.get(root.id) ?? [];
    for (const child of children) {
      const childClosed = rootClosed || child.status === 'completed';
      options.push({
        id: child.id,
        label: childClosed
          ? `↳ ${root.name} / ${child.name} (Đã kết thúc)`
          : `↳ ${root.name} / ${child.name}`,
        isChild: true,
        folderType: child.folderType,
        businessYear: child.businessYear,
        status: child.status,
        isClosedScope: childClosed,
      });
    }
  }

  return options;
}

export function getDirectTasksForFolder(
  tasks: Task[],
  folderId: string,
  sortBy: TaskSortOption = 'priority',
): Task[] {
  return sortTasksList(
    tasks.filter(
      (task) => task.folderId === folderId && task.status !== 'cancelled',
    ),
    sortBy,
  );
}

export function getEventsForFolder(
  events: CalendarEvent[],
  folderId: string,
): CalendarEvent[] {
  return events
    .filter((eventItem) => eventItem.folderId === folderId)
    .sort((a, b) => {
      const dateDiff = a.date.localeCompare(b.date);
      if (dateDiff !== 0) {
        return dateDiff;
      }
      if (a.isAllDay !== b.isAllDay) {
        return a.isAllDay ? -1 : 1;
      }
      const startDiff = (a.startTime ?? '').localeCompare(b.startTime ?? '');
      if (startDiff !== 0) {
        return startDiff;
      }
      return a.title.localeCompare(b.title, 'vi');
    });
}

/**
 * Computes hierarchical progress for root folders and their child folders (5A — §3.2):
 * - Deduplicated descendant folder-ID set per node so every task & event belonging
 *   to a child folder rolls up into its parent root folder exactly once.
 * - Excludes cancelled tasks from progress denominator and excludes cancelled events
 *   from active event summary counters.
 */
export function computeFolderProgress(
  folders: Folder[],
  tasks: Task[],
  events: CalendarEvent[],
  today: IsoDateString,
  subtasks: TaskSubtask[] = [],
): FolderProgress[] {
  const subtasksByTaskId = groupSubtasksByTaskId(subtasks);
  const childrenByParentId = new Map<string, Folder[]>();
  const rootFolders: Folder[] = [];

  for (const folder of folders) {
    if (folder.parentId === null) {
      rootFolders.push(folder);
    } else {
      const existing = childrenByParentId.get(folder.parentId) ?? [];
      existing.push(folder);
      childrenByParentId.set(folder.parentId, existing);
    }
  }

  const collectDescendantIds = (
    folderId: string,
    visited = new Set<string>(),
  ): Set<string> => {
    if (visited.has(folderId)) {
      return visited;
    }
    visited.add(folderId);
    const directChildren = childrenByParentId.get(folderId) ?? [];
    for (const child of directChildren) {
      collectDescendantIds(child.id, visited);
    }
    return visited;
  };

  const buildNode = (folder: Folder): FolderProgress => {
    const scopeFolderIds = collectDescendantIds(folder.id);
    const seenTaskIds = new Set<string>();
    let totalCount = 0;
    let completedCount = 0;
    let overdueCount = 0;
    let activeSubtaskCount = 0;
    let completedSubtaskCount = 0;

    for (const task of tasks) {
      if (
        task.status !== 'cancelled' &&
        task.folderId !== null &&
        scopeFolderIds.has(task.folderId) &&
        !seenTaskIds.has(task.id)
      ) {
        seenTaskIds.add(task.id);
        totalCount += 1;
        if (task.status === 'done') {
          completedCount += 1;
        } else if (task.dueDate !== null && task.dueDate < today) {
          overdueCount += 1;
        }
        const taskSubs = subtasksByTaskId.get(task.id) ?? [];
        for (const sub of taskSubs) {
          if (sub.status === 'cancelled') {
            continue;
          }
          activeSubtaskCount += 1;
          if (sub.status === 'done') {
            completedSubtaskCount += 1;
          }
        }
      }
    }

    const seenEventIds = new Set<string>();
    let activeEventCount = 0;
    let completedEventCount = 0;

    for (const eventItem of events) {
      if (
        eventItem.status !== 'cancelled' &&
        eventItem.folderId !== null &&
        scopeFolderIds.has(eventItem.folderId) &&
        !seenEventIds.has(eventItem.id)
      ) {
        seenEventIds.add(eventItem.id);
        activeEventCount += 1;
        if (eventItem.status === 'completed') {
          completedEventCount += 1;
        }
      }
    }

    const percentage =
      totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);

    const directChildren = childrenByParentId.get(folder.id) ?? [];

    return {
      folder,
      completedCount,
      totalCount,
      overdueCount,
      percentage,
      completedSubtaskCount,
      activeSubtaskCount,
      completedEventCount,
      activeEventCount,
      children: directChildren.map(buildNode),
    };
  };

  return rootFolders.map(buildNode);
}

export function findFolderProgressById(
  progressTree: FolderProgress[],
  folderId: string,
): FolderProgress | null {
  for (const node of progressTree) {
    if (node.folder.id === folderId) {
      return node;
    }
    const foundChild = findFolderProgressById(node.children, folderId);
    if (foundChild !== null) {
      return foundChild;
    }
  }
  return null;
}

/**
 * F08 R18: dated, categorised leaf units for the weekly calendar. Every unit has exactly ONE
 * category and ONE date (no carry-forward of overdue items):
 *  - overdue (red)   : open + due < today, on its ORIGINAL due date. Uses the Leaf-Unit R02
 *                      rule (buildOverdueUnits) so the total equals the KPI "Quá hạn".
 *  - pending (orange): open + due >= today, on its due date.
 *  - done (green)    : done, on its ACTUAL completion date.
 * A parent task is hidden on a date where one of its own subtask entries already sits
 * (Leaf-Unit de-duplication, same rule as buildDayUnits).
 */
export function buildCalendarTaskEntries(
  tasks: Task[],
  subtasksByTaskId: Map<string, TaskSubtask[]>,
  today: IsoDateString,
): CalendarTaskEntry[] {
  const entries: CalendarTaskEntry[] = [];

  for (const unit of buildOverdueUnits(tasks, subtasksByTaskId, today)) {
    if (unit.dueDate !== null) {
      entries.push({ date: unit.dueDate, category: 'overdue', unit });
    }
  }

  for (const task of tasks) {
    if (task.status === 'cancelled') {
      continue;
    }
    const activeSubs = (subtasksByTaskId.get(task.id) ?? []).filter(
      (sub) => sub.status !== 'cancelled',
    );
    const occupiedDates = new Set<IsoDateString>();

    for (const sub of activeSubs) {
      if (sub.status === 'done') {
        const doneOn = getSubtaskCompletionDate(sub);
        if (doneOn === null) {
          continue;
        }
        occupiedDates.add(doneOn);
        entries.push({
          date: doneOn,
          category: 'done',
          unit: {
            kind: 'subtask',
            unitKey: `subtask:${sub.id}`,
            task,
            subtask: sub,
            isDone: true,
            isOverdue: false,
            isParentOverdueSafeguard: false,
            dueDate: sub.dueDate,
          },
        });
      } else if (sub.dueDate !== null) {
        occupiedDates.add(sub.dueDate);
        if (sub.dueDate >= today) {
          entries.push({
            date: sub.dueDate,
            category: 'pending',
            unit: {
              kind: 'subtask',
              unitKey: `subtask:${sub.id}`,
              task,
              subtask: sub,
              isDone: false,
              isOverdue: false,
              isParentOverdueSafeguard: false,
              dueDate: sub.dueDate,
            },
          });
        }
      }
    }

    if (task.status === 'done') {
      if (task.completedAt !== null && !occupiedDates.has(task.completedAt)) {
        entries.push({
          date: task.completedAt,
          category: 'done',
          unit: {
            kind: 'task',
            unitKey: `task:${task.id}`,
            task,
            isDone: true,
            isOverdue: false,
            isParentOverdueSafeguard: false,
            dueDate: task.dueDate,
          },
        });
      }
    } else if (
      task.dueDate !== null &&
      task.dueDate >= today &&
      !occupiedDates.has(task.dueDate)
    ) {
      entries.push({
        date: task.dueDate,
        category: 'pending',
        unit: {
          kind: 'task',
          unitKey: `task:${task.id}`,
          task,
          isDone: false,
          isOverdue: false,
          isParentOverdueSafeguard: false,
          dueDate: task.dueDate,
        },
      });
    }
  }

  return entries;
}

export function buildWeeklyCalendarDays(
  weekStartMonday: IsoDateString,
  today: IsoDateString,
  selectedDate: IsoDateString,
  tasks: Task[],
  events: CalendarEvent[],
  subtasks: TaskSubtask[] = [],
): CalendarDaySummary[] {
  const weekDates = getWeekDates(weekStartMonday);
  const subtasksByTaskId = groupSubtasksByTaskId(subtasks);
  const entries = buildCalendarTaskEntries(tasks, subtasksByTaskId, today);

  return weekDates.map((date) => {
    let overdueTaskCount = 0;
    let pendingTaskCount = 0;
    let completedTaskCount = 0;
    for (const entry of entries) {
      if (entry.date !== date) {
        continue;
      }
      if (entry.category === 'overdue') {
        overdueTaskCount += 1;
      } else if (entry.category === 'pending') {
        pendingTaskCount += 1;
      } else {
        completedTaskCount += 1;
      }
    }
    const taskCount = overdueTaskCount + pendingTaskCount + completedTaskCount;

    let eventCount = 0;
    for (const event of events) {
      if (event.status !== 'cancelled' && event.date === date) {
        eventCount += 1;
      }
    }

    return {
      date,
      dayShortLabel: getShortWeekdayLabel(date),
      dayNumber: formatDayNumber(date),
      isToday: date === today,
      isSelected: date === selectedDate,
      taskCount,
      overdueTaskCount,
      pendingTaskCount,
      completedTaskCount,
      eventCount,
      totalCount: taskCount + eventCount,
    };
  });
}

export function isDateVisibleInCalendarScope(
  date: IsoDateString,
  selectedDate: IsoDateString,
  weekStartMonday: IsoDateString,
  scope: AgendaScope,
): boolean {
  if (scope === 'selected_day') {
    return date === selectedDate;
  }
  const weekEndSunday = addDays(weekStartMonday, 6);
  return isDateInRange(date, weekStartMonday, weekEndSunday);
}

function toTaskAgendaItem(entry: CalendarTaskEntry, folderName: string): AgendaItem {
  const { unit } = entry;
  const common = {
    date: entry.date,
    isOverdue: entry.category === 'overdue',
    isDone: entry.category === 'done',
    isParentOverdueSafeguard: unit.isParentOverdueSafeguard,
    priority: unit.task.priority,
    category: entry.category,
    dueDate: unit.dueDate,
  };
  if (unit.kind === 'subtask' && unit.subtask) {
    return {
      ...common,
      id: unit.subtask.id,
      kind: 'subtask',
      parentTaskId: unit.task.id,
      title: unit.subtask.title,
      subtitle: `Thuộc: ${unit.task.title} · ${folderName}`,
    };
  }
  return {
    ...common,
    id: unit.task.id,
    kind: 'task',
    title: unit.task.title,
    subtitle: `${folderName} · ${PRIORITY_LABEL[unit.task.priority]}`,
  };
}

/**
 * F08 R18: the "Quá hạn từ tuần trước" tab — open overdue Leaf-Units whose ORIGINAL due date
 * is before the displayed week's Monday. Oldest first, then priority.
 */
export function buildOverdueBacklogItems(
  tasks: Task[],
  subtasks: TaskSubtask[],
  folderLabelMap: Record<string, string>,
  today: IsoDateString,
  weekStartMonday: IsoDateString,
): AgendaItem[] {
  const subtasksByTaskId = groupSubtasksByTaskId(subtasks);
  return buildCalendarTaskEntries(tasks, subtasksByTaskId, today)
    .filter((entry) => entry.category === 'overdue' && entry.date < weekStartMonday)
    .map((entry) =>
      toTaskAgendaItem(
        entry,
        entry.unit.task.folderId !== null
          ? (folderLabelMap[entry.unit.task.folderId] ?? 'Công việc độc lập')
          : 'Công việc độc lập',
      ),
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        PRIORITY_WEIGHT[a.priority ?? 'normal'] - PRIORITY_WEIGHT[b.priority ?? 'normal'] ||
        a.title.localeCompare(b.title, 'vi'),
    );
}

export function buildAgendaItems(
  tasks: Task[],
  events: CalendarEvent[],
  folderLabelMap: Record<string, string>,
  today: IsoDateString,
  selectedDate: IsoDateString,
  weekStartMonday: IsoDateString,
  scope: AgendaScope,
  subtasks: TaskSubtask[] = [],
): AgendaItem[] {
  const matchesDate = (date: IsoDateString): boolean =>
    isDateVisibleInCalendarScope(date, selectedDate, weekStartMonday, scope);
  const subtasksByTaskId = groupSubtasksByTaskId(subtasks);

  const eventItems: AgendaItem[] = events
    .filter((event) => matchesDate(event.date))
    .map((event) => {
      const trimmedLocation = event.location.trim();
      const folderName =
        event.folderId !== null ? (folderLabelMap[event.folderId] ?? null) : null;
      const timeLabel = event.isAllDay
        ? 'Cả ngày'
        : `${event.startTime ?? ''} – ${event.endTime ?? ''}`;
      const statusLabel = EVENT_STATUS_LABEL[event.status];
      const subtitleParts = [statusLabel];
      if (folderName !== null) {
        subtitleParts.push(folderName);
      }
      if (trimmedLocation.length > 0) {
        subtitleParts.push(trimmedLocation);
      }
      if (subtitleParts.length === 1) {
        subtitleParts.push('Sự kiện độc lập');
      }

      return {
        id: event.id,
        kind: 'event',
        date: event.date,
        title: event.title,
        subtitle: subtitleParts.join(' · '),
        timeLabel,
        isAllDay: event.isAllDay,
        startTime: event.isAllDay ? null : event.startTime,
        isDone: event.status === 'completed' || event.status === 'cancelled',
        eventStatus: event.status,
        category: 'event',
      };
    });

  const folderNameOf = (task: Task): string =>
    task.folderId !== null
      ? (folderLabelMap[task.folderId] ?? 'Công việc độc lập')
      : 'Công việc độc lập';

  const taskItems: AgendaItem[] = buildCalendarTaskEntries(
    tasks,
    subtasksByTaskId,
    today,
  )
    .filter((entry) => matchesDate(entry.date))
    .map((entry) => toTaskAgendaItem(entry, folderNameOf(entry.unit.task)));

  const getCategoryRank = (item: AgendaItem): number => {
    if (item.kind === 'event') {
      return item.isAllDay ? 0 : 1;
    }
    return 2;
  };

  return [...eventItems, ...taskItems].sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) {
      return dateDiff;
    }

    const rankDiff = getCategoryRank(a) - getCategoryRank(b);
    if (rankDiff !== 0) {
      return rankDiff;
    }

    if (a.kind === 'event' && b.kind === 'event') {
      const aCancelled = a.eventStatus === 'cancelled' ? 1 : 0;
      const bCancelled = b.eventStatus === 'cancelled' ? 1 : 0;
      if (aCancelled !== bCancelled) {
        return aCancelled - bCancelled;
      }
      if (!a.isAllDay && !b.isAllDay) {
        const startDiff = (a.startTime ?? '').localeCompare(b.startTime ?? '');
        if (startDiff !== 0) {
          return startDiff;
        }
      }
      return a.title.localeCompare(b.title, 'vi');
    }

    const aDone = a.isDone ? 1 : 0;
    const bDone = b.isDone ? 1 : 0;
    if (aDone !== bDone) {
      return aDone - bDone;
    }
    const aWeight = a.priority ? PRIORITY_WEIGHT[a.priority] : 2;
    const bWeight = b.priority ? PRIORITY_WEIGHT[b.priority] : 2;
    if (aWeight !== bWeight) {
      return aWeight - bWeight;
    }
    return a.title.localeCompare(b.title, 'vi');
  });
}
