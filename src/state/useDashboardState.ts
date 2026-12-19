import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  createEventApi,
  createFolderApi,
  createTaskApi,
  fetchDashboardSnapshot,
  toggleTaskCompletionApi,
  updateEventApi,
  updateFolderApi,
  updateTaskApi,
} from '../services/dashboardApi';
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
  MutationResult,
  Task,
  TaskFilterTab,
  TaskSortOption,
  UpdateEventInput,
  UpdateFolderInput,
  UpdateTaskInput,
} from '../types/dashboard';
import {
  addDays,
  getTodayIsoInVietnam,
  getWeekStartMonday,
  isEndTimeAfterStartTime,
  isValidIsoDateString,
  isValidTime24h,
} from '../utils/dateUtils';

export type DashboardLoadStatus = 'loading' | 'ready' | 'error';

export type ActionErrorSource =
  | { kind: 'refresh' }
  | { kind: 'toggle_task'; taskId: string };

interface ActionErrorRecord {
  id: string;
  message: string;
  source: ActionErrorSource;
}

interface DashboardFeedbackRecord {
  id: string;
  feedback: DashboardFeedback;
}

export interface UseDashboardStateOptions {
  onSessionExpired?: () => void;
}

const EMPTY_DATASET: DashboardDataset = {
  folders: [],
  tasks: [],
  events: [],
};

function upsertFolderById(folders: Folder[], incoming: Folder): Folder[] {
  const index = folders.findIndex((item) => item.id === incoming.id);
  if (index === -1) {
    return [...folders, incoming];
  }
  return folders.map((item) => (item.id === incoming.id ? incoming : item));
}

function upsertTaskAtTopById(tasks: Task[], incoming: Task): Task[] {
  const index = tasks.findIndex((item) => item.id === incoming.id);
  if (index === -1) {
    return [incoming, ...tasks];
  }
  return tasks.map((item) => (item.id === incoming.id ? incoming : item));
}

function upsertEventById(
  events: CalendarEvent[],
  incoming: CalendarEvent,
): CalendarEvent[] {
  const index = events.findIndex((item) => item.id === incoming.id);
  if (index === -1) {
    return [...events, incoming];
  }
  return events.map((item) => (item.id === incoming.id ? incoming : item));
}

