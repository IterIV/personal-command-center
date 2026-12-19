import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import {
  fetchAuthStatus,
  loginWithPin,
  logoutAllSessions,
  logoutCurrentSession,
  type LoginResult,
} from '../services/authApi';
import { PinGateScreen, type PinGateNotice } from './PinGateScreen';

type GateStatus =
  | 'checking'
  | 'unauthenticated'
  | 'unconfigured'
  | 'service_unavailable'
  | 'authenticated'
  | 'logging_out'
  | 'logout_unconfirmed';

type PendingLogoutScope = 'single' | 'all';

export interface AuthGateRenderProps {
  onLogout: () => void;
  onLogoutAll: () => void;
  onSessionExpired: () => void;
}

interface AuthGateProps {
  children: (props: AuthGateRenderProps) => ReactNode;
}

export function AuthGate({ children }: AuthGateProps) {
  const [status, setStatus] = useState<GateStatus>('checking');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<PinGateNotice | null>(null);
  const [isRetryingStatus, setIsRetryingStatus] = useState(false);
  const [isRetryingLogout, setIsRetryingLogout] = useState(false);
  const [failedLogoutScope, setFailedLogoutScope] =
    useState<PendingLogoutScope | null>(null);

  // Monotonic generation invalidates any stale async auth responses
  const generationRef = useRef(0);
  const statusAbortRef = useRef<AbortController | null>(null);
  const foregroundCheckInFlightRef = useRef(false);

  const abortInFlightStatusCheck = useCallback(() => {
    if (statusAbortRef.current !== null) {
      statusAbortRef.current.abort();
      statusAbortRef.current = null;
    }
    foregroundCheckInFlightRef.current = false;
  }, []);

  const verifySessionStatus = useCallback(
    async (options: { isForegroundCheck: boolean; isManualRetry?: boolean }) => {
      if (options.isForegroundCheck && foregroundCheckInFlightRef.current) {
        return;
      }

      if (!options.isForegroundCheck) {
        abortInFlightStatusCheck();
      }

      const currentGeneration = options.isForegroundCheck
        ? generationRef.current
        : ++generationRef.current;

      const controller = new AbortController();
      statusAbortRef.current = controller;

      if (options.isForegroundCheck) {
        foregroundCheckInFlightRef.current = true;
      } else if (options.isManualRetry) {
        setIsRetryingStatus(true);
      }

      try {
        const result = await fetchAuthStatus(controller.signal);

        // Discard stale responses if another authoritative auth transition occurred
        if (generationRef.current !== currentGeneration) {
          return;
        }

        if (result.kind === 'authenticated') {
          setStatusMessage(null);
          setNotice(null);
          setFailedLogoutScope(null);
          setStatus('authenticated');
          return;
        }

        if (result.kind === 'unauthenticated') {
          setStatusMessage(null);
          setFailedLogoutScope(null);
          if (options.isForegroundCheck) {
            setNotice({
              tone: 'warning',
              message:
                'Phiên đăng nhập đã hết hạn hoặc đã được thu hồi. Vui lòng nhập mã PIN để tiếp tục.',
            });
          }
          setStatus('unauthenticated');
          return;
        }

        if (result.kind === 'unconfigured') {
          setStatusMessage(null);
          setFailedLogoutScope(null);
          setNotice(null);
          setStatus('unconfigured');
          return;
        }

        // Fail-closed on 503 or network error — never keep Dashboard mounted unverified
        setStatusMessage(result.message);
        setFailedLogoutScope(null);
        setStatus('service_unavailable');
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        if (generationRef.current !== currentGeneration) {
          return;
        }
        setStatusMessage(
          'Không thể xác minh trạng thái phiên đăng nhập. Vui lòng thử lại.',
        );
        setStatus('service_unavailable');
      } finally {
        if (statusAbortRef.current === controller) {
          statusAbortRef.current = null;
        }
        if (options.isForegroundCheck) {
          foregroundCheckInFlightRef.current = false;
        }
        if (options.isManualRetry) {
          setIsRetryingStatus(false);
        }
      }
    },
    [abortInFlightStatusCheck],
  );

  useEffect(() => {
    void verifySessionStatus({ isForegroundCheck: false });
    return () => {
      abortInFlightStatusCheck();
    };
  }, [verifySessionStatus, abortInFlightStatusCheck]);

  useEffect(() => {
    if (status !== 'authenticated') {
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void verifySessionStatus({ isForegroundCheck: true });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [status, verifySessionStatus]);

  const handleSubmitPin = useCallback(
    async (pin: string): Promise<LoginResult> => {
      abortInFlightStatusCheck();
      setNotice(null);
      const loginGeneration = ++generationRef.current;

      const result = await loginWithPin(pin);

      if (generationRef.current !== loginGeneration) {
        return {
          kind: 'unavailable',
          message: 'Trạng thái phiên đã thay đổi. Vui lòng thử lại.',
        };
      }

      if (result.kind === 'authenticated') {
        setStatusMessage(null);
        setNotice(null);
        setFailedLogoutScope(null);
        setStatus('authenticated');
      }

      return result;
    },
    [abortInFlightStatusCheck],
  );

  const performLogout = useCallback(
    async (scope: PendingLogoutScope) => {
      // Immediately cancel in-flight status checks and unmount Dashboard (zero data flash)
      abortInFlightStatusCheck();
      const logoutGeneration = ++generationRef.current;

      setStatusMessage(null);
      setNotice(null);
      setFailedLogoutScope(scope);
      setStatus('logging_out');
      setIsRetryingLogout(true);

      const result =
        scope === 'all'
          ? await logoutAllSessions()
          : await logoutCurrentSession();

      if (generationRef.current !== logoutGeneration) {
        return;
      }

      setIsRetryingLogout(false);

      if (result.kind === 'logged_out') {
        setFailedLogoutScope(null);
        setStatusMessage(null);
        setNotice({
          tone: 'info',
          message:
            scope === 'all'
              ? 'Đã đăng xuất khỏi tất cả phiên đang hoạt động.'
              : 'Đã đăng xuất khỏi thiết bị này.',
        });
        setStatus('unauthenticated');
        return;
      }

      if (result.kind === 'session_already_expired') {
        setFailedLogoutScope(null);
        setStatusMessage(null);
        setNotice({
          tone: 'warning',
          message:
            'Phiên trước đó đã hết hạn hoặc bị thu hồi. Vui lòng nhập mã PIN để đăng nhập lại.',
        });
        setStatus('unauthenticated');
        return;
      }

      // REV01 §1.3 & §4: Do NOT show Dashboard and do NOT claim logout succeeded on DB/network error
      setStatusMessage(result.message);
      setStatus('logout_unconfirmed');
    },
    [abortInFlightStatusCheck],
  );

  const handleLogout = useCallback(() => {
    void performLogout('single');
  }, [performLogout]);

  const handleLogoutAll = useCallback(() => {
    void performLogout('all');
  }, [performLogout]);

  const handleSessionExpired = useCallback(() => {
    abortInFlightStatusCheck();
    generationRef.current += 1;
    setStatusMessage(null);
    setFailedLogoutScope(null);
    setIsRetryingLogout(false);
    setNotice({
      tone: 'warning',
      message:
        'Phiên đăng nhập đã hết hạn hoặc đã được thu hồi. Vui lòng nhập mã PIN để tiếp tục.',
    });
    setStatus('unauthenticated');
  }, [abortInFlightStatusCheck]);

  const handleRetryLogout = useCallback(() => {
    if (failedLogoutScope !== null) {
      void performLogout(failedLogoutScope);
    }
  }, [failedLogoutScope, performLogout]);

  const handleRetryStatus = useCallback(() => {
    void verifySessionStatus({ isForegroundCheck: false, isManualRetry: true });
  }, [verifySessionStatus]);

  if (status === 'checking' || status === 'logging_out') {
    return (
      <div className="min-h-screen w-full bg-[#F4F6FA] text-slate-900 safe-area-shell flex items-center justify-center">
        <div
          role="status"
          aria-live="polite"
          className="w-full max-w-[360px] rounded-2xl bg-white border border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-6 py-7 flex flex-col items-center text-center"
        >
          <div
            className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200/80 text-slate-700 inline-flex items-center justify-center"
            aria-hidden="true"
          >
            <Lock className="w-5 h-5" />
          </div>
          <p className="mt-3.5 text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase leading-none">
            PERSONAL COMMAND CENTER
          </p>
          <p className="mt-2 text-[14px] font-medium text-slate-700">
            {status === 'logging_out'
              ? 'Đang thu hồi phiên đăng nhập...'
              : 'Đang kiểm tra phiên đăng nhập...'}
          </p>
        </div>
      </div>
    );
  }

  if (status === 'authenticated') {
    return (
      <>
        {children({
          onLogout: handleLogout,
          onLogoutAll: handleLogoutAll,
          onSessionExpired: handleSessionExpired,
        })}
      </>
    );
  }

  const mode =
    status === 'unconfigured'
      ? 'unconfigured'
      : status === 'service_unavailable'
        ? 'unavailable'
        : status === 'logout_unconfirmed'
          ? 'logout_unconfirmed'
          : 'login';

  return (
    <PinGateScreen
      mode={mode}
      statusMessage={statusMessage}
      notice={notice}
      isRetryingStatus={isRetryingStatus}
      isRetryingLogout={isRetryingLogout}
      onSubmitPin={handleSubmitPin}
      onRetryStatus={handleRetryStatus}
      onRetryLogout={
        status === 'logout_unconfirmed' ? handleRetryLogout : undefined
      }
    />
  );
}
