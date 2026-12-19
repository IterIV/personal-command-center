import net from 'node:net';
import type { Request } from 'express';
import type { Pool, PoolClient } from 'pg';
import type { ServerConfig } from '../config.ts';
import {
  computePinFingerprint,
  computeRateLimitIpBucketKey,
  KdfConcurrencyLimitError,
  KdfTimeoutError,
  verifyPin,
  type ParsedPinHash,
} from './pin.ts';
import { generateSessionToken } from './cookies.ts';
import {
  createSessionInTransaction,
  GLOBAL_RATE_LIMIT_BUCKET_KEY,
  lockGlobalRateLimitRow,
  type VerifiedSessionRecord,
} from './session.ts';

/**
 * Approved dual-bucket fixed-window rate-limit parameters (F06.2-A REV01 §5.1, D-F06.2-04).
 */
export const RATE_LIMIT_FIXED_WINDOW_SECONDS = 24 * 60 * 60; // 24 hours for both IP & global
export const LOGIN_LOCK_TIMEOUT_MS = 2_000;
export const LOGIN_TX_BUDGET_MS = 10_000;
export const UNKNOWN_IP_NORMALIZED = 'unknown';

export interface RateLimitRow {
  bucket_key: string;
  scope: 'global' | 'ip';
  failed_attempts: number;
  window_started_at: string;
  last_failed_at: string | null;
  locked_until: string | null;
}

export type AtomicLoginResult =
  | {
      outcome: 'authenticated';
      rawToken: string;
      session: VerifiedSessionRecord;
    }
  | {
      outcome: 'invalid_pin';
    }
  | {
      outcome: 'locked';
      retryAfterSeconds: number;
    }
  | {
      outcome: 'unavailable';
    };

/**
 * Normalizes IPv4/IPv6 addresses (strips IPv4-mapped IPv6 `::ffff:` prefix, lowercases).
 * Returns null if input is not a valid IP literal.
 */
export function normalizeIpAddress(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  let candidate = raw.trim();
  if (candidate.length === 0) {
    return null;
  }

  // Strip optional brackets around IPv6 literal
  if (candidate.startsWith('[') && candidate.endsWith(']')) {
    candidate = candidate.slice(1, -1);
  }

  // Strip IPv4-mapped IPv6 prefix
  if (candidate.toLowerCase().startsWith('::ffff:')) {
    const mapped = candidate.slice(7);
    if (net.isIP(mapped) === 4) {
      return mapped;
    }
  }

  const version = net.isIP(candidate);
  if (version === 4) {
    return candidate;
  }
  if (version === 6) {
    return candidate.toLowerCase();
  }
  return null;
}

/**
 * Extracts a trusted client IP per REV01 §5.1:
 *  - On Vercel (`VERCEL=1`): uses ONLY platform-overwritten `x-vercel-forwarded-for`.
 *    Never trusts spoofable `X-Forwarded-For` or `X-Real-IP`.
 *  - On local direct connections: uses `req.socket.remoteAddress`.
 *  - When no trusted IP is available: falls back to shared deterministic `'unknown'`
 *    bucket while keeping global rate limiting fully enforced.
 */
export function extractTrustedClientIp(
  req: Request,
  config: ServerConfig,
): string {
  if (config.isVercelRuntime) {
    const rawHeader = req.headers['x-vercel-forwarded-for'];
    if (typeof rawHeader === 'string' && rawHeader.length > 0) {
      const firstHop = rawHeader.split(',')[0]?.trim();
      const normalized = normalizeIpAddress(firstHop);
      if (normalized !== null) {
        return normalized;
      }
    }
    return UNKNOWN_IP_NORMALIZED;
  }

  // Outside Vercel, never trust client-provided X-Forwarded-For / X-Real-IP headers
  // unless an explicit verified proxy topology is introduced later.
  const socketIp = normalizeIpAddress(req.socket?.remoteAddress);
  return socketIp ?? UNKNOWN_IP_NORMALIZED;
}

