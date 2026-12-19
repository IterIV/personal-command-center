import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Delete,
  Lock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { LoginResult } from '../services/authApi';

export type PinGateMode =
  | 'login'
  | 'unconfigured'
  | 'unavailable'
  | 'logout_unconfirmed';

export interface PinGateNotice {
  tone: 'info' | 'warning';
  message: string;
}

interface PinGateScreenProps {
  mode: PinGateMode;
  statusMessage?: string | null;
  notice?: PinGateNotice | null;
  isRetryingStatus?: boolean;
  isRetryingLogout?: boolean;
  onSubmitPin: (pin: string) => Promise<LoginResult>;
  onRetryStatus: () => void;
  onRetryLogout?: () => void;
}

const PIN_LENGTH = 6;
const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

function formatCountdown(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  if (hours > 0) {
    return `${hours} giờ ${minutes} phút ${seconds} giây`;
  }
  if (minutes > 0) {
    return `${minutes} phút ${seconds} giây`;
  }
  return `${seconds} giây`;
}

export function PinGateScreen({
  mode,
  statusMessage,
  notice,
  isRetryingStatus = false,
  isRetryingLogout = false,
  onSubmitPin,
  onRetryStatus,
  onRetryLogout,
}: PinGateScreenProps) {
  const [pin, setPin] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lockRemainingSeconds, setLockRemainingSeconds] = useState(0);

  const submittingRef = useRef(false);

  useEffect(() => {
    if (lockRemainingSeconds <= 0) {
      return;
    }

    const timerId = window.setInterval(() => {
      setLockRemainingSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);

    return () => {
      window.clearInterval(timerId);
    };
  }, [lockRemainingSeconds]);

  const submitPinValue = useCallback(
    async (candidatePin: string) => {
      if (
        mode !== 'login' ||
        submittingRef.current ||
        lockRemainingSeconds > 0
      ) {
        return;
      }

      if (candidatePin.length !== PIN_LENGTH) {
        return;
      }

      submittingRef.current = true;
      setIsSubmitting(true);
      setErrorMessage(null);

      try {
        const result = await onSubmitPin(candidatePin);
        // Always clear PIN immediately after handling submission per F06.2-A REV01 §4
        setPin('');

        if (result.kind === 'authenticated') {
          return;
        }

        if (result.kind === 'rate_limited') {
          setLockRemainingSeconds(result.retryAfterSeconds);
          setErrorMessage(result.message);
          return;
        }

        setErrorMessage(result.message);
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [mode, lockRemainingSeconds, onSubmitPin],
  );

  const handleDigitPress = useCallback(
    (digit: string) => {
      if (
        mode !== 'login' ||
        submittingRef.current ||
        isSubmitting ||
        lockRemainingSeconds > 0
      ) {
        return;
      }

      if (!/^[0-9]$/.test(digit)) {
        return;
      }

      if (errorMessage !== null) {
        setErrorMessage(null);
      }

      setPin((prev) => {
        if (prev.length >= PIN_LENGTH) {
          return prev;
        }
        const next = `${prev}${digit}`;
        if (next.length === PIN_LENGTH) {
          void submitPinValue(next);
        }
        return next;
      });
    },
    [mode, isSubmitting, lockRemainingSeconds, errorMessage, submitPinValue],
  );

  const handleBackspace = useCallback(() => {
    if (
      mode !== 'login' ||
      submittingRef.current ||
      isSubmitting ||
      lockRemainingSeconds > 0
    ) {
      return;
    }
    setPin((prev) => prev.slice(0, -1));
  }, [mode, isSubmitting, lockRemainingSeconds]);

  const handleClearAll = useCallback(() => {
    if (
      mode !== 'login' ||
      submittingRef.current ||
      isSubmitting ||
      lockRemainingSeconds > 0
    ) {
      return;
    }
    setPin('');
    setErrorMessage(null);
  }, [mode, isSubmitting, lockRemainingSeconds]);

  // Support external hardware keyboard (iPad Smart Keyboard / Magic Keyboard) and paste
  useEffect(() => {
    if (mode !== 'login') {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      if (event.key >= '0' && event.key <= '9') {
        event.preventDefault();
        handleDigitPress(event.key);
        return;
      }

      if (event.key === 'Backspace') {
        event.preventDefault();
        handleBackspace();
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        handleClearAll();
      }
    };

    const handlePaste = (event: ClipboardEvent) => {
      if (submittingRef.current || lockRemainingSeconds > 0) {
        return;
      }
      const raw = event.clipboardData?.getData('text') ?? '';
      const digits = raw.replace(/[^0-9]/g, '').slice(0, PIN_LENGTH);
      if (digits.length === 0) {
        return;
      }
      event.preventDefault();
      setErrorMessage(null);
      setPin(digits);
      if (digits.length === PIN_LENGTH) {
        void submitPinValue(digits);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('paste', handlePaste);
    };
  }, [
    mode,
    lockRemainingSeconds,
    handleDigitPress,
    handleBackspace,
    handleClearAll,
    submitPinValue,
  ]);

  const isLockedOut = lockRemainingSeconds > 0;
  const isKeypadDisabled = isSubmitting || isLockedOut;

  if (mode !== 'login') {
    return (
      <div className="min-h-screen w-full bg-[#F4F6FA] text-slate-900 safe-area-shell flex items-center justify-center">
        <main
          aria-label="Trạng thái xác thực"
          className="w-full max-w-[408px] rounded-2xl bg-white border border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-6 sm:p-7"
        >
          <div className="flex items-start gap-3.5">
            <div
              className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200/80 text-slate-800 inline-flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              {mode === 'unconfigured' ? (
                <ShieldAlert className="w-5 h-5 text-slate-700" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              )}
            </div>

            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase leading-none">
                PERSONAL COMMAND CENTER
              </p>
              <h1 className="mt-1.5 text-[20px] font-bold tracking-tight text-slate-900 leading-snug">
                {mode === 'unconfigured'
                  ? 'Dịch vụ xác thực chưa sẵn sàng'
                  : mode === 'unavailable'
                    ? 'Không thể xác minh phiên'
                    : 'Chưa xác nhận thu hồi phiên'}
              </h1>
              <p className="mt-1 text-[13px] text-slate-500 leading-relaxed">
                {mode === 'unconfigured'
                  ? 'Máy chủ chưa hoàn tất cấu hình mã PIN bảo mật.'
                  : mode === 'unavailable'
                    ? 'Hệ thống tạm thời chưa thể kiểm tra phiên đăng nhập.'
                    : 'Giao diện dữ liệu đã được ẩn để đảm bảo an toàn.'}
              </p>
            </div>
          </div>

          {mode === 'unconfigured' && (
            <div className="mt-5 space-y-4">
              <div
                role="alert"
                className="rounded-xl px-3.5 py-3 bg-slate-50 border border-slate-200 text-[13px] text-slate-700 leading-relaxed"
              >
                Ứng dụng đang ở chế độ bảo vệ đóng mặc định vì biến môi trường bảo
                mật chưa hợp lệ. Chủ sở hữu cần hoàn tất cấu hình trên máy chủ trước
                khi đăng nhập.
              </div>
              <button
                type="button"
                onClick={onRetryStatus}
                disabled={isRetryingStatus}
                className="w-full min-h-[46px] px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 text-slate-800 text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRetryingStatus ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {isRetryingStatus ? 'Đang kiểm tra...' : 'Kiểm tra lại trạng thái'}
                </span>
              </button>
            </div>
          )}

          {mode === 'unavailable' && (
            <div className="mt-5 space-y-4">
              <div
                role="alert"
                className="rounded-xl px-3.5 py-3 bg-amber-50 border border-amber-200 text-[13px] text-amber-900 leading-relaxed"
              >
                {statusMessage ??
                  'Không thể kết nối dịch vụ xác thực. Vui lòng thử lại sau ít phút.'}
              </div>
              <button
                type="button"
                onClick={onRetryStatus}
                disabled={isRetryingStatus}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:bg-slate-300 text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRetryingStatus ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {isRetryingStatus ? 'Đang kiểm tra...' : 'Thử lại'}
                </span>
              </button>
            </div>
          )}

          {mode === 'logout_unconfirmed' && (
            <div className="mt-5 space-y-3">
              <div
                role="alert"
                className="rounded-xl px-3.5 py-3 bg-red-50 border border-red-200 text-[13px] text-red-900 leading-relaxed"
              >
                {statusMessage ??
                  'Máy chủ chưa xác nhận việc thu hồi phiên đăng nhập. Vui lòng thử thu hồi lại để hoàn tất đăng xuất.'}
              </div>

              {onRetryLogout && (
                <button
                  type="button"
                  onClick={onRetryLogout}
                  disabled={isRetryingLogout}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] active:bg-[#991B1B] disabled:bg-slate-300 text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${isRetryingLogout ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isRetryingLogout
                      ? 'Đang thử thu hồi lại...'
                      : 'Thử thu hồi lại'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onRetryStatus}
                disabled={isRetryingStatus || isRetryingLogout}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 text-slate-700 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                Kiểm tra trạng thái phiên
              </button>
            </div>
          )}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#F4F6FA] text-slate-900 safe-area-shell flex items-center justify-center">
      <main
        aria-label="Xác thực mã PIN"
        className="w-full max-w-[392px] rounded-3xl bg-white border border-slate-200/90 shadow-[0_4px_24px_rgba(15,23,42,0.05)] px-6 py-6 sm:px-8 sm:py-7 flex flex-col items-center"
      >
        {/* Top brand identity */}
        <div className="flex flex-col items-center text-center">
          <div className="inline-flex items-center gap-2 text-[#2563EB]">
            <span
              className="w-7 h-7 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] inline-flex items-center justify-center"
              aria-hidden="true"
            >
              <Lock className="w-3.5 h-3.5 stroke-[2.25]" />
            </span>
            <span className="text-[13px] font-bold tracking-[0.04em] uppercase">
              Personal Command Center
            </span>
          </div>

          <h1 className="mt-3 text-[19px] font-bold tracking-tight text-slate-900 leading-snug">
            Nhập mã PIN
          </h1>
          <p className="mt-0.5 text-[13px] text-slate-500">
            Nhập 6 chữ số để mở khóa không gian làm việc
          </p>
        </div>

        {/* 6-digit PIN dots */}
        <div
          id="pcc-pin-dots"
          role="group"
          aria-label={`Đã nhập ${pin.length} trên ${PIN_LENGTH} chữ số mã PIN`}
          data-pin-length={pin.length}
          className="mt-5 flex items-center justify-center gap-3.5"
        >
          {Array.from({ length: PIN_LENGTH }, (_, index) => {
            const isFilled = index < pin.length;
            return (
              <span
                key={index}
                aria-hidden="true"
                className={`h-3 w-3 rounded-full transition-all duration-150 ${
                  isSubmitting
                    ? 'bg-[#2563EB]/60 scale-95 animate-pulse'
                    : isFilled
                      ? 'bg-[#2563EB] scale-110'
                      : errorMessage !== null && !isLockedOut
                        ? 'bg-red-200'
                        : 'bg-slate-200'
                }`}
              />
            );
          })}
        </div>

        {/* Fixed-height status / feedback slot so keypad never shifts */}
        <div className="mt-3.5 w-full min-h-[40px] flex items-center justify-center">
          {isSubmitting ? (
            <p
              role="status"
              aria-live="polite"
              className="text-[13px] font-medium text-[#2563EB]"
            >
              Đang xác thực mã PIN...
            </p>
          ) : isLockedOut ? (
            <div
              role="alert"
              aria-live="assertive"
              className="w-full rounded-xl px-3 py-2 bg-amber-50 border border-amber-200 text-amber-900 text-[12.5px] text-center leading-snug tabular-nums"
            >
              Nhập sai quá nhiều lần. Thử lại sau{' '}
              <span className="font-semibold">
                {formatCountdown(lockRemainingSeconds)}
              </span>
              .
            </div>
          ) : errorMessage !== null ? (
            <div
              role="alert"
              aria-live="assertive"
              className="w-full rounded-xl px-3 py-2 bg-red-50 border border-red-200 text-red-800 text-[12.5px] text-center leading-snug"
            >
              {errorMessage}
            </div>
          ) : notice !== null && notice !== undefined ? (
            <div
              role="status"
              aria-live="polite"
              className={`w-full rounded-xl px-3 py-2 border text-[12.5px] leading-snug flex items-center justify-center gap-2 text-center ${
                notice.tone === 'warning'
                  ? 'bg-amber-50/80 border-amber-200/90 text-amber-900'
                  : 'bg-slate-50 border-slate-200/90 text-slate-700'
              }`}
            >
              {notice.tone === 'warning' ? (
                <AlertTriangle
                  className="w-3.5 h-3.5 text-amber-600 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                  aria-hidden="true"
                />
              )}
              <span>{notice.message}</span>
            </div>
          ) : null}
        </div>

        {/* Circular iPad numeric keypad */}
        <div
          role="group"
          aria-label="Bàn phím số nhập mã PIN"
          className="mt-3 grid grid-cols-3 gap-x-5 gap-y-3.5 place-items-center"
        >
          {KEYPAD_ROWS.flat().map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={isKeypadDisabled}
              onClick={() => handleDigitPress(digit)}
              aria-label={`Số ${digit}`}
              className="w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full bg-[#F1F6FE] hover:bg-[#E4EEFD] active:bg-[#D1E3FC] active:scale-[0.96] disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100 text-[#2563EB] text-[24px] font-medium tabular-nums inline-flex items-center justify-center touch-manipulation select-none transition-all duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
            >
              {digit}
            </button>
          ))}

          {/* Bottom-left: Clear all */}
          <button
            type="button"
            disabled={isKeypadDisabled || pin.length === 0}
            onClick={handleClearAll}
            aria-label="Xóa toàn bộ mã PIN"
            className="w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full text-slate-500 hover:bg-slate-100 active:bg-slate-200/80 disabled:text-slate-300 disabled:hover:bg-transparent disabled:cursor-not-allowed text-[13px] font-semibold inline-flex items-center justify-center touch-manipulation select-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            Xóa hết
          </button>

          {/* Bottom-center: Digit 0 (preserves leading zeros) */}
          <button
            type="button"
            disabled={isKeypadDisabled}
            onClick={() => handleDigitPress('0')}
            aria-label="Số 0"
            className="w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full bg-[#F1F6FE] hover:bg-[#E4EEFD] active:bg-[#D1E3FC] active:scale-[0.96] disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100 text-[#2563EB] text-[24px] font-medium tabular-nums inline-flex items-center justify-center touch-manipulation select-none transition-all duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            0
          </button>

          {/* Bottom-right: Backspace */}
          <button
            type="button"
            disabled={isKeypadDisabled || pin.length === 0}
            onClick={handleBackspace}
            aria-label="Xóa một chữ số"
            className="w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full text-slate-600 hover:bg-slate-100 active:bg-slate-200/80 disabled:text-slate-300 disabled:hover:bg-transparent disabled:cursor-not-allowed inline-flex items-center justify-center touch-manipulation select-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            <Delete className="w-6 h-6 stroke-[1.8]" aria-hidden="true" />
          </button>
        </div>
      </main>
    </div>
  );
}
