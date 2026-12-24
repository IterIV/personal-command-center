import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { IsoDateString } from '../types/dashboard';
import { describeCompletionTiming, validateCompletionDate } from '../utils/completionTiming';
import { formatShortDayMonth, isValidIsoDateString } from '../utils/dateUtils';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

/**
 * F08 R17.2 — result of the confirmation. `completedOn === undefined` means "today":
 * the server then uses its own Asia/Ho_Chi_Minh date (the client clock is never trusted).
 */
export interface CompletionChoice {
  completedOn?: IsoDateString;
}

export interface CompletionTarget {
  /** Item label shown in the dialog. */
  title: string;
  /** Deadline of the item (null = no deadline) — used for the early/on-time/late preview. */
  dueDate: IsoDateString | null;
  today: IsoDateString;
}

interface CompletionDateDialogProps {
  target: CompletionTarget;
  onCancel: () => void;
  onConfirm: (choice: CompletionChoice) => void;
}

type Mode = 'today' | 'custom';

function CompletionDateDialog({
  target,
  onCancel,
  onConfirm,
}: CompletionDateDialogProps) {
  useBodyScrollLock(true);
  const [mode, setMode] = useState<Mode>('today');
  const [customDate, setCustomDate] = useState<string>(target.today);
  const [touched, setTouched] = useState(false);
  const todayRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    todayRef.current?.focus();
  }, []);

  const error =
    mode === 'custom' ? validateCompletionDate(customDate, target.today) : null;
  const effectiveDate = mode === 'today' ? target.today : customDate;
  const preview =
    error === null && isValidIsoDateString(effectiveDate)
      ? describeCompletionTiming(target.dueDate, effectiveDate)
      : null;

  const submit = () => {
    if (mode === 'custom') {
      setTouched(true);
      if (error !== null) {
        return;
      }
      onConfirm({ completedOn: customDate });
      return;
    }
    onConfirm({});
  };

  const optionClass = (selected: boolean) =>
    `w-full min-h-[44px] px-3.5 py-2 rounded-xl border text-left text-[14px] font-medium pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
      selected
        ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
    }`;

  return (
    <div
      data-testid="completion-date-backdrop"
      className="pcc-vv-backdrop z-[80] bg-slate-900/35 flex items-center justify-center p-4 overflow-y-auto overscroll-none touch-pan-y"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="completion-date-title"
        data-testid="completion-date-dialog"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            event.nativeEvent.stopImmediatePropagation();
            onCancel();
            return;
          }
          if (event.key === 'Tab') {
            const focusable = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                'button:not([disabled]), input:not([disabled])',
              ),
            );
            if (focusable.length > 0) {
              const first = focusable[0];
              const last = focusable[focusable.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
            }
            event.stopPropagation();
          }
        }}
        className="w-full max-w-[380px] max-h-full overflow-y-auto pcc-scroll-y rounded-2xl bg-white border border-slate-200 shadow-lg p-5 my-auto"
      >
        <h3
          id="completion-date-title"
          className="text-[15px] font-semibold text-slate-900"
        >
          Xác nhận hoàn thành
        </h3>
        <p className="mt-1 text-[13px] text-slate-600 leading-relaxed break-words">
          {target.title}
        </p>

        <div className="mt-3 space-y-2" role="radiogroup" aria-label="Ngày hoàn thành thực tế">
          <button
            ref={todayRef}
            type="button"
            role="radio"
            aria-checked={mode === 'today'}
            onClick={() => setMode('today')}
            className={optionClass(mode === 'today')}
          >
            Hôm nay ({formatShortDayMonth(target.today)})
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'custom'}
            onClick={() => setMode('custom')}
            className={optionClass(mode === 'custom')}
          >
            Chọn ngày thực tế
          </button>
          {mode === 'custom' && (
            <div>
              <input
                type="date"
                aria-label="Ngày hoàn thành thực tế"
                value={customDate}
                max={target.today}
                onChange={(event) => setCustomDate(event.target.value)}
                onBlur={() => setTouched(true)}
                aria-invalid={touched && error !== null}
                className="pcc-native-dt-input w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-[16px] tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
              />
              {touched && error !== null && (
                <p role="alert" className="mt-1.5 text-[13px] font-medium text-red-600">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>

        {preview !== null && (
          <p
            data-testid="completion-timing-preview"
            className="mt-3 text-[12.5px] text-slate-600"
          >
            So với hạn:{' '}
            <span className="font-semibold text-slate-800">{preview}</span>
          </p>
        )}

        <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            Để sau
          </button>
          <button
            type="button"
            onClick={submit}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-[13px] font-semibold text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            Xác nhận hoàn thành
          </button>
        </div>
      </div>
    </div>
  );
}

interface PendingAsk {
  target: CompletionTarget;
  resolve: (choice: CompletionChoice | null) => void;
}

/**
 * Promise-based host for the dialog: `ask()` resolves with the choice, or `null` when the
 * Owner dismisses it. Render `dialog` once in the host component (portal to <body>, so a
 * transformed drawer ancestor cannot trap the fixed overlay).
 */
export function useCompletionDialog(): {
  ask: (target: CompletionTarget) => Promise<CompletionChoice | null>;
  dialog: ReactNode;
} {
  const [pending, setPending] = useState<PendingAsk | null>(null);
  const pendingRef = useRef<PendingAsk | null>(null);

  const settle = useCallback((choice: CompletionChoice | null) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(choice);
  }, []);

  const ask = useCallback(
    (target: CompletionTarget) =>
      new Promise<CompletionChoice | null>((resolve) => {
        // A second ask while one is open dismisses the first (never leaves a dangling promise).
        pendingRef.current?.resolve(null);
        const next: PendingAsk = { target, resolve };
        pendingRef.current = next;
        setPending(next);
      }),
    [],
  );

  useEffect(
    () => () => {
      pendingRef.current?.resolve(null);
      pendingRef.current = null;
    },
    [],
  );

  const dialog =
    pending !== null && typeof document !== 'undefined'
      ? createPortal(
          <CompletionDateDialog
            key={pending.target.title}
            target={pending.target}
            onCancel={() => settle(null)}
            onConfirm={(choice) => settle(choice)}
          />,
          document.body,
        )
      : null;

  return { ask, dialog };
}
