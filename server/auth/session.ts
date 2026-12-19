import type { Pool, PoolClient } from 'pg';

/**
 * Approved session lifetime parameters (F06.2-A REV01 + Owner Addendum D-F06.2-08):
 *  - Remember-me option removed; every session uses a single fixed 24-hour lifetime.
 *  - No sliding extension beyond 24 hours; last_seen_at still throttled at 6 hours.
 *  - DB column `remember_me` is retained for schema stability (no migration) and is
 *    always written as `false` with `expires_at = absolute_expires_at = created_at + 24h`.
 */
export const SESSION_DURATION_SECONDS = 24 * 60 * 60; // 24 hours (86400s)
export const SESSION_ABSOLUTE_SECONDS = 24 * 60 * 60; // 24 hours (86400s)
export const SESSION_REFRESH_THRESHOLD_SECONDS = 0; // Fixed 24h, no sliding extension

export const LAST_SEEN_THROTTLE_SECONDS = 6 * 60 * 60; // 6 hours
export const GLOBAL_RATE_LIMIT_BUCKET_KEY = 'global:pin_login';

export interface PublicSessionInfo {
  expiresAt: string;
  absoluteExpiresAt: string;
  rememberMe: boolean;
}

export interface VerifiedSessionRecord {
  id: string;
  tokenHash: string;
  rememberMe: boolean;
  expiresAt: string;
  absoluteExpiresAt: string;
  remainingSeconds: number;
}

export type SessionVerificationResult =
  | {
      status: 'valid';
      session: VerifiedSessionRecord;
      refreshedCookieMaxAgeSeconds: number | null;
    }
  | { status: 'invalid' };

export type RevokeAllResult =
  | { status: 'revoked'; revokedCount: number }
  | { status: 'unauthorized' };

export function getSessionLifetimePolicy(): {
  slidingSeconds: number;
  absoluteSeconds: number;
  refreshThresholdSeconds: number;
} {
  return {
    slidingSeconds: SESSION_DURATION_SECONDS,
    absoluteSeconds: SESSION_ABSOLUTE_SECONDS,
    refreshThresholdSeconds: SESSION_REFRESH_THRESHOLD_SECONDS,
  };
}

/**
 * Produces a coarse device/browser group summary without ever storing raw User-Agent strings
 * (REV01 §2.1: "Mặc định rỗng hoặc nhóm thiết bị/trình duyệt tổng quát; không lưu User-Agent thô").
 */
export function summarizeUserAgent(rawHeader: string | undefined): string {
  if (typeof rawHeader !== 'string' || rawHeader.trim().length === 0) {
    return '';
  }

  const ua = rawHeader;
  let device = '';
  if (/iPad/i.test(ua)) {
    device = 'iPadOS';
  } else if (/iPhone/i.test(ua)) {
    device = 'iOS';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    device = 'macOS';
  } else if (/Windows/i.test(ua)) {
    device = 'Windows';
  } else if (/Android/i.test(ua)) {
    device = 'Android';
  } else if (/Linux/i.test(ua)) {
    device = 'Linux';
  }

  let browser = '';
  if (/Edg\//i.test(ua)) {
    browser = 'Edge';
  } else if (/Firefox\//i.test(ua) || /FxiOS\//i.test(ua)) {
    browser = 'Firefox';
  } else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) {
    browser = 'Chrome';
  } else if (/Safari\//i.test(ua)) {
    browser = 'Safari';
  }

  if (device && browser) {
    return `${device} / ${browser}`.slice(0, 160);
  }
  return (device || browser).slice(0, 160);
}

/**
 * Ensures the global rate-limit row exists and acquires an exclusive row lock (`FOR UPDATE`).
 * Shared across login, logout-all, and admin unlock to maintain one consistent lock order:
 *   global rate-limit row -> IP bucket / session rows (REV01 §1.3, §5.1).
 */
export async function lockGlobalRateLimitRow(client: PoolClient): Promise<{
  bucket_key: string;
  scope: 'global';
  failed_attempts: number;
  window_started_at: string;
  last_failed_at: string | null;
  locked_until: string | null;
  db_now: string;
}> {
  await client.query(
    `INSERT INTO public.auth_rate_limits (bucket_key, scope, failed_attempts, window_started_at)
     VALUES ($1, 'global', 0, clock_timestamp())
     ON CONFLICT (bucket_key) DO NOTHING`,
    [GLOBAL_RATE_LIMIT_BUCKET_KEY],
  );

  const res = await client.query<{
    bucket_key: string;
    scope: 'global';
    failed_attempts: number;
    window_started_at: string;
    last_failed_at: string | null;
    locked_until: string | null;
    db_now: string;
  }>(
    `SELECT bucket_key, scope, failed_attempts, window_started_at, last_failed_at, locked_until,
            clock_timestamp() AS db_now
       FROM public.auth_rate_limits
      WHERE bucket_key = $1
        FOR UPDATE`,
    [GLOBAL_RATE_LIMIT_BUCKET_KEY],
  );

  if (res.rows.length !== 1) {
    throw new Error('Failed to lock global rate-limit coordination row.');
  }

  return res.rows[0];
}

