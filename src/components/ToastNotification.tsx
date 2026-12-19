import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { useAnimatedPresence } from '../utils/useAnimatedPresence';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastDescriptor {
  id: string;
  tone: ToastTone;
  content: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  onDismiss: () => void;
}

interface ToastNotificationProps {
  toast: ToastDescriptor | null;
}

const AUTO_DISMISS_MS: Record<ToastTone, number | null> = {
  success: 3000,
  info: 3000,
  warning: 5000,
  error: null,
};

const TONE_BORDER_STYLE: Record<ToastTone, string> = {
  success: 'border-slate-200',
  info: 'border-blue-200',
  warning: 'border-amber-200',
  error: 'border-red-200',
};

function ToastIcon({ tone }: { tone: ToastTone }) {
  switch (tone) {
    case 'success':
      return (
        <CheckCircle2
          className="w-5 h-5 text-emerald-700 shrink-0"
          aria-hidden="true"
        />
      );
    case 'info':
      return (
        <Info className="w-5 h-5 text-[#2563EB] shrink-0" aria-hidden="true" />
      );
    case 'warning':
      return (
        <AlertTriangle
          className="w-5 h-5 text-amber-700 shrink-0"
          aria-hidden="true"
        />
      );
    case 'error':
      return (
        <AlertCircle
          className="w-5 h-5 text-red-600 shrink-0"
          aria-hidden="true"
        />
      );
  }
}

/**
 * Shared global floating toast layer (NF-01..NF-08).
 * - Fixed top-center (16px + safe-area-inset-top), z-[70] above all overlays.
 * - Renders at most one visible toast without displacing layout or stealing focus.
 * - Auto-dismisses success/info (3s), warning (5s); errors persist until dismissed/resolved.
 */
export function ToastNotification({ toast }: ToastNotificationProps) {
  const lastToastRef = useRef<ToastDescriptor | null>(null);
  if (toast !== null) {
    lastToastRef.current = toast;
  }

  const handleExited = useCallback(() => {
    lastToastRef.current = null;
  }, []);

  const presence = useAnimatedPresence({
    isOpen: toast !== null,
    enterDurationMs: 240,
    exitDurationMs: 180,
    enterAnimationName: 'pcc-toast-enter',
    exitAnimationName: 'pcc-toast-exit',
    onExited: handleExited,
  });

  const activeToast = toast ?? lastToastRef.current;
  const toastId = toast?.id ?? null;
  const toastTone = toast?.tone ?? null;
  const latestToastRef = useRef<{ id: string; onDismiss: () => void } | null>(
    null,
  );

  useLayoutEffect(() => {
    latestToastRef.current =
      toast !== null ? { id: toast.id, onDismiss: toast.onDismiss } : null;
  }, [toast]);

  useEffect(() => {
    if (toastId === null || toastTone === null) {
      return;
    }
    const timeoutMs = AUTO_DISMISS_MS[toastTone];
    if (timeoutMs === null) {
      return;
    }

    const timerId = window.setTimeout(() => {
      const latest = latestToastRef.current;
      if (latest !== null && latest.id === toastId) {
        latest.onDismiss();
      }
    }, timeoutMs);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [toastId, toastTone]);

  if (!presence.isMounted || activeToast === null) {
    return null;
  }

  const motionClass =
    presence.state === 'ENTERING'
      ? 'pcc-toast-enter'
      : presence.state === 'EXITING'
        ? 'pcc-toast-exit pointer-events-none'
        : '';

  const isError = activeToast.tone === 'error';

  return (
    <div
      data-testid="pcc-toast-layer"
      className="fixed top-0 inset-x-0 z-[70] flex justify-center px-4 pointer-events-none"
      style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top))' }}
    >
      <div
        key={activeToast.id}
        data-testid="pcc-toast-card"
        data-tone={activeToast.tone}
        role={isError ? 'alert' : 'status'}
        aria-live={isError ? 'assertive' : 'polite'}
        aria-atomic="true"
        onAnimationEnd={presence.handleAnimationEnd}
        className={`pointer-events-auto w-max max-w-[min(420px,calc(100vw-2rem))] rounded-[14px] bg-white border ${TONE_BORDER_STYLE[activeToast.tone]} shadow-[0_8px_24px_rgba(15,23,42,0.12)] px-4 py-3 flex items-center gap-3 ${motionClass}`}
      >
        <ToastIcon tone={activeToast.tone} />

        <div className="min-w-0 flex-1 text-[14px] leading-[1.45] font-medium text-slate-800 break-words">
          {activeToast.content}
        </div>

        <div className="flex items-center gap-1 shrink-0 -my-1.5 -mr-2">
          {activeToast.actionLabel !== undefined &&
            activeToast.onAction !== undefined && (
              <button
                type="button"
                onClick={activeToast.onAction}
                disabled={activeToast.actionDisabled}
                className={`min-h-[44px] px-2.5 rounded-lg text-[13px] font-semibold whitespace-nowrap pcc-press disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 ${
                  isError
                    ? 'text-red-700 hover:bg-red-50 active:bg-red-100/80 focus-visible:outline-red-600'
                    : 'text-[#2563EB] hover:bg-blue-50 active:bg-blue-100/80 focus-visible:outline-blue-600'
                }`}
              >
                {activeToast.actionLabel}
              </button>
            )}

          <button
            type="button"
            onClick={activeToast.onDismiss}
            aria-label={isError ? 'Đóng thông báo lỗi' : 'Đóng thông báo'}
            className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