export function useDashboardState(options: UseDashboardStateOptions = {}) {
  const [today, setToday] = useState<IsoDateString>(() =>
    getTodayIsoInVietnam(),
  );
  const [dataset, setDataset] = useState<DashboardDataset>(EMPTY_DATASET);
  const [loadStatus, setLoadStatus] = useState<DashboardLoadStatus>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionErrorRecord, setActionErrorRecord] =
    useState<ActionErrorRecord | null>(null);
  const [togglingTaskIds, setTogglingTaskIds] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );

  const [activeTab, setActiveTab] = useState<TaskFilterTab>('all');
  const [activeKpiFilter, setActiveKpiFilter] = useState<KpiFilterKey | null>(
    null,
  );
  const [sortBy, setSortBy] = useState<TaskSortOption>('priority');

  const [weekStartMonday, setWeekStartMonday] = useState<IsoDateString>(() =>
    getWeekStartMonday(getTodayIsoInVietnam()),
  );
  const [selectedDate, setSelectedDate] = useState<IsoDateString>(() =>
    getTodayIsoInVietnam(),
  );
  const [agendaScope, setAgendaScope] = useState<AgendaScope>('selected_day');

  const [dashboardFeedbackRecord, setDashboardFeedbackRecord] =
    useState<DashboardFeedbackRecord | null>(null);

  const onSessionExpiredRef = useRef(options.onSessionExpired);
  onSessionExpiredRef.current = options.onSessionExpired;

  const isMountedRef = useRef(true);
  const hasLoadedOnceRef = useRef(false);
  const loadAbortRef = useRef<AbortController | null>(null);
  const loadSequenceRef = useRef(0);
  const togglingTaskIdsRef = useRef<Set<string>>(new Set());
  const notificationSeqRef = useRef(0);
  const actionErrorRecordRef = useRef<ActionErrorRecord | null>(null);

  const datasetRef = useRef(dataset);
  datasetRef.current = dataset;

  const filterContextRef = useRef({
    today,
    activeTab,
    activeKpiFilter,
    selectedDate,
    weekStartMonday,
    agendaScope,
  });
  filterContextRef.current = {
    today,
    activeTab,
    activeKpiFilter,
    selectedDate,
    weekStartMonday,
    agendaScope,
  };

  const notifySessionExpired = useCallback(() => {
    if (loadAbortRef.current !== null) {
      loadAbortRef.current.abort();
      loadAbortRef.current = null;
    }
    onSessionExpiredRef.current?.();
  }, []);

  const reportActionError = useCallback(
    (message: string, source: ActionErrorSource) => {
      const next: ActionErrorRecord = {
        id: `error:${++notificationSeqRef.current}`,
        message,
        source,
      };
      actionErrorRecordRef.current = next;
      setActionErrorRecord(next);
      setDashboardFeedbackRecord(null);
    },
    [],
  );

  const resolveActionError = useCallback(
    (matches: (source: ActionErrorSource) => boolean) => {
      const current = actionErrorRecordRef.current;
      if (current !== null && matches(current.source)) {
        actionErrorRecordRef.current = null;
        setActionErrorRecord((prev) =>
          prev !== null && prev.id === current.id ? null : prev,
        );
      }
    },
    [],
  );

  const reportDashboardFeedback = useCallback((feedback: DashboardFeedback) => {
    if (actionErrorRecordRef.current !== null) {
      return;
    }
    setDashboardFeedbackRecord({
      id: `success:${++notificationSeqRef.current}`,
      feedback,
    });
  }, []);

  const loadSnapshot = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (loadAbortRef.current !== null) {
        loadAbortRef.current.abort();
      }
      const controller = new AbortController();
      loadAbortRef.current = controller;
      const requestSeq = ++loadSequenceRef.current;

      if (mode === 'initial' || !hasLoadedOnceRef.current) {
        setLoadStatus('loading');
        setLoadError(null);
      } else {
        setIsRefreshing(true);
      }

      try {
        const result = await fetchDashboardSnapshot(controller.signal);

        if (!isMountedRef.current || loadSequenceRef.current !== requestSeq) {
          return;
        }

        if (!result.ok) {
          if (result.kind === 'unauthorized') {
            notifySessionExpired();
            return;
          }

          if (!hasLoadedOnceRef.current) {
            setLoadError(result.message);
            setLoadStatus('error');
          } else {
            reportActionError(result.message, { kind: 'refresh' });
          }
          return;
        }

        const { folders, tasks, events, serverToday } = result.data;
        const isFirstLoad = !hasLoadedOnceRef.current;
        hasLoadedOnceRef.current = true;

        setDataset({ folders, tasks, events });
        setToday(serverToday);
        setLoadError(null);
        resolveActionError((source) => source.kind === 'refresh');
        setLoadStatus('ready');

        if (isFirstLoad) {
          setWeekStartMonday(getWeekStartMonday(serverToday));
          setSelectedDate(serverToday);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        if (!isMountedRef.current || loadSequenceRef.current !== requestSeq) {
          return;
        }
        const fallbackMessage =
          'Không thể tải dữ liệu từ máy chủ. Vui lòng thử lại.';
        if (!hasLoadedOnceRef.current) {
          setLoadError(fallbackMessage);
          setLoadStatus('error');
        } else {
          reportActionError(fallbackMessage, { kind: 'refresh' });
        }
      } finally {
        if (loadAbortRef.current === controller) {
          loadAbortRef.current = null;
        }
        if (isMountedRef.current && loadSequenceRef.current === requestSeq) {
          setIsRefreshing(false);
        }
      }
    },
    [notifySessionExpired, reportActionError, resolveActionError],
  );

  useEffect(() => {
    isMountedRef.current = true;
    void loadSnapshot('initial');
    return () => {
      isMountedRef.current = false;
      if (loadAbortRef.current !== null) {
        loadAbortRef.current.abort();
        loadAbortRef.current = null;
      }
    };
  }, [loadSnapshot]);

  // Auto-dismiss lifecycle for dashboardFeedback is owned by ToastNotification (NF-04: 3s).

  const createFolder = useCallback(
    async (
      input: CreateFolderInput,
      clientRequestId: string,
    ): Promise<MutationResult> => {
      const trimmedName = input.name.trim();
      if (trimmedName.length === 0) {
        return { ok: false, error: 'Vui lòng nhập tên hồ sơ.' };
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return {
          ok: false,
          error: 'Ngày thời hạn không hợp lệ (định dạng YYYY-MM-DD).',
        };
      }

      const relationCheck = validateFolderParentRelation(
        datasetRef.current.folders,
        input.parentId,
      );
      if (!relationCheck.valid) {
        return {
          ok: false,
          error: 'Hồ sơ cấp trên không hợp lệ hoặc không phải hồ sơ lớn.',
        };
      }

      const result = await createFolderApi(
        {
          name: trimmedName,
          parentId: input.parentId,
          dueDate: input.dueDate,
          notes: input.notes.trim(),
        },
        clientRequestId,
      );

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message };
      }

      const createdFolder = result.data;
      setDataset((prev) => ({
        ...prev,
        folders: upsertFolderById(prev.folders, createdFolder),
      }));
      reportDashboardFeedback({
        entity: 'folder',
        action: 'created',
        itemId: createdFolder.id,
        itemTitle: createdFolder.name,
        isVisibleInCurrentFilter: true,
      });

      return { ok: true };
    },
    [notifySessionExpired, reportDashboardFeedback],
  );

  const updateFolder = useCallback(
    async (
      folderId: string,
      input: UpdateFolderInput,
    ): Promise<MutationResult> => {
      const trimmedName = input.name.trim();
      if (trimmedName.length === 0) {
        return { ok: false, error: 'Vui lòng nhập tên hồ sơ.' };
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return {
          ok: false,
          error: 'Ngày thời hạn không hợp lệ (định dạng YYYY-MM-DD).',
        };
      }

      const result = await updateFolderApi(folderId, {
        name: trimmedName,
        dueDate: input.dueDate,
        notes: input.notes.trim(),
      });

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message };
      }

      const updatedFolder = result.data;
      setDataset((prev) => ({
        ...prev,
        folders: upsertFolderById(prev.folders, updatedFolder),
      }));
      reportDashboardFeedback({
        entity: 'folder',
        action: 'updated',
        itemId: updatedFolder.id,
        itemTitle: updatedFolder.name,
        isVisibleInCurrentFilter: true,
      });

      return { ok: true };
    },
    [notifySessionExpired, reportDashboardFeedback],
  );

  const createTask = useCallback(
    async (
      input: CreateTaskInput,
      clientRequestId: string,
    ): Promise<MutationResult> => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return { ok: false, error: 'Vui lòng nhập tên công việc.' };
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return {
          ok: false,
          error: 'Ngày thời hạn không hợp lệ (định dạng YYYY-MM-DD).',
        };
      }
      if (
        input.folderId !== null &&
        !datasetRef.current.folders.some(
          (folder) => folder.id === input.folderId,
        )
      ) {
        return { ok: false, error: 'Hồ sơ tham chiếu không tồn tại.' };
      }

      const result = await createTaskApi(
        {
          title: trimmedTitle,
          dueDate: input.dueDate,
          priority: input.priority,
          folderId: input.folderId,
          notes: input.notes.trim(),
        },
        clientRequestId,
      );

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message };
      }

      const createdTask = result.data;
      setDataset((prev) => ({
        ...prev,
        tasks: upsertTaskAtTopById(prev.tasks, createdTask),
      }));

      const ctx = filterContextRef.current;
      const isVisibleInCurrentFilter = doesTaskMatchCurrentFilter(
        createdTask,
        ctx.today,
        ctx.activeTab,
        ctx.activeKpiFilter,
      );

      reportDashboardFeedback({
        entity: 'task',
        action: 'created',
        itemId: createdTask.id,
        itemTitle: createdTask.title,
        isVisibleInCurrentFilter,
      });

      return { ok: true };
    },
    [notifySessionExpired, reportDashboardFeedback],
  );

  const updateTask = useCallback(
    async (
      taskId: string,
      input: UpdateTaskInput,
    ): Promise<MutationResult> => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return { ok: false, error: 'Vui lòng nhập tên công việc.' };
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return {
          ok: false,
          error: 'Ngày thời hạn không hợp lệ (định dạng YYYY-MM-DD).',
        };
      }
      if (
        input.folderId !== null &&
        !datasetRef.current.folders.some(
          (folder) => folder.id === input.folderId,
        )
      ) {
        return { ok: false, error: 'Hồ sơ được chọn không tồn tại.' };
      }

      const result = await updateTaskApi(taskId, {
        title: trimmedTitle,
        status: input.status,
        dueDate: input.dueDate,
        priority: input.priority,
        folderId: input.folderId,
        notes: input.notes.trim(),
      });

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message };
      }

      const updatedTask = result.data;
      setDataset((prev) => ({
        ...prev,
        tasks: upsertTaskAtTopById(prev.tasks, updatedTask),
      }));

      const ctx = filterContextRef.current;
      const isVisibleInCurrentFilter = doesTaskMatchCurrentFilter(
        updatedTask,
        ctx.today,
        ctx.activeTab,
        ctx.activeKpiFilter,
      );

      reportDashboardFeedback({
        entity: 'task',
        action: 'updated',
        itemId: updatedTask.id,
        itemTitle: updatedTask.title,
        isVisibleInCurrentFilter,
      });

      return { ok: true };
    },
    [notifySessionExpired, reportDashboardFeedback],
  );

  const createEvent = useCallback(
    async (
      input: CreateEventInput,
      clientRequestId: string,
    ): Promise<MutationResult> => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return { ok: false, error: 'Vui lòng nhập tên sự kiện.' };
      }
      if (!isValidIsoDateString(input.date)) {
        return {
          ok: false,
          error: 'Ngày diễn ra không hợp lệ (định dạng YYYY-MM-DD).',
        };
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
          return {
            ok: false,
            error: 'Giờ kết thúc phải sau giờ bắt đầu trong cùng một ngày.',
          };
        }
        resolvedStartTime = input.startTime;
        resolvedEndTime = input.endTime;
      }

      if (
        input.folderId !== null &&
        !datasetRef.current.folders.some(
          (folder) => folder.id === input.folderId,
        )
      ) {
        return { ok: false, error: 'Hồ sơ tham chiếu không tồn tại.' };
      }

      const result = await createEventApi(
        {
          title: trimmedTitle,
          date: input.date,
          isAllDay: input.isAllDay,
          startTime: resolvedStartTime,
          endTime: resolvedEndTime,
          location: input.location.trim(),
          notes: input.notes.trim(),
          folderId: input.folderId,
        },
        clientRequestId,
      );

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message };
      }

      const createdEvent = result.data;
      setDataset((prev) => ({
        ...prev,
        events: upsertEventById(prev.events, createdEvent),
      }));

      const ctx = filterContextRef.current;
      const isVisibleInCurrentFilter = isDateVisibleInCalendarScope(
        createdEvent.date,
        ctx.selectedDate,
        ctx.weekStartMonday,
        ctx.agendaScope,
      );

      reportDashboardFeedback({
        entity: 'event',
        action: 'created',
        itemId: createdEvent.id,
        itemTitle: createdEvent.title,
        isVisibleInCurrentFilter,
        targetDate: createdEvent.date,
      });

      return { ok: true };
    },
    [notifySessionExpired, reportDashboardFeedback],
  );

  const updateEvent = useCallback(
    async (
      eventId: string,
      input: UpdateEventInput,
    ): Promise<MutationResult> => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return { ok: false, error: 'Vui lòng nhập tên sự kiện.' };
      }
      if (!isValidIsoDateString(input.date)) {
        return {
          ok: false,
          error: 'Ngày diễn ra không hợp lệ (định dạng YYYY-MM-DD).',
        };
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
          return {
            ok: false,
            error: 'Giờ kết thúc phải sau giờ bắt đầu trong cùng một ngày.',
          };
        }
        resolvedStartTime = input.startTime;
        resolvedEndTime = input.endTime;
      }

      if (
        input.folderId !== null &&
        !datasetRef.current.folders.some(
          (folder) => folder.id === input.folderId,
        )
      ) {
        return { ok: false, error: 'Hồ sơ tham chiếu không tồn tại.' };
      }

      const existingEvent = datasetRef.current.events.find(
        (item) => item.id === eventId,
      );
      if (
        existingEvent !== undefined &&
        existingEvent.status === 'completed' &&
        (input.date !== existingEvent.date ||
          input.isAllDay !== existingEvent.isAllDay ||
          resolvedStartTime !== existingEvent.startTime ||
          resolvedEndTime !== existingEvent.endTime)
      ) {
        return {
          ok: false,
          error: 'Sự kiện đã kết thúc không cho phép điều chỉnh thời gian.',
        };
      }

      const result = await updateEventApi(eventId, {
        title: trimmedTitle,
        date: input.date,
        isAllDay: input.isAllDay,
        startTime: resolvedStartTime,
        endTime: resolvedEndTime,
        location: input.location.trim(),
        notes: input.notes.trim(),
        status: input.status,
        folderId: input.folderId,
      });

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message };
      }

      const updatedEvent = result.data;
      setDataset((prev) => ({
        ...prev,
        events: upsertEventById(prev.events, updatedEvent),
      }));

      const ctx = filterContextRef.current;
      const isVisibleInCurrentFilter = isDateVisibleInCalendarScope(
        updatedEvent.date,
        ctx.selectedDate,
        ctx.weekStartMonday,
        ctx.agendaScope,
      );

      reportDashboardFeedback({
        entity: 'event',
        action: 'updated',
        itemId: updatedEvent.id,
        itemTitle: updatedEvent.title,
        isVisibleInCurrentFilter,
        targetDate: updatedEvent.date,
      });

      return { ok: true };
    },
    [notifySessionExpired, reportDashboardFeedback],
  );

  const dismissDashboardFeedback = useCallback(() => {
    setDashboardFeedbackRecord(null);
  }, []);

  const dismissActionError = useCallback(() => {
    actionErrorRecordRef.current = null;
    setActionErrorRecord(null);
  }, []);

  const handleViewFeedbackTask = useCallback(() => {
    setActiveKpiFilter(null);
    setActiveTab('all');
    setDashboardFeedbackRecord(null);
  }, []);

  const handleViewFeedbackEvent = useCallback((targetDate: IsoDateString) => {
    if (!isValidIsoDateString(targetDate)) {
      return;
    }
    setWeekStartMonday(getWeekStartMonday(targetDate));
    setSelectedDate(targetDate);
    setAgendaScope('selected_day');
    setDashboardFeedbackRecord(null);
  }, []);

  const toggleTaskCompletion = useCallback(
    async (taskId: string) => {
      if (togglingTaskIdsRef.current.has(taskId)) {
        return;
      }

      togglingTaskIdsRef.current.add(taskId);
      setTogglingTaskIds(new Set(togglingTaskIdsRef.current));

      try {
        const result = await toggleTaskCompletionApi(taskId);

        if (!isMountedRef.current) {
          return;
        }

        if (!result.ok) {
          if (result.kind === 'unauthorized') {
            notifySessionExpired();
            return;
          }
          reportActionError(result.message, {
            kind: 'toggle_task',
            taskId,
          });
          return;
        }

        const updatedTask = result.data;
        setDataset((prev) => ({
          ...prev,
          tasks: prev.tasks.map((task) =>
            task.id === updatedTask.id ? updatedTask : task,
          ),
        }));
        resolveActionError(
          (source) =>
            source.kind === 'toggle_task' && source.taskId === taskId,
        );
      } finally {
        togglingTaskIdsRef.current.delete(taskId);
        if (isMountedRef.current) {
          setTogglingTaskIds(new Set(togglingTaskIdsRef.current));
        }
      }
    },
    [notifySessionExpired, reportActionError, resolveActionError],
  );

  const retryActionError = useCallback(() => {
    const current = actionErrorRecordRef.current;
    if (current === null) {
      return;
    }
    if (current.source.kind === 'refresh') {
      void loadSnapshot(hasLoadedOnceRef.current ? 'refresh' : 'initial');
      return;
    }
    void toggleTaskCompletion(current.source.taskId);
  }, [loadSnapshot, toggleTaskCompletion]);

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
    const targetToday = filterContextRef.current.today;
    setWeekStartMonday(getWeekStartMonday(targetToday));
    setSelectedDate(targetToday);
    setAgendaScope('selected_day');
  }, []);

  const handleSelectDate = useCallback((date: IsoDateString) => {
    setSelectedDate(date);
    setAgendaScope('selected_day');
  }, []);

  const handleRefresh = useCallback(() => {
    void loadSnapshot(hasLoadedOnceRef.current ? 'refresh' : 'initial');
  }, [loadSnapshot]);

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

  const actionError = actionErrorRecord?.message ?? null;
  const actionErrorId = actionErrorRecord?.id ?? null;
  const isRetryingActionError =
    actionErrorRecord === null
      ? false
      : actionErrorRecord.source.kind === 'refresh'
        ? isRefreshing
        : togglingTaskIds.has(actionErrorRecord.source.taskId);
  const dashboardFeedback = dashboardFeedbackRecord?.feedback ?? null;
  const dashboardFeedbackId = dashboardFeedbackRecord?.id ?? null;

  return {
    today,
    loadStatus,
    loadError,
    isRefreshing,
    actionError,
    actionErrorId,
    isRetryingActionError,
    togglingTaskIds,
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
    dashboardFeedbackId,
    setSortBy,
    setAgendaScope,
    createFolder,
    updateFolder,
    createTask,
    updateTask,
    createEvent,
    updateEvent,
    dismissDashboardFeedback,
    dismissActionError,
    retryActionError,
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
