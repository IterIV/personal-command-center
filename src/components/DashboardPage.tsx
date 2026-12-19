import { useCallback, useMemo, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { findFolderProgressById } from '../selectors/dashboardSelectors';
import { useDashboardState } from '../state/useDashboardState';
import type {
  CreateEventInput,
  CreateFolderInput,
  CreateTaskInput,
  UpdateEventInput,
  UpdateFolderInput,
  UpdateTaskInput,
} from '../types/dashboard';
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
}

export function DashboardPage({
  onLogout,
  onLogoutAll,
}: DashboardPageProps = {}) {
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [createTaskDefaultFolderId, setCreateTaskDefaultFolderId] = useState<
    string | null
  >(null);

  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
  const [createFolderDefaultParentId, setCreateFolderDefaultParentId] =
    useState<string | null>(null);

  const [isCreateEventOpen, setIsCreateEventOpen] = useState(false);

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

  const {
    today,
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
  } = useDashboardState();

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
    (input: CreateTaskInput) => {
      createTask(input);
      setIsCreateTaskOpen(false);
      setCreateTaskDefaultFolderId(null);
      if (activeFolderId === null) {
        window.requestAnimationFrame(() => {
          createButtonRef.current?.focus();
        });
      }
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
    (input: CreateFolderInput): boolean => {
      const created = createFolder(input);
      if (created !== null) {
        setIsCreateFolderOpen(false);
        setCreateFolderDefaultParentId(null);
        if (activeFolderId === null) {
          window.requestAnimationFrame(() => {
            createButtonRef.current?.focus();
          });
        }
        return true;
      }
      return false;
    },
    [createFolder, activeFolderId],
  );

  const handleOpenCreateEventFromHeader = useCallback(() => {
    setIsCreateEventOpen(true);
  }, []);

  const handleCloseCreateEvent = useCallback(() => {
    setIsCreateEventOpen(false);
    window.requestAnimationFrame(() => {
      createButtonRef.current?.focus();
    });
  }, []);

  const handleCreateEventSubmit = useCallback(
    (input: CreateEventInput): boolean => {
      const created = createEvent(input);
      if (created !== null) {
        setIsCreateEventOpen(false);
        window.requestAnimationFrame(() => {
          createButtonRef.current?.focus();
        });
        return true;
      }
      return false;
    },
    [createEvent],
  );

  const handleOpenEventDetail = useCallback(
    (eventId: string, triggerElement: HTMLButtonElement) => {
      eventTriggerRef.current = triggerElement;
      setSelectedTaskId(null);
      setActiveFolderId(null);
      taskOpenedFromFolderRef.current = false;
      setSelectedEventId(eventId);
    },
    [],
  );

  const restoreEventTriggerFocus = useCallback(() => {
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
    restoreEventTriggerFocus();
  }, [restoreEventTriggerFocus]);

  const handleSaveEventDetail = useCallback(
    (eventId: string, input: UpdateEventInput): boolean => {
      const saved = updateEvent(eventId, input);
      if (saved) {
        setSelectedEventId(null);
        restoreEventTriggerFocus();
      }
      return saved;
    },
    [updateEvent, restoreEventTriggerFocus],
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
    (folderId: string, input: UpdateFolderInput): boolean => {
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
    if (taskOpenedFromFolderRef.current && activeFolderId !== null) {
      taskOpenedFromFolderRef.current = false;
      return;
    }
    taskOpenedFromFolderRef.current = false;
    window.requestAnimationFrame(() => {
      if (detailTriggerRef.current && detailTriggerRef.current.isConnected) {
        detailTriggerRef.current.focus();
      } else {
        createButtonRef.current?.focus();
      }
    });
  }, [activeFolderId]);

  const handleCloseTaskDetail = useCallback(() => {
    setSelectedTaskId(null);
    restoreDetailTriggerFocus();
  }, [restoreDetailTriggerFocus]);

  const handleSaveTaskDetail = useCallback(
    (taskId: string, input: UpdateTaskInput): boolean => {
      const saved = updateTask(taskId, input);
      if (saved) {
        setSelectedTaskId(null);
        restoreDetailTriggerFocus();
      }
      return saved;
    },
    [updateTask, restoreDetailTriggerFocus],
  );

  const handleDashboardRefresh = useCallback(() => {
    setSelectedTaskId(null);
    setSelectedEventId(null);
    setActiveFolderId(null);
    setExpandedChildIdsByParent({});
    setIsCreateTaskOpen(false);
    setCreateTaskDefaultFolderId(null);
    setIsCreateFolderOpen(false);
    setCreateFolderDefaultParentId(null);
    setIsCreateEventOpen(false);
    taskOpenedFromFolderRef.current = false;
    handleRefresh();
  }, [handleRefresh]);

  return (
    <div className="min-h-screen w-full bg-[#F4F6FA] text-slate-900 safe-area-shell">
      <div className="mx-auto w-full max-w-[1360px] flex flex-col gap-3.5">
        <DashboardHeader
          today={today}
          createButtonRef={createButtonRef}
          onRefresh={handleDashboardRefresh}
          onOpenCreateTask={handleOpenCreateTaskFromHeader}
          onOpenCreateFolder={handleOpenCreateFolderFromHeader}
          onOpenCreateEvent={handleOpenCreateEventFromHeader}
          onLogout={onLogout}
          onLogoutAll={onLogoutAll}
        />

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
            folderLabelMap={folderLabelMap}
            today={today}
            activeTab={activeTab}
            activeKpiFilter={activeKpiFilter}
            sortBy={sortBy}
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
      </div>

      {activeFolderProgress !== null &&
        selectedTask === null &&
        selectedEvent === null && (
          <FolderDetailDrawer
            key={activeFolderProgress.folder.id}
            folderProgress={activeFolderProgress}
            parentFolder={activeParentFolder}
            allTasks={allTasks}
            folderLabelMap={folderLabelMap}
            today={today}
            expandedChildIds={
              expandedChildIdsByParent[activeFolderProgress.folder.id] ?? []
            }
            isSuspended={
              isCreateTaskOpen || isCreateFolderOpen || isCreateEventOpen
            }
            onToggleExpandChild={handleToggleExpandChild}
            onNavigateToFolder={handleNavigateToFolder}
            onOpenCreateTaskInFolder={handleOpenCreateTaskInFolder}
            onOpenCreateChildFolder={handleOpenCreateChildFolder}
            onToggleTaskComplete={toggleTaskCompletion}
            onSelectTask={handleOpenTaskDetailFromFolder}
            onSaveFolder={handleSaveFolderDetail}
            onClose={handleCloseFolderDetail}
          />
        )}

      {selectedTask !== null && (
        <TaskDetailDrawer
          key={selectedTask.id}
          task={selectedTask}
          today={today}
          folderOptions={folderOptions}
          validFolderIds={validFolderIds}
          onClose={handleCloseTaskDetail}
          onSave={handleSaveTaskDetail}
        />
      )}

      {selectedEvent !== null && selectedTask === null && (
        <EventDetailDrawer
          key={selectedEvent.id}
          eventItem={selectedEvent}
          onClose={handleCloseEventDetail}
          onSave={handleSaveEventDetail}
        />
      )}

      {isCreateTaskOpen && (
        <QuickTaskModal
          today={today}
          folderOptions={folderOptions}
          defaultFolderId={createTaskDefaultFolderId}
          onClose={handleCloseCreateTask}
          onSubmit={handleCreateTaskSubmit}
        />
      )}

      {isCreateFolderOpen && (
        <QuickFolderModal
          today={today}
          rootFolderOptions={rootFolderOptions}
          defaultParentId={createFolderDefaultParentId}
          onClose={handleCloseCreateFolder}
          onSubmit={handleCreateFolderSubmit}
        />
      )}

      {isCreateEventOpen && (
        <QuickEventModal
          today={today}
          onClose={handleCloseCreateEvent}
          onSubmit={handleCreateEventSubmit}
        />
      )}
    </div>
  );
}
