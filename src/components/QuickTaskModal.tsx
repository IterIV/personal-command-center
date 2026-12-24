import { usePastBusinessYearGuard } from './PastBusinessYearGuard';
import { businessYearOf } from '../utils/businessCalendar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import { generateClientRequestId } from '../services/dashboardApi';
import type {
  CreateTaskInput,
  FolderSelectOption,
  IsoDateString,
  MutationResult,
  TaskPriority,
} from '../types/dashboard';
import { isValidIsoDateString } from '../utils/dateUtils';
import { useAnimatedPresence } from '../utils/useAnimatedPresence';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import {
  BusinessYearField,
  resolveDueDateFromDraft,
  TaskDueDateField,
  TaskFolderField,
  TaskPriorityField,
} from './TaskFormFields';
import type { DueDateMode } from './TaskFormFields';

interface QuickTaskModalProps {
  today: IsoDateString;
  defaultBusinessYear: number;
  availableBusinessYears: number[];
  folderOptions: FolderSelectOption[];
  defaultFolderId?: string | null;
  onClose: () => void;
  onSubmit: (
    input: CreateTaskInput,
    clientRequestId: string,
  ) => Promise<MutationResult>;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function QuickTaskModal({
  today,
  defaultBusinessYear,
  availableBusinessYears,
  folderOptions,
  defaultFolderId = null,
  onClose,
  onSubmit,
}: QuickTaskModalProps) {
  useBodyScrollLock(true);

  const validDefaultFolderOption =
    defaultFolderId !== null
      ? (folderOptions.find(
          (option) => option.id === defaultFolderId && !option.isClosedScope,
        ) ?? null)
      : null;
  const validDefaultFolder = validDefaultFolderOption?.id ?? '';
  const initialBusinessYear =
    validDefaultFolderOption?.businessYear ?? defaultBusinessYear;

  const [title, setTitle] = useState('');
  const [dueMode, setDueMode] = useState<DueDateMode>('none');
  const [customDate, setCustomDate] = useState<string>(today);
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [folderId, setFolderId] = useState<string>(validDefaultFolder);
  const [businessYear, setBusinessYear] = useState<number>(initialBusinessYear);
  const [hasEditedYear, setHasEditedYear] = useState(false);
  const [notes, setNotes] = useState('');

  const [titleError, setTitleError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSubmittingRef = useRef(false);
  const pastYear = usePastBusinessYearGuard(today, 'tạo');
  const isMountedRef = useRef(true);
  const confirmExitReasonRef = useRef<'continue' | 'discard'>('continue');
  const clientRequestIdRef = useRef<string>(generateClientRequestId());
  const modalRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const continueEditButtonRef = useRef<HTMLButtonElement | null>(null);

  const handleConfirmDialogExited = useCallback(() => {
    if (confirmExitReasonRef.current === 'continue') {
      window.requestAnimationFrame(() => {
        titleInputRef.current?.focus();
      });
    }
  }, []);

  const confirmPresence = useAnimatedPresence({
    isOpen: showUnsavedConfirm,
    enterDurationMs: 180,
    exitDurationMs: 150,
    enterAnimationName: 'pcc-dialog-enter',
    exitAnimationName: 'pcc-dialog-exit',
    onExited: handleConfirmDialogExited,
  });

  const isDirty = useMemo(() => {
    if (title.trim().length > 0) {
      return true;
    }
    if (dueMode !== 'none') {
      return true;
    }
    if (priority !== 'normal') {
      return true;
    }
    if (folderId !== validDefaultFolder) {
      return true;
    }
    if (businessYear !== initialBusinessYear) {
      return true;
    }
    if (notes.trim().length > 0) {
      return true;
    }
    return false;
  }, [title, dueMode, priority, folderId, validDefaultFolder, businessYear, initialBusinessYear, notes]);

  const requestClose = useCallback(() => {
    if (isSubmittingRef.current) {
      return;
    }
    if (isDirty) {
      confirmExitReasonRef.current = 'continue';
      setShowUnsavedConfirm(true);
      return;
    }
    onClose();
  }, [isDirty, onClose]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!showUnsavedConfirm) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      continueEditButtonRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [showUnsavedConfirm]);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  useEffect(() => {
    const getTrapContainer = (): HTMLElement | null =>
      confirmPresence.isMounted ? confirmDialogRef.current : modalRef.current;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isSubmittingRef.current) {
          return;
        }
        if (showUnsavedConfirm) {
          confirmExitReasonRef.current = 'continue';
          setShowUnsavedConfirm(false);
        } else {
          requestClose();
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
        const first =
          container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        first?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [showUnsavedConfirm, confirmPresence.isMounted, requestClose]);

  const handleFormSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();

    if (isSubmittingRef.current) {
      return;
    }

    const trimmedTitle = title.trim();
    let hasError = false;

    if (trimmedTitle.length === 0) {
      setTitleError('Vui lòng nhập tên công việc.');
      titleInputRef.current?.focus();
      hasError = true;
    } else {
      setTitleError(null);
    }

    const dueResolution = resolveDueDateFromDraft(dueMode, customDate, today);
    if (!dueResolution.isValid) {
      setDateError('Vui lòng chọn ngày hợp lệ (định dạng YYYY-MM-DD).');
      hasError = true;
    } else {
      setDateError(null);
    }

    if (hasError) {
      return;
    }

    if (
      pastYear.check(
        businessYear,
        () => void handleFormSubmit(),
        () => setBusinessYear(businessYearOf(today)),
      )
    ) {
      return;
    }

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const result = await onSubmit(
      {
        title: trimmedTitle,
        dueDate: dueResolution.dueDate,
        priority,
        folderId: folderId === '' ? null : folderId,
        businessYear,
        notes: notes.trim(),
      },
      clientRequestIdRef.current,
    );

    if (!isMountedRef.current) {
      return;
    }

    if (!result.ok) {
      setSubmitError(result.error);
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="pcc-vv-backdrop z-[60] bg-slate-900/35 p-3 sm:p-4 flex items-center justify-center overflow-hidden touch-none overscroll-none"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !confirmPresence.isMounted) {
          requestClose();
        }
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-task-modal-title"
        className="relative w-full max-w-[520px] max-h-[calc(var(--pcc-vvh,100dvh)-1.5rem)] sm:max-h-[calc(var(--pcc-vvh,100dvh)-2rem)] bg-white rounded-2xl border border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden my-auto pcc-panel-lock-x"
      >
        <div className="min-h-[76px] px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-[11px] font-semibold leading-[1.4] uppercase tracking-wider text-slate-500">
              CÔNG VIỆC
            </p>
            <h2
              id="quick-task-modal-title"
              className="text-[20px] font-semibold leading-[1.4] text-slate-900 tracking-tight truncate"
            >
              Tạo công việc
            </h2>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Đóng biểu mẫu tạo công việc"
            className="w-11 h-11 -mr-1.5 inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={handleFormSubmit}
          noValidate
          className="flex flex-col flex-1 min-h-0"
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
            <div className="min-w-0">
              <label
                htmlFor="quick-task-title"
                className="block text-[14px] font-medium leading-[1.4] text-slate-800"
              >
                Tên công việc <span className="text-red-600">*</span>
              </label>
              <input
                ref={titleInputRef}
                id="quick-task-title"
                name="title"
                type="text"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (titleError !== null && event.target.value.trim().length > 0) {
                    setTitleError(null);
                  }
                }}
                placeholder="Ví dụ: Gửi biên bản cuộc họp tuần"
                autoComplete="off"
                aria-required="true"
                aria-invalid={titleError !== null}
                aria-describedby={
                  titleError !== null ? 'quick-task-title-error' : undefined
                }
                className={`mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[16px] leading-[1.5] text-slate-900 placeholder:text-slate-500 bg-white disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 ${
                  titleError !== null
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                }`}
              />
              {titleError !== null && (
                <p
                  id="quick-task-title-error"
                  role="alert"
                  className="mt-1.5 text-[13px] font-medium text-red-600"
                >
                  {titleError}
                </p>
              )}
            </div>

