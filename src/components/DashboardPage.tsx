import { useCallback, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { findFolderProgressById } from '../selectors/dashboardSelectors';
import { useDashboardState } from '../state/useDashboardState';
import type {
  CalendarEvent,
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
import { DashboardHeader } from './DashboardHeader';
import { EventDetailDrawer } from './EventDetailDrawer';
import { FolderDetailDrawer } from './FolderDetailDrawer';
import { FolderProgressPanel } from './FolderProgressPanel';
import { KPISummary } from './KPISummary';
import { QuickEventModal } from './QuickEventModal';
import { QuickFolderModal } from './QuickFolderModal';
import { QuickTaskModal } from './QuickTaskModal';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { TaskPanel } from './TaskPanel';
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
    togglingTaskIds,
    allFolders,
    allTasks,
    allEvents,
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
    dismissActionError,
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

  const selectedTask = useMemo(
    () =>
      selectedTaskId !== null
        ? (allTasks.find((task) => task.id === selectedTaskId) ?? null)
        : null,
    [allTasks, selectedTaskId],
  );

  const selectedEvent = useMemo(
    () =>
      selectedEventId !== null
        ? (allEvents.find((eventItem) => eventItem.id === selectedEventId) ??
          null)
        : null,
    [allEvents, selectedEventId],
  );

  const activeFolderProgress = useMemo(
    () =>
      activeFolderId !== null
        ? findFolderProgressById(folderProgress, activeFolderId)
        : null,
    [folderProgress, activeFolderId],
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
    enterDurationMs: 250,
    exitDurationMs: 200,
    onExited: handleFolderDrawerExited,
  });

  const taskDrawerPresence = useAnimatedPresence({
    isOpen: loadStatus === 'ready' && selectedTask !== null,
    enterDurationMs: 250,
    exitDurationMs: 200,
    onExited: handleTaskDrawerExited,
  });

  const eventDrawerPresence = useAnimatedPresence({
    isOpen:
      loadStatus === 'ready' && selectedEvent !== null && selectedTask === null,
    enterDurationMs: 250,
    exitDurationMs: 200,
    onExited: handleEventDrawerExited,
  });

  const renderedFolderProgress =
    activeFolderProgress ?? lastFolderProgressRef.current;
  const renderedParentFolder =
    activeFolderProgress !== null
      ? activeParentFolder
      : lastParentFolderRef.current;
  const renderedTask = selectedTask ?? lastTaskRef.current;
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
    handleRefresh();
  }, [handleRefresh]);

  return (
    <div className="min-h-screen w-full bg-[#F4F6FA] text-slate-900 safe-area-shell">
      <div className="mx-auto w-full max-w-[1360px] flex flex-col gap-3.5">
        <DashboardHeader
          today={today}
          createButtonRef={createButtonRef}
          isRefreshing={isRefreshing || loadStatus === 'loading'}
          isCreateDisabled={loadStatus !== 'ready'}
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
        ) : (
          <>
            {actionError !== null && (
              <div
                role="alert"
                className="px-3.5 py-2 rounded-xl bg-red-50 border border-red-200/90 flex items-center justify-between gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle
                    className="w-4 h-4 text-red-600 shrink-0"
                    aria-hidden="true"
                  />
                  <p className="text-[13px] font-medium text-red-800 truncate">
                    {actionError}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0 -my-1.5 -mr-1.5">
                  <button
                    type="button"
                    onClick={handleDashboardRefresh}
                    disabled={isRefreshing}
                    className="min-h-[44px] px-3 rounded-lg text-[12.5px] font-semibold text-red-700 hover:bg-red-100/70 active:bg-red-200/60 disabled:opacity-60 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600"
                  >
                    Thử lại
                  </button>
                  <button
                    type="button"
                    onClick={dismissActionError}
                    aria-label="Đóng thông báo lỗi"
                    className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-red-500 hover:bg-red-100/70 hover:text-red-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {dashboardFeedback !== null && (
          <div
            role="status"
            aria-live="polite"
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200/90 flex items-center justify-between gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2
                className="w-4 h-4 text-emerald-600 shrink-0"
                aria-hidden="true"
              />
              <p className="text-[13px] text-slate-700 truncate">
                {dashboardFeedback.entity === 'folder' ? (
                  <>
                    {dashboardFeedback.action === 'created'
                      ? 'Đã tạo hồ sơ '
                      : 'Đã lưu thay đổi cho hồ sơ '}
                    <span className="font-semibold text-slate-900">
                      “{dashboardFeedback.itemTitle}”
                    </span>
                    .
                  </>
                ) : dashboardFeedback.entity === 'event' ? (
                  dashboardFeedback.isVisibleInCurrentFilter ? (
                    <>
                      {dashboardFeedback.action === 'created'
                        ? 'Đã tạo sự kiện '
                        : 'Đã lưu thay đổi cho sự kiện '}
                      <span className="font-semibold text-slate-900">
                        “{dashboardFeedback.itemTitle}”
                      </span>
                      .
                    </>
                  ) : (
                    <>
                      {dashboardFeedback.action === 'created'
                        ? 'Đã tạo sự kiện '
                        : 'Đã lưu thay đổi cho sự kiện '}
                      <span className="font-semibold text-slate-900">
                        “{dashboardFeedback.itemTitle}”
                      </span>
                      , nằm ngoài lịch đang xem.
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
                )}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0 -my-1.5 -mr-1.5">
              {dashboardFeedback.entity === 'task' &&
                !dashboardFeedback.isVisibleInCurrentFilter && (
                  <button
                    type="button"
                    onClick={handleViewFeedbackTask}
                    className="min-h-[44px] px-3 rounded-lg text-[12.5px] font-semibold text-[#2563EB] hover:bg-blue-50 active:bg-blue-100/70 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                  >
                    Xem công việc
                  </button>
                )}
              {dashboardFeedback.entity === 'event' &&
                !dashboardFeedback.isVisibleInCurrentFilter &&
                dashboardFeedback.targetDate !== undefined && (
                  <button
                    type="button"
                    onClick={() =>
                      handleViewFeedbackEvent(dashboardFeedback.targetDate!)
                    }
                    className="min-h-[44px] px-3 rounded-lg text-[12.5px] font-semibold text-[#2563EB] hover:bg-blue-50 active:bg-blue-100/70 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                  >
                    Xem sự kiện
                  </button>
                )}
              <button
                type="button"
                onClick={dismissDashboardFeedback}
                aria-label="Đóng thông báo"
                className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                <X className="w-4 h-4" aria-hidden="true" />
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
            tasks={visibleTasks}
            totalTaskCount={allTasks.length}
            folderLabelMap={folderLabelMap}
            today={today}
            activeTab={activeTab}
            activeKpiFilter={activeKpiFilter}
            sortBy={sortBy}
            togglingTaskIds={togglingTaskIds}
            onSelectTab={handleSelectTab}
            onClearKpiFilter={handleClearKpiFilter}
            onChangeSort={setSortBy}
            onToggleTaskComplete={toggleTaskCompletion}
            onSelectTask={handleOpenTaskDetailFromDashboard}
          />

          <div className="flex flex-col gap-3.5 min-w-0">
            <WeeklyCalendar
              weekStartMonday={weekStartMonday}
              selectedDate={selectedDate}
              days={calendarDays}
              agendaItems={agendaItems}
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
          folderLabelMap={folderLabelMap}
          today={today}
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
          onToggleTaskComplete={toggleTaskCompletion}
          onSelectTask={handleOpenTaskDetailFromFolder}
          onSelectEvent={handleOpenEventDetailFromFolder}
          onSaveFolder={handleSaveFolderDetail}
          onClose={handleCloseFolderDetail}
        />
      )}

      {taskDrawerPresence.isMounted && renderedTask !== null && (
        <TaskDetailDrawer
          key={renderedTask.id}
          task={renderedTask}
          today={today}
          folderOptions={folderOptions}
          folderLabelMap={folderLabelMap}
          validFolderIds={validFolderIds}
          presenceState={taskDrawerPresence.state}
          onPanelAnimationEnd={taskDrawerPresence.handleAnimationEnd}
          onClose={handleCloseTaskDetail}
          onSave={handleSaveTaskDetail}
        />
      )}

      {eventDrawerPresence.isMounted && renderedEvent !== null && (
        <EventDetailDrawer
          key={renderedEvent.id}
          eventItem={renderedEvent}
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
          folderOptions={folderOptions}
          defaultFolderId={createTaskDefaultFolderId}
          onClose={handleCloseCreateTask}
          onSubmit={handleCreateTaskSubmit}
        />
      )}

      {loadStatus === 'ready' && isCreateFolderOpen && (
        <QuickFolderModal
          today={today}
          rootFolderOptions={rootFolderOptions}
          defaultParentId={createFolderDefaultParentId}
          onClose={handleCloseCreateFolder}
          onSubmit={handleCreateFolderSubmit}
        />
      )}

      {loadStatus === 'ready' && isCreateEventOpen && (
        <QuickEventModal
          today={today}
          folderOptions={folderOptions}
          defaultFolderId={createEventDefaultFolderId}
          onClose={handleCloseCreateEvent}
          onSubmit={handleCreateEventSubmit}
        />
      )}
    </div>
  );
}
