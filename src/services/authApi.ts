export interface AuthSessionInfo {
  expiresAt: string;
  absoluteExpiresAt: string;
  rememberMe: boolean;
}

export type AuthStatusResult =
  | { kind: 'authenticated'; session: AuthSessionInfo }
  | { kind: 'unauthenticated' }
  | { kind: 'unconfigured' }
  | { kind: 'unavailable'; status: number; message: string }
  | { kind: 'network_error'; message: string };

export type LoginResult =
  | { kind: 'authenticated'; session: AuthSessionInfo }
  | { kind: 'invalid_format'; message: string }
  | { kind: 'invalid_pin'; message: string }
  | { kind: 'csrf_error'; message: string }
  | { kind: 'rate_limited'; retryAfterSeconds: number; message: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'network_error'; message: string };

export type LogoutResult =
  | { kind: 'logged_out'; revokedCount?: number }
  | { kind: 'session_already_expired' }
  | { kind: 'unconfirmed'; status?: number; message: string };

const SIX_DIGIT_PIN_REGEX = /^[0-9]{6}$/;

const SAFE_CSRF_HEADERS: Record<string, string> = {
  'X-Requested-With': 'XMLHttpRequest',
};

function isValidSessionInfo(value: unknown): value is AuthSessionInfo {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.expiresAt === 'string' &&
    record.expiresAt.length > 0 &&
    typeof record.absoluteExpiresAt === 'string' &&
    record.absoluteExpiresAt.length > 0 &&
    typeof record.rememberMe === 'boolean'
  );
}

async function safeParseJson(
  response: Response,
): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await response.json();
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function parseRetryAfterSeconds(
  response: Response,
  body: Record<string, unknown> | null,
): number {
  if (body && typeof body.retryAfterSeconds === 'number') {
    const rounded = Math.ceil(body.retryAfterSeconds);
    if (Number.isFinite(rounded) && rounded > 0) {
      return rounded;
    }
  }

  const headerValue = response.headers.get('Retry-After');
  if (headerValue) {
    const parsedInt = Number.parseInt(headerValue.trim(), 10);
    if (Number.isFinite(parsedInt) && parsedInt > 0) {
      return parsedInt;
    }
  }

  return 60;
}

export function isSixDigitPinString(pin: string): boolean {
  return SIX_DIGIT_PIN_REGEX.test(pin);
}

export async function fetchAuthStatus(
  signal?: AbortSignal,
): Promise<AuthStatusResult> {
  let response: Response;
  try {
    response = await fetch('/api/auth/status', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    return {
      kind: 'network_error',
      message:
        'Không thể kết nối máy chủ xác thực. Vui lòng kiểm tra kết nối mạng và thử lại.',
    };
  }

  const body = await safeParseJson(response);

  if (response.status === 503 || response.status >= 500) {
    return {
      kind: 'unavailable',
      status: response.status,
      message:
        'Dịch vụ xác thực tạm thời không khả dụng. Vui lòng thử lại sau ít phút.',
    };
  }

  if (!response.ok || body === null || body.ok !== true) {
    return {
      kind: 'unavailable',
      status: response.status,
      message:
        'Không thể xác minh trạng thái phiên đăng nhập. Vui lòng thử lại.',
    };
  }

  if (body.configured === false) {
    return { kind: 'unconfigured' };
  }

  if (body.authenticated === true) {
    if (isValidSessionInfo(body.session)) {
      return {
        kind: 'authenticated',
        session: body.session,
      };
    }
    // Fail-closed if server response omits valid session metadata
    return {
      kind: 'unavailable',
      status: response.status,
      message: 'Phản hồi xác thực không hợp lệ. Vui lòng thử lại.',
    };
  }

  if (body.authenticated === false) {
    return { kind: 'unauthenticated' };
  }

  return {
    kind: 'unavailable',
    status: response.status,
    message: 'Không thể xác minh trạng thái phiên đăng nhập. Vui lòng thử lại.',
  };
}

export async function loginWithPin(pin: string): Promise<LoginResult> {
  if (!isSixDigitPinString(pin)) {
    return {
      kind: 'invalid_format',
      message: 'Mã PIN phải gồm đúng 6 chữ số (0–9).',
    };
  }

  let response: Response;
  try {
    response = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...SAFE_CSRF_HEADERS,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ pin }),
    });
  } catch {
    return {
      kind: 'network_error',
      message:
        'Không thể kết nối máy chủ để xác thực PIN. Vui lòng kiểm tra mạng và thử lại.',
    };
  }

  const body = await safeParseJson(response);

  if (
    response.ok &&
    body !== null &&
    body.ok === true &&
    body.authenticated === true &&
    isValidSessionInfo(body.session)
  ) {
    return {
      kind: 'authenticated',
      session: body.session,
    };
  }

  if (response.status === 400) {
    return {
      kind: 'invalid_format',
      message: 'Mã PIN phải gồm đúng 6 chữ số (0–9).',
    };
  }

  if (response.status === 401) {
    return {
      kind: 'invalid_pin',
      message: 'Mã PIN không đúng. Vui lòng thử lại.',
    };
  }

  if (response.status === 403) {
    return {
      kind: 'csrf_error',
      message:
        'Yêu cầu không vượt qua kiểm tra bảo mật nguồn gốc. Hãy mở ứng dụng trên đường dẫn HTTPS chính thức và tải lại trang.',
    };
  }

  if (response.status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(response, body);
    return {
      kind: 'rate_limited',
      retryAfterSeconds,
      message: 'Nhập sai quá nhiều lần. Vui lòng chờ hết thời gian khóa.',
    };
  }

  return {
    kind: 'unavailable',
    message:
      'Dịch vụ xác thực hiện chưa sẵn sàng hoặc tạm thời gián đoạn. Vui lòng thử lại.',
  };
}