/**
 * Creates a new session inside an already-open transaction (after PIN verification
 * and rate-limit reset), revoking any previous active session from the same browser.
 */
export async function createSessionInTransaction(
  client: PoolClient,
  params: {
    newTokenHash: string;
    pinFingerprint: string;
    userAgentSummary: string;
    previousTokenHashToRevoke: string | null;
  },
): Promise<VerifiedSessionRecord> {
  if (params.previousTokenHashToRevoke !== null) {
    await client.query(
      `UPDATE public.app_sessions
          SET revoked_at = clock_timestamp(),
              revoke_reason = 'logout'
        WHERE token_hash = $1
          AND revoked_at IS NULL`,
      [params.previousTokenHashToRevoke],
    );
  }

  const lifetime = getSessionLifetimePolicy();
  const insertRes = await client.query<{
    id: string;
    token_hash: string;
    remember_me: boolean;
    expires_at: string;
    absolute_expires_at: string;
    remaining_seconds: number;
  }>(
    `WITH now_cte AS (
       SELECT clock_timestamp() AS ts
     )
     INSERT INTO public.app_sessions (
       token_hash,
       pin_fingerprint,
       remember_me,
       created_at,
       updated_at,
       last_seen_at,
       expires_at,
       absolute_expires_at,
       user_agent_summary
     )
     SELECT
       $1,
       $2,
       false,
       ts,
       ts,
       ts,
       ts + make_interval(secs => $3::double precision),
       ts + make_interval(secs => $4::double precision),
       $5
     FROM now_cte
     RETURNING
       id,
       token_hash,
       remember_me,
       expires_at,
       absolute_expires_at,
       FLOOR(EXTRACT(EPOCH FROM (expires_at - clock_timestamp())))::integer AS remaining_seconds`,
    [
      params.newTokenHash,
      params.pinFingerprint,
      lifetime.slidingSeconds,
      lifetime.absoluteSeconds,
      params.userAgentSummary,
    ],
  );

  const row = insertRes.rows[0];
  return {
    id: row.id,
    tokenHash: row.token_hash,
    rememberMe: row.remember_me,
    expiresAt: row.expires_at,
    absoluteExpiresAt: row.absolute_expires_at,
    remainingSeconds: Math.max(1, Number(row.remaining_seconds)),
  };
}

/**
 * Verifies a session token hash against PostgreSQL (`app_sessions`), enforces
 * pin_fingerprint, revoked_at, expires_at, and absolute_expires_at, and performs
 * conditional atomic sliding refresh / throttled last_seen_at update (REV01 §1.3).
 */