/**
 * Computes lockout duration in seconds for a given scope and consecutive failure count.
 * REV01 §5.1:
 *  - IP:     5-9 -> 15 min (900s); >= 10 -> 60 min (3600s)
 *  - Global: 10-14 -> 15 min (900s); 15-19 -> 60 min (3600s); >= 20 -> 24 hours (86400s)
 */
export function computeLockDurationSeconds(
  scope: 'global' | 'ip',
  failedAttempts: number,
): number {
  if (scope === 'ip') {
    if (failedAttempts >= 10) {
      return 60 * 60;
    }
    if (failedAttempts >= 5) {
      return 15 * 60;
    }
    return 0;
  }

  if (failedAttempts >= 20) {
    return 24 * 60 * 60;
  }
  if (failedAttempts >= 15) {
    return 60 * 60;
  }
  if (failedAttempts >= 10) {
    return 15 * 60;
  }
  return 0;
}

interface EvaluatedBucket {
  isLocked: boolean;
  lockRemainingSeconds: number;
  shouldResetWindow: boolean;
  effectiveCount: number;
  effectiveWindowStartedAt: string;
}

function evaluateBucket(row: RateLimitRow, dbNowIso: string): EvaluatedBucket {
  const nowMs = Date.parse(dbNowIso);
  const windowStartMs = Date.parse(row.window_started_at);
  const lockedUntilMs =
    row.locked_until !== null ? Date.parse(row.locked_until) : null;

  const isLocked =
    lockedUntilMs !== null &&
    Number.isFinite(lockedUntilMs) &&
    lockedUntilMs > nowMs;

  if (isLocked && lockedUntilMs !== null) {
    return {
      isLocked: true,
      lockRemainingSeconds: Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000)),
      shouldResetWindow: false,
      effectiveCount: row.failed_attempts,
      effectiveWindowStartedAt: row.window_started_at,
    };
  }

  // Only reset a 24h fixed window when NOT locked (REV01 §5.1).
  const windowElapsedSeconds = (nowMs - windowStartMs) / 1000;
  const shouldResetWindow =
    row.failed_attempts > 0 &&
    Number.isFinite(windowElapsedSeconds) &&
    windowElapsedSeconds >= RATE_LIMIT_FIXED_WINDOW_SECONDS;

  if (shouldResetWindow) {
    return {
      isLocked: false,
      lockRemainingSeconds: 0,
      shouldResetWindow: true,
      effectiveCount: 0,
      effectiveWindowStartedAt: dbNowIso,
    };
  }

  return {
    isLocked: false,
    lockRemainingSeconds: 0,
    shouldResetWindow: false,
    effectiveCount: row.failed_attempts,
    effectiveWindowStartedAt: row.window_started_at,
  };
}

async function persistWindowReset(
  client: PoolClient,
  bucketKey: string,
  dbNowIso: string,
): Promise<void> {
  await client.query(
    `UPDATE public.auth_rate_limits
        SET failed_attempts = 0,
            window_started_at = $2::timestamptz,
            last_failed_at = NULL,
            locked_until = NULL
      WHERE bucket_key = $1`,
    [bucketKey, dbNowIso],
  );
}

async function persistFailureReservation(
  client: PoolClient,
  params: {
    bucketKey: string;
    scope: 'global' | 'ip';
    previousEffectiveCount: number;
    previousWindowStartedAt: string;
    dbNowIso: string;
  },
): Promise<void> {
  const nextCount = params.previousEffectiveCount + 1;
  const nextWindowStartedAt =
    params.previousEffectiveCount === 0
      ? params.dbNowIso
      : params.previousWindowStartedAt;
  const lockSeconds = computeLockDurationSeconds(params.scope, nextCount);

  await client.query(
    `UPDATE public.auth_rate_limits
        SET failed_attempts = $2,
            window_started_at = $3::timestamptz,
            last_failed_at = $4::timestamptz,
            locked_until = CASE
              WHEN $5::double precision > 0 THEN
                $4::timestamptz + make_interval(secs => $5::double precision)
              ELSE NULL
            END
      WHERE bucket_key = $1`,
    [
      params.bucketKey,
      nextCount,
      nextWindowStartedAt,
      params.dbNowIso,
      lockSeconds,
    ],
  );
}

