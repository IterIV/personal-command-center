import { useEffect, useRef } from 'react';
import { useAnimatedPresence } from '../utils/useAnimatedPresence';

interface CancelConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  keepLabel?: string;
  busy?: boolean;
  onKeep: () => void;
  onConfirm: () => void;
}

/**
 * UAT-06 / A1-01: inline confirmation for destructive "cancel" actions.
 * Default focus is on the safe choice; Escape and Tab stay inside the dialog.
 */
export function CancelConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  keepLabel = 'Giữ lại',
  busy = false,
  onKeep,
  onConfirm,
}: CancelConfirmDialogProps) {
  const keepRef = useRef<HTMLButtonElement | null>(null);
  const presence = useAnimatedPresence({
    isOpen: open,
    enterDurationMs: 180,
    exitDurationMs: 150,
    enterAnimationName: 'pcc-dialog-enter',
    exitAnimationName: 'pcc-dialog-exit',
  });

  // The dialog mounts after `open` flips, so focus once it is actually in the DOM.
  useEffect(() => {
    if (open && presence.isMounted) {
      keepRef.current?.focus();
    }
  }, [open, presence.isMounted]);

  if (!presence.isMounted) {
    return null;
  }
  const exiting = presence.state === 'EXITING';

  return (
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
        aria-labelledby="cancel-confirm-title"
        aria-describedby="cancel-confirm-desc"
        data-testid="cancel-confirm-dialog"
        onAnimationEnd={presence.handleAnimationEnd}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            event.nativeEvent.stopImmediatePropagation();
            if (!busy) {
              onKeep();
            }
            return;
          }
          if (event.key === 'Tab') {
            const buttons = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
            );
            if (buttons.length > 0) {
              const first = buttons[0];
              const last = buttons[buttons.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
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
        <h3 id="cancel-confirm-title" className="text-[15px] font-semibold text-slate-900">
          {title}
        </h3>
        <p id="cancel-confirm-desc" className="mt-1.5 text-[13px] text-slate-600 leading-relaxed">
          {description}
        </p>
        <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
          <button
            ref={keepRef}
            type="button"
            disabled={exiting || busy}
            onClick={onKeep}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            {keepLabel}
          </button>
          <button
            type="button"
            data-testid="cancel-confirm-submit"
            disabled={exiting || busy}
            onClick={onConfirm}
            className="min-h-[44px] px-4 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 disabled:cursor-not-allowed text-[13px] font-semibold text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-700"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
