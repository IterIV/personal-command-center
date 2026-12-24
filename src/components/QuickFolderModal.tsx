import { usePastBusinessYearGuard } from './PastBusinessYearGuard';
import { businessYearOf } from '../utils/businessCalendar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import { generateClientRequestId } from '../services/dashboardApi';
import type {
  CreateFolderInput,
  FolderSelectOption,
  FolderType,
  IsoDateString,
  MutationResult,
} from '../types/dashboard';
import { isValidIsoDateString } from '../utils/dateUtils';
import { useAnimatedPresence } from '../utils/useAnimatedPresence';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import { resolveDueDateFromDraft, TaskDueDateField } from './TaskFormFields';
import type { DueDateMode } from './TaskFormFields';

interface QuickFolderModalProps {
  today: IsoDateString;
  defaultBusinessYear: number;
  availableBusinessYears: number[];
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
  defaultBusinessYear,
  availableBusinessYears,
  rootFolderOptions,
  defaultParentId = null,
  onClose,
  onSubmit,
}: QuickFolderModalProps) {
  useBodyScrollLock(true);

  const validDefaultParentOption =
    defaultParentId !== null
      ? (rootFolderOptions.find(
          (option) => option.id === defaultParentId && !option.isClosedScope,
        ) ?? null)
      : null;
  const validDefaultParent = validDefaultParentOption?.id ?? '';
  const initialFolderType: FolderType =
    validDefaultParentOption?.folderType === 'thematic'
      ? 'thematic'
      : 'recurring';
  const initialYearValue: string =
    initialFolderType === 'thematic'
      ? String(validDefaultParentOption?.businessYear ?? defaultBusinessYear)
      : String(defaultBusinessYear);

  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<string>(validDefaultParent);
  const [folderType, setFolderType] = useState<FolderType>(initialFolderType);
  const [thematicYearMode, setThematicYearMode] = useState<'year' | 'multi_year'>(
    validDefaultParentOption?.folderType === 'thematic' &&
      validDefaultParentOption.businessYear === null
      ? 'multi_year'
      : 'year',
  );
  const [businessYear, setBusinessYear] = useState<number>(
    Number(initialYearValue),
  );
  const [dueMode, setDueMode] = useState<DueDateMode>('none');
  const [customDate, setCustomDate] = useState<string>(today);
  const [notes, setNotes] = useState('');

  const selectedParentOption = useMemo(
    () => rootFolderOptions.find((option) => option.id === parentId) ?? null,
    [rootFolderOptions, parentId],
  );
  const isParentThematic = selectedParentOption?.folderType === 'thematic';
  const effectiveFolderType: FolderType = isParentThematic
    ? 'thematic'
    : folderType;
  const yearOptions = useMemo(
    () =>
      availableBusinessYears.includes(businessYear)
        ? availableBusinessYears
        : [businessYear, ...availableBusinessYears].sort((a, b) => b - a),
    [availableBusinessYears, businessYear],
  );

  const [nameError, setNameError] = useState<string | null>(null);
  const [parentError, setParentError] = useState<string | null>(null);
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
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const continueEditButtonRef = useRef<HTMLButtonElement | null>(null);

  const handleConfirmDialogExited = useCallback(() => {
    if (confirmExitReasonRef.current === 'continue') {
      window.requestAnimationFrame(() => {
        nameInputRef.current?.focus();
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
    if (name.trim().length > 0) {
      return true;
    }
    if (parentId !== validDefaultParent) {
      return true;
    }
    if (effectiveFolderType !== initialFolderType) {
      return true;
    }
    if (dueMode !== 'none') {
      return true;
    }
    if (notes.trim().length > 0) {
      return true;
    }
    return false;
  }, [name, parentId, validDefaultParent, effectiveFolderType, initialFolderType, dueMode, notes]);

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
      nameInputRef.current?.focus();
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

    const resolvedBusinessYear =
      effectiveFolderType === 'recurring'
        ? null
        : thematicYearMode === 'multi_year'
          ? null
          : businessYear;

    if (
      pastYear.check(
        resolvedBusinessYear,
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
        name: trimmedName,
        parentId: resolvedParentId,
        folderType: effectiveFolderType,
        businessYear: resolvedBusinessYear,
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
        aria-labelledby="quick-folder-modal-title"
        className="relative w-full max-w-[520px] max-h-[calc(var(--pcc-vvh,100dvh)-1.5rem)] sm:max-h-[calc(var(--pcc-vvh,100dvh)-2rem)] bg-white rounded-2xl border border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden my-auto pcc-panel-lock-x"
      >
        <div className="min-h-[76px] px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-[11px] font-semibold leading-[1.4] uppercase tracking-wider text-slate-500">
              HỒ SƠ
            </p>
            <h2
              id="quick-folder-modal-title"
              className="text-[20px] font-semibold leading-[1.4] text-slate-900 tracking-tight truncate"
            >
              {validDefaultParent !== '' ? 'Tạo hồ sơ con' : 'Tạo hồ sơ'}
            </h2>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Đóng biểu mẫu tạo hồ sơ"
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
                htmlFor="quick-folder-name"
                className="block text-[14px] font-medium leading-[1.4] text-slate-800"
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
                className={`mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[16px] leading-[1.5] text-slate-900 placeholder:text-slate-500 bg-white disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 ${
                  nameError !== null
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                }`}
              />
              {nameError !== null && (
                <p
                  id="quick-folder-name-error"
                  role="alert"
                  className="mt-1.5 text-[13px] font-medium text-red-600"
                >
                  {nameError}
                </p>
              )}
            </div>

            <div className="min-w-0">
              <label
                htmlFor="quick-folder-parent"
                className="block text-[14px] font-medium leading-[1.4] text-slate-800"
              >
                Hồ sơ cấp trên
              </label>
              <select
                id="quick-folder-parent"
                name="parentId"
                value={parentId}
                onChange={(event) => {
                  const nextParentId = event.target.value;
                  setParentId(nextParentId);
                  setParentError(null);
                  const nextParent =
                    rootFolderOptions.find((o) => o.id === nextParentId) ?? null;
                  if (nextParent?.folderType === 'thematic') {
                    setFolderType('thematic');
                    if (nextParent.businessYear !== null) {
                      setThematicYearMode('year');
                      setBusinessYear(nextParent.businessYear);
                    } else {
                      setThematicYearMode('multi_year');
                    }
                  }
                }}
                aria-invalid={parentError !== null}
                aria-describedby={
                  parentError !== null ? 'quick-folder-parent-error' : undefined
                }
                className={`mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border bg-white text-[16px] leading-[1.5] text-slate-900 disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
                  parentError !== null
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                }`}
              >
                <option value="">Không có — Hồ sơ lớn</option>
                {rootFolderOptions.map((option) => (
                  <option
                    key={option.id}
                    value={option.id}
                    disabled={option.isClosedScope}
                  >
                    {option.label}
                  </option>
                ))}
              </select>
              {parentError !== null && (
                <p
                  id="quick-folder-parent-error"
                  role="alert"
                  className="mt-1 text-[13px] font-medium text-red-600"
                >
                  {parentError}
                </p>
              )}
            </div>

            <div className="min-w-0">
              <span className="block text-[14px] font-medium leading-[1.4] text-slate-800">
                Loại hồ sơ <span className="text-red-600">*</span>
              </span>
              <div
                role="radiogroup"
                aria-label="Loại hồ sơ"
                className="mt-1.5 grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveFolderType === 'recurring'}
                  disabled={isSubmitting || isParentThematic}
                  onClick={() => setFolderType('recurring')}
                  className={`min-h-[44px] px-3 rounded-xl border text-[13.5px] whitespace-nowrap pcc-status-btn disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                    effectiveFolderType === 'recurring'
                      ? 'border-[#2563EB] bg-blue-50/80 text-[#2563EB] font-semibold'
                      : 'border-slate-200 bg-white text-slate-700 font-medium hover:border-slate-300'
                  }`}
                >
                  Thường xuyên
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveFolderType === 'thematic'}
                  disabled={isSubmitting}
                  onClick={() => setFolderType('thematic')}
                  className={`min-h-[44px] px-3 rounded-xl border text-[13.5px] whitespace-nowrap pcc-status-btn disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                    effectiveFolderType === 'thematic'
                      ? 'border-[#2563EB] bg-blue-50/80 text-[#2563EB] font-semibold'
                      : 'border-slate-200 bg-white text-slate-700 font-medium hover:border-slate-300'
                  }`}
                >
                  Chuyên đề
                </button>
              </div>
              {isParentThematic ? (
                <p className="mt-1.5 text-[12.5px] text-slate-500">
                  Hồ sơ con thuộc hồ sơ chuyên đề mặc định là hồ sơ chuyên đề.
                </p>
              ) : effectiveFolderType === 'recurring' ? (
                <p className="mt-1.5 text-[12.5px] text-slate-500">
                  Hồ sơ thường xuyên tồn tại xuyên suốt nhiều năm nghiệp vụ.
                </p>
              ) : null}
            </div>

            {effectiveFolderType === 'thematic' && (
              <div className="min-w-0 space-y-2">
                <span className="block text-[14px] font-medium leading-[1.4] text-slate-800">
                  Phạm vi năm nghiệp vụ
                </span>
                <div
                  role="radiogroup"
                  aria-label="Phạm vi năm nghiệp vụ của hồ sơ chuyên đề"
                  className="grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={thematicYearMode === 'year'}
                    disabled={isSubmitting}
                    onClick={() => setThematicYearMode('year')}
                    className={`min-h-[44px] px-3 rounded-xl border text-[13.5px] whitespace-nowrap pcc-status-btn disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                      thematicYearMode === 'year'
                        ? 'border-[#2563EB] bg-blue-50/80 text-[#2563EB] font-semibold'
                        : 'border-slate-200 bg-white text-slate-700 font-medium hover:border-slate-300'
                    }`}
                  >
                    Theo năm cụ thể
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={thematicYearMode === 'multi_year'}
                    disabled={isSubmitting}
                    onClick={() => setThematicYearMode('multi_year')}
                    className={`min-h-[44px] px-3 rounded-xl border text-[13.5px] whitespace-nowrap pcc-status-btn disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                      thematicYearMode === 'multi_year'
                        ? 'border-[#2563EB] bg-blue-50/80 text-[#2563EB] font-semibold'
                        : 'border-slate-200 bg-white text-slate-700 font-medium hover:border-slate-300'
                    }`}
                  >
                    Liên năm
                  </button>
                </div>

                {thematicYearMode === 'year' && (
                  <select
                    id="quick-folder-business-year"
                    aria-label="Chọn năm nghiệp vụ cho hồ sơ chuyên đề"
                    value={String(businessYear)}
                    disabled={isSubmitting}
                    onChange={(event) => setBusinessYear(Number(event.target.value))}
                    className="w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[16px] leading-[1.5] tabular-nums text-slate-900 disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={String(y)}>
                        Năm {y}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <TaskDueDateField
              idPrefix="quick-folder"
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

            <div className="min-w-0">
              <label
                htmlFor="quick-folder-notes"
                className="block text-[14px] font-medium leading-[1.4] text-slate-800"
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
              aria-labelledby="quick-folder-unsaved-title"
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
                id="quick-folder-unsaved-title"
                className="text-[15px] font-semibold text-slate-900"
              >
                Bạn có dữ liệu chưa được lưu.
              </h3>
              <p className="mt-1.5 text-[13px] text-slate-500 leading-relaxed">
                Nếu đóng biểu mẫu lúc này, thông tin hồ sơ bạn đang nhập sẽ bị hủy bỏ.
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
