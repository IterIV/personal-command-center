import { businessYearOf } from '../utils/businessCalendar';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, RefreshCw } from 'lucide-react';
import {
  findFolderProgressById,
  groupSubtasksByTaskId,
  isFolderInClosedScope,
} from '../selectors/dashboardSelectors';
import { useDashboardState } from '../state/useDashboardState';
import type {
  CalendarEvent,
  SubtaskStatus,
  CreateEventInput,
  CreateFolderInput,
  CreateTaskInput,
  Folder,
  FolderProgress,
  MutationResult,
  Task,
  UpdateEventInput,
  UpdateFolderInput,
  UpdateTaskInput,
} from '../types/dashboard';
import { useAnimatedPresence } from '../utils/useAnimatedPresence';
import { DashboardHeader, type DashboardViewMode } from './DashboardHeader';
import { EventDetailDrawer } from './EventDetailDrawer';
import { FolderDetailDrawer } from './FolderDetailDrawer';
import { FolderProgressPanel } from './FolderProgressPanel';
import { KPISummary } from './KPISummary';
import { QuickEventModal } from './QuickEventModal';
import { QuickFolderModal } from './QuickFolderModal';
import { QuickTaskModal } from './QuickTaskModal';
import { useCompletionDialog } from './CompletionDateDialog';
import { ReportPanel } from './ReportPanel';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { TaskPanel } from './TaskPanel';
import {
  ToastNotification,
  type ToastDescriptor,
} from './ToastNotification';
import { WeeklyCalendar } from './WeeklyCalendar';

interface DashboardPageProps {
  onLogout?: () => void;
  onLogoutAll?: () => void;
  onSessionExpired?: () => void;
}