export async function verifyAndMaybeRefreshSession(
  pool: Pool,
  tokenHash: string,
  expectedPinFingerprint: string,
): Promise<SessionVerificationResult> {
  const selectRes = await pool.query<{
    id: string;
    token_hash: string;
    pin_fingerprint: string;
    remember_me: boolean;
    last_seen_at: string;
    expires_at: string;
    absolute_expires_at: string;
    revoked_at: string | null;
    db_now: string;
  }>(
    `SELECT
       id,
       token_hash,
       pin_fingerprint,
       remember_me,
       last_seen_at,
       expires_at,
       absolute_expires_at,
       revoked_at,
       clock_timestamp() AS db_now
     FROM public.app_sessions
     WHERE token_hash = $1`,
    [tokenHash],
  );

  if (selectRes.rows.length !== 1) {
    return { status: 'invalid' };
  }

  const row = selectRes.rows[0];
  if (row.revoked_at !== null) {
    return { status: 'invalid' };
  }

  const nowMs = Date.parse(row.db_now);
  const expiresMs = Date.parse(row.expires_at);
  const absoluteMs = Date.parse(row.absolute_expires_at);
  const lastSeenMs = Date.parse(row.last_seen_at);

  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(expiresMs) ||
    !Number.isFinite(absoluteMs) ||
    expiresMs <= nowMs ||
    absoluteMs <= nowMs
  ) {
    return { status: 'invalid' };
  }

  if (row.pin_fingerprint !== expectedPinFingerprint) {
    // Lazily record pin_rotated revocation (best effort, never revives)
    await pool
      .query(
        `UPDATE public.app_sessions
            SET revoked_at = clock_timestamp(),
                revoke_reason = 'pin_rotated'
          WHERE id = $1
            AND revoked_at IS NULL`,
        [row.id],
      )
      .catch(() => {});
    return { status: 'invalid' };
  }

  const lifetime = getSessionLifetimePolicy();
  const remainingSeconds = Math.floor((expiresMs - nowMs) / 1000);
  const needsSlidingRefresh =
    remainingSeconds < lifetime.refreshThresholdSeconds &&
    expiresMs < absoluteMs;
  const needsLastSeenUpdate =
    !Number.isFinite(lastSeenMs) ||
    (nowMs - lastSeenMs) / 1000 >= LAST_SEEN_THROTTLE_SECONDS;

  if (!needsSlidingRefresh && !needsLastSeenUpdate) {
    return {
      status: 'valid',
      session: {
        id: row.id,
        tokenHash: row.token_hash,
        rememberMe: row.remember_me,
        expiresAt: row.expires_at,
        absoluteExpiresAt: row.absolute_expires_at,
        remainingSeconds: Math.max(1, remainingSeconds),
      },
      refreshedCookieMaxAgeSeconds: null,
    };
  }

  // Atomic conditional UPDATE + RETURNING: never revives revoked/expired sessions,
  // never moves expires_at or last_seen_at backwards, and never exceeds absolute_expires_at.
  const updateRes = await pool.query<{
    id: string;
    token_hash: string;
    remember_me: boolean;
    expires_at: string;
    absolute_expires_at: string;
    remaining_seconds: number;
    extended: boolean;
  }>(
    `UPDATE public.app_sessions
        SET last_seen_at = CASE
              WHEN $4::boolean THEN GREATEST(last_seen_at, clock_timestamp())
              ELSE last_seen_at
            END,
            expires_at = CASE
              WHEN $5::boolean THEN GREATEST(
                expires_at,
                LEAST(
                  clock_timestamp() + make_interval(secs => $6::double precision),
                  absolute_expires_at
                )
              )
              ELSE expires_at
            END
      WHERE id = $1
        AND token_hash = $2
        AND pin_fingerprint = $3
        AND revoked_at IS NULL
        AND expires_at > clock_timestamp()
        AND absolute_expires_at > clock_timestamp()
      RETURNING
        id,
        token_hash,
        remember_me,
        expires_at,
        absolute_expires_at,
        FLOOR(EXTRACT(EPOCH FROM (expires_at - clock_timestamp())))::integer AS remaining_seconds,
        (expires_at > $7::timestamptz) AS extended`,
    [
      row.id,
      row.token_hash,
      expectedPinFingerprint,
      needsLastSeenUpdate,
      needsSlidingRefresh,
      lifetime.slidingSeconds,
      row.expires_at,
    ],
  );

  // Raced with concurrent revocation or expiration -> treat as invalid, never issue cookie
  if (updateRes.rows.length !== 1) {
    return { status: 'invalid' };
  }

  const updated = updateRes.rows[0];
  const updatedRemaining = Math.max(1, Number(updated.remaining_seconds));

  return {
    status: 'valid',
    session: {
      id: updated.id,
      tokenHash: updated.token_hash,
      rememberMe: updated.remember_me,
      expiresAt: updated.expires_at,
      absoluteExpiresAt: updated.absolute_expires_at,
      remainingSeconds: updatedRemaining,
    },
    refreshedCookieMaxAgeSeconds: updated.extended ? updatedRemaining : null,
  };
}

/**
 * Atomically revokes a single session by token_hash. Idempotent when already revoked
 * or absent, but throws on DB failure so callers never falsely report logout success.
 */
export async function revokeSingleSession(
  pool: Pool,
  tokenHash: string,
): Promise<boolean> {
  const res = await pool.query<{ id: string }>(
    `UPDATE public.app_sessions
        SET revoked_at = clock_timestamp(),
            revoke_reason = 'logout'
      WHERE token_hash = $1
        AND revoked_at IS NULL
      RETURNING id`,
    [tokenHash],
  );
  return res.rows.length > 0;
}

/**
 * Atomically revokes ALL active sessions under the shared global rate-limit lock
 * (lock order: global rate-limit row -> sessions) so no concurrent login can slip
 * in between verification and revocation (REV01 §1.3).
 */
export async function revokeAllActiveSessions(
  pool: Pool,
  callingTokenHash: string,
  expectedPinFingerprint: string,
): Promise<RevokeAllResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '2000ms'");
    await client.query("SET LOCAL statement_timeout = '10000ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '10000ms'");

    await lockGlobalRateLimitRow(client);

    // Re-verify caller session inside the locked transaction before revoking
    const callerRes = await client.query<{ id: string }>(
      `SELECT id
         FROM public.app_sessions
        WHERE token_hash = $1
          AND pin_fingerprint = $2
          AND revoked_at IS NULL
          AND expires_at > clock_timestamp()
          AND absolute_expires_at > clock_timestamp()
          FOR UPDATE`,
      [callingTokenHash, expectedPinFingerprint],
    );

    if (callerRes.rows.length !== 1) {
      await client.query('ROLLBACK');
      return { status: 'unauthorized' };
    }

    const revokeRes = await client.query<{ id: string }>(
      `UPDATE public.app_sessions
          SET revoked_at = clock_timestamp(),
              revoke_reason = 'logout_all'
        WHERE revoked_at IS NULL
        RETURNING id`,
    );

    await client.query('COMMIT');
    return {
      status: 'revoked',
      revokedCount: revokeRes.rowCount ?? revokeRes.rows.length,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
