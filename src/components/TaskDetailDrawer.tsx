import { CancelConfirmDialog } from './CancelConfirmDialog';
import { businessYearOf } from '../utils/businessCalendar';
import { usePastBusinessYearGuard } from './PastBusinessYearGuard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnimationEvent, FormEvent } from 'react';
import { Ban, Calendar, ChevronDown, Lock, MoreHorizontal, Pencil, RotateCcw, X } from 'lucide-react';
import { PRIORITY_LABEL, STATUS_LABEL } from '../selectors/dashboardSelectors';
import type {
  FolderSelectOption,
  IsoDateString,
  MutationResult,
  SubtaskStatus,
  Task,
  TaskPriority,
  TaskStatus,
  TaskSubtask,
  UpdateTaskInput,
} from '../types/dashboard';
import {
  formatCreatedAtVietnam,
  formatFullDate,
  isValidIsoDateString,
} from '../utils/dateUtils';
import { TaskChecklist } from './TaskChecklist';
import { useCompletionDialog } from './CompletionDateDialog';
import { describeCompletionTiming } from '../utils/completionTiming';
import {
  useAnimatedPresence,
  type PresenceState,
} from '../utils/useAnimatedPresence';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import {
  BusinessYearField,
  getDueDateModeFromValue,
  resolveDueDateFromDraft,
  TaskDueDateField,
  TaskFolderField,
  TaskPriorityField,
} from './TaskFormFields';
import type { DueDateMode } from './TaskFormFields';

interface TaskDetailDrawerProps {
  task: Task;
  today: IsoDateString;
  availableBusinessYears: number[];
  isFolderClosed?: boolean;
  folderOptions: FolderSelectOption[];
  folderLabelMap: Record<string, string>;
  validFolderIds: Set<string>;
  presenceState?: PresenceState;
  onPanelAnimationEnd?: (event: AnimationEvent<HTMLElement>) => void;
  onClose: () => void;
  onSave: (taskId: string, input: UpdateTaskInput) => Promise<MutationResult>;
  /** All subtasks of this task, including cancelled ones (for the "Đã hủy" group). */
  subtasks?: TaskSubtask[];
  subtaskInFlightIds?: ReadonlySet<string>;
  onCreateSubtask?: (
    taskId: string,
    input: { title: string; dueDate: IsoDateString | null; notes: string },
    clientRequestId: string,
  ) => Promise<MutationResult>;
  onUpdateSubtaskStatus?: (
    subtaskId: string,
    status: SubtaskStatus,
    completedOn?: string,
  ) => Promise<MutationResult>;
  onRestoreTask?: (taskId: string) => Promise<MutationResult>;
}

type PendingDiscardAction = { type: 'close' } | { type: 'cancel_edit' };

type EditableTaskStatus = Exclude<TaskStatus, 'cancelled'>;

const STATUS_OPTIONS: EditableTaskStatus[] = [
  'not_started',
  'in_progress',
  'done',
];

const STATUS_ACTIVE_STYLE: Record<EditableTaskStatus, string> = {
  not_started: 'border-slate-500 bg-slate-100 text-slate-800 font-semibold',
  in_progress: 'border-[#2563EB] bg-blue-50/80 text-[#2563EB] font-semibold',
  done: 'border-emerald-600 bg-emerald-50/80 text-emerald-700 font-semibold',
};

const STATUS_BADGE_STYLE: Record<TaskStatus, string> = {
  not_started: 'bg-slate-100 text-slate-700 border-slate-200',
  in_progress: 'bg-blue-50 text-[#2563EB] border-blue-200',
  done: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-300',
};