export function DashboardPage({
  onLogout,
  onLogoutAll,
  onSessionExpired,
}: DashboardPageProps = {}) {
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [createTaskDefaultFolderId, setCreateTaskDefaultFolderId] = useState<
    string | null
  >(null);

  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
  const [createFolderDefaultParentId, setCreateFolderDefaultParentId] =
    useState<string | null>(null);

  const [isCreateEventOpen, setIsCreateEventOpen] = useState(false);
  const [createEventDefaultFolderId, setCreateEventDefaultFolderId] = useState<
    string | null
  >(null);

  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [expandedChildIdsByParent, setExpandedChildIdsByParent] = useState<
    Record<string, string[]>
  >({});

  const [viewMode, setViewMode] = useState<DashboardViewMode>('overview');
  const [reportRefreshToken, setReportRefreshToken] = useState(0);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const createButtonRef = useRef<HTMLButtonElement | null>(null);
  const detailTriggerRef = useRef<HTMLButtonElement | null>(null);
  const folderTriggerRef = useRef<HTMLButtonElement | null>(null);
  const eventTriggerRef = useRef<HTMLButtonElement | null>(null);
  const taskOpenedFromFolderRef = useRef(false);
  const eventOpenedFromFolderRef = useRef(false);

  const {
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
    allFolders,
    allTasks,
    allUnfilteredTasks,
    allEvents,
    allUnfilteredEvents,
    kpiMetrics,
    folderLabelMap,
    folderOptions,
    rootFolderOptions,
    validFolderIds,
    visibleUnits,
    allSubtasks,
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
    toggleSubtaskFromList,
    updateSubtaskStatus,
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
  } = useDashboardState({ onSessionExpired });

  // F08 R17.2: completing from a list/folder row asks for the actual completion date first;
  // reopening is immediate. Refs keep the handlers stable so memoised rows do not re-render.
  const completion = useCompletionDialog();
  const completionTasksRef = useRef(allUnfilteredTasks);
  completionTasksRef.current = allUnfilteredTasks;
  const completionSubtasksRef = useRef(allSubtasks);
  completionSubtasksRef.current = allSubtasks;
  const completionTodayRef = useRef(today);
  completionTodayRef.current = today;

  const handleToggleTaskComplete = useCallback(
    async (taskId: string) => {
      const task = completionTasksRef.current.find((item) => item.id === taskId);
      if (task === undefined) {
        return;
      }
      if (task.status === 'done') {
        await toggleTaskCompletion(taskId, { completed: false });
        return;
      }
      const choice = await completion.ask({
        title: task.title,
        dueDate: task.dueDate,
        today: completionTodayRef.current,
      });
      if (choice === null) {
        return;
      }
      await toggleTaskCompletion(taskId, {
        completed: true,
        ...(choice.completedOn !== undefined
          ? { completedOn: choice.completedOn }
          : {}),
      });
    },
    [completion.ask, toggleTaskCompletion],
  );

  const handleToggleSubtask = useCallback(
    async (subtaskId: string, nextStatus: SubtaskStatus) => {
      if (nextStatus !== 'done') {
        await toggleSubtaskFromList(subtaskId, nextStatus);
        return;
      }
      const sub = completionSubtasksRef.current.find((item) => item.id === subtaskId);
      if (sub === undefined) {
        return;
      }
      const choice = await completion.ask({
        title: sub.title,
        dueDate: sub.dueDate,
        today: completionTodayRef.current,
      });
      if (choice === null) {
        return;
      }
      await toggleSubtaskFromList(subtaskId, 'done', choice.completedOn);
    },
    [completion.ask, toggleSubtaskFromList],
  );

  const selectedTask = useMemo(
    () =>
      selectedTaskId !== null
        ? (allUnfilteredTasks.find((task) => task.id === selectedTaskId) ?? null)
        : null,
    [allUnfilteredTasks, selectedTaskId],
  );

  const selectedEvent = useMemo(
    () =>
      selectedEventId !== null
        ? (allUnfilteredEvents.find(
            (eventItem) => eventItem.id === selectedEventId,
          ) ?? null)
        : null,
    [allUnfilteredEvents, selectedEventId],
  );

  const activeFolderProgress = useMemo(
    () =>
      activeFolderId !== null
        ? findFolderProgressById(allFolderProgress, activeFolderId)
        : null,
    [allFolderProgress, activeFolderId],
  );

  const activeParentFolder = useMemo(() => {
    if (
      activeFolderProgress === null ||
      activeFolderProgress.folder.parentId === null
    ) {
      return null;
    }
    return (
      allFolders.find(
        (folder) => folder.id === activeFolderProgress.folder.parentId,
      ) ?? null
    );
  }, [activeFolderProgress, allFolders]);

  const lastFolderProgressRef = useRef<FolderProgress | null>(null);
  const lastParentFolderRef = useRef<Folder | null>(null);
  const lastTaskRef = useRef<Task | null>(null);
  const lastEventRef = useRef<CalendarEvent | null>(null);

  if (activeFolderProgress !== null) {
    lastFolderProgressRef.current = activeFolderProgress;
    lastParentFolderRef.current = activeParentFolder;
  }
  if (selectedTask !== null) {
    lastTaskRef.current = selectedTask;
  }
  if (selectedEvent !== null) {
    lastEventRef.current = selectedEvent;
  }

  const overlayOpenStateRef = useRef({
    hasFolder: false,
    hasTask: false,
    hasEvent: false,
    hasModal: false,
  });
  overlayOpenStateRef.current = {
    hasFolder: loadStatus === 'ready' && activeFolderProgress !== null,
    hasTask: loadStatus === 'ready' && selectedTask !== null,
    hasEvent:
      loadStatus === 'ready' && selectedEvent !== null && selectedTask === null,
    hasModal: isCreateTaskOpen || isCreateFolderOpen || isCreateEventOpen,
  };

  const handleOpenCreateTaskFromHeader = useCallback(() => {
    setCreateTaskDefaultFolderId(null);
    setIsCreateTaskOpen(true);
  }, []);

  const handleOpenCreateTaskInFolder = useCallback((folderId: string) => {
    setCreateTaskDefaultFolderId(folderId);
    setIsCreateTaskOpen(true);
  }, []);

  const handleCloseCreateTask = useCallback(() => {
    setIsCreateTaskOpen(false);
    setCreateTaskDefaultFolderId(null);
    if (activeFolderId === null) {
      window.requestAnimationFrame(() => {
        createButtonRef.current?.focus();
      });
    }
  }, [activeFolderId]);

  const handleCreateTaskSubmit = useCallback(
    async (
      input: CreateTaskInput,
      clientRequestId: string,
    ): Promise<MutationResult> => {
      const result = await createTask(input, clientRequestId);
      if (result.ok) {
        setIsCreateTaskOpen(false);
        setCreateTaskDefaultFolderId(null);
        if (activeFolderId === null) {
          window.requestAnimationFrame(() => {
            createButtonRef.current?.focus();
          });
        }
      }
      return result;
    },
    [createTask, activeFolderId],
  );

  const handleOpenCreateFolderFromHeader = useCallback(() => {
    setCreateFolderDefaultParentId(null);
    setIsCreateFolderOpen(true);
  }, []);

  const handleOpenCreateChildFolder = useCallback((parentFolderId: string) => {
    setCreateFolderDefaultParentId(parentFolderId);
    setIsCreateFolderOpen(true);
  }, []);

  const handleCloseCreateFolder = useCallback(() => {
    setIsCreateFolderOpen(false);
    setCreateFolderDefaultParentId(null);
    if (activeFolderId === null) {
      window.requestAnimationFrame(() => {
        createButtonRef.current?.focus();
      });
    }
  }, [activeFolderId]);

  const handleCreateFolderSubmit = useCallback(
    async (
      input: CreateFolderInput,
      clientRequestId: string,
    ): Promise<MutationResult> => {
      const result = await createFolder(input, clientRequestId);
      if (result.ok) {
        setIsCreateFolderOpen(false);
        setCreateFolderDefaultParentId(null);
        if (activeFolderId === null) {
          window.requestAnimationFrame(() => {
            createButtonRef.current?.focus();
          });
        }
      }
      return result;
    },
    [createFolder, activeFolderId],
  );

  const handleOpenCreateEventFromHeader = useCallback(() => {
    setCreateEventDefaultFolderId(null);
    setIsCreateEventOpen(true);
  }, []);

  const handleOpenCreateEventInFolder = useCallback((folderId: string) => {
    setCreateEventDefaultFolderId(folderId);
    setIsCreateEventOpen(true);
  }, []);

  const handleCloseCreateEvent = useCallback(() => {
    setIsCreateEventOpen(false);
    setCreateEventDefaultFolderId(null);
    if (activeFolderId === null) {
      window.requestAnimationFrame(() => {
        createButtonRef.current?.focus();
      });
    }
  }, [activeFolderId]);

  const handleCreateEventSubmit = useCallback(
    async (
      input: CreateEventInput,
      clientRequestId: string,
    ): Promise<MutationResult> => {
      const result = await createEvent(input, clientRequestId);
      if (result.ok) {
        setIsCreateEventOpen(false);
        setCreateEventDefaultFolderId(null);
        if (activeFolderId === null) {
          window.requestAnimationFrame(() => {
            createButtonRef.current?.focus();
          });
        }
      }
      return result;
    },
    [createEvent, activeFolderId],
  );

  const handleOpenEventDetail = useCallback(
    (eventId: string, triggerElement: HTMLButtonElement) => {
      eventTriggerRef.current = triggerElement;
      setSelectedTaskId(null);
      setActiveFolderId(null);
      taskOpenedFromFolderRef.current = false;
      eventOpenedFromFolderRef.current = false;
      setSelectedEventId(eventId);
    },
    [],
  );

  const handleOpenEventDetailFromFolder = useCallback(
    (eventId: string, triggerElement: HTMLButtonElement) => {
      eventTriggerRef.current = triggerElement;
      setSelectedTaskId(null);
      taskOpenedFromFolderRef.current = false;
      eventOpenedFromFolderRef.current = true;
      setSelectedEventId(eventId);
    },
    [],
  );

  const restoreEventTriggerFocus = useCallback(() => {
    const wasFromFolder = eventOpenedFromFolderRef.current;
    eventOpenedFromFolderRef.current = false;
    if (
      overlayOpenStateRef.current.hasTask ||
      overlayOpenStateRef.current.hasEvent ||
      overlayOpenStateRef.current.hasModal
    ) {
      return;
    }
    if (wasFromFolder && overlayOpenStateRef.current.hasFolder) {
      return;
    }
    window.requestAnimationFrame(() => {
      if (eventTriggerRef.current && eventTriggerRef.current.isConnected) {
        eventTriggerRef.current.focus();
      } else {
        createButtonRef.current?.focus();
      }
    });
  }, []);

  const handleCloseEventDetail = useCallback(() => {
    setSelectedEventId(null);
  }, []);

  const handleEventDrawerExited = useCallback(() => {
    lastEventRef.current = null;
    restoreEventTriggerFocus();
  }, [restoreEventTriggerFocus]);

  const handleSaveEventDetail = useCallback(
    async (
      eventId: string,
      input: UpdateEventInput,
    ): Promise<MutationResult> => {
      return updateEvent(eventId, input);
    },
    [updateEvent],
  );

  const handleOpenFolderDetail = useCallback(
    (folderId: string, triggerElement: HTMLButtonElement) => {
      folderTriggerRef.current = triggerElement;
      setSelectedTaskId(null);
      setSelectedEventId(null);
      taskOpenedFromFolderRef.current = false;
      setActiveFolderId(folderId);
    },
    [],
  );

  const handleCloseFolderDetail = useCallback(() => {
    setActiveFolderId(null);
  }, []);

  const handleFolderDrawerExited = useCallback(() => {
    lastFolderProgressRef.current = null;
    lastParentFolderRef.current = null;
    if (
      overlayOpenStateRef.current.hasTask ||
      overlayOpenStateRef.current.hasEvent ||
      overlayOpenStateRef.current.hasModal
    ) {
      return;
    }
    window.requestAnimationFrame(() => {
      if (folderTriggerRef.current && folderTriggerRef.current.isConnected) {
        folderTriggerRef.current.focus();
      } else {
        createButtonRef.current?.focus();
      }
    });
  }, []);

  const handleNavigateToFolder = useCallback((targetFolderId: string) => {
    setActiveFolderId(targetFolderId);
  }, []);

  const handleToggleExpandChild = useCallback(
    (childFolderId: string) => {
      if (activeFolderId === null) {
        return;
      }
      setExpandedChildIdsByParent((prev) => {
        const current = prev[activeFolderId] ?? [];
        const exists = current.includes(childFolderId);
        return {
          ...prev,
          [activeFolderId]: exists
            ? current.filter((id) => id !== childFolderId)
            : [...current, childFolderId],
        };
      });
    },
    [activeFolderId],
  );

  const handleSaveFolderDetail = useCallback(
    async (
      folderId: string,
      input: UpdateFolderInput,
    ): Promise<MutationResult> => {
      return updateFolder(folderId, input);
    },
    [updateFolder],
  );

  const handleCompleteFolderDetail = useCallback(
    async (folderId: string): Promise<MutationResult> => {
      return completeFolder(folderId);
    },
    [completeFolder],
  );

  const handleReopenFolderDetail = useCallback(
    async (folderId: string): Promise<MutationResult> => {
      return reopenFolder(folderId);
    },
    [reopenFolder],
  );

  const handleOpenTaskDetailFromDashboard = useCallback(
    (taskId: string, triggerElement: HTMLButtonElement) => {
      detailTriggerRef.current = triggerElement;
      setSelectedEventId(null);
      setActiveFolderId(null);
      taskOpenedFromFolderRef.current = false;
      setSelectedTaskId(taskId);
    },
    [],
  );

  const handleOpenTaskDetailFromFolder = useCallback(
    (taskId: string, triggerElement: HTMLButtonElement) => {
      detailTriggerRef.current = triggerElement;
      setSelectedEventId(null);
      taskOpenedFromFolderRef.current = true;
      setSelectedTaskId(taskId);
    },
    [],
  );

  const restoreDetailTriggerFocus = useCallback(() => {
    const wasFromFolder = taskOpenedFromFolderRef.current;
    taskOpenedFromFolderRef.current = false;
    if (
      overlayOpenStateRef.current.hasTask ||
      overlayOpenStateRef.current.hasEvent ||
      overlayOpenStateRef.current.hasModal
    ) {
      return;
    }
    if (wasFromFolder && overlayOpenStateRef.current.hasFolder) {
      return;
    }
    window.requestAnimationFrame(() => {
      if (detailTriggerRef.current && detailTriggerRef.current.isConnected) {
        detailTriggerRef.current.focus();
      } else {
        createButtonRef.current?.focus();
      }
    });
  }, []);

  const handleCloseTaskDetail = useCallback(() => {
    setSelectedTaskId(null);
  }, []);

  const handleTaskDrawerExited = useCallback(() => {
    lastTaskRef.current = null;
    restoreDetailTriggerFocus();
  }, [restoreDetailTriggerFocus]);

  const folderDrawerPresence = useAnimatedPresence({
    isOpen: loadStatus === 'ready' && activeFolderProgress !== null,
    enterDurationMs: 420,
    exitDurationMs: 350,
    enterAnimationName: 'pcc-drawer-slide-in',
    exitAnimationName: 'pcc-drawer-slide-out',
    onExited: handleFolderDrawerExited,
  });

  const taskDrawerPresence = useAnimatedPresence({
    isOpen: loadStatus === 'ready' && selectedTask !== null,
    enterDurationMs: 420,
    exitDurationMs: 350,
    enterAnimationName: 'pcc-drawer-slide-in',
    exitAnimationName: 'pcc-drawer-slide-out',
    onExited: handleTaskDrawerExited,
  });

  const eventDrawerPresence = useAnimatedPresence({
    isOpen:
      loadStatus === 'ready' && selectedEvent !== null && selectedTask === null,
    enterDurationMs: 420,
    exitDurationMs: 350,
    enterAnimationName: 'pcc-drawer-slide-in',
    exitAnimationName: 'pcc-drawer-slide-out',
    onExited: handleEventDrawerExited,
  });

  const renderedFolderProgress =
    activeFolderProgress ?? lastFolderProgressRef.current;
  const renderedParentFolder =
    activeFolderProgress !== null
      ? activeParentFolder
      : lastParentFolderRef.current;
  const renderedTask = selectedTask ?? lastTaskRef.current;

  const subtasksByTaskId = useMemo(
    () => groupSubtasksByTaskId(allSubtasks),
    [allSubtasks],
  );

  const renderedTaskSubtasks = useMemo(
    () =>
      renderedTask !== null
        ? (subtasksByTaskId.get(renderedTask.id) ?? [])
        : [],
    [renderedTask, subtasksByTaskId],
  );
  const renderedEvent = selectedEvent ?? lastEventRef.current;

  const handleSaveTaskDetail = useCallback(
    async (
      taskId: string,
      input: UpdateTaskInput,
    ): Promise<MutationResult> => {
      return updateTask(taskId, input);
    },
    [updateTask],
  );

  const handleDashboardRefresh = useCallback(() => {
    setReportRefreshToken((token) => token + 1);
    handleRefresh();
  }, [handleRefresh]);

  // Global floating toast arbitration (NF-01..NF-08):
  // Priority order: error (persistent) > warning > info/success (3s).
  // Never silently discards an actionable error when a success notification coexists.
  const activeToast = useMemo<ToastDescriptor | null>(() => {
    if (loadStatus !== 'ready') {
      return null;
    }

    if (actionError !== null && actionErrorId !== null) {
      return {
        id: actionErrorId,
        tone: 'error',
        content: actionError,
        actionLabel: 'Thử lại',
        onAction: retryActionError,
        actionDisabled: isRetryingActionError,
        onDismiss: dismissActionError,
      };
    }

    if (dashboardFeedback !== null && dashboardFeedbackId !== null) {
      const folderActionPrefix =
        dashboardFeedback.action === 'created'
          ? 'Đã tạo hồ sơ '
          : dashboardFeedback.action === 'completed'
            ? 'Đã kết thúc hồ sơ '
            : dashboardFeedback.action === 'reopened'
              ? 'Đã mở lại hồ sơ '
              : 'Đã lưu thay đổi cho hồ sơ ';
      const eventActionPrefix =
        dashboardFeedback.action === 'created'
          ? 'Đã tạo sự kiện '
          : dashboardFeedback.action === 'cancelled'
            ? 'Đã hủy sự kiện '
            : dashboardFeedback.action === 'restored'
              ? 'Đã khôi phục sự kiện '
              : dashboardFeedback.action === 'completed'
                ? 'Đã kết thúc sự kiện '
                : dashboardFeedback.action === 'reopened'
                  ? 'Đã mở lại sự kiện '
                  : 'Đã lưu thay đổi cho sự kiện ';
      const content =
        dashboardFeedback.entity === 'folder' ? (
          <>
            {folderActionPrefix}
            <span className="font-semibold text-slate-900">
              “{dashboardFeedback.itemTitle}”
            </span>
            .
          </>
        ) : dashboardFeedback.entity === 'event' ? (
          dashboardFeedback.isVisibleInCurrentFilter ? (
            <>
              {eventActionPrefix}
              <span className="font-semibold text-slate-900">
                “{dashboardFeedback.itemTitle}”
              </span>
              .
            </>
          ) : (
            <>
              {eventActionPrefix}
              <span className="font-semibold text-slate-900">
                “{dashboardFeedback.itemTitle}”
              </span>
              , nằm ngoài phạm vi đang xem.
            </>
          )
        ) : dashboardFeedback.isVisibleInCurrentFilter ? (
          <>
            {dashboardFeedback.action === 'created'
              ? 'Đã tạo công việc '
              : 'Đã lưu thay đổi cho '}
            <span className="font-semibold text-slate-900">
              “{dashboardFeedback.itemTitle}”
            </span>
            .
          </>
        ) : (
          <>
            {dashboardFeedback.action === 'created'
              ? 'Đã tạo '
              : 'Đã lưu thay đổi cho '}
            <span className="font-semibold text-slate-900">
              “{dashboardFeedback.itemTitle}”
            </span>
            , nhưng không thuộc bộ lọc hiện tại.
          </>
        );

      const actionLabel =
        dashboardFeedback.entity === 'task' &&
        !dashboardFeedback.isVisibleInCurrentFilter
          ? 'Xem công việc'
          : dashboardFeedback.entity === 'event' &&
              !dashboardFeedback.isVisibleInCurrentFilter &&
              dashboardFeedback.targetDate !== undefined
            ? 'Xem sự kiện'
            : undefined;

      const onAction =
        dashboardFeedback.entity === 'task' &&
        !dashboardFeedback.isVisibleInCurrentFilter
          ? handleViewFeedbackTask
          : dashboardFeedback.entity === 'event' &&
              !dashboardFeedback.isVisibleInCurrentFilter &&
              dashboardFeedback.targetDate !== undefined
            ? () => handleViewFeedbackEvent(dashboardFeedback.targetDate!)
            : undefined;

      return {
        id: dashboardFeedbackId,
        tone: 'success',
        content,
        actionLabel,
        onAction,
        onDismiss: dismissDashboardFeedback,
      };
    }

    return null;
  }, [
    loadStatus,
    actionError,
    actionErrorId,
    retryActionError,
    isRetryingActionError,
    dismissActionError,
    dashboardFeedback,
    dashboardFeedbackId,
    handleViewFeedbackTask,
    handleViewFeedbackEvent,
    dismissDashboardFeedback,
  ]);

  const reportFolderOptions = useMemo(
    () =>
      Object.entries(folderLabelMap)
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label, 'vi')),
    [folderLabelMap],
  );

  const defaultModalBusinessYear =
    selectedBusinessYear === 'all'
      ? businessYearOf(today)
      : selectedBusinessYear;

  return (
    <div className="min-h-screen w-full bg-[#F4F6FA] text-slate-900 safe-area-shell">
      <div className="mx-auto w-full max-w-[1360px] flex flex-col gap-3.5">
        <DashboardHeader
          today={today}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          selectedBusinessYear={selectedBusinessYear}
          availableBusinessYears={availableBusinessYears}
          createButtonRef={createButtonRef}
          isRefreshing={isRefreshing || loadStatus === 'loading'}
          isCreateDisabled={loadStatus !== 'ready'}
          onSelectBusinessYear={handleSelectBusinessYear}
          onRefresh={handleDashboardRefresh}
          onOpenCreateTask={handleOpenCreateTaskFromHeader}
          onOpenCreateFolder={handleOpenCreateFolderFromHeader}
          onOpenCreateEvent={handleOpenCreateEventFromHeader}
          onLogout={onLogout}
          onLogoutAll={onLogoutAll}
        />

        {loadStatus === 'loading' ? (
          <section
            role="status"
            aria-live="polite"
            className="rounded-2xl bg-white border border-slate-200/85 px-6 py-14 flex flex-col items-center justify-center text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <div
              className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-100 text-[#2563EB] inline-flex items-center justify-center"
              aria-hidden="true"
            >
              <RefreshCw className="w-5 h-5 animate-spin" />
            </div>
            <p className="mt-3.5 text-[15px] font-semibold text-slate-900">
              Đang tải dữ liệu công việc...
            </p>
            <p className="mt-1 text-[13px] text-slate-500">
              Đang đồng bộ danh sách công việc, hồ sơ và lịch tuần từ máy chủ.
            </p>
          </section>
        ) : loadStatus === 'error' ? (
          <section
            role="alert"
            className="rounded-2xl bg-white border border-red-200/90 px-6 py-12 flex flex-col items-center justify-center text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <div
              className="w-11 h-11 rounded-xl bg-red-50 border border-red-200/80 text-red-600 inline-flex items-center justify-center"
              aria-hidden="true"
            >
              <AlertCircle className="w-5 h-5" />
            </div>
            <p className="mt-3.5 text-[15px] font-semibold text-slate-900">
              Không thể tải dữ liệu từ máy chủ
            </p>
            <p className="mt-1 max-w-[440px] text-[13px] text-slate-600 leading-relaxed">
              {loadError ??
                'Dịch vụ dữ liệu tạm thời gián đoạn. Vui lòng thử tải lại.'}
            </p>
            <button
              type="button"
              onClick={handleDashboardRefresh}
              className="mt-5 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] text-white text-[13.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Thử lại</span>
            </button>
          </section>
        ) : viewMode === 'report' ? (
          <ReportPanel
            today={today}
            folderOptions={reportFolderOptions}
            tasks={allUnfilteredTasks}
            subtasks={allSubtasks}
            refreshToken={reportRefreshToken}
            onSessionExpired={onSessionExpired}
          />
        ) : (
          <>
        {priorYearOverdueCount > 0 && (
          <div
            role="status"
            data-testid="prior-year-overdue-reminder"
            className="rounded-xl bg-amber-50/90 border border-amber-200/90 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-amber-950"
          >
            <p className="inline-flex items-center gap-2 min-w-0 font-medium">
              <AlertTriangle
                className="w-4 h-4 text-amber-700 shrink-0"
                aria-hidden="true"
              />
              <span>
                Có <strong className="tabular-nums">{priorYearOverdueCount}</strong> công việc quá hạn thuộc năm nghiệp vụ{' '}
                <strong className="tabular-nums">{priorBusinessYear}</strong> chưa hoàn thành.
              </span>
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleSelectBusinessYear(priorBusinessYear)}
                className="min-h-[44px] px-3 rounded-lg bg-white border border-amber-300 text-[12.5px] font-semibold text-amber-900 hover:bg-amber-100/70 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-700"
              >
                Xem năm {priorBusinessYear}
              </button>
              <button
                type="button"
                onClick={() => handleSelectBusinessYear('all')}
                className="min-h-[44px] px-3 rounded-lg text-[12.5px] font-semibold text-amber-800 hover:bg-amber-100/70 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-700"
              >
                Tất cả
              </button>
            </div>
          </div>
        )}

        <KPISummary
          metrics={kpiMetrics}
          activeKpiFilter={activeKpiFilter}
          onSelectKpi={handleSelectKpi}
        />

        <main className="grid grid-cols-1 lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] gap-3.5 items-start">
          <TaskPanel
            units={visibleUnits}
            subtasksByTaskId={subtasksByTaskId}
            totalTaskCount={allTasks.length}
            folderLabelMap={folderLabelMap}
            today={today}
            activeTab={activeTab}
            activeKpiFilter={activeKpiFilter}
            sortBy={sortBy}
            togglingTaskIds={togglingTaskIds}
            subtaskInFlightIds={subtaskInFlightIds}
            onSelectTab={handleSelectTab}
            onClearKpiFilter={handleClearKpiFilter}
            onChangeSort={setSortBy}
            onToggleTaskComplete={handleToggleTaskComplete}
            onToggleSubtask={handleToggleSubtask}
            onSelectTask={handleOpenTaskDetailFromDashboard}
          />

          <div className="flex flex-col gap-3.5 min-w-0">
            <WeeklyCalendar
              weekStartMonday={weekStartMonday}
              selectedDate={selectedDate}
              days={calendarDays}
              agendaItems={agendaItems}
              overdueBacklogItems={overdueBacklogItems}
              agendaScope={agendaScope}
              totalWeekAgendaCount={totalWeekAgendaCount}
              onPreviousWeek={handlePreviousWeek}
              onNextWeek={handleNextWeek}
              onGoToToday={handleGoToToday}
              onSelectDate={handleSelectDate}
              onChangeAgendaScope={setAgendaScope}
              onSelectEvent={handleOpenEventDetail}
              onSelectTask={handleOpenTaskDetailFromDashboard}
            />

            <FolderProgressPanel
              folders={folderProgress}
              onSelectFolder={handleOpenFolderDetail}
            />
          </div>
        </main>
          </>
        )}
      </div>

      {folderDrawerPresence.isMounted && renderedFolderProgress !== null && (
        <FolderDetailDrawer
          key={renderedFolderProgress.folder.id}
          folderProgress={renderedFolderProgress}
          parentFolder={renderedParentFolder}
          allTasks={allTasks}
          allEvents={allEvents}
          subtasksByTaskId={subtasksByTaskId}
          folderLabelMap={folderLabelMap}
          today={today}
          availableBusinessYears={availableBusinessYears}
          expandedChildIds={
            expandedChildIdsByParent[renderedFolderProgress.folder.id] ?? []
          }
          togglingTaskIds={togglingTaskIds}
          isSuspended={
            isCreateTaskOpen ||
            isCreateFolderOpen ||
            isCreateEventOpen ||
            taskDrawerPresence.isMounted ||
            eventDrawerPresence.isMounted
          }
          presenceState={folderDrawerPresence.state}
          onPanelAnimationEnd={folderDrawerPresence.handleAnimationEnd}
          onToggleExpandChild={handleToggleExpandChild}
          onNavigateToFolder={handleNavigateToFolder}
          onOpenCreateTaskInFolder={handleOpenCreateTaskInFolder}
          onOpenCreateEventInFolder={handleOpenCreateEventInFolder}
          onOpenCreateChildFolder={handleOpenCreateChildFolder}
          onToggleTaskComplete={handleToggleTaskComplete}
          onSelectTask={handleOpenTaskDetailFromFolder}
          onSelectEvent={handleOpenEventDetailFromFolder}
          onSaveFolder={handleSaveFolderDetail}
          onCompleteFolder={handleCompleteFolderDetail}
          onReopenFolder={handleReopenFolderDetail}
          onClose={handleCloseFolderDetail}
        />
      )}

      {taskDrawerPresence.isMounted && renderedTask !== null && (
        <TaskDetailDrawer
          key={renderedTask.id}
          task={renderedTask}
          today={today}
          availableBusinessYears={availableBusinessYears}
          isFolderClosed={isFolderInClosedScope(
            allFolders,
            renderedTask.folderId,
          )}
          folderOptions={folderOptions}
          folderLabelMap={folderLabelMap}
          validFolderIds={validFolderIds}
          presenceState={taskDrawerPresence.state}
          onPanelAnimationEnd={taskDrawerPresence.handleAnimationEnd}
          onClose={handleCloseTaskDetail}
          onSave={handleSaveTaskDetail}
          subtasks={renderedTaskSubtasks}
          subtaskInFlightIds={subtaskInFlightIds}
          onCreateSubtask={createSubtask}
          onUpdateSubtaskStatus={updateSubtaskStatus}
          onRestoreTask={restoreTask}
        />
      )}

      {eventDrawerPresence.isMounted && renderedEvent !== null && (
        <EventDetailDrawer
          key={renderedEvent.id}
          eventItem={renderedEvent}
          availableBusinessYears={availableBusinessYears}
          today={today}
          isFolderClosed={isFolderInClosedScope(
            allFolders,
            renderedEvent.folderId,
          )}
          folderOptions={folderOptions}
          folderLabelMap={folderLabelMap}
          validFolderIds={validFolderIds}
          presenceState={eventDrawerPresence.state}
          onPanelAnimationEnd={eventDrawerPresence.handleAnimationEnd}
          onClose={handleCloseEventDetail}
          onSave={handleSaveEventDetail}
        />
      )}

      {loadStatus === 'ready' && isCreateTaskOpen && (
        <QuickTaskModal
          today={today}
          defaultBusinessYear={defaultModalBusinessYear}
          availableBusinessYears={availableBusinessYears}
          folderOptions={folderOptions}
          defaultFolderId={createTaskDefaultFolderId}
          onClose={handleCloseCreateTask}
          onSubmit={handleCreateTaskSubmit}
        />
      )}

      {loadStatus === 'ready' && isCreateFolderOpen && (
        <QuickFolderModal
          today={today}
          defaultBusinessYear={defaultModalBusinessYear}
          availableBusinessYears={availableBusinessYears}
          rootFolderOptions={rootFolderOptions}
          defaultParentId={createFolderDefaultParentId}
          onClose={handleCloseCreateFolder}
          onSubmit={handleCreateFolderSubmit}
        />
      )}

      {loadStatus === 'ready' && isCreateEventOpen && (
        <QuickEventModal
          today={today}
          availableBusinessYears={availableBusinessYears}
          folderOptions={folderOptions}
          defaultFolderId={createEventDefaultFolderId}
          onClose={handleCloseCreateEvent}
          onSubmit={handleCreateEventSubmit}
        />
      )}

      {completion.dialog}

      <ToastNotification toast={activeToast} />
    </div>
  );
}
