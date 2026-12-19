import type {
  AgendaItem,
  AgendaScope,
  CalendarDaySummary,
  CalendarEvent,
  EventStatus,
  Folder,
  FolderProgress,
  FolderSelectOption,
  IsoDateString,
  KpiFilterKey,
  KpiMetrics,
  Task,
  TaskFilterTab,
  TaskPriority,
  TaskSortOption,
  TaskStatus,
} from '../types/dashboard';
import {
  addDays,
  formatDayNumber,
  getShortWeekdayLabel,
  getWeekDates,
  getWeekStartMonday,
  isDateInRange,
} from '../utils/dateUtils';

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
};

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  scheduled: 'Đã lên lịch',
  completed: 'Đã kết thúc',
};

export const KPI_FILTER_LABEL: Record<KpiFilterKey, string> = {
  due_today: 'Cần hoàn thành hôm nay',
  in_progress: 'Đang xử lý',
  overdue: 'Quá hạn',
  completed_week: 'Xong trong tuần',
};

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

export function computeKpiMetrics(tasks: Task[], today: IsoDateString): KpiMetrics {
  const currentWeekStart = getWeekStartMonday(today);
  const currentWeekEnd = addDays(currentWeekStart, 6);

  let dueToday = 0;
  let completedDueToday = 0;
  let totalDueToday = 0;
  let inProgress = 0;
  let overdue = 0;
  let completedThisWeek = 0;

  for (const task of tasks) {
    if (task.dueDate !== null && task.dueDate === today) {
      totalDueToday += 1;
      if (task.status === 'done') {
        completedDueToday += 1;
      } else {
        dueToday += 1;
      }
    }
    if (task.status === 'in_progress') {
      inProgress += 1;
    }
    if (task.status !== 'done' && task.dueDate !== null && task.dueDate < today) {
      overdue += 1;
    }
    if (
      task.status === 'done' &&
      task.completedAt !== null &&
      isDateInRange(task.completedAt, currentWeekStart, currentWeekEnd)
    ) {
      completedThisWeek += 1;
    }
  }

  return {
    dueToday,
    completedDueToday,
    totalDueToday,
    inProgress,
    overdue,
    completedThisWeek,
  };
}

export function doesTaskMatchCurrentFilter(
  task: Task,
  today: IsoDateString,
  activeTab: TaskFilterTab,
  activeKpiFilter: KpiFilterKey | null,
): boolean {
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
      return task.dueDate === today;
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

export function filterAndSortTasks(
  tasks: Task[],
  today: IsoDateString,
  activeTab: TaskFilterTab,
  activeKpiFilter: KpiFilterKey | null,
  sortBy: TaskSortOption,
): Task[] {
  const filtered = tasks.filter((task) =>
    doesTaskMatchCurrentFilter(task, today, activeTab, activeKpiFilter),
  );
  return sortTasksList(filtered, sortBy);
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
      label: folder.name,
      isChild: false,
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
    options.push({
      id: root.id,
      label: root.name,
      isChild: false,
    });
    const children = childrenByParentId.get(root.id) ?? [];
    for (const child of children) {
      options.push({
        id: child.id,
        label: `↳ ${root.name} / ${child.name}`,
        isChild: true,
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
    tasks.filter((task) => task.folderId === folderId),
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
 * Computes hierarchical progress for root folders and their child folders.
 * Uses a deduplicated descendant folder-ID set per node so every task belonging
 * to a child folder is rolled up into its parent root folder exactly once.
 */
export function computeFolderProgress(
  folders: Folder[],
  tasks: Task[],
  today: IsoDateString,
): FolderProgress[] {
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

    for (const task of tasks) {
      if (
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

export function buildWeeklyCalendarDays(
  weekStartMonday: IsoDateString,
  today: IsoDateString,
  selectedDate: IsoDateString,
  tasks: Task[],
  events: CalendarEvent[],
): CalendarDaySummary[] {
  const weekDates = getWeekDates(weekStartMonday);

  return weekDates.map((date) => {
    let taskCount = 0;
    let overdueTaskCount = 0;
    let eventCount = 0;

    for (const task of tasks) {
      if (task.dueDate !== null && task.dueDate === date) {
        taskCount += 1;
        if (task.status !== 'done' && task.dueDate < today) {
          overdueTaskCount += 1;
        }
      }
    }

    for (const event of events) {
      if (event.date === date) {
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

export function buildAgendaItems(
  tasks: Task[],
  events: CalendarEvent[],
  folderLabelMap: Record<string, string>,
  today: IsoDateString,
  selectedDate: IsoDateString,
  weekStartMonday: IsoDateString,
  scope: AgendaScope,
): AgendaItem[] {
  const matchesDate = (date: IsoDateString): boolean =>
    isDateVisibleInCalendarScope(date, selectedDate, weekStartMonday, scope);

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
        isDone: event.status === 'completed',
        eventStatus: event.status,
      };
    });

  const taskItems: AgendaItem[] = tasks
    .filter(
      (task): task is Task & { dueDate: IsoDateString } =>
        task.dueDate !== null && matchesDate(task.dueDate),
    )
    .map((task) => {
      const isDone = task.status === 'done';
      const isOverdue = !isDone && task.dueDate < today;
      const folderName =
        task.folderId !== null
          ? (folderLabelMap[task.folderId] ?? 'Công việc độc lập')
          : 'Công việc độc lập';

      return {
        id: task.id,
        kind: 'task',
        date: task.dueDate,
        title: task.title,
        subtitle: `${folderName} · ${PRIORITY_LABEL[task.priority]}`,
        isOverdue,
        isDone,
        priority: task.priority,
      };
    });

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
