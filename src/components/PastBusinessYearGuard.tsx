import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { businessYearOf, isPastBusinessYear } from '../utils/businessCalendar';
import { useAnimatedPresence } from '../utils/useAnimatedPresence';

interface PastYearPrompt {
  year: number;
  proceed: () => void;
  useCurrent: () => void;
}

export interface PastYearGuard {
  /**
   * Returns true when the save must wait for the Owner's confirmation (a dialog
   * is shown). `resubmit` re-runs the same submit after "continue"; `applyCurrent`
   * switches the form to the current business year.
   */
  check: (
    year: number | null,
    resubmit: () => void,
    applyCurrent: () => void,
  ) => boolean;
  dialog: ReactNode;
}

/** UAT-03 / Addendum v1.2-A §6: confirm creating or saving into a past business year. */
export function usePastBusinessYearGuard(
  today: string,
  verb: 'tạo' | 'lưu',
): PastYearGuard {
  const currentYear = businessYearOf(today);
  const [prompt, setPrompt] = useState<PastYearPrompt | null>(null);
  const lastPromptRef = useRef<PastYearPrompt | null>(null);
  if (prompt !== null) {
    lastPromptRef.current = prompt;
  }
  const bypassRef = useRef(false);
  const backButtonRef = useRef<HTMLButtonElement | null>(null);

  const presence = useAnimatedPresence({
    isOpen: prompt !== null,
    enterDurationMs: 180,
    exitDurationMs: 150,
    enterAnimationName: 'pcc-dialog-enter',
    exitAnimationName: 'pcc-dialog-exit',
  });

  // The dialog mounts after `prompt` is set, so focus once it is in the DOM.
  useEffect(() => {
    if (prompt !== null && presence.isMounted) {
      backButtonRef.current?.focus();
    }
  }, [prompt, presence.isMounted]);

  const check = useCallback(
    (year: number | null, resubmit: () => void, applyCurrent: () => void): boolean => {
      if (bypassRef.current) {
        bypassRef.current = false;
        return false;
      }
      if (!isPastBusinessYear(year, today) || year === null) {
        return false;
      }
      setPrompt({
        year,
        proceed: () => {
          bypassRef.current = true;
          setPrompt(null);
          resubmit();
          bypassRef.current = false;
        },
        useCurrent: () => {
          setPrompt(null);
          applyCurrent();
        },
      });
      return true;
    },
    [today],
  );

  const shown = prompt ?? lastPromptRef.current;
  const exiting = presence.state === 'EXITING';

  const dialog: ReactNode =
    presence.isMounted && shown !== null ? (
      <div
        className={`absolute inset-0 z-20 bg-slate-900/35 flex items-center justify-center p-4 ${
          presence.state === 'ENTERING'
            ? 'pcc-backdrop-enter'
            : exiting
              ? 'pcc-backdrop-exit pointer-events-none'
              : ''
        }`}
      >
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="past-year-title"
          aria-describedby="past-year-desc"
          data-testid="past-year-confirm"
          onAnimationEnd={presence.handleAnimationEnd}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              event.nativeEvent.stopImmediatePropagation();
              setPrompt(null);
              return;
            }
            if (event.key === 'Tab') {
              // Keep focus inside the dialog (background form stays inert).
              const buttons = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
              );
              if (buttons.length === 0) {
                return;
              }
              const first = buttons[0];
              const last = buttons[buttons.length - 1];
              const active = document.activeElement;
              if (event.shiftKey && active === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && active === last) {
                event.preventDefault();
                first.focus();
              }
              event.stopPropagation();
              event.nativeEvent.stopImmediatePropagation();
            }
          }}
          className={`w-full max-w-[340px] rounded-2xl bg-white border border-slate-200 shadow-lg p-5 ${
            presence.state === 'ENTERING'
              ? 'pcc-dialog-enter'
              : exiting
                ? 'pcc-dialog-exit'
                : ''
          }`}
        >
          <h3 id="past-year-title" className="text-[15px] font-semibold text-slate-900">
            Năm nghiệp vụ {shown.year} đã qua
          </h3>
          <p id="past-year-desc" className="mt-1.5 text-[13px] text-slate-600 leading-relaxed">
            Năm nghiệp vụ hiện hành là {currentYear}. Bạn có chắc muốn {verb} mục này vào năm {shown.year}?
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button
              ref={backButtonRef}
              type="button"
              disabled={exiting}
              onClick={() => setPrompt(null)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              Quay lại chỉnh sửa
            </button>
            <button
              type="button"
              disabled={exiting}
              onClick={shown.useCurrent}
              className="min-h-[44px] px-4 rounded-xl border border-[#2563EB] bg-white text-[13px] font-semibold text-[#2563EB] hover:bg-blue-50 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              Đổi sang năm {currentYear}
            </button>
            <button
              type="button"
              disabled={exiting}
              onClick={shown.proceed}
              className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-[13px] font-semibold text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              Tiếp tục {verb} vào năm {shown.year}
            </button>
          </div>
        </div>
      </div>
    ) : null;

  return { check, dialog };
}