            <TaskDueDateField
              idPrefix="quick-task"
              dueMode={dueMode}
              customDate={customDate}
              dateError={dateError}
              disabled={isSubmitting}
              onChangeDueMode={(nextMode) => {
                setDueMode(nextMode);
                setDateError(null);
              }}
              onChangeCustomDate={(val) => {
                setCustomDate(val);
                if (dateError !== null && isValidIsoDateString(val)) {
                  setDateError(null);
                }
              }}
            />

            <TaskPriorityField
              priority={priority}
              disabled={isSubmitting}
              onChangePriority={setPriority}
            />

            <TaskFolderField
              id="quick-task-folder"
              folderId={folderId}
              folderOptions={folderOptions}
              disabled={isSubmitting}
              onChangeFolderId={(nextFolderId) => {
                setFolderId(nextFolderId);
                if (!hasEditedYear) {
                  const opt = folderOptions.find((o) => o.id === nextFolderId);
                  if (opt && opt.businessYear !== null) {
                    setBusinessYear(opt.businessYear);
                  } else {
                    const resolved = resolveDueDateFromDraft(
                      dueMode,
                      customDate,
                      today,
                    );
                    if (resolved.dueDate !== null) {
                      setBusinessYear(businessYearOf(resolved.dueDate));
                    } else {
                      setBusinessYear(defaultBusinessYear);
                    }
                  }
                }
              }}
            />

