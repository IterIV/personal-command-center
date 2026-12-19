import { useEffect, useRef, useState } from 'react';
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
import {
  resolveDueDateFromDraft,
  TaskDueDateField,
  TaskFolderField,
  TaskPriorityField,
} from './TaskFormFields';
import type { DueDateMode } from './TaskFormFields';

interface QuickTaskModalProps {
  today: IsoDateString;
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
  folderOptions,
  defaultFolderId = null,
  onClose,
  onSubmit,
}: QuickTaskModalProps) {
  const validDefaultFolder =
    defaultFolderId !== null &&
    folderOptions.some((option) => option.id === defaultFolderId)
      ? defaultFolderId
      : '';

  const [title, setTitle] = useState('');
  const [dueMode, setDueMode] = useState<DueDateMode>('none');
  const [customDate, setCustomDate] = useState<string>(today);
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [folderId, setFolderId] = useState<string>(validDefaultFolder);
  const [notes, setNotes] = useState('');

  const [titleError, setTitleError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const clientRequestIdRef = useRef<string>(generateClientRequestId());
  const modalRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!isSubmittingRef.current) {
          onClose();
        }
        return;
      }

      if (event.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (!active || !modalRef.current.contains(active)) {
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
      if (!modalRef.current) {
        return;
      }
      const target = event.target as Node | null;
      if (target && !modalRef.current.contains(target)) {
        const first =
          modalRef.current.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        first?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      window.cancelAnimationFrame(frameId);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [onClose]);

  const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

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

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const result = await onSubmit(
      {
        title: trimmedTitle,
        dueDate: dueResolution.dueDate,
        priority,
        folderId: folderId === '' ? null : folderId,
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
      className="fixed inset-0 z-[60] bg-slate-900/35 p-3 sm:p-4 flex items-start sm:items-center justify-center overflow-y-auto"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmittingRef.current) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-task-modal-title"
        className="w-full max-w-[520px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] bg-white rounded-2xl border border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden my-auto"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2
              id="quick-task-modal-title"
              className="text-[16px] font-semibold text-slate-900 tracking-tight"
            >
              Tạo công việc mới
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Chỉ cần nhập tên công việc để tạo nhanh.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Đóng biểu mẫu tạo công việc"
            className="w-11 h-11 -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 active:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={handleFormSubmit}
          noValidate
          className="flex flex-col flex-1 min-h-0"
        >
          <div className="px-4 sm:px-5 py-4 space-y-4 overflow-y-auto flex-1">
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
                htmlFor="quick-task-title"
                className="block text-[13px] font-semibold text-slate-800"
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
                className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[14.5px] text-slate-900 placeholder:text-slate-400 bg-white transition-colors focus:outline-none focus:ring-2 ${
                  titleError !== null
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                }`}
              />
              {titleError !== null && (
                <p
                  id="quick-task-title-error"
                  role="alert"
                  className="mt-1.5 text-[12px] font-medium text-red-600"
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
              onChangePriority={setPriority}
            />

            <TaskFolderField
              id="quick-task-folder"
              folderId={folderId}
              folderOptions={folderOptions}
              onChangeFolderId={setFolderId}
            />

            <div>
              <label
                htmlFor="quick-task-notes"
                className="block text-[13px] font-semibold text-slate-800"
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
                className="mt-1.5 w-full min-h-[68px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-900 placeholder:text-slate-400 resize-y focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/60 flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[44px] min-w-[84px] px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] min-w-[132px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:opacity-60 disabled:cursor-not-allowed text-[13.5px] font-semibold text-white whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              {isSubmitting ? 'Đang lưu...' : 'Tạo công việc'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
