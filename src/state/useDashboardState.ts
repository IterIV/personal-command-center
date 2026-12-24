import { businessYearOf } from '../utils/businessCalendar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildAgendaItems,
  buildOverdueBacklogItems,
  buildAvailableBusinessYears,
  buildFolderLabelMap,
  buildHierarchicalFolderOptions,
  buildRootFolderOptions,
  buildWeeklyCalendarDays,
  computeFolderProgress,
  computeKpiMetrics,
  countPriorYearOverdueTasks,
  doesTaskMatchCurrentFilter,
  filterAndSortTaskDisplayUnits,
  filterDataByBusinessYear,
  isDateVisibleInCalendarScope,
  validateFolderParentRelation,
} from '../selectors/dashboardSelectors';
import {
  completeFolderApi,
  createEventApi,
  createFolderApi,
  createSubtaskApi,
  createTaskApi,
  fetchDashboardSnapshot,
  reopenFolderApi,
  restoreTaskApi,
  toggleTaskCompletionApi,
  updateSubtaskApi,
  updateEventApi,
  updateFolderApi,
  updateTaskApi,
} from '../services/dashboardApi';
import type {
  AgendaScope,
  BusinessYearFilter,
  CalendarEvent,
  CreateEventInput,
  CreateFolderInput,
  CreateSubtaskInput,
  CreateTaskInput,
  DashboardDataset,
  DashboardFeedback,
  Folder,
  IsoDateString,
  KpiFilterKey,
  MutationResult,
  SubtaskMutationResult,
  SubtaskStatus,
  Task,
  TaskDisplayUnit,
  TaskFilterTab,
  TaskSortOption,
  TaskSubtask,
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
  | {
      kind: 'toggle_task';
      taskId: string;
      /** F08 R17.3: explicit target + chosen actual date are replayed on retry. */
      completed?: boolean;
      completedOn?: string;
    }
  | {
      kind: 'subtask_status';
      subtaskId: string;
      targetStatus: SubtaskStatus;
      completedOn?: string;
    };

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
  subtasks: [],
  events: [],
};