            <BusinessYearField
              id="quick-task-business-year"
              businessYear={businessYear}
              availableYears={availableBusinessYears}
              disabled={isSubmitting}
              onChangeBusinessYear={(year) => {
                setBusinessYear(year);
                setHasEditedYear(true);
              }}
            />

            <div className="min-w-0">
              <label
                htmlFor="quick-task-notes"
                className="block text-[14px] font-medium leading-[1.4] text-slate-800"
              >
                Ghi chú
              </label>
              <textarea
                id="quick-task-notes"
                name="notes"
                rows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Thêm ghi chú ngắn nếu cần (không bắt buộc)"
                className="mt-1.5 w-full min-w-0 min-h-[72px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[16px] leading-[1.5] text-slate-900 placeholder:text-slate-500 resize-y disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </fieldset>

          <div className="min-h-[72px] px-4 py-3 border-t border-slate-200 bg-slate-50 grid grid-cols-2 gap-2 shrink-0">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-[15px] font-semibold leading-[1.4] text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:opacity-60 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              {isSubmitting ? 'Đang tạo...' : 'Tạo mới'}
            </button>
          </div>
        </form>

        {confirmPresence.isMounted && (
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
              aria-labelledby="quick-task-unsaved-title"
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
                id="quick-task-unsaved-title"
                className="text-[15px] font-semibold text-slate-900"
              >
                Bạn có dữ liệu chưa được lưu.
              </h3>
              <p className="mt-1.5 text-[13px] text-slate-500 leading-relaxed">
                Nếu đóng biểu mẫu lúc này, thông tin công việc bạn đang nhập sẽ bị hủy bỏ.
              </p>
              <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                <button
                  ref={continueEditButtonRef}
                  type="button"
                  disabled={confirmPresence.state === 'EXITING'}
                  onClick={() => {
                    confirmExitReasonRef.current = 'continue';
                    setShowUnsavedConfirm(false);
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  Tiếp tục nhập
                </button>
                <button
                  type="button"
                  disabled={confirmPresence.state === 'EXITING'}
                  onClick={() => {
                    confirmExitReasonRef.current = 'discard';
                    onClose();
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-[13px] font-semibold text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600"
                >
                  Đóng và bỏ dữ liệu
                </button>
              </div>
            </div>
          </div>
        )}
        {pastYear.dialog}
      </div>
    </div>
  );
}
