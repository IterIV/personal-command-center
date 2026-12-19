import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import { generateClientRequestId } from '../services/dashboardApi';
import type {
  CreateFolderInput,
  FolderSelectOption,
  IsoDateString,
  MutationResult,
} from '../types/dashboard';
import { isValidIsoDateString } from '../utils/dateUtils';
import { resolveDueDateFromDraft, TaskDueDateField } from './TaskFormFields';
import type { DueDateMode } from './TaskFormFields';

interface QuickFolderModalProps {
  today: IsoDateString;
  rootFolderOptions: FolderSelectOption[];
  defaultParentId?: string | null;
  onClose: () => void;
  onSubmit: (
    input: CreateFolderInput,
    clientRequestId: string,
  ) => Promise<MutationResult>;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function QuickFolderModal({
  today,
  rootFolderOptions,
  defaultParentId = null,
  onClose,
  onSubmit,
}: QuickFolderModalProps) {
  const validDefaultParent =
    defaultParentId !== null &&
    rootFolderOptions.some((option) => option.id === defaultParentId)
      ? defaultParentId
      : '';

  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<string>(validDefaultParent);
  const [dueMode, setDueMode] = useState<DueDateMode>('none');
  const [customDate, setCustomDate] = useState<string>(today);
  const [notes, setNotes] = useState('');

  const [nameError, setNameError] = useState<string | null>(null);
  const [parentError, setParentError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const clientRequestIdRef = useRef<string>(generateClientRequestId());
  const modalRef = useRef<HTMLDivElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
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

    const trimmedName = name.trim();
    let hasError = false;

    if (trimmedName.length === 0) {
      setNameError('Vui lòng nhập tên hồ sơ.');
      nameInputRef.current?.focus();
      hasError = true;
    } else {
      setNameError(null);
    }

    const resolvedParentId = parentId === '' ? null : parentId;
    if (
      resolvedParentId !== null &&
      !rootFolderOptions.some((option) => option.id === resolvedParentId)
    ) {
      setParentError('Hồ sơ cấp trên không hợp lệ hoặc không phải hồ sơ lớn.');
      hasError = true;
    } else {
      setParentError(null);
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
        name: trimmedName,
        parentId: resolvedParentId,
        dueDate: dueResolution.dueDate,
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
        aria-labelledby="quick-folder-modal-title"
        className="w-full max-w-[520px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] bg-white rounded-2xl border border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden my-auto"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2
              id="quick-folder-modal-title"
              className="text-[16px] font-semibold text-slate-900 tracking-tight"
            >
              {validDefaultParent !== '' ? 'Tạo hồ sơ con mới' : 'Tạo hồ sơ mới'}
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Chỉ cần nhập tên hồ sơ để tạo nhanh. Hỗ trợ tối đa 2 cấp hồ sơ.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Đóng biểu mẫu tạo hồ sơ"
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
                htmlFor="quick-folder-name"
                className="block text-[13px] font-semibold text-slate-800"
              >
                Tên hồ sơ <span className="text-red-600">*</span>
              </label>
              <input
                ref={nameInputRef}
                id="quick-folder-name"
                name="name"
                type="text"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (nameError !== null && event.target.value.trim().length > 0) {
                    setNameError(null);
                  }
                }}
                placeholder="Ví dụ: Hồ sơ thuế cuối năm"
                autoComplete="off"
                aria-required="true"
                aria-invalid={nameError !== null}
                aria-describedby={
                  nameError !== null ? 'quick-folder-name-error' : undefined
                }
                className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[14.5px] text-slate-900 placeholder:text-slate-400 bg-white transition-colors focus:outline-none focus:ring-2 ${
                  nameError !== null
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                }`}
              />
              {nameError !== null && (
                <p
                  id="quick-folder-name-error"
                  role="alert"
                  className="mt-1.5 text-[12px] font-medium text-red-600"
                >
                  {nameError}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="quick-folder-parent"
                className="block text-[13px] font-semibold text-slate-800"
              >
                Hồ sơ cấp trên
              </label>
              <select
                id="quick-folder-parent"
                name="parentId"
                value={parentId}
                onChange={(event) => {
                  setParentId(event.target.value);
                  setParentError(null);
                }}
                aria-invalid={parentError !== null}
                aria-describedby={
                  parentError !== null ? 'quick-folder-parent-error' : undefined
                }
                className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border bg-white text-[14px] text-slate-900 focus:outline-none focus:ring-2 ${
                  parentError !== null
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                }`}
              >
                <option value="">Không có — Hồ sơ lớn</option>
                {rootFolderOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              {parentError !== null && (
                <p
                  id="quick-folder-parent-error"
                  role="alert"
                  className="mt-1 text-[12px] font-medium text-red-600"
                >
                  {parentError}
                </p>
              )}
            </div>

            <TaskDueDateField
              idPrefix="quick-folder"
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

            <div>
              <label
                htmlFor="quick-folder-notes"
                className="block text-[13px] font-semibold text-slate-800"
              >
                Ghi chú
              </label>
              <textarea
                id="quick-folder-notes"
                name="notes"
                rows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Thêm mô tả hoặc ghi chú ngắn (không bắt buộc)"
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
              className="min-h-[44px] min-w-[120px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:opacity-60 disabled:cursor-not-allowed text-[13.5px] font-semibold text-white whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              {isSubmitting ? 'Đang lưu...' : 'Tạo hồ sơ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