export async function logoutCurrentSession(): Promise<LogoutResult> {
  let response: Response;
  try {
    response = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...SAFE_CSRF_HEADERS,
        Accept: 'application/json',
      },
    });
  } catch {
    return {
      kind: 'unconfirmed',
      message:
        'Không thể kết nối máy chủ để xác nhận thu hồi phiên. Dữ liệu đã được ẩn; vui lòng thử thu hồi lại.',
    };
  }

  const body = await safeParseJson(response);

  if (
    response.ok &&
    body !== null &&
    body.ok === true &&
    body.authenticated === false
  ) {
    return { kind: 'logged_out' };
  }

  return {
    kind: 'unconfirmed',
    status: response.status,
    message:
      response.status === 403
        ? 'Yêu cầu đăng xuất không hợp lệ do kiểm tra nguồn gốc. Vui lòng mở đúng đường dẫn chính thức và thử thu hồi lại.'
        : 'Máy chủ chưa xác nhận thu hồi phiên đăng nhập. Dữ liệu đã được ẩn; vui lòng thử thu hồi lại.',
  };
}

export async function logoutAllSessions(): Promise<LogoutResult> {
  let response: Response;
  try {
    response = await fetch('/api/auth/logout-all', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...SAFE_CSRF_HEADERS,
        Accept: 'application/json',
      },
    });
  } catch {
    return {
      kind: 'unconfirmed',
      message:
        'Không thể kết nối máy chủ để xác nhận thu hồi toàn bộ phiên. Dữ liệu đã được ẩn; vui lòng thử lại.',
    };
  }

  const body = await safeParseJson(response);

  if (response.ok && body !== null && body.ok === true) {
    const revokedCount =
      typeof body.revokedCount === 'number' ? body.revokedCount : undefined;
    return { kind: 'logged_out', revokedCount };
  }

  if (response.status === 401) {
    return { kind: 'session_already_expired' };
  }

  return {
    kind: 'unconfirmed',
    status: response.status,
    message:
      response.status === 403
        ? 'Yêu cầu thu hồi toàn bộ phiên bị từ chối do kiểm tra nguồn gốc. Vui lòng thử lại trên đường dẫn chính thức.'
        : 'Máy chủ chưa xác nhận thu hồi toàn bộ phiên. Dữ liệu đã được ẩn; vui lòng thử thu hồi lại.',
  };
}
