import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createMockDashboardData } from '../data/mockDashboardData';
import {
  buildAgendaItems,
  buildFolderLabelMap,
  buildHierarchicalFolderOptions,
  buildRootFolderOptions,
  buildWeeklyCalendarDays,
  computeFolderProgress,
  computeKpiMetrics,
  doesTaskMatchCurrentFilter,
  filterAndSortTasks,
  isDateVisibleInCalendarScope,
  validateFolderParentRelation,
} from '../selectors/dashboardSelectors';
import type {
  AgendaScope,
  CalendarEvent,
  CreateEventInput,
  CreateFolderInput,
  CreateTaskInput,
  DashboardDataset,
  DashboardFeedback,
  Folder,
  IsoDateString,
  KpiFilterKey,
  Task,
  TaskFilterTab,
  TaskSortOption,
  UpdateEventInput,
  UpdateFolderInput,
  UpdateTaskInput,
} from '../types/dashboard';
import {
  addDays,
  getCurrentTimestampInVietnam,
  getTodayIsoInVietnam,
  getWeekStartMonday,
  isEndTimeAfterStartTime,
  isValidIsoDateString,
  isValidTime24h,
} from '../utils/dateUtils';

export function useDashboardState() {
  const [today, setToday] = useState<IsoDateString>(() => getTodayIsoInVietnam());
  const [dataset, setDataset] = useState<DashboardDataset>(() =>
    createMockDashboardData(getTodayIsoInVietnam()),
  );

  const [activeTab, setActiveTab] = useState<TaskFilterTab>('all');
  const [activeKpiFilter, setActiveKpiFilter] = useState<KpiFilterKey | null>(null);
  const [sortBy, setSortBy] = useState<TaskSortOption>('priority');

  const [weekStartMonday, setWeekStartMonday] = useState<IsoDateString>(() =>
    getWeekStartMonday(getTodayIsoInVietnam()),
  );
  const [selectedDate, setSelectedDate] = useState<IsoDateString>(() =>
    getTodayIsoInVietnam(),
  );
  const [agendaScope, setAgendaScope] = useState<AgendaScope>('selected_day');

  const [dashboardFeedback, setDashboardFeedback] =
    useState<DashboardFeedback | null>(null);
  const nextTaskSeqRef = useRef(1);
  const nextFolderSeqRef = useRef(1);
  const nextEventSeqRef = useRef(1);

  useEffect(() => {
    if (dashboardFeedback === null) {
      return;
    }
    const timeoutMs = dashboardFeedback.isVisibleInCurrentFilter ? 4500 : 8000;
    const timer = window.setTimeout(() => {
      setDashboardFeedback(null);
    }, timeoutMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [dashboardFeedback]);

  const createFolder = useCallback(
    (input: CreateFolderInput): Folder | null => {
      const trimmedName = input.name.trim();
      if (trimmedName.length === 0) {
        return null;
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return null;
      }

      const nextId = `folder-new-${nextFolderSeqRef.current}`;
      const relationCheck = validateFolderParentRelation(
        dataset.folders,
        input.parentId,
        nextId,
      );
      if (!relationCheck.valid) {
        return null;
      }

      nextFolderSeqRef.current += 1;

      const newFolder: Folder = {
        id: nextId,
        name: trimmedName,
        parentId: input.parentId,
        dueDate: input.dueDate,
        notes: input.notes.trim(),
        createdAt: getCurrentTimestampInVietnam(),
      };

      setDataset((prev) => ({
        ...prev,
        folders: [...prev.folders, newFolder],
      }));

      setDashboardFeedback({
        entity: 'folder',
        action: 'created',
        itemId: newFolder.id,
        itemTitle: newFolder.name,
        isVisibleInCurrentFilter: true,
      });

      return newFolder;
    },
    [dataset.folders],
  );

  const updateFolder = useCallback(
    (folderId: string, input: UpdateFolderInput): boolean => {
      const trimmedName = input.name.trim();
      if (trimmedName.length === 0) {
        return false;
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return false;
      }

      const existingFolder = dataset.folders.find(
        (folder) => folder.id === folderId,
      );
      if (!existingFolder) {
        return false;
      }

      const updatedFolder: Folder = {
        ...existingFolder,
        name: trimmedName,
        dueDate: input.dueDate,
        notes: input.notes.trim(),
      };

      setDataset((prev) => ({
        ...prev,
        folders: prev.folders.map((folder) =>
          folder.id === folderId ? updatedFolder : folder,
        ),
      }));

      setDashboardFeedback({
        entity: 'folder',
        action: 'updated',
        itemId: updatedFolder.id,
        itemTitle: updatedFolder.name,
        isVisibleInCurrentFilter: true,
      });

      return true;
    },
    [dataset.folders],
  );

  const createTask = useCallback(
    (input: CreateTaskInput) => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return;
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return;
      }
      if (
        input.folderId !== null &&
        !dataset.folders.some((folder) => folder.id === input.folderId)
      ) {
        return;
      }

      const newTask: Task = {
        id: `task-new-${nextTaskSeqRef.current++}`,
        title: trimmedTitle,
        folderId: input.folderId,
        status: 'not_started',
        previousStatus: 'not_started',
        priority: input.priority,
        dueDate: input.dueDate,
        completedAt: null,
        notes: input.notes.trim(),
        createdAt: getCurrentTimestampInVietnam(),
      };

      setDataset((prev) => ({
        ...prev,
        tasks: [newTask, ...prev.tasks],
      }));

      const isVisibleInCurrentFilter = doesTaskMatchCurrentFilter(
        newTask,
        today,
        activeTab,
        activeKpiFilter,
      );

      setDashboardFeedback({
        entity: 'task',
        action: 'created',
        itemId: newTask.id,
        itemTitle: newTask.title,
        isVisibleInCurrentFilter,
      });
    },
    [dataset.folders, today, activeTab, activeKpiFilter],
  );

  const updateTask = useCallback(
    (taskId: string, input: UpdateTaskInput): boolean => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return false;
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return false;
      }
      if (
        input.folderId !== null &&
        !dataset.folders.some((folder) => folder.id === input.folderId)
      ) {
        return false;
      }

      const existingTask = dataset.tasks.find((task) => task.id === taskId);
      if (!existingTask) {
        return false;
      }

      let nextCompletedAt: IsoDateString | null = existingTask.completedAt;
      let nextPreviousStatus: Exclude<Task['status'], 'done'> =
        existingTask.previousStatus;

      if (input.status === 'done') {
        if (existingTask.status !== 'done') {
          nextPreviousStatus = existingTask.status;
          nextCompletedAt = today;
        }
      } else {
        nextPreviousStatus = input.status;
        nextCompletedAt = null;
      }

      const updatedTask: Task = {
        ...existingTask,
        title: trimmedTitle,
        status: input.status,
        previousStatus: nextPreviousStatus,
        dueDate: input.dueDate,
        priority: input.priority,
        folderId: input.folderId,
        notes: input.notes.trim(),
        completedAt: nextCompletedAt,
      };

      setDataset((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) =>
          task.id === taskId ? updatedTask : task,
        ),
      }));

      const isVisibleInCurrentFilter = doesTaskMatchCurrentFilter(
        updatedTask,
        today,
        activeTab,
        activeKpiFilter,
      );

      setDashboardFeedback({
        entity: 'task',
        action: 'updated',
        itemId: updatedTask.id,
        itemTitle: updatedTask.title,
        isVisibleInCurrentFilter,
      });

      return true;
    },
    [dataset.folders, dataset.tasks, today, activeTab, activeKpiFilter],
  );

  const createEvent = useCallback(
    (input: CreateEventInput): CalendarEvent | null => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return null;
      }
      if (!isValidIsoDateString(input.date)) {
        return null;
      }

      let resolvedStartTime: string | null = null;
      let resolvedEndTime: string | null = null;

      if (!input.isAllDay) {
        if (
          input.startTime === null ||
          input.endTime === null ||
          !isValidTime24h(input.startTime) ||
          !isValidTime24h(input.endTime) ||
          !isEndTimeAfterStartTime(input.startTime, input.endTime)
        ) {
          return null;
        }
        resolvedStartTime = input.startTime;
        resolvedEndTime = input.endTime;
      }

      const newEvent: CalendarEvent = {
        id: `event-new-${nextEventSeqRef.current++}`,
        title: trimmedTitle,
        date: input.date,
        isAllDay: input.isAllDay,
        startTime: resolvedStartTime,
        endTime: resolvedEndTime,
        location: input.location.trim(),
        notes: input.notes.trim(),
        createdAt: getCurrentTimestampInVietnam(),
        folderId: null,
      };

      setDataset((prev) => ({
        ...prev,
        events: [...prev.events, newEvent],
      }));

      const isVisibleInCurrentFilter = isDateVisibleInCalendarScope(
        newEvent.date,
        selectedDate,
        weekStartMonday,
        agendaScope,
      );

      setDashboardFeedback({
        entity: 'event',
        action: 'created',
        itemId: newEvent.id,
        itemTitle: newEvent.title,
        isVisibleInCurrentFilter,
        targetDate: newEvent.date,
      });

      return newEvent;
    },
    [selectedDate, weekStartMonday, agendaScope],
  );

  const updateEvent = useCallback(
    (eventId: string, input: UpdateEventInput): boolean => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return false;
      }
      if (!isValidIsoDateString(input.date)) {
        return false;
      }

      let resolvedStartTime: string | null = null;
      let resolvedEndTime: string | null = null;

      if (!input.isAllDay) {
        if (
          input.startTime === null ||
          input.endTime === null ||
          !isValidTime24h(input.startTime) ||
          !isValidTime24h(input.endTime) ||
          !isEndTimeAfterStartTime(input.startTime, input.endTime)
        ) {
          return false;
        }
        resolvedStartTime = input.startTime;
        resolvedEndTime = input.endTime;
      }

      const existingEvent = dataset.events.find((event) => event.id === eventId);
      if (!existingEvent) {
        return false;
      }

      const updatedEvent: CalendarEvent = {
        ...existingEvent,
        title: trimmedTitle,
        date: input.date,
        isAllDay: input.isAllDay,
        startTime: resolvedStartTime,
        endTime: resolvedEndTime,
        location: input.location.trim(),
        notes: input.notes.trim(),
      };

      setDataset((prev) => ({
        ...prev,
        events: prev.events.map((event) =>
          event.id === eventId ? updatedEvent : event,
        ),
      }));

      const isVisibleInCurrentFilter = isDateVisibleInCalendarScope(
        updatedEvent.date,
        selectedDate,
        weekStartMonday,
        agendaScope,
      );

      setDashboardFeedback({
        entity: 'event',
        action: 'updated',
        itemId: updatedEvent.id,
        itemTitle: updatedEvent.title,
        isVisibleInCurrentFilter,
        targetDate: updatedEvent.date,
      });

      return true;
    },
    [dataset.events, selectedDate, weekStartMonday, agendaScope],
  );

  const dismissDashboardFeedback = useCallback(() => {
    setDashboardFeedback(null);
  }, []);

  const handleViewFeedbackTask = useCallback(() => {
    setActiveKpiFilter(null);
    setActiveTab('all');
    setDashboardFeedback(null);
  }, []);

  const handleViewFeedbackEvent = useCallback((targetDate: IsoDateString) => {
    if (!isValidIsoDateString(targetDate)) {
      return;
    }
    setWeekStartMonday(getWeekStartMonday(targetDate));
    setSelectedDate(targetDate);
    setAgendaScope('selected_day');
    setDashboardFeedback(null);
  }, []);

  const toggleTaskCompletion = useCallback(
    (taskId: string) => {
      setDataset((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) => {
          if (task.id !== taskId) {
            return task;
          }
          if (task.status === 'done') {
            return {
              ...task,
              status: task.previousStatus,
              completedAt: null,
            };
          }
          return {
            ...task,
            previousStatus: task.status,
            status: 'done',
            completedAt: today,
          };
        }),
      }));
    },
    [today],
  );

  const handleSelectTab = useCallback((tab: TaskFilterTab) => {
    setActiveKpiFilter(null);
    setActiveTab(tab);
  }, []);

  const handleSelectKpi = useCallback((kpiKey: KpiFilterKey) => {
    setActiveKpiFilter((prev) => (prev === kpiKey ? null : kpiKey));
  }, []);

  const handleClearKpiFilter = useCallback(() => {
    setActiveKpiFilter(null);
  }, []);

  const handlePreviousWeek = useCallback(() => {
    setWeekStartMonday((prev) => {
      const nextWeekStart = addDays(prev, -7);
      setSelectedDate(nextWeekStart);
      return nextWeekStart;
    });
  }, []);

  const handleNextWeek = useCallback(() => {
    setWeekStartMonday((prev) => {
      const nextWeekStart = addDays(prev, 7);
      setSelectedDate(nextWeekStart);
      return nextWeekStart;
    });
  }, []);

  const handleGoToToday = useCallback(() => {
    const freshToday = getTodayIsoInVietnam();
    setToday(freshToday);
    setWeekStartMonday(getWeekStartMonday(freshToday));
    setSelectedDate(freshToday);
    setAgendaScope('selected_day');
  }, []);

  const handleSelectDate = useCallback((date: IsoDateString) => {
    setSelectedDate(date);
    setAgendaScope('selected_day');
  }, []);

  const handleRefresh = useCallback(() => {
    const freshToday = getTodayIsoInVietnam();
    setToday(freshToday);
    setDataset(createMockDashboardData(freshToday));
    setActiveTab('all');
    setActiveKpiFilter(null);
    setSortBy('priority');
    setWeekStartMonday(getWeekStartMonday(freshToday));
    setSelectedDate(freshToday);
    setAgendaScope('selected_day');
    setDashboardFeedback(null);
  }, []);

  const kpiMetrics = useMemo(
    () => computeKpiMetrics(dataset.tasks, today),
    [dataset.tasks, today],
  );

  const folderLabelMap = useMemo(
    () => buildFolderLabelMap(dataset.folders),
    [dataset.folders],
  );

  const folderOptions = useMemo(
    () => buildHierarchicalFolderOptions(dataset.folders),
    [dataset.folders],
  );

  const rootFolderOptions = useMemo(
    () => buildRootFolderOptions(dataset.folders),
    [dataset.folders],
  );

  const validFolderIds = useMemo(
    () => new Set(dataset.folders.map((folder) => folder.id)),
    [dataset.folders],
  );

  const visibleTasks = useMemo(
    () =>
      filterAndSortTasks(
        dataset.tasks,
        today,
        activeTab,
        activeKpiFilter,
        sortBy,
      ),
    [dataset.tasks, today, activeTab, activeKpiFilter, sortBy],
  );

  const folderProgress = useMemo(
    () => computeFolderProgress(dataset.folders, dataset.tasks, today),
    [dataset.folders, dataset.tasks, today],
  );

  const calendarDays = useMemo(
    () =>
      buildWeeklyCalendarDays(
        weekStartMonday,
        today,
        selectedDate,
        dataset.tasks,
        dataset.events,
      ),
    [weekStartMonday, today, selectedDate, dataset.tasks, dataset.events],
  );

  const agendaItems = useMemo(
    () =>
      buildAgendaItems(
        dataset.tasks,
        dataset.events,
        folderLabelMap,
        today,
        selectedDate,
        weekStartMonday,
        agendaScope,
      ),
    [
      dataset.tasks,
      dataset.events,
      folderLabelMap,
      today,
      selectedDate,
      weekStartMonday,
      agendaScope,
    ],
  );

  const totalWeekAgendaCount = useMemo(
    () =>
      buildAgendaItems(
        dataset.tasks,
        dataset.events,
        folderLabelMap,
        today,
        selectedDate,
        weekStartMonday,
        'full_week',
      ).length,
    [
      dataset.tasks,
      dataset.events,
      folderLabelMap,
      today,
      selectedDate,
      weekStartMonday,
    ],
  );

  return {
    today,
    allFolders: dataset.folders,
    allTasks: dataset.tasks,
    allEvents: dataset.events,
    kpiMetrics,
    folderLabelMap,
    folderOptions,
    rootFolderOptions,
    validFolderIds,
    visibleTasks,
    activeTab,
    activeKpiFilter,
    sortBy,
    weekStartMonday,
    selectedDate,
    agendaScope,
    calendarDays,
    agendaItems,
    totalWeekAgendaCount,
    folderProgress,
    dashboardFeedback,
    setSortBy,
    setAgendaScope,
    createFolder,
    updateFolder,
    createTask,
    updateTask,
    createEvent,
    updateEvent,
    dismissDashboardFeedback,
    handleViewFeedbackTask,
    handleViewFeedbackEvent,
    toggleTaskCompletion,
    handleSelectTab,
    handleSelectKpi,
    handleClearKpiFilter,
    handlePreviousWeek,
    handleNextWeek,
    handleGoToToday,
    handleSelectDate,
    handleRefresh,
  };
}