function upsertSubtaskById(
  subtasks: TaskSubtask[],
  incoming: TaskSubtask,
): TaskSubtask[] {
  const index = subtasks.findIndex((item) => item.id === incoming.id);
  if (index === -1) {
    return [...subtasks, incoming];
  }
  return subtasks.map((item) => (item.id === incoming.id ? incoming : item));
}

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
  const [subtaskInFlightIds, setSubtaskInFlightIds] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );

  const [selectedBusinessYear, setSelectedBusinessYear] =
    useState<BusinessYearFilter>(() => businessYearOf(getTodayIsoInVietnam()));
  const hasUserSelectedYearRef = useRef(false);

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
  const subtaskInFlightRef = useRef<Set<string>>(new Set());
  const notificationSeqRef = useRef(0);
  const actionErrorRecordRef = useRef<ActionErrorRecord | null>(null);

  const datasetRef = useRef(dataset);
  datasetRef.current = dataset;

  const filterContextRef = useRef({
    today,
    selectedBusinessYear,
    activeTab,
    activeKpiFilter,
    selectedDate,
    weekStartMonday,
    agendaScope,
  });
  filterContextRef.current = {
    today,
    selectedBusinessYear,
    activeTab,
    activeKpiFilter,
    selectedDate,
    weekStartMonday,
    agendaScope,
  };

  const handleSelectBusinessYear = useCallback((year: BusinessYearFilter) => {
    hasUserSelectedYearRef.current = true;
    setSelectedBusinessYear(year);
  }, []);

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

        const { folders, tasks, subtasks, events, serverToday } = result.data;
        const isFirstLoad = !hasLoadedOnceRef.current;
        hasLoadedOnceRef.current = true;

        setDataset({ folders, tasks, subtasks, events });
        setToday(serverToday);
        setLoadError(null);
        resolveActionError((source) => source.kind === 'refresh');
        setLoadStatus('ready');

        if (isFirstLoad) {
          setWeekStartMonday(getWeekStartMonday(serverToday));
          setSelectedDate(serverToday);
          if (!hasUserSelectedYearRef.current) {
            setSelectedBusinessYear(businessYearOf(serverToday));
          }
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
          error:
            relationCheck.reason ??
            'Hồ sơ cấp trên không hợp lệ hoặc không phải hồ sơ lớn.',
        };
      }

      const normalizedYear =
        input.folderType === 'recurring' ? null : input.businessYear;

      const result = await createFolderApi(
        {
          name: trimmedName,
          parentId: input.parentId,
          folderType: input.folderType,
          businessYear: normalizedYear,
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
        return {
          ok: false,
          error: result.message,
          code: result.code,
          details: result.details,
        };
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

      const normalizedYear =
        input.folderType === 'recurring' ? null : input.businessYear;

      const result = await updateFolderApi(folderId, {
        name: trimmedName,
        folderType: input.folderType,
        businessYear: normalizedYear,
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
        return {
          ok: false,
          error: result.message,
          code: result.code,
          details: result.details,
        };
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

  const completeFolder = useCallback(
    async (folderId: string): Promise<MutationResult> => {
      const result = await completeFolderApi(folderId);

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return {
          ok: false,
          error: result.message,
          code: result.code,
          details: result.details,
        };
      }

      const completedFolder = result.data;
      setDataset((prev) => ({
        ...prev,
        folders: upsertFolderById(prev.folders, completedFolder),
      }));
      reportDashboardFeedback({
        entity: 'folder',
        action: 'completed',
        itemId: completedFolder.id,
        itemTitle: completedFolder.name,
        isVisibleInCurrentFilter: true,
      });

      return { ok: true };
    },
    [notifySessionExpired, reportDashboardFeedback],
  );

  const reopenFolder = useCallback(
    async (folderId: string): Promise<MutationResult> => {
      const result = await reopenFolderApi(folderId);

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return {
          ok: false,
          error: result.message,
          code: result.code,
          details: result.details,
        };
      }

      const reopenedFolder = result.data;
      setDataset((prev) => ({
        ...prev,
        folders: upsertFolderById(prev.folders, reopenedFolder),
      }));
      reportDashboardFeedback({
        entity: 'folder',
        action: 'reopened',
        itemId: reopenedFolder.id,
        itemTitle: reopenedFolder.name,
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
          businessYear: input.businessYear,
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
        return { ok: false, error: result.message, code: result.code };
      }

      const createdTask = result.data;
      setDataset((prev) => ({
        ...prev,
        tasks: upsertTaskAtTopById(prev.tasks, createdTask),
      }));

      const ctx = filterContextRef.current;
      const matchesYear =
        ctx.selectedBusinessYear === 'all' ||
        createdTask.businessYear === ctx.selectedBusinessYear;
      const isVisibleInCurrentFilter =
        matchesYear &&
        doesTaskMatchCurrentFilter(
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
        businessYear: input.businessYear,
        notes: input.notes.trim(),
        ...(input.completedOn !== undefined
          ? { completedOn: input.completedOn }
          : {}),
      });

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message, code: result.code };
      }

      const updatedTask = result.data;
      setDataset((prev) => ({
        ...prev,
        tasks: upsertTaskAtTopById(prev.tasks, updatedTask),
      }));

      const ctx = filterContextRef.current;
      const matchesYear =
        ctx.selectedBusinessYear === 'all' ||
        updatedTask.businessYear === ctx.selectedBusinessYear;
      const isVisibleInCurrentFilter =
        matchesYear &&
        doesTaskMatchCurrentFilter(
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
          businessYear: input.businessYear,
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
        return { ok: false, error: result.message, code: result.code };
      }

      const createdEvent = result.data;
      setDataset((prev) => ({
        ...prev,
        events: upsertEventById(prev.events, createdEvent),
      }));

      const ctx = filterContextRef.current;
      const matchesYear =
        ctx.selectedBusinessYear === 'all' ||
        createdEvent.businessYear === ctx.selectedBusinessYear;
      const isVisibleInCurrentFilter =
        matchesYear &&
        isDateVisibleInCalendarScope(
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
        (existingEvent.status === 'completed' ||
          existingEvent.status === 'cancelled') &&
        (input.date !== existingEvent.date ||
          input.isAllDay !== existingEvent.isAllDay ||
          resolvedStartTime !== existingEvent.startTime ||
          resolvedEndTime !== existingEvent.endTime)
      ) {
        return {
          ok: false,
          error:
            'Sự kiện đã kết thúc hoặc đã hủy không cho phép điều chỉnh thời gian.',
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
        businessYear: input.businessYear,
      });

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message, code: result.code };
      }

      const updatedEvent = result.data;
      setDataset((prev) => ({
        ...prev,
        events: upsertEventById(prev.events, updatedEvent),
      }));

      const ctx = filterContextRef.current;
      const matchesYear =
        ctx.selectedBusinessYear === 'all' ||
        updatedEvent.businessYear === ctx.selectedBusinessYear;
      const isVisibleInCurrentFilter =
        matchesYear &&
        isDateVisibleInCalendarScope(
          updatedEvent.date,
          ctx.selectedDate,
          ctx.weekStartMonday,
          ctx.agendaScope,
        );

      let feedbackAction: DashboardFeedback['action'] = 'updated';
      if (existingEvent !== undefined && existingEvent.status !== updatedEvent.status) {
        if (updatedEvent.status === 'cancelled') {
          feedbackAction = 'cancelled';
        } else if (existingEvent.status === 'cancelled' && updatedEvent.status === 'scheduled') {
          feedbackAction = 'restored';
        } else if (updatedEvent.status === 'completed') {
          feedbackAction = 'completed';
        } else if (existingEvent.status === 'completed' && updatedEvent.status === 'scheduled') {
          feedbackAction = 'reopened';
        }
      }

      reportDashboardFeedback({
        entity: 'event',
        action: feedbackAction,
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

  const applySubtaskMutation = useCallback(
    (result: SubtaskMutationResult) => {
      setDataset((prev) => ({
        ...prev,
        subtasks: upsertSubtaskById(prev.subtasks, result.subtask),
        tasks: prev.tasks.map((task) =>
          task.id === result.parentTask.id ? result.parentTask : task,
        ),
      }));
    },
    [],
  );

  // Server-confirmed create: the new subtask and the recomputed parent come from the API.
  const createSubtask = useCallback(
    async (
      taskId: string,
      input: CreateSubtaskInput,
      clientRequestId: string,
    ): Promise<MutationResult> => {
      const trimmedTitle = input.title.trim();
      if (trimmedTitle.length === 0) {
        return { ok: false, error: 'Vui lòng nhập tên công việc con.' };
      }
      if (input.dueDate !== null && !isValidIsoDateString(input.dueDate)) {
        return { ok: false, error: 'Hạn công việc con không hợp lệ.' };
      }

      const result = await createSubtaskApi(
        taskId,
        { ...input, title: trimmedTitle, notes: input.notes.trim() },
        clientRequestId,
      );

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message, code: result.code };
      }

      applySubtaskMutation(result.data);
      return { ok: true };
    },
    [applySubtaskMutation, notifySessionExpired],
  );

  // Explicit target status (T1 / T2 / T4 / T4b). Concurrent calls for the same subtask are ignored.
  const updateSubtaskStatus = useCallback(
    async (
      subtaskId: string,
      status: SubtaskStatus,
      completedOn?: string,
    ): Promise<MutationResult> => {
      if (subtaskInFlightRef.current.has(subtaskId)) {
        return { ok: true };
      }

      subtaskInFlightRef.current.add(subtaskId);
      setSubtaskInFlightIds(new Set(subtaskInFlightRef.current));

      try {
        const result = await updateSubtaskApi(subtaskId, {
          status,
          ...(completedOn !== undefined ? { completedOn } : {}),
        });

        if (!isMountedRef.current) {
          return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
        }

        if (!result.ok) {
          if (result.kind === 'unauthorized') {
            notifySessionExpired();
          }
          return { ok: false, error: result.message, code: result.code };
        }

        applySubtaskMutation(result.data);
        resolveActionError(
          (source) =>
            source.kind === 'subtask_status' && source.subtaskId === subtaskId,
        );
        return { ok: true };
      } finally {
        subtaskInFlightRef.current.delete(subtaskId);
        if (isMountedRef.current) {
          setSubtaskInFlightIds(new Set(subtaskInFlightRef.current));
        }
      }
    },
    [applySubtaskMutation, notifySessionExpired, resolveActionError],
  );

  // Checklist tick from list rows: failures surface in the global toast with retry.
  const toggleSubtaskFromList = useCallback(
    async (
      subtaskId: string,
      status: SubtaskStatus,
      completedOn?: string,
    ) => {
      const result = await updateSubtaskStatus(subtaskId, status, completedOn);
      if (!isMountedRef.current || result.ok) {
        return;
      }
      reportActionError(result.error, {
        kind: 'subtask_status',
        subtaskId,
        targetStatus: status,
        completedOn,
      });
    },
    [updateSubtaskStatus, reportActionError],
  );

  const restoreTask = useCallback(
    async (taskId: string): Promise<MutationResult> => {
      const result = await restoreTaskApi(taskId);

      if (!isMountedRef.current) {
        return { ok: false, error: 'Phiên làm việc đã thay đổi.' };
      }

      if (!result.ok) {
        if (result.kind === 'unauthorized') {
          notifySessionExpired();
        }
        return { ok: false, error: result.message, code: result.code };
      }

      const restored = result.data;
      setDataset((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) =>
          task.id === restored.id ? restored : task,
        ),
      }));
      return { ok: true };
    },
    [notifySessionExpired],
  );

  const toggleTaskCompletion = useCallback(
    async (
      taskId: string,
      options: { completed?: boolean; completedOn?: string } = {},
    ) => {
      if (togglingTaskIdsRef.current.has(taskId)) {
        return;
      }

      togglingTaskIdsRef.current.add(taskId);
      setTogglingTaskIds(new Set(togglingTaskIdsRef.current));

      try {
        const result = await toggleTaskCompletionApi(taskId, options);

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
            completed: options.completed,
            completedOn: options.completedOn,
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
    if (current.source.kind === 'subtask_status') {
      void toggleSubtaskFromList(
        current.source.subtaskId,
        current.source.targetStatus,
        current.source.completedOn,
      );
      return;
    }
    void toggleTaskCompletion(current.source.taskId, {
      completed: current.source.completed,
      completedOn: current.source.completedOn,
    });
  }, [loadSnapshot, toggleSubtaskFromList, toggleTaskCompletion]);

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

  const availableBusinessYears = useMemo(
    () =>
      buildAvailableBusinessYears(
        dataset.folders,
        dataset.tasks,
        dataset.events,
        today,
      ),
    [dataset.folders, dataset.tasks, dataset.events, today],
  );

  const priorBusinessYear = useMemo(() => businessYearOf(today) - 1, [today]);

  const priorYearOverdueCount = useMemo(
    () => countPriorYearOverdueTasks(dataset.tasks, today, selectedBusinessYear),
    [dataset.tasks, today, selectedBusinessYear],
  );

  const yearFiltered = useMemo(
    () =>
      filterDataByBusinessYear(
        dataset.folders,
        dataset.tasks,
        dataset.events,
        selectedBusinessYear,
      ),
    [dataset.folders, dataset.tasks, dataset.events, selectedBusinessYear],
  );

  // Subtasks inherit their parent's business year; cancelled parents are already excluded from yearFiltered.tasks.
  const yearSubtasks = useMemo(() => {
    const visibleTaskIds = new Set(yearFiltered.tasks.map((task) => task.id));
    return dataset.subtasks.filter((subtask) => visibleTaskIds.has(subtask.taskId));
  }, [dataset.subtasks, yearFiltered.tasks]);

  const kpiMetrics = useMemo(
    () => computeKpiMetrics(yearFiltered.tasks, today, yearSubtasks),
    [yearFiltered.tasks, yearSubtasks, today],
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

  const visibleUnits = useMemo<TaskDisplayUnit[]>(
    () =>
      filterAndSortTaskDisplayUnits(
        yearFiltered.tasks,
        yearSubtasks,
        today,
        activeTab,
        activeKpiFilter,
        sortBy,
      ),
    [yearFiltered.tasks, yearSubtasks, today, activeTab, activeKpiFilter, sortBy],
  );

  const folderProgress = useMemo(
    () =>
      computeFolderProgress(
        yearFiltered.folders,
        yearFiltered.tasks,
        yearFiltered.events,
        today,
        yearSubtasks,
      ),
    [yearFiltered.folders, yearFiltered.tasks, yearFiltered.events, yearSubtasks, today],
  );

  // Full folder progress tree (for Drawer lookup even if year filter hides a folder)
  const allFolderProgress = useMemo(
    () =>
      computeFolderProgress(
        dataset.folders,
        yearFiltered.tasks,
        yearFiltered.events,
        today,
        yearSubtasks,
      ),
    [dataset.folders, yearFiltered.tasks, yearFiltered.events, yearSubtasks, today],
  );

  const calendarDays = useMemo(
    () =>
      buildWeeklyCalendarDays(
        weekStartMonday,
        today,
        selectedDate,
        yearFiltered.tasks,
        yearFiltered.events,
        yearSubtasks,
      ),
    [
      weekStartMonday,
      today,
      selectedDate,
      yearFiltered.tasks,
      yearFiltered.events,
      yearSubtasks,
    ],
  );

  // F08-04: the full-week agenda is built once; it feeds both the week count and the
  // 'full_week' scope (the selected-day scope is the only extra pass).
  const weekAgendaItems = useMemo(
    () =>
      buildAgendaItems(
        yearFiltered.tasks,
        yearFiltered.events,
        folderLabelMap,
        today,
        selectedDate,
        weekStartMonday,
        'full_week',
        yearSubtasks,
      ),
    [
      yearFiltered.tasks,
      yearFiltered.events,
      yearSubtasks,
      folderLabelMap,
      today,
      selectedDate,
      weekStartMonday,
    ],
  );

  const agendaItems = useMemo(
    () =>
      agendaScope === 'full_week'
        ? weekAgendaItems
        : buildAgendaItems(
            yearFiltered.tasks,
            yearFiltered.events,
            folderLabelMap,
            today,
            selectedDate,
            weekStartMonday,
            agendaScope,
            yearSubtasks,
          ),
    [
      weekAgendaItems,
      yearFiltered.tasks,
      yearFiltered.events,
      yearSubtasks,
      folderLabelMap,
      today,
      selectedDate,
      weekStartMonday,
      agendaScope,
    ],
  );

  const totalWeekAgendaCount = weekAgendaItems.length;

  // F08 R18: overdue Leaf-Units whose original due date precedes the displayed week.
  const overdueBacklogItems = useMemo(
    () =>
      buildOverdueBacklogItems(
        yearFiltered.tasks,
        yearSubtasks,
        folderLabelMap,
        today,
        weekStartMonday,
      ),
    [yearFiltered.tasks, yearSubtasks, folderLabelMap, today, weekStartMonday],
  );

  const actionError = actionErrorRecord?.message ?? null;
  const actionErrorId = actionErrorRecord?.id ?? null;
  const activeErrorSource = actionErrorRecord?.source ?? null;
  const isRetryingActionError =
    activeErrorSource === null
      ? false
      : activeErrorSource.kind === 'refresh'
        ? isRefreshing
        : activeErrorSource.kind === 'subtask_status'
          ? subtaskInFlightIds.has(activeErrorSource.subtaskId)
          : togglingTaskIds.has(activeErrorSource.taskId);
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
    selectedBusinessYear,
    availableBusinessYears,
    priorBusinessYear,
    priorYearOverdueCount,
    allFolders: dataset.folders,
    allTasks: yearFiltered.tasks,
    allUnfilteredTasks: dataset.tasks,
    allEvents: yearFiltered.events,
    allUnfilteredEvents: dataset.events,
    kpiMetrics,
    folderLabelMap,
    folderOptions,
    rootFolderOptions,
    validFolderIds,
    visibleUnits,
    allSubtasks: dataset.subtasks,
    subtaskInFlightIds,
    activeTab,
    activeKpiFilter,
    sortBy,
    weekStartMonday,
    selectedDate,
    agendaScope,
    calendarDays,
    agendaItems,
    overdueBacklogItems,
    totalWeekAgendaCount,
    folderProgress,
    allFolderProgress,
    dashboardFeedback,
    dashboardFeedbackId,
    setSortBy,
    setAgendaScope,
    handleSelectBusinessYear,
    createFolder,
    updateFolder,
    completeFolder,
    reopenFolder,
    createTask,
    updateTask,
    createSubtask,
    updateSubtaskStatus,
    toggleSubtaskFromList,
    restoreTask,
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
