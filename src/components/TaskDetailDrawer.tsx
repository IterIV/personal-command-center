import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnimationEvent, FormEvent } from 'react';
import { Calendar, FolderClosed, Pencil, X } from 'lucide-react';
import { PRIORITY_LABEL, STATUS_LABEL } from '../selectors/dashboardSelectors';
import type {
  FolderSelectOption,
  IsoDateString,
  MutationResult,
  Task,
  TaskPriority,
  TaskStatus,
  UpdateTaskInput,
} from '../types/dashboard';
import {
  formatCreatedAtVietnam,
  formatShortDayMonth,
  isValidIsoDateString,
} from '../utils/dateUtils';
import {
  useAnimatedPresence,
  type PresenceState,
} from '../utils/useAnimatedPresence';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import {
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
  folderOptions: FolderSelectOption[];
  folderLabelMap: Record<string, string>;
  validFolderIds: Set<string>;
  presenceState?: PresenceState;
  onPanelAnimationEnd?: (event: AnimationEvent<HTMLElement>) => void;
  onClose: () => void;
  onSave: (taskId: string, input: UpdateTaskInput) => Promise<MutationResult>;
}

type PendingDiscardAction = { type: 'close' } | { type: 'cancel_edit' };

const STATUS_OPTIONS: TaskStatus[] = ['not_started', 'in_progress', 'done'];

const STATUS_ACTIVE_STYLE: Record<TaskStatus, string> = {
  not_started: 'border-slate-500 bg-slate-100 text-slate-800 font-semibold',
  in_progress: 'border-[#2563EB] bg-blue-50/80 text-[#2563EB] font-semibold',
  done: 'border-emerald-600 bg-emerald-50/80 text-emerald-700 font-semibold',
};