/**
 * Mandatory Atomic Admission Before KDF algorithm (F06.2-A REV01 §5.1).
 *
 * Uses ONE PostgreSQL client & transaction across lock admission, async scrypt,
 * and final classification (failure lockout commit OR rate-limit reset + session
 * creation commit). Strictly serializes KDF admission via the global row lock
 * so concurrent requests across multiple connections/Vercel instances can NEVER
 * race past the attempt threshold.
 */
export async function executeAtomicPinLogin(params: {
  pool: Pool;
  pin: string;
  parsedPinHash: ParsedPinHash;
  normalizedIp: string;
  userAgentSummary: string;
  previousTokenHashToRevoke: string | null;
  verifyPinFn?: typeof verifyPin;
  lockTimeoutMs?: number;
  txBudgetMs?: number;
}): Promise<AtomicLoginResult> {
  const verifyFn = params.verifyPinFn ?? verifyPin;
  const lockTimeoutMs = params.lockTimeoutMs ?? LOGIN_LOCK_TIMEOUT_MS;
  const txBudgetMs = params.txBudgetMs ?? LOGIN_TX_BUDGET_MS;
  const startedAtMs = Date.now();

  const client = await params.pool.connect();
  let txOpen = false;

  try {
    await client.query('BEGIN');
    txOpen = true;
    await client.query(`SET LOCAL lock_timeout = '${Math.floor(lockTimeoutMs)}ms'`);
    await client.query(`SET LOCAL statement_timeout = '${Math.floor(txBudgetMs)}ms'`);
    await client.query(
      `SET LOCAL idle_in_transaction_session_timeout = '${Math.floor(txBudgetMs)}ms'`,
    );

    // 1. Acquire global lock FIRST before creating/touching any IP bucket
    const globalRow = await lockGlobalRateLimitRow(client);
    const dbNowIso = globalRow.db_now;
    const globalEval = evaluateBucket(globalRow, dbNowIso);

    if (globalEval.isLocked) {
      // Check if an existing IP bucket ALSO has a later lock (without inserting a new row)
      const ipBucketKey = computeRateLimitIpBucketKey(
        params.normalizedIp,
        params.parsedPinHash.raw,
      );
      const existingIpRes = await client.query<RateLimitRow>(
        `SELECT bucket_key, scope, failed_attempts, window_started_at, last_failed_at, locked_until
           FROM public.auth_rate_limits
          WHERE bucket_key = $1
            FOR UPDATE`,
        [ipBucketKey],
      );

      let retryAfter = globalEval.lockRemainingSeconds;
      if (existingIpRes.rows.length === 1) {
        const ipEval = evaluateBucket(existingIpRes.rows[0], dbNowIso);
        if (ipEval.isLocked) {
          retryAfter = Math.max(retryAfter, ipEval.lockRemainingSeconds);
        } else if (ipEval.shouldResetWindow) {
          await persistWindowReset(client, ipBucketKey, dbNowIso);
        }
      }

      await client.query('COMMIT');
      txOpen = false;
      return { outcome: 'locked', retryAfterSeconds: retryAfter };
    }

    if (globalEval.shouldResetWindow) {
      await persistWindowReset(client, GLOBAL_RATE_LIMIT_BUCKET_KEY, dbNowIso);
    }

    // 2. Ensure and lock IP bucket under the global lock
    const ipBucketKey = computeRateLimitIpBucketKey(
      params.normalizedIp,
      params.parsedPinHash.raw,
    );
    await client.query(
      `INSERT INTO public.auth_rate_limits (bucket_key, scope, failed_attempts, window_started_at)
       VALUES ($1, 'ip', 0, $2::timestamptz)
       ON CONFLICT (bucket_key) DO NOTHING`,
      [ipBucketKey, dbNowIso],
    );

    const ipRes = await client.query<RateLimitRow>(
      `SELECT bucket_key, scope, failed_attempts, window_started_at, last_failed_at, locked_until
         FROM public.auth_rate_limits
        WHERE bucket_key = $1
          FOR UPDATE`,
      [ipBucketKey],
    );

    if (ipRes.rows.length !== 1) {
      throw new Error('Failed to lock IP rate-limit bucket.');
    }

    const ipEval = evaluateBucket(ipRes.rows[0], dbNowIso);
    if (ipEval.isLocked) {
      await client.query('COMMIT');
      txOpen = false;
      return { outcome: 'locked', retryAfterSeconds: ipEval.lockRemainingSeconds };
    }

    if (ipEval.shouldResetWindow) {
      await persistWindowReset(client, ipBucketKey, dbNowIso);
    }

    // 3. Reserve attempt slot BEFORE executing scrypt (REV01 §5.1 step 3)
    await persistFailureReservation(client, {
      bucketKey: GLOBAL_RATE_LIMIT_BUCKET_KEY,
      scope: 'global',
      previousEffectiveCount: globalEval.effectiveCount,
      previousWindowStartedAt: globalEval.effectiveWindowStartedAt,
      dbNowIso,
    });

    await persistFailureReservation(client, {
      bucketKey: ipBucketKey,
      scope: 'ip',
      previousEffectiveCount: ipEval.effectiveCount,
      previousWindowStartedAt: ipEval.effectiveWindowStartedAt,
      dbNowIso,
    });

    // 4. Execute async scrypt while holding the serialized DB row lock
    const elapsedMs = Date.now() - startedAtMs;
    const remainingBudgetMs = txBudgetMs - elapsedMs;
    if (remainingBudgetMs <= 100) {
      throw new KdfTimeoutError();
    }

    const isMatch = await verifyFn(
      params.pin,
      params.parsedPinHash,
      remainingBudgetMs,
    );

    // 5. Final classification & commit
    if (!isMatch) {
      // Failure counts and thresholds are already reserved; refresh timestamp via commit
      await client.query('COMMIT');
      txOpen = false;
      return { outcome: 'invalid_pin' };
    }

    // PIN matched: reset BOTH global and current IP bucket, revoke previous browser
    // session if valid, create fresh session, and COMMIT atomically before returning cookie.
    const postKdfNowRes = await client.query<{ ts: string }>(
      'SELECT clock_timestamp() AS ts',
    );
    const resetNowIso = postKdfNowRes.rows[0].ts;

    await persistWindowReset(client, GLOBAL_RATE_LIMIT_BUCKET_KEY, resetNowIso);
    await persistWindowReset(client, ipBucketKey, resetNowIso);

    const { token: rawToken, tokenHash } = generateSessionToken();
    const pinFingerprint = computePinFingerprint(params.parsedPinHash.raw);

    const session = await createSessionInTransaction(client, {
      newTokenHash: tokenHash,
      pinFingerprint,
      userAgentSummary: params.userAgentSummary,
      previousTokenHashToRevoke: params.previousTokenHashToRevoke,
    });

    await client.query('COMMIT');
    txOpen = false;

    return {
      outcome: 'authenticated',
      rawToken,
      session,
    };
  } catch (err) {
    if (txOpen) {
      await client.query('ROLLBACK').catch(() => {});
      txOpen = false;
    }

    if (
      err instanceof KdfConcurrencyLimitError ||
      err instanceof KdfTimeoutError
    ) {
      return { outcome: 'unavailable' };
    }

    return { outcome: 'unavailable' };
  } finally {
    client.release();
  }
}