const PRIORITY_BADGE_STYLE: Record<TaskPriority, string> = {
  urgent: 'bg-red-50 text-red-700 border-red-200',
  high: 'bg-amber-50 text-amber-700 border-amber-200',
  normal: 'bg-slate-100 text-slate-700 border-slate-200',
  low: 'bg-slate-50 text-slate-500 border-slate-200',
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function TaskDetailDrawer({
  task,
  today,
  availableBusinessYears,
  isFolderClosed = false,
  folderOptions,
  folderLabelMap,
  validFolderIds,
  presenceState = 'OPEN',
  onPanelAnimationEnd,
  onClose,
  onSave,
  subtasks = [],
  subtaskInFlightIds,
  onCreateSubtask,
  onUpdateSubtaskStatus,
  onRestoreTask,
}: TaskDetailDrawerProps) {
  useBodyScrollLock(true);
  const isExiting = presenceState === 'EXITING';

  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [status, setStatus] = useState<EditableTaskStatus>(
    task.status === 'cancelled' ? task.previousStatus : task.status,
  );
  const [dueMode, setDueMode] = useState<DueDateMode>(() =>
    getDueDateModeFromValue(task.dueDate, today),
  );
  const [customDate, setCustomDate] = useState<string>(task.dueDate ?? today);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [folderId, setFolderId] = useState<string>(task.folderId ?? '');
  const [businessYear, setBusinessYear] = useState<number>(task.businessYear);
  const [notes, setNotes] = useState<string>(task.notes);

  const [titleTouched, setTitleTouched] = useState(false);
  const [dateTouched, setDateTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] =
    useState<PendingDiscardAction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastPendingActionRef = useRef<PendingDiscardAction | null>(null);
  const confirmExitReasonRef = useRef<'continue' | 'discard'>('continue');
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const continueEditButtonRef = useRef<HTMLButtonElement | null>(null);

  if (pendingAction !== null) {
    lastPendingActionRef.current = pendingAction;
  }

  const handleConfirmDialogExited = useCallback(() => {
    lastPendingActionRef.current = null;
    if (confirmExitReasonRef.current === 'continue' && !isExiting) {
      window.requestAnimationFrame(() => {
        titleInputRef.current?.focus();
      });
    }
  }, [isExiting]);

  const confirmPresence = useAnimatedPresence({
    isOpen: pendingAction !== null && !isExiting,
    enterDurationMs: 180,
    exitDurationMs: 150,
    enterAnimationName: 'pcc-dialog-enter',
    exitAnimationName: 'pcc-dialog-exit',
    onExited: handleConfirmDialogExited,
  });

  const activePendingAction = pendingAction ?? lastPendingActionRef.current;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const dueResolution = useMemo(
    () => resolveDueDateFromDraft(dueMode, customDate, today),
    [dueMode, customDate, today],
  );

  const trimmedTitle = title.trim();
  const normalizedFolderId = folderId === '' ? null : folderId;
  const normalizedNotes = notes.trim();

  const isTitleValid = trimmedTitle.length > 0;
  const isDateValid = dueResolution.isValid;
  const isFolderValid =
    normalizedFolderId === null || validFolderIds.has(normalizedFolderId);
  const isFormValid = isTitleValid && isDateValid && isFolderValid;

  const isDirty = useMemo(() => {
    if (!isEditing) {
      return false;
    }
    if (trimmedTitle !== task.title) {
      return true;
    }
    if (status !== task.status) {
      return true;
    }
    if (dueMode === 'custom' && !dueResolution.isValid) {
      return true;
    }
    if (dueResolution.dueDate !== task.dueDate) {
      return true;
    }
    if (priority !== task.priority) {
      return true;
    }
    if (normalizedFolderId !== task.folderId) {
      return true;
    }
    if (businessYear !== task.businessYear) {
      return true;
    }
    if (normalizedNotes !== task.notes) {
      return true;
    }
    return false;
  }, [
    isEditing,
    trimmedTitle,
    task.title,
    status,
    task.status,
    dueMode,
    dueResolution,
    task.dueDate,
    priority,
    task.priority,
    normalizedFolderId,
    task.folderId,
    businessYear,
    task.businessYear,
    normalizedNotes,
    task.notes,
  ]);

  const titleError =
    !isTitleValid && (titleTouched || title !== task.title)
      ? 'Vui lòng nhập tên công việc.'
      : null;

  const dateError =
    dueMode === 'custom' &&
    !isDateValid &&
    (dateTouched || customDate !== (task.dueDate ?? today))
      ? 'Vui lòng chọn ngày hợp lệ (định dạng YYYY-MM-DD).'
      : null;

  const folderError = !isFolderValid ? 'Hồ sơ được chọn không tồn tại.' : null;

  const linkedFolderLabel =
    task.folderId !== null
      ? (folderLabelMap[task.folderId] ?? 'Công việc độc lập')
      : 'Công việc độc lập';

  const resetDraftFromTask = useCallback(() => {
    setTitle(task.title);
    setStatus(task.status === 'cancelled' ? task.previousStatus : task.status);
    setDueMode(getDueDateModeFromValue(task.dueDate, today));
    setCustomDate(task.dueDate ?? today);
    setPriority(task.priority);
    setFolderId(task.folderId ?? '');
    setBusinessYear(task.businessYear);
    setNotes(task.notes);
    setTitleTouched(false);
    setDateTouched(false);
    setSubmitError(null);
  }, [task, today]);

  const startEditing = () => {
    if (isSubmittingRef.current || isFolderClosed) {
      return;
    }
    resetDraftFromTask();
    setIsEditing(true);
    window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });
  };

  const executeDiscardAction = useCallback(
    (action: PendingDiscardAction) => {
      confirmExitReasonRef.current = 'discard';
      setPendingAction(null);
      if (action.type === 'close') {
        onClose();
      } else if (action.type === 'cancel_edit') {
        resetDraftFromTask();
        setIsEditing(false);
        window.requestAnimationFrame(() => {
          closeButtonRef.current?.focus();
        });
      }
    },
    [onClose, resetDraftFromTask],
  );

  const requestAction = useCallback(
    (action: PendingDiscardAction) => {
      if (isSubmittingRef.current || isExiting) {
        return;
      }
      if (isDirty) {
        confirmExitReasonRef.current = 'continue';
        setPendingAction(action);
        return;
      }
      executeDiscardAction(action);
    },
    [isDirty, isExiting, executeDiscardAction],
  );

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  useEffect(() => {
    if (pendingAction === null) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      continueEditButtonRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [pendingAction]);

  useEffect(() => {
    const getActiveTrapContainer = (): HTMLElement | null =>
      confirmPresence.isMounted ? confirmDialogRef.current : drawerRef.current;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isSubmittingRef.current || isExiting) {
          return;
        }
        if (pendingAction !== null) {
          confirmExitReasonRef.current = 'continue';
          setPendingAction(null);
        } else {
          requestAction({ type: 'close' });
        }
        return;
      }

      if (event.key === 'Tab') {
        const container = getActiveTrapContainer();
        if (!container) {
          return;
        }
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (!active || !container.contains(active)) {
          event.preventDefault();
          first.focus();
          return;
        }

        if (event.shiftKey) {
          if (active === first) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const container = getActiveTrapContainer();
      if (!container) {
        return;
      }
      const target = event.target as Node | null;
      if (target && !container.contains(target)) {
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        focusables[0]?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [pendingAction, confirmPresence.isMounted, isExiting, requestAction]);

  const hasOpenSubtasks = subtasks.some((item) => item.status === 'open');
  const isChecklistLocked =
    isFolderClosed || task.status === 'done' || task.status === 'cancelled';
  const checklistLockMessage = isFolderClosed
    ? 'Hồ sơ đã kết thúc nên việc con chỉ đọc.'
    : task.status === 'cancelled'
      ? 'Công việc đã hủy. Khôi phục công việc để thao tác với việc con.'
      : 'Công việc đã hoàn thành. Mở lại công việc để thêm hoặc sửa việc con.';

  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showStatusPicker, setShowStatusPicker] = useState(false);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [showMoreInfo, setShowMoreInfo] = useState(false);
  const canCancelTask = task.status !== 'done' && task.status !== 'cancelled';
  const completion = useCompletionDialog();

  /** F08 R17.2: completing (status -> done) first asks for the actual completion date. */
  const askCompletionDate = async (): Promise<
    { completedOn?: string } | null
  > => {
    if (task.status === 'done') {
      return {};
    }
    return completion.ask({ title: task.title, dueDate: task.dueDate, today });
  };

  const handleQuickStatusChange = async (nextStatus: TaskStatus) => {
    if (isSubmittingRef.current || isFolderClosed || nextStatus === task.status) {
      return;
    }
    if (nextStatus === 'done' && hasOpenSubtasks) {
      setSubmitError('Hoàn thành tất cả việc con trước khi đánh dấu công việc này là xong.');
      return;
    }

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    let completionChoice: { completedOn?: string } = {};
    if (nextStatus === 'done') {
      const choice = await askCompletionDate();
      if (choice === null) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        return;
      }
      completionChoice = choice;
    }

    const result = await onSave(task.id, {
      title: task.title,
      status: nextStatus,
      dueDate: task.dueDate,
      priority: task.priority,
      folderId: task.folderId,
      businessYear: task.businessYear,
      notes: task.notes,
      ...(completionChoice.completedOn !== undefined
        ? { completedOn: completionChoice.completedOn }
        : {}),
    });

    if (!isMountedRef.current) {
      return;
    }

    isSubmittingRef.current = false;
    setIsSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
    }
  };

  const pastYear = usePastBusinessYearGuard(today, 'lưu');

  const handleFormSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();

    if (isSubmittingRef.current) {
      return;
    }

    setTitleTouched(true);
    setDateTouched(true);

    if (!isDirty || !isFormValid) {
      if (!isTitleValid) {
        titleInputRef.current?.focus();
      }
      return;
    }

    if (
      pastYear.check(
        businessYear !== task.businessYear ? businessYear : null,
        () => void handleFormSubmit(),
        () => setBusinessYear(businessYearOf(today)),
      )
    ) {
      return;
    }

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    let completionChoice: { completedOn?: string } = {};
    if (status === 'done' && task.status !== 'done') {
      const choice = await askCompletionDate();
      if (choice === null) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        return;
      }
      completionChoice = choice;
    }

    const result = await onSave(task.id, {
      title: trimmedTitle,
      status,
      dueDate: dueResolution.dueDate,
      priority,
      folderId: normalizedFolderId,
      businessYear,
      notes: normalizedNotes,
      ...(completionChoice.completedOn !== undefined
        ? { completedOn: completionChoice.completedOn }
        : {}),
    });

    if (!isMountedRef.current) {
      return;
    }

    isSubmittingRef.current = false;
    setIsSubmitting(false);

    if (result.ok) {
      setIsEditing(false);
      window.requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else {
      setSubmitError(result.error);
    }
  };

  const backdropMotionClass =
    presenceState === 'ENTERING'
      ? 'pcc-backdrop-enter'
      : presenceState === 'EXITING'
        ? 'pcc-backdrop-exit pointer-events-none'
        : '';

  const panelMotionClass =
    presenceState === 'ENTERING'
      ? 'pcc-drawer-enter'
      : presenceState === 'EXITING'
        ? 'pcc-drawer-exit'
        : '';

  return (
    <div
      data-testid="task-detail-backdrop"
      className={`pcc-vv-backdrop z-50 bg-slate-900/35 overflow-hidden touch-none overscroll-none ${backdropMotionClass}`}
      onMouseDown={(event) => {
        if (
          event.target === event.currentTarget &&
          !confirmPresence.isMounted &&
          !isExiting
        ) {
          requestAction({ type: 'close' });
        }
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-detail-drawer-title"
        onAnimationEnd={onPanelAnimationEnd}
        className={`pcc-vv-panel w-full max-w-[460px] bg-white border-l border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden pcc-panel-lock-x ${panelMotionClass}`}
      >
        <div
          className="min-h-[76px] px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0"
          style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
        >
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-[11px] font-semibold leading-[1.4] uppercase tracking-wider text-slate-500">
              CÔNG VIỆC
            </p>
            <h2
              id="task-detail-drawer-title"
              className="text-[20px] font-semibold leading-[1.4] text-slate-900 tracking-tight truncate"
            >
              {isEditing ? 'Chỉnh sửa công việc' : 'Chi tiết công việc'}
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => requestAction({ type: 'close' })}
            disabled={isSubmitting || isExiting}
            aria-label="Đóng chi tiết công việc"
            className="w-11 h-11 -mr-1.5 inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {isEditing ? (
          <form
            key="task-edit-mode"
            onSubmit={handleFormSubmit}
            noValidate
            className="flex flex-col flex-1 min-h-0 pcc-mode-fade"
          >
            <fieldset
              disabled={isSubmitting}
              className="px-4 py-4 space-y-4 pcc-scroll-y flex-1 min-h-0 min-w-0 disabled:opacity-80"
            >
              {submitError !== null && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              {isFolderClosed && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200/90 flex items-start gap-2 text-[13px] text-emerald-900 leading-relaxed">
                  <Lock
                    className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>
                    Công việc thuộc hồ sơ đã kết thúc (chỉ đọc). Hãy mở lại hồ sơ trước khi thay đổi.
                  </span>
                </div>
              )}

              <div className="min-w-0">
                <label
                  htmlFor="detail-task-title"
                  className="block text-[14px] font-medium leading-[1.4] text-slate-800"
                >
                  Tên công việc <span className="text-red-600">*</span>
                </label>
                <input
                  ref={titleInputRef}
                  id="detail-task-title"
                  name="title"
                  type="text"
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setTitleTouched(true);
                  }}
                  autoComplete="off"
                  aria-required="true"
                  aria-invalid={titleError !== null}
                  aria-describedby={
                    titleError !== null ? 'detail-task-title-error' : undefined
                  }
                  className={`mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[16px] leading-[1.5] text-slate-900 placeholder:text-slate-500 bg-white disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 ${
                    titleError !== null
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                  }`}
                />
                {titleError !== null && (
                  <p
                    id="detail-task-title-error"
                    role="alert"
                    className="mt-1.5 text-[13px] font-medium text-red-600"
                  >
                    {titleError}
                  </p>
                )}
              </div>

              <div className="min-w-0">
                <span className="block text-[14px] font-medium leading-[1.4] text-slate-800">
                  Trạng thái
                </span>
                <div
                  role="radiogroup"
                  aria-label="Trạng thái thực hiện"
                  className="mt-1.5 grid grid-cols-3 gap-2"
                >
                  {STATUS_OPTIONS.map((item) => {
                    const isSelected = status === item;
                    return (
                      <button
                        key={item}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={isSubmitting}
                        onClick={() => setStatus(item)}
                        className={`min-h-[44px] px-2 rounded-xl border text-[13px] whitespace-nowrap truncate pcc-status-btn disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                          isSelected
                            ? STATUS_ACTIVE_STYLE[item]
                            : 'border-slate-200 bg-white text-slate-700 font-medium hover:border-slate-300'
                        }`}
                      >
                        {STATUS_LABEL[item]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <TaskDueDateField
                idPrefix="detail-task"
                dueMode={dueMode}
                customDate={customDate}
                dateError={dateError}
                disabled={isSubmitting}
                onChangeDueMode={(nextMode) => {
                  setDueMode(nextMode);
                  if (nextMode === 'custom' && !isValidIsoDateString(customDate)) {
                    setCustomDate(today);
                  }
                }}
                onChangeCustomDate={(val) => {
                  setCustomDate(val);
                  setDateTouched(true);
                }}
              />

              <TaskPriorityField
                priority={priority}
                disabled={isSubmitting}
                onChangePriority={setPriority}
              />

              <TaskFolderField
                id="detail-task-folder"
                folderId={folderId}
                folderOptions={folderOptions}
                error={folderError}
                disabled={isSubmitting}
                onChangeFolderId={setFolderId}
              />

              <BusinessYearField
                id="detail-task-business-year"
                businessYear={businessYear}
                availableYears={availableBusinessYears}
                disabled={isSubmitting}
                onChangeBusinessYear={setBusinessYear}
              />

              <div className="min-w-0">
                <label
                  htmlFor="detail-task-notes"
                  className="block text-[14px] font-medium leading-[1.4] text-slate-800"
                >
                  Ghi chú
                </label>
                <textarea
                  id="detail-task-notes"
                  name="notes"
                  rows={3}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Thêm ghi chú công việc (không bắt buộc)"
                  className="mt-1.5 w-full min-w-0 min-h-[84px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[16px] leading-[1.5] text-slate-900 placeholder:text-slate-500 resize-y disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between gap-2 text-[13px] leading-[1.5]">
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Ngày tạo</span>
                </span>
                <span
                  data-testid="detail-task-created-at"
                  className="font-medium text-slate-700 tabular-nums"
                >
                  {formatCreatedAtVietnam(task.createdAt)}
                </span>
              </div>
            </fieldset>

            <div
              className="min-h-[72px] px-4 py-3 border-t border-slate-200 bg-slate-50 grid grid-cols-2 gap-2 shrink-0"
              style={{
                paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
              }}
            >
              <button
                type="button"
                onClick={() => requestAction({ type: 'cancel_edit' })}
                disabled={isSubmitting}
                className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-[15px] font-semibold leading-[1.4] text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!isDirty || !isFormValid || isSubmitting}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:bg-slate-200 disabled:text-slate-600 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        ) : (
          <div
            key="task-view-mode"
            className="flex flex-col flex-1 min-h-0 pcc-mode-fade"
          >
            <div className="px-4 py-4 space-y-4 pcc-scroll-y flex-1 min-h-0">
              {submitError !== null && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              {isFolderClosed && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200/90 flex items-start gap-2 text-[13px] text-emerald-900 leading-relaxed">
                  <Lock
                    className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>
                    Công việc thuộc hồ sơ đã kết thúc (chỉ đọc). Hãy mở lại hồ sơ trước khi thay đổi.
                  </span>
                </div>
              )}

              <div className="space-y-3">
                <h3
                  className={`text-[24px] font-semibold leading-[1.3] break-words ${
                    task.status === 'done'
                      ? 'line-through text-slate-500'
                      : 'text-slate-900'
                  }`}
                >
                  {task.title}
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  {task.status === 'cancelled' ? (
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[12px] font-semibold leading-[1.4] pcc-status-badge ${STATUS_BADGE_STYLE.cancelled}`}
                    >
                      {STATUS_LABEL.cancelled}
                    </span>
                  ) : (
                    <button
                      type="button"
                      aria-expanded={showStatusPicker}
                      aria-controls="task-status-picker"
                      aria-label={`Trạng thái: ${STATUS_LABEL[task.status]}. Bấm để chuyển trạng thái`}
                      disabled={isSubmitting || isExiting || isFolderClosed}
                      onClick={() => setShowStatusPicker((prev) => !prev)}
                      className={`min-h-[44px] pl-3 pr-2.5 inline-flex items-center gap-1.5 rounded-xl border text-[13px] font-semibold pcc-press disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${STATUS_BADGE_STYLE[task.status]}`}
                    >
                      <span>{STATUS_LABEL[task.status]}</span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform ${showStatusPicker ? 'rotate-180' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[12px] font-semibold leading-[1.4] pcc-status-badge ${PRIORITY_BADGE_STYLE[task.priority]}`}
                  >
                    Ưu tiên: {PRIORITY_LABEL[task.priority]}
                  </span>
                  {isSubmitting && (
                    <span className="text-[12px] font-medium text-[#2563EB]">
                      Đang lưu...
                    </span>
                  )}
                </div>

                {showStatusPicker && task.status !== 'cancelled' && (
                  <div
                    id="task-status-picker"
                    role="group"
                    aria-label="Chuyển trạng thái công việc"
                    className="grid grid-cols-3 gap-2"
                  >
                    {STATUS_OPTIONS.map((item) => {
                      const isSelected = task.status === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          aria-pressed={isSelected}
                          disabled={
                            isSubmitting ||
                            isExiting ||
                            isFolderClosed ||
                            (item === 'done' && hasOpenSubtasks)
                          }
                          onClick={() => {
                            setShowStatusPicker(false);
                            void handleQuickStatusChange(item);
                          }}
                          className={`min-h-[44px] px-2 rounded-xl border text-[13px] whitespace-nowrap truncate pcc-status-btn disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                            isSelected
                              ? STATUS_ACTIVE_STYLE[item]
                              : 'border-slate-200 bg-white text-slate-700 font-medium hover:border-slate-300'
                          }`}
                        >
                          {STATUS_LABEL[item]}
                        </button>
                      );
                    })}
                  </div>
                )}

                {hasOpenSubtasks && task.status !== 'done' && task.status !== 'cancelled' && (
                  <p className="text-[12.5px] leading-[1.5] text-slate-600">
                    Còn việc con đang mở: hoàn thành hết việc con để đánh dấu công việc này là xong.
                  </p>
                )}
              </div>

              <dl className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[14px] leading-[1.5]">
                <dt className="text-slate-600 font-medium">Thời hạn</dt>
                <dd className="font-medium text-slate-900 text-right tabular-nums">
                  {task.dueDate !== null ? formatFullDate(task.dueDate) : 'Không thời hạn'}
                </dd>
                <dt className="text-slate-600 font-medium">Hồ sơ liên quan</dt>
                <dd className="font-medium text-slate-900 text-right break-words">
                  {linkedFolderLabel}
                </dd>
                <dt className="text-slate-600 font-medium">Năm nghiệp vụ</dt>
                <dd className="font-medium text-slate-900 text-right tabular-nums">
                  Năm {task.businessYear}
                </dd>
                {task.completedAt !== null && (
                  <>
                    <dt className="text-slate-600 font-medium">Hoàn thành</dt>
                    <dd className="font-medium text-emerald-700 text-right tabular-nums">
                      {formatFullDate(task.completedAt)}
                      {' · '}
                      <span data-testid="task-completion-timing" className="text-slate-800">
                        {describeCompletionTiming(task.dueDate, task.completedAt)}
                      </span>
                    </dd>
                  </>
                )}
              </dl>

              {task.status === 'cancelled' && (
                <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 space-y-2.5">
                  <p className="text-[13.5px] leading-[1.5] text-slate-700">
                    Công việc đã hủy. Việc con được giữ nguyên và sẽ hiện lại khi khôi phục.
                  </p>
                  {onRestoreTask !== undefined && (
                    <button
                      type="button"
                      disabled={isSubmitting || isExiting || isFolderClosed}
                      onClick={() => {
                        void (async () => {
                          setSubmitError(null);
                          const result = await onRestoreTask(task.id);
                          if (!isMountedRef.current) return;
                          if (!result.ok) setSubmitError(result.error);
                        })();
                      }}
                      className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#2563EB] bg-white text-[15px] font-semibold text-[#2563EB] hover:bg-blue-50 disabled:opacity-50 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                    >
                      <RotateCcw className="w-[18px] h-[18px]" aria-hidden="true" />
                      <span>Khôi phục công việc</span>
                    </button>
                  )}
                </div>
              )}

              {onCreateSubtask !== undefined && onUpdateSubtaskStatus !== undefined && (
                <div className="pt-1 border-t border-slate-200/80">
                  <TaskChecklist
                    task={task}
                    subtasks={subtasks}
                    today={today}
                    isLocked={isChecklistLocked || isExiting}
                    lockMessage={checklistLockMessage}
                    inFlightIds={subtaskInFlightIds ?? new Set<string>()}
                    onCreateSubtask={onCreateSubtask}
                    onUpdateSubtaskStatus={onUpdateSubtaskStatus}
                    onReopenTask={
                      task.status === 'done'
                        ? () => void handleQuickStatusChange('in_progress')
                        : undefined
                    }
                  />
                </div>
              )}

              <div className="pt-3 border-t border-slate-200/80">
                <p className="text-[14px] font-medium leading-[1.4] text-slate-700">
                  Ghi chú
                </p>
                {task.notes.length > 0 ? (
                  <p className="mt-1.5 text-[14px] text-slate-700 leading-[1.5] whitespace-pre-wrap break-words">
                    {task.notes}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[14px] leading-[1.5] text-slate-500">
                    Chưa có ghi chú
                  </p>
                )}
              </div>

              <div className="border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={() => setShowMoreInfo((prev) => !prev)}
                  aria-expanded={showMoreInfo}
                  aria-controls="task-more-info"
                  className="w-full min-h-[44px] flex items-center justify-between gap-2 text-[13px] font-semibold text-slate-600 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  <span>Thông tin khác</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${showMoreInfo ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {showMoreInfo && (
                  <div id="task-more-info" className="pb-2 space-y-2 text-[13px] leading-[1.5]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-600">Ngày tạo</span>
                      <span
                        data-testid="detail-task-created-at"
                        className="font-medium text-slate-700 tabular-nums"
                      >
                        {formatCreatedAtVietnam(task.createdAt)}
                      </span>
                    </div>
                    {task.completedAt !== null &&
                      task.completedAtTs !== null &&
                      task.completedAtTs !== undefined && (
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-600">Xác nhận lúc</span>
                          <span className="font-medium text-slate-700 tabular-nums">
                            {formatCreatedAtVietnam(task.completedAtTs)}
                          </span>
                        </div>
                      )}
                  </div>
                )}
              </div>
            </div>

            <div
              className="min-h-[72px] px-4 py-3 border-t border-slate-200 bg-slate-50 shrink-0 space-y-2"
              style={{
                paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
              }}
            >
              {canCancelTask && showMoreActions && (
                <button
                  type="button"
                  disabled={isSubmitting || isExiting || isFolderClosed}
                  data-testid="task-cancel-button"
                  onClick={() => {
                    setSubmitError(null);
                    setShowMoreActions(false);
                    setShowCancelConfirm(true);
                  }}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-red-300 bg-white text-[15px] font-semibold text-red-700 hover:bg-red-50 active:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-700"
                >
                  <Ban className="w-[18px] h-[18px]" aria-hidden="true" />
                  <span>Hủy công việc</span>
                </button>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={startEditing}
                  disabled={isSubmitting || isExiting || isFolderClosed}
                  className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-slate-700 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  <Pencil className="w-[18px] h-[18px] text-slate-600 shrink-0" aria-hidden="true" />
                  <span>Chỉnh sửa</span>
                </button>
                {canCancelTask && (
                  <button
                    type="button"
                    aria-expanded={showMoreActions}
                    onClick={() => setShowMoreActions((prev) => !prev)}
                    disabled={isSubmitting || isExiting || isFolderClosed}
                    className="min-h-[48px] px-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-[15px] font-semibold text-slate-700 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                  >
                    <MoreHorizontal className="w-[18px] h-[18px]" aria-hidden="true" />
                    <span>Khác</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {confirmPresence.isMounted && activePendingAction !== null && (
          <div
            className={`absolute inset-0 z-10 bg-slate-900/35 flex items-center justify-center p-4 ${
              confirmPresence.state === 'ENTERING'
                ? 'pcc-backdrop-enter'
                : confirmPresence.state === 'EXITING'
                  ? 'pcc-backdrop-exit pointer-events-none'
                  : ''
            }`}
          >
            <div
              ref={confirmDialogRef}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="unsaved-confirm-title"
              onAnimationEnd={confirmPresence.handleAnimationEnd}
              className={`w-full max-w-[340px] rounded-2xl bg-white border border-slate-200 shadow-lg p-5 ${
                confirmPresence.state === 'ENTERING'
                  ? 'pcc-dialog-enter'
                  : confirmPresence.state === 'EXITING'
                    ? 'pcc-dialog-exit'
                    : ''
              }`}
            >
              <h3
                id="unsaved-confirm-title"
                className="text-[15px] font-semibold text-slate-900"
              >
                Bạn có thay đổi chưa được lưu.
              </h3>
              <p className="mt-1.5 text-[13px] text-slate-500 leading-relaxed">
                Nếu rời khỏi ngay bây giờ, các chỉnh sửa trong biểu mẫu này sẽ không được lưu.
              </p>
              <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                <button
                  ref={continueEditButtonRef}
                  type="button"
                  disabled={confirmPresence.state === 'EXITING'}
                  onClick={() => {
                    confirmExitReasonRef.current = 'continue';
                    setPendingAction(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  Tiếp tục chỉnh sửa
                </button>
                <button
                  type="button"
                  disabled={confirmPresence.state === 'EXITING'}
                  onClick={() => executeDiscardAction(activePendingAction)}
                  className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-[13px] font-semibold text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600"
                >
                  Bỏ thay đổi
                </button>
              </div>
            </div>
          </div>
        )}
        {pastYear.dialog}
        <CancelConfirmDialog
          open={showCancelConfirm && !isExiting}
          title="Xác nhận hủy công việc?"
          description="Công việc sẽ chuyển sang Đã hủy, không tính vào tiến độ và có thể khôi phục. Các việc con không còn được tính."
          confirmLabel="Xác nhận hủy"
          busy={isSubmitting}
          onKeep={() => setShowCancelConfirm(false)}
          onConfirm={() => {
            setShowCancelConfirm(false);
            void handleQuickStatusChange('cancelled');
          }}
        />
        {completion.dialog}
      </div>
    </div>
  );
}