const STATUS_BADGE_STYLE: Record<TaskStatus, string> = {
  not_started: 'bg-slate-100 text-slate-700 border-slate-200',
  in_progress: 'bg-blue-50 text-[#2563EB] border-blue-200',
  done: 'bg-emerald-50 text-emerald-700 border-emerald-200',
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
  folderOptions,
  folderLabelMap,
  validFolderIds,
  presenceState = 'OPEN',
  onPanelAnimationEnd,
  onClose,
  onSave,
}: TaskDetailDrawerProps) {
  useBodyScrollLock(true);
  const isExiting = presenceState === 'EXITING';

  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [dueMode, setDueMode] = useState<DueDateMode>(() =>
    getDueDateModeFromValue(task.dueDate, today),
  );
  const [customDate, setCustomDate] = useState<string>(task.dueDate ?? today);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [folderId, setFolderId] = useState<string>(task.folderId ?? '');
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
    setStatus(task.status);
    setDueMode(getDueDateModeFromValue(task.dueDate, today));
    setCustomDate(task.dueDate ?? today);
    setPriority(task.priority);
    setFolderId(task.folderId ?? '');
    setNotes(task.notes);
    setTitleTouched(false);
    setDateTouched(false);
    setSubmitError(null);
  }, [task, today]);

  const startEditing = () => {
    if (isSubmittingRef.current) {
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
      closeButtonRef.current?.focus();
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

  const handleQuickStatusChange = async (nextStatus: TaskStatus) => {
    if (isSubmittingRef.current || nextStatus === task.status) {
      return;
    }

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const result = await onSave(task.id, {
      title: task.title,
      status: nextStatus,
      dueDate: task.dueDate,
      priority: task.priority,
      folderId: task.folderId,
      notes: task.notes,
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

  const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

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

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const result = await onSave(task.id, {
      title: trimmedTitle,
      status,
      dueDate: dueResolution.dueDate,
      priority,
      folderId: normalizedFolderId,
      notes: normalizedNotes,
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
      className={`fixed inset-0 z-50 bg-slate-900/35 flex justify-end overflow-hidden touch-none overscroll-none ${backdropMotionClass}`}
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
        className={`relative w-full max-w-[460px] h-dvh max-h-dvh bg-white border-l border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden touch-auto ${panelMotionClass}`}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              {isEditing ? 'Chỉnh sửa công việc' : 'Công việc'}
            </p>
            <h2
              id="task-detail-drawer-title"
              className="text-[16px] font-semibold text-slate-900 tracking-tight truncate"
            >
              Chi tiết công việc
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => requestAction({ type: 'close' })}
            disabled={isSubmitting || isExiting}
            aria-label="Đóng chi tiết công việc"
            className="w-11 h-11 -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 active:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {isEditing ? (
          <form
            onSubmit={handleFormSubmit}
            noValidate
            className="flex flex-col flex-1 min-h-0"
          >
            <fieldset
              disabled={isSubmitting}
              className="px-4 sm:px-5 py-4 space-y-4 overflow-y-auto overscroll-contain flex-1 min-w-0 disabled:opacity-80"
            >
              {submitError !== null && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              <div>
                <label
                  htmlFor="detail-task-title"
                  className="block text-[13px] font-semibold text-slate-800"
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
                  className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[14.5px] text-slate-900 placeholder:text-slate-400 bg-white disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 ${
                    titleError !== null
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                  }`}
                />
                {titleError !== null && (
                  <p
                    id="detail-task-title-error"
                    role="alert"
                    className="mt-1.5 text-[12px] font-medium text-red-600"
                  >
                    {titleError}
                  </p>
                )}
              </div>

              <div>
                <span className="block text-[13px] font-semibold text-slate-800">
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
                        className={`min-h-[44px] px-2 rounded-xl border text-[12.5px] whitespace-nowrap truncate pcc-status-btn disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                          isSelected
                            ? STATUS_ACTIVE_STYLE[item]
                            : 'border-slate-200 bg-white text-slate-600 font-medium hover:border-slate-300'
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

              <div>
                <label
                  htmlFor="detail-task-notes"
                  className="block text-[13px] font-semibold text-slate-800"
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
                  className="mt-1.5 w-full min-h-[80px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-900 placeholder:text-slate-400 resize-y disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[12.5px]">
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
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

            <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => requestAction({ type: 'cancel_edit' })}
                disabled={isSubmitting}
                className="min-h-[44px] min-w-[84px] px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!isDirty || !isFormValid || isSubmitting}
                className="min-h-[44px] min-w-[136px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-[13.5px] font-semibold text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col flex-1 min-h-0">
            <div className="px-4 sm:px-5 py-4 space-y-5 overflow-y-auto overscroll-contain flex-1">
              {submitError !== null && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[12px] font-semibold pcc-status-badge ${STATUS_BADGE_STYLE[task.status]}`}
                  >
                    {STATUS_LABEL[task.status]}
                  </span>
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[12px] font-semibold pcc-status-badge ${PRIORITY_BADGE_STYLE[task.priority]}`}
                  >
                    Ưu tiên: {PRIORITY_LABEL[task.priority]}
                  </span>
                </div>

                <h3
                  className={`text-[18px] font-bold leading-snug ${
                    task.status === 'done'
                      ? 'line-through text-slate-400'
                      : 'text-slate-900'
                  }`}
                >
                  {task.title}
                </h3>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/75 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-slate-700">
                    Chuyển trạng thái
                  </span>
                  {isSubmitting && (
                    <span className="text-[12px] font-medium text-[#2563EB]">
                      Đang cập nhật...
                    </span>
                  )}
                </div>
                <div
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
                        disabled={isSubmitting || isExiting}
                        onClick={() => void handleQuickStatusChange(item)}
                        className={`min-h-[44px] px-2 rounded-xl border text-[12.5px] whitespace-nowrap truncate pcc-status-btn disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                          isSelected
                            ? STATUS_ACTIVE_STYLE[item]
                            : 'border-slate-200 bg-white text-slate-600 font-medium hover:border-slate-300'
                        }`}
                      >
                        {STATUS_LABEL[item]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 pt-1 border-t border-slate-100 text-[13.5px]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Thời hạn</span>
                  <span className="font-medium text-slate-900 tabular-nums">
                    {task.dueDate !== null
                      ? formatShortDayMonth(task.dueDate)
                      : 'Không thời hạn'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                    <FolderClosed
                      className="w-3.5 h-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>Hồ sơ liên quan</span>
                  </span>
                  <span className="font-medium text-slate-900 text-right truncate">
                    {linkedFolderLabel}
                  </span>
                </div>

                {task.completedAt !== null && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500">Ngày hoàn thành</span>
                    <span className="font-medium text-emerald-700 tabular-nums">
                      {formatShortDayMonth(task.completedAt)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <Calendar
                      className="w-3.5 h-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>Ngày tạo</span>
                  </span>
                  <span
                    data-testid="detail-task-created-at"
                    className="font-medium text-slate-700 tabular-nums"
                  >
                    {formatCreatedAtVietnam(task.createdAt)}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <p className="text-[12.5px] font-semibold text-slate-700">
                  Ghi chú
                </p>
                {task.notes.length > 0 ? (
                  <p className="mt-1.5 text-[13.5px] text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {task.notes}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[13px] text-slate-400">
                    Chưa có ghi chú cho công việc này.
                  </p>
                )}
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={startEditing}
                disabled={isSubmitting || isExiting}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-[13.5px] font-semibold text-slate-700 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span>Chỉnh sửa</span>
              </button>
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
      </div>
    </div>
  );
}
