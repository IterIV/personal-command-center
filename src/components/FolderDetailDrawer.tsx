import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnimationEvent, FormEvent } from 'react';
import {
  ArrowLeft,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import {
  EVENT_STATUS_LABEL,
  getDirectTasksForFolder,
  getEventsForFolder,
} from '../selectors/dashboardSelectors';
import type {
  CalendarEvent,
  Folder,
  FolderProgress,
  IsoDateString,
  MutationResult,
  Task,
  UpdateFolderInput,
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
} from './TaskFormFields';
import type { DueDateMode } from './TaskFormFields';
import { TaskRow } from './TaskRow';

interface FolderDetailDrawerProps {
  folderProgress: FolderProgress;
  parentFolder: Folder | null;
  allTasks: Task[];
  allEvents: CalendarEvent[];
  folderLabelMap: Record<string, string>;
  today: IsoDateString;
  expandedChildIds: string[];
  togglingTaskIds?: ReadonlySet<string>;
  isSuspended: boolean;
  presenceState?: PresenceState;
  onPanelAnimationEnd?: (event: AnimationEvent<HTMLElement>) => void;
  onToggleExpandChild: (childFolderId: string) => void;
  onNavigateToFolder: (folderId: string) => void;
  onOpenCreateTaskInFolder: (folderId: string) => void;
  onOpenCreateEventInFolder: (folderId: string) => void;
  onOpenCreateChildFolder: (parentFolderId: string) => void;
  onToggleTaskComplete: (taskId: string) => void;
  onSelectTask: (taskId: string, triggerElement: HTMLButtonElement) => void;
  onSelectEvent: (eventId: string, triggerElement: HTMLButtonElement) => void;
  onSaveFolder: (
    folderId: string,
    input: UpdateFolderInput,
  ) => Promise<MutationResult>;
  onClose: () => void;
}

type PendingDiscardAction =
  | { type: 'close' }
  | { type: 'cancel_edit' }
  | { type: 'navigate'; targetFolderId: string };

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function FolderDetailDrawer({
  folderProgress,
  parentFolder,
  allTasks,
  allEvents,
  folderLabelMap,
  today,
  expandedChildIds,
  togglingTaskIds,
  isSuspended,
  presenceState = 'OPEN',
  onPanelAnimationEnd,
  onToggleExpandChild,
  onNavigateToFolder,
  onOpenCreateTaskInFolder,
  onOpenCreateEventInFolder,
  onOpenCreateChildFolder,
  onToggleTaskComplete,
  onSelectTask,
  onSelectEvent,
  onSaveFolder,
  onClose,
}: FolderDetailDrawerProps) {
  useBodyScrollLock(true);
  const isExiting = presenceState === 'EXITING';
  const { folder, completedCount, totalCount, overdueCount, percentage, children } =
    folderProgress;
  const isRootFolder = folder.parentId === null;
  const isComplete = totalCount > 0 && completedCount === totalCount;

  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(folder.name);
  const [dueMode, setDueMode] = useState<DueDateMode>(() =>
    getDueDateModeFromValue(folder.dueDate, today),
  );
  const [customDate, setCustomDate] = useState<string>(folder.dueDate ?? today);
  const [notes, setNotes] = useState(folder.notes);

  const [nameTouched, setNameTouched] = useState(false);
  const [dateTouched, setDateTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingAction, setPendingAction] =
    useState<PendingDiscardAction | null>(null);

  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastPendingActionRef = useRef<PendingDiscardAction | null>(null);
  const confirmExitReasonRef = useRef<'continue' | 'discard'>('continue');
  const drawerRef = useRef<HTMLDivElement | null>(null);

  if (pendingAction !== null) {
    lastPendingActionRef.current = pendingAction;
  }

  const handleConfirmDialogExited = useCallback(() => {
    lastPendingActionRef.current = null;
    if (confirmExitReasonRef.current === 'continue' && !isExiting && !isSuspended) {
      window.requestAnimationFrame(() => {
        nameInputRef.current?.focus();
      });
    }
  }, [isExiting, isSuspended]);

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
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const continueEditButtonRef = useRef<HTMLButtonElement | null>(null);

  const directTasks = useMemo(
    () => getDirectTasksForFolder(allTasks, folder.id),
    [allTasks, folder.id],
  );

  const folderEvents = useMemo(
    () => getEventsForFolder(allEvents, folder.id),
    [allEvents, folder.id],
  );

  const dueResolution = useMemo(
    () => resolveDueDateFromDraft(dueMode, customDate, today),
    [dueMode, customDate, today],
  );

  const trimmedName = name.trim();
  const normalizedNotes = notes.trim();
  const isNameValid = trimmedName.length > 0;
  const isDateValid = dueResolution.isValid;
  const isFormValid = isNameValid && isDateValid;

  const isDirty = useMemo(() => {
    if (!isEditing) {
      return false;
    }
    if (trimmedName !== folder.name) {
      return true;
    }
    if (dueMode === 'custom' && !dueResolution.isValid) {
      return true;
    }
    if (dueResolution.dueDate !== folder.dueDate) {
      return true;
    }
    if (normalizedNotes !== folder.notes) {
      return true;
    }
    return false;
  }, [
    isEditing,
    trimmedName,
    folder.name,
    dueMode,
    dueResolution,
    folder.dueDate,
    normalizedNotes,
    folder.notes,
  ]);

  const nameError =
    !isNameValid && (nameTouched || name !== folder.name)
      ? 'Vui lòng nhập tên hồ sơ.'
      : null;

  const dateError =
    dueMode === 'custom' &&
    !isDateValid &&
    (dateTouched || customDate !== (folder.dueDate ?? today))
      ? 'Vui lòng chọn ngày hợp lệ (định dạng YYYY-MM-DD).'
      : null;

  const resetDraftFromFolder = useCallback(() => {
    setName(folder.name);
    setDueMode(getDueDateModeFromValue(folder.dueDate, today));
    setCustomDate(folder.dueDate ?? today);
    setNotes(folder.notes);
    setNameTouched(false);
    setDateTouched(false);
    setSubmitError(null);
    setIsSubmitting(false);
    isSubmittingRef.current = false;
  }, [folder.name, folder.dueDate, folder.notes, today]);

  const startEditing = () => {
    resetDraftFromFolder();
    setIsEditing(true);
    window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
  };

  const executeDiscardAction = useCallback(
    (action: PendingDiscardAction) => {
      confirmExitReasonRef.current = 'discard';
      setPendingAction(null);
      if (action.type === 'close') {
        onClose();
      } else if (action.type === 'cancel_edit') {
        resetDraftFromFolder();
        setIsEditing(false);
        window.requestAnimationFrame(() => {
          closeButtonRef.current?.focus();
        });
      } else if (action.type === 'navigate') {
        setIsEditing(false);
        onNavigateToFolder(action.targetFolderId);
      }
    },
    [onClose, resetDraftFromFolder, onNavigateToFolder],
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
    if (isSuspended) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      if (drawerRef.current && !drawerRef.current.contains(document.activeElement)) {
        closeButtonRef.current?.focus({ preventScroll: true });
      }
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [isSuspended, folder.id]);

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
    if (isSuspended) {
      return;
    }

    const getTrapContainer = (): HTMLElement | null =>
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
        const container = getTrapContainer();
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

        if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const container = getTrapContainer();
      if (!container) {
        return;
      }
      const target = event.target as Node | null;
      if (target && !container.contains(target)) {
        const first = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        first?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [isSuspended, pendingAction, confirmPresence.isMounted, isExiting, requestAction]);

  const handleEditSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isSubmittingRef.current) {
      return;
    }

    setNameTouched(true);
    setDateTouched(true);

    if (!isDirty || !isFormValid) {
      if (!isNameValid) {
        nameInputRef.current?.focus();
      }
      return;
    }

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const result = await onSaveFolder(folder.id, {
      name: trimmedName,
      dueDate: dueResolution.dueDate,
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
      data-testid="folder-detail-backdrop"
      className={`fixed inset-0 z-40 bg-slate-900/35 overflow-hidden touch-none overscroll-none ${backdropMotionClass}`}
      onMouseDown={(event) => {
        if (
          !isSuspended &&
          !confirmPresence.isMounted &&
          !isExiting &&
          event.target === event.currentTarget
        ) {
          requestAction({ type: 'close' });
        }
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-detail-drawer-title"
        onAnimationEnd={onPanelAnimationEnd}
        className={`fixed top-0 right-0 bottom-0 w-full max-w-[500px] h-dvh max-h-dvh bg-white border-l border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden touch-auto ${panelMotionClass}`}
      >
        <div
          className="min-h-[76px] px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0"
          style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
        >
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-[11px] font-semibold leading-[1.4] uppercase tracking-wider text-slate-500">
              HỒ SƠ
            </p>
            <h2
              id="folder-detail-drawer-title"
              className="text-[20px] font-semibold leading-[1.4] text-slate-900 tracking-tight truncate"
            >
              {isEditing ? 'Chỉnh sửa hồ sơ' : 'Chi tiết hồ sơ'}
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => requestAction({ type: 'close' })}
            disabled={isSubmitting || isExiting}
            aria-label="Đóng chi tiết hồ sơ"
            className="w-11 h-11 -mr-1.5 inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4">
          {parentFolder !== null && (
            <button
              type="button"
              onClick={() =>
                requestAction({
                  type: 'navigate',
                  targetFolderId: parentFolder.id,
                })
              }
              className="inline-flex items-center gap-1.5 min-h-[44px] -ml-2 -my-1 px-2 rounded-lg text-[13px] font-semibold text-[#2563EB] hover:bg-blue-50/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Quay lại: {parentFolder.name}</span>
            </button>
          )}

          {isEditing ? (
            <form
              key="folder-edit-mode"
              id="folder-edit-form"
              onSubmit={handleEditSubmit}
              noValidate
              className="pcc-mode-fade"
            >
              <fieldset
                disabled={isSubmitting}
                className="space-y-4 min-w-0 disabled:opacity-80"
              >
                {submitError !== null && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                  >
                    {submitError}
                  </div>
                )}
                <div className="min-w-0">
                <label
                  htmlFor="edit-folder-name"
                  className="block text-[14px] font-medium leading-[1.4] text-slate-800"
                >
                  Tên hồ sơ <span className="text-red-600">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="edit-folder-name"
                  name="name"
                  type="text"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setNameTouched(true);
                  }}
                  autoComplete="off"
                  aria-required="true"
                  aria-invalid={nameError !== null}
                  aria-describedby={
                    nameError !== null ? 'edit-folder-name-error' : undefined
                  }
                  className={`mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[16px] leading-[1.5] text-slate-900 bg-white focus:outline-none focus:ring-2 ${
                    nameError !== null
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                  }`}
                />
                {nameError !== null && (
                  <p
                    id="edit-folder-name-error"
                    role="alert"
                    className="mt-1.5 text-[13px] font-medium text-red-600"
                  >
                    {nameError}
                  </p>
                )}
              </div>

              <TaskDueDateField
                idPrefix="edit-folder"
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

              <div className="min-w-0">
                <label
                  htmlFor="edit-folder-notes"
                  className="block text-[14px] font-medium leading-[1.4] text-slate-800"
                >
                  Ghi chú
                </label>
                <textarea
                  id="edit-folder-notes"
                  name="notes"
                  rows={3}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Thêm ghi chú hồ sơ (không bắt buộc)"
                  className="mt-1.5 w-full min-w-0 min-h-[84px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[16px] leading-[1.5] text-slate-900 placeholder:text-slate-500 resize-y focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="pt-3 border-t border-slate-200/80 space-y-1.5 text-[13px] leading-[1.5]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Phân cấp hồ sơ</span>
                  <span className="font-medium text-slate-700">
                    {isRootFolder ? 'Hồ sơ lớn' : 'Hồ sơ con'}
                  </span>
                </div>
                {parentFolder !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Hồ sơ cấp trên</span>
                    <span className="font-medium text-slate-700 truncate">
                      {parentFolder.name}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Ngày tạo</span>
                  <span className="font-medium text-slate-700 tabular-nums">
                    {formatCreatedAtVietnam(folder.createdAt)}
                  </span>
                </div>
              </div>
              </fieldset>
            </form>
          ) : (
            <div key="folder-view-mode" className="space-y-4 pcc-mode-fade">
              {/* Overview section */}
              <div className="space-y-3">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="flex-1 min-w-0 text-[24px] font-semibold text-slate-900 leading-[1.3] break-words">
                      {folder.name}
                    </h3>
                    <span className="shrink-0 whitespace-nowrap inline-flex items-center px-2.5 py-1 mt-0.5 rounded-lg border border-slate-200 bg-slate-50 text-[12px] font-semibold leading-[1.4] text-slate-700">
                      {isRootFolder ? 'Hồ sơ lớn' : 'Hồ sơ con'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-slate-500">
                    {parentFolder !== null && (
                      <>
                        <span>
                          Thuộc:{' '}
                          <span className="font-medium text-slate-700">
                            {parentFolder.name}
                          </span>
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                      </>
                    )}
                    <span className="tabular-nums">
                      {folder.dueDate !== null
                        ? `Hạn ${formatShortDayMonth(folder.dueDate)}`
                        : 'Không thời hạn'}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span data-testid="folder-detail-created-at">
                        Tạo {formatCreatedAtVietnam(folder.createdAt)}
                      </span>
                    </span>
                  </div>
                  {folder.notes.length > 0 && (
                    <p className="mt-2 text-[13px] text-slate-600 leading-relaxed">
                      {folder.notes}
                    </p>
                  )}
                </div>

                {/* Progress summary */}
                <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/75 space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-slate-600">
                      Tiến độ hoàn thành
                    </span>
                    <span
                      className={`text-[15px] font-bold tabular-nums ${
                        isComplete ? 'text-emerald-600' : 'text-slate-900'
                      }`}
                    >
                      {percentage}%
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-valuenow={percentage}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`Tiến độ hồ sơ ${folder.name}: ${percentage}%`}
                    className="h-2 w-full rounded-full bg-slate-200/80 overflow-hidden"
                  >
                    <div
                      className={`h-full rounded-full pcc-progress-bar ${
                        isComplete ? 'bg-emerald-600' : 'bg-[#2563EB]'
                      }`}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 text-[12px] tabular-nums">
                    <div>
                      <span className="text-slate-500 block">Tổng số</span>
                      <span className="text-[15px] font-bold text-slate-900">
                        {totalCount}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Hoàn thành</span>
                      <span className="text-[15px] font-bold text-emerald-600">
                        {completedCount}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Quá hạn</span>
                      <span
                        className={`text-[15px] font-bold ${
                          overdueCount > 0 ? 'text-red-600' : 'text-slate-900'
                        }`}
                      >
                        {overdueCount}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Quick actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isExiting}
                    onClick={() => onOpenCreateTaskInFolder(folder.id)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] text-white text-[13px] font-semibold whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                  >
                    <Plus className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
                    <span>Công việc</span>
                  </button>

                  <button
                    type="button"
                    disabled={isExiting}
                    onClick={() => onOpenCreateEventInFolder(folder.id)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 text-[13px] font-semibold whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                  >
                    <CalendarClock className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    <span>Sự kiện</span>
                  </button>

                  {isRootFolder && (
                    <button
                      type="button"
                      disabled={isExiting}
                      onClick={() => onOpenCreateChildFolder(folder.id)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 text-[13px] font-semibold whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                    >
                      <FolderPlus className="w-4 h-4 text-slate-600" aria-hidden="true" />
                      <span>Hồ sơ con</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Child folders section (only for root folders) */}
              {isRootFolder && (
                <section aria-label="Danh sách hồ sơ con" className="pt-3 border-t border-slate-100">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="text-[16px] font-semibold leading-[1.5] text-slate-900">
                      Hồ sơ con
                    </h4>
                    <span className="text-[13px] font-medium text-slate-600 tabular-nums">
                      {children.length} hồ sơ
                    </span>
                  </div>

                  {children.length === 0 ? (
                    <p className="mt-2.5 text-[13px] text-slate-400">
                      Chưa có hồ sơ con nào trong hồ sơ này.
                    </p>
                  ) : (
                    <div className="mt-2.5 space-y-3">
                      {children.map((childNode) => {
                        const isExpanded = expandedChildIds.includes(
                          childNode.folder.id,
                        );
                        const childTasks = isExpanded
                          ? getDirectTasksForFolder(allTasks, childNode.folder.id)
                          : [];
                        const childComplete =
                          childNode.totalCount > 0 &&
                          childNode.completedCount === childNode.totalCount;

                        return (
                          <div
                            key={childNode.folder.id}
                            className="p-3 rounded-xl border border-slate-200/80 bg-white"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  requestAction({
                                    type: 'navigate',
                                    targetFolderId: childNode.folder.id,
                                  })
                                }
                                aria-label={`Mở chi tiết hồ sơ con: ${childNode.folder.name}`}
                                className="flex-1 min-w-0 min-h-[44px] -my-2 py-2 text-left rounded-lg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                              >
                                <span className="block text-[13.5px] font-semibold text-slate-900 truncate hover:text-[#2563EB] transition-colors">
                                  {childNode.folder.name}
                                </span>
                                <span className="block text-[11.5px] text-slate-400 tabular-nums mt-0.5">
                                  {childNode.folder.dueDate !== null
                                    ? `Hạn ${formatShortDayMonth(childNode.folder.dueDate)}`
                                    : 'Không thời hạn'}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  onToggleExpandChild(childNode.folder.id)
                                }
                                aria-expanded={isExpanded}
                                aria-label={
                                  isExpanded
                                    ? `Thu gọn công việc của ${childNode.folder.name}`
                                    : `Mở rộng công việc của ${childNode.folder.name}`
                                }
                                className="inline-flex items-center gap-1 min-h-[44px] px-2 -mr-1.5 rounded-lg text-[12px] font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                              >
                                <span>{isExpanded ? 'Thu gọn' : 'Công việc'}</span>
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                                )}
                              </button>
                            </div>

                            <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full pcc-progress-bar ${
                                  childComplete ? 'bg-emerald-600' : 'bg-[#2563EB]'
                                }`}
                                style={{ width: `${childNode.percentage}%` }}
                              />
                            </div>

                            <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] tabular-nums">
                              <span className="text-slate-500">
                                {childNode.completedCount}/{childNode.totalCount} hoàn thành
                              </span>
                              <span
                                className={`font-semibold ${
                                  childComplete ? 'text-emerald-600' : 'text-slate-700'
                                }`}
                              >
                                {childNode.percentage}%
                              </span>
                            </div>

                            {isExpanded && (
                              <div className="mt-2.5 pt-2 border-t border-slate-100">
                                {childTasks.length === 0 ? (
                                  <p className="py-1.5 text-[12.5px] text-slate-400">
                                    Hồ sơ con chưa có công việc nào.
                                  </p>
                                ) : (
                                  <ul className="divide-y divide-slate-100">
                                    {childTasks.map((childTask) => (
                                      <TaskRow
                                        key={childTask.id}
                                        task={childTask}
                                        folderLabel={childNode.folder.name}
                                        today={today}
                                        isToggling={
                                          togglingTaskIds?.has(childTask.id) ??
                                          false
                                        }
                                        onToggleComplete={onToggleTaskComplete}
                                        onSelectTask={onSelectTask}
                                      />
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Direct tasks section */}
              <section
                aria-label="Công việc trực thuộc"
                className="pt-3 border-t border-slate-100"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h4 className="text-[16px] font-semibold leading-[1.5] text-slate-900">
                    Công việc trực thuộc
                  </h4>
                  <span className="text-[13px] font-medium text-slate-600 tabular-nums">
                    {directTasks.length} mục
                  </span>
                </div>

                {directTasks.length === 0 ? (
                  <p className="mt-2.5 text-[14px] text-slate-500">
                    Chưa có công việc trực thuộc hồ sơ này.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-100">
                    {directTasks.map((directTask) => (
                      <TaskRow
                        key={directTask.id}
                        task={directTask}
                        folderLabel={folderLabelMap[folder.id] ?? folder.name}
                        today={today}
                        isToggling={togglingTaskIds?.has(directTask.id) ?? false}
                        onToggleComplete={onToggleTaskComplete}
                        onSelectTask={onSelectTask}
                      />
                    ))}
                  </ul>
                )}
              </section>

              {/* Linked events section */}
              <section
                aria-label="Sự kiện thuộc hồ sơ"
                className="pt-3 border-t border-slate-100"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h4 className="text-[16px] font-semibold leading-[1.5] text-slate-900">
                    Sự kiện thuộc hồ sơ
                  </h4>
                  <span className="text-[13px] font-medium text-slate-600 tabular-nums">
                    {folderEvents.length} mục
                  </span>
                </div>

                {folderEvents.length === 0 ? (
                  <p className="mt-2.5 text-[14px] text-slate-500">
                    Chưa có sự kiện nào gắn với hồ sơ này.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-100">
                    {folderEvents.map((eventItem) => {
                      const isEventDone = eventItem.status === 'completed';
                      const timeText = eventItem.isAllDay
                        ? 'Cả ngày'
                        : `${eventItem.startTime ?? ''} – ${eventItem.endTime ?? ''}`;
                      return (
                        <li key={eventItem.id} className="py-1">
                          <button
                            type="button"
                            onClick={(ev) =>
                              onSelectEvent(eventItem.id, ev.currentTarget)
                            }
                            aria-label={`Xem chi tiết sự kiện: ${eventItem.title}`}
                            className="w-full min-h-[44px] py-1.5 px-2 -mx-2 rounded-xl flex items-start gap-2.5 text-left hover:bg-slate-50 active:bg-slate-100/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                          >
                            <span className="mt-0.5 shrink-0" aria-hidden="true">
                              {isEventDone ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              ) : (
                                <CalendarClock className="w-4 h-4 text-[#2563EB]" />
                              )}
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-baseline justify-between gap-2">
                                <p
                                  className={`text-[14px] font-medium truncate ${
                                    isEventDone
                                      ? 'line-through text-slate-500'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {eventItem.title}
                                </p>
                                <span className="text-[12px] text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                                  {formatShortDayMonth(eventItem.date)} · {timeText}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[13px] text-slate-600 truncate">
                                <span
                                  className={
                                    isEventDone
                                      ? 'text-emerald-700 font-medium'
                                      : 'text-[#2563EB] font-medium'
                                  }
                                >
                                  {EVENT_STATUS_LABEL[eventItem.status]}
                                </span>
                                {eventItem.location.length > 0 && (
                                  <>
                                    <span className="mx-1 text-slate-300" aria-hidden="true">
                                      ·
                                    </span>
                                    <span>{eventItem.location}</span>
                                  </>
                                )}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>

        {isEditing ? (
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
              form="folder-edit-form"
              disabled={!isDirty || !isFormValid || isSubmitting}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:bg-slate-200 disabled:text-slate-600 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        ) : (
          <div
            className="min-h-[72px] px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center shrink-0"
            style={{
              paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
            }}
          >
            <button
              type="button"
              disabled={isExiting}
              onClick={startEditing}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-slate-700 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <Pencil className="w-[18px] h-[18px] text-slate-600 shrink-0" aria-hidden="true" />
              <span>Chỉnh sửa</span>
            </button>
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
              aria-labelledby="folder-unsaved-confirm-title"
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
                id="folder-unsaved-confirm-title"
                className="text-[15px] font-semibold text-slate-900"
              >
                Bạn có thay đổi chưa được lưu.
              </h3>
              <p className="mt-1.5 text-[13px] text-slate-500 leading-relaxed">
                Nếu rời khỏi ngay bây giờ, các chỉnh sửa hồ sơ này sẽ không được lưu.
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
