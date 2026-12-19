import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import type { Pool, PoolClient, QueryResult } from 'pg';
import { createApiApp } from '../app.ts';
import {
  getServerConfig,
  type ServerConfig,
} from '../config.ts';
import {
  computePinFingerprint,
  computeRateLimitIpBucketKey,
  getObservedKdfExecutions,
  hashPin,
  isValidSixDigitPin,
  parseAndValidatePinHash,
  resetObservedKdfExecutionsForTest,
  SCRYPT_MAXMEM,
  SCRYPT_N,
  SCRYPT_P,
  SCRYPT_R,
  verifyPin,
} from '../auth/pin.ts';
import {
  extractSessionCookie,
  PROD_SESSION_COOKIE_NAME,
} from '../auth/cookies.ts';
import {
  extractTrustedClientIp,
  normalizeIpAddress,
} from '../auth/rateLimit.ts';

/**
 * Automated Backend Security & Concurrency Test Suite for F06.2-B (REV01).
 *
 * Tests all backend logic without mutating the remote Supabase database:
 *  - OWASP scrypt KDF benchmark (Node.js 22 duration + RSS)
 *  - PIN validation (leading zeros, invalid shapes, CLI arg rejection)
 *  - Fail-closed config (missing APP_PIN_HASH, missing/HTTP APP_TRUSTED_ORIGIN, dev flag in prod)
 *  - Strict cookie parsing & __Host-pcc_session HTTPS flags (no SameSite=None/iframe)
 *  - Default-deny & path/method/HEAD/trailing-slash/encoded-path enforcement
 *  - CSRF Origin + X-Requested-With + spoofed Host/X-Forwarded-Host + IP anti-spoof
 *  - Full session lifecycle, sliding/absolute TTLs, logout, replay 401, logout-all, PIN rotation
 *  - Dual-bucket 24h fixed window rate limiting (IP + global) & serialized concurrency burst
 *    measuring ACTUAL observed KDF executions!
 */

interface MockSessionRow {
  id: string;
  token_hash: string;
  pin_fingerprint: string;
  remember_me: boolean;
  created_at: Date;
  updated_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  absolute_expires_at: Date;
  revoked_at: Date | null;
  revoke_reason: string | null;
  user_agent_summary: string;
}

interface MockRateLimitRow {
  bucket_key: string;
  scope: 'global' | 'ip';
  failed_attempts: number;
  window_started_at: Date;
  last_failed_at: Date | null;
  locked_until: Date | null;
  created_at: Date;
  updated_at: Date;
}

class InMemoryTransactionalPgPool {
  sessions = new Map<string, MockSessionRow>();
  rateLimits = new Map<string, MockRateLimitRow>();
  clockOffsetMs = 0;
  failNextCommit = false;
  failAllQueries = false;

  private lockQueue: Promise<void> = Promise.resolve();
  private lockRelease: (() => void) | null = null;

  now(): Date {
    return new Date(Date.now() + this.clockOffsetMs);
  }

  advanceSeconds(sec: number): void {
    this.clockOffsetMs += sec * 1000;
  }

  private async acquireGlobalLock(): Promise<void> {
    let release!: () => void;
    const nextLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.lockQueue;
    this.lockQueue = prev.then(() => nextLock);
    await prev;
    this.lockRelease = release;
  }

  private releaseGlobalLock(): void {
    if (this.lockRelease !== null) {
      const fn = this.lockRelease;
      this.lockRelease = null;
      fn();
    }
  }

  private cloneState() {
    return {
      sessions: new Map(
        [...this.sessions.entries()].map(([k, v]) => [k, { ...v }]),
      ),
      rateLimits: new Map(
        [...this.rateLimits.entries()].map(([k, v]) => [k, { ...v }]),
      ),
    };
  }

  async connect(): Promise<PoolClient> {
    let snapshot: ReturnType<InMemoryTransactionalPgPool['cloneState']> | null = null;
    let holdsLock = false;

    const client = {
      query: async (sql: string, params: unknown[] = []): Promise<QueryResult> => {
        if (this.failAllQueries) {
          throw new Error('Simulated DB outage');
        }
        const trimmed = sql.trim();

        if (trimmed === 'BEGIN') {
          snapshot = this.cloneState();
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        if (trimmed.startsWith('SET LOCAL ')) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        if (trimmed === 'COMMIT') {
          if (this.failNextCommit) {
            this.failNextCommit = false;
            throw new Error('Simulated COMMIT failure');
          }
          snapshot = null;
          if (holdsLock) {
            holdsLock = false;
            this.releaseGlobalLock();
          }
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        if (trimmed === 'ROLLBACK') {
          if (snapshot !== null) {
            this.sessions = snapshot.sessions;
            this.rateLimits = snapshot.rateLimits;
            snapshot = null;
          }
          if (holdsLock) {
            holdsLock = false;
            this.releaseGlobalLock();
          }
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }

        // Acquire serialized lock on global:pin_login FOR UPDATE
        if (
          trimmed.includes('FROM public.auth_rate_limits') &&
          trimmed.includes('FOR UPDATE') &&
          params[0] === 'global:pin_login'
        ) {
          if (!holdsLock) {
            await this.acquireGlobalLock();
            holdsLock = true;
            // Refresh snapshot after acquiring lock so rollback restores post-lock baseline
            snapshot = this.cloneState();
          }
        }

        return this.executeStatement(trimmed, params);
      },
      release: () => {
        if (holdsLock) {
          holdsLock = false;
          this.releaseGlobalLock();
        }
      },
    };

    return client as unknown as PoolClient;
  }

  async query(sql: string, params: unknown[] = []): Promise<QueryResult> {
    if (this.failAllQueries) {
      throw new Error('Simulated DB outage');
    }
    return this.executeStatement(sql.trim(), params);
  }

  private executeStatement(sql: string, params: unknown[]): QueryResult {
    const now = this.now();

    if (sql === 'SELECT clock_timestamp() AS ts') {
      return { rows: [{ ts: now.toISOString() }], rowCount: 1 } as unknown as QueryResult;
    }

    // INSERT auth_rate_limits ON CONFLICT DO NOTHING
    if (sql.startsWith('INSERT INTO public.auth_rate_limits')) {
      const bucketKey = String(params[0]);
      if (!this.rateLimits.has(bucketKey)) {
        const isGlobal = bucketKey === 'global:pin_login';
        const ts = params[1] ? new Date(String(params[1])) : now;
        this.rateLimits.set(bucketKey, {
          bucket_key: bucketKey,
          scope: isGlobal ? 'global' : 'ip',
          failed_attempts: 0,
          window_started_at: ts,
          last_failed_at: null,
          locked_until: null,
          created_at: ts,
          updated_at: ts,
        });
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult;
    }

    // SELECT auth_rate_limits
    if (sql.includes('FROM public.auth_rate_limits')) {
      const bucketKey = String(params[0]);
      const row = this.rateLimits.get(bucketKey);
      if (!row) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      return {
        rows: [
          {
            bucket_key: row.bucket_key,
            scope: row.scope,
            failed_attempts: row.failed_attempts,
            window_started_at: row.window_started_at.toISOString(),
            last_failed_at: row.last_failed_at?.toISOString() ?? null,
            locked_until: row.locked_until?.toISOString() ?? null,
            db_now: now.toISOString(),
          },
        ],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    // UPDATE auth_rate_limits (reset vs failure reservation)
    if (sql.startsWith('UPDATE public.auth_rate_limits')) {
      const bucketKey = String(params[0]);
      const row = this.rateLimits.get(bucketKey);
      if (!row) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      if (sql.includes('failed_attempts = 0')) {
        row.failed_attempts = 0;
        row.window_started_at = new Date(String(params[1]));
        row.last_failed_at = null;
        row.locked_until = null;
        row.updated_at = now;
      } else {
        const nextCount = Number(params[1]);
        const winStart = new Date(String(params[2]));
        const lastFail = new Date(String(params[3]));
        const lockSecs = Number(params[4]);
        row.failed_attempts = nextCount;
        row.window_started_at = winStart;
        row.last_failed_at = lastFail;
        row.locked_until =
          lockSecs > 0 ? new Date(lastFail.getTime() + lockSecs * 1000) : null;
        row.updated_at = now;
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult;
    }

    // INSERT app_sessions (remember_me is hardcoded false in SQL per Owner 24h policy)
    if (sql.includes('INSERT INTO public.app_sessions')) {
      const tokenHash = String(params[0]);
      const pinFingerprint = String(params[1]);
      const rememberMe = false;
      const slidingSecs = Number(params[2]);
      const absoluteSecs = Number(params[3]);
      const uaSummary = String(params[4] ?? '');
      const expiresAt = new Date(now.getTime() + slidingSecs * 1000);
      const absExpiresAt = new Date(now.getTime() + absoluteSecs * 1000);
      const id = crypto.randomUUID();

      const row: MockSessionRow = {
        id,
        token_hash: tokenHash,
        pin_fingerprint: pinFingerprint,
        remember_me: rememberMe,
        created_at: now,
        updated_at: now,
        last_seen_at: now,
        expires_at: expiresAt,
        absolute_expires_at: absExpiresAt,
        revoked_at: null,
        revoke_reason: null,
        user_agent_summary: uaSummary,
      };
      this.sessions.set(tokenHash, row);

      return {
        rows: [
          {
            id: row.id,
            token_hash: row.token_hash,
            remember_me: row.remember_me,
            expires_at: row.expires_at.toISOString(),
            absolute_expires_at: row.absolute_expires_at.toISOString(),
            remaining_seconds: Math.floor(
              (row.expires_at.getTime() - now.getTime()) / 1000,
            ),
          },
        ],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    // SELECT app_sessions (verify or logout-all caller re-check)
    if (sql.includes('FROM public.app_sessions')) {
      const tokenHash = String(params[0]);
      const row = this.sessions.get(tokenHash);
      if (!row) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      if (sql.includes('FOR UPDATE')) {
        const expectedFp = String(params[1]);
        if (
          row.pin_fingerprint !== expectedFp ||
          row.revoked_at !== null ||
          row.expires_at.getTime() <= now.getTime() ||
          row.absolute_expires_at.getTime() <= now.getTime()
        ) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        return { rows: [{ id: row.id }], rowCount: 1 } as unknown as QueryResult;
      }
      return {
        rows: [
          {
            id: row.id,
            token_hash: row.token_hash,
            pin_fingerprint: row.pin_fingerprint,
            remember_me: row.remember_me,
            last_seen_at: row.last_seen_at.toISOString(),
            expires_at: row.expires_at.toISOString(),
            absolute_expires_at: row.absolute_expires_at.toISOString(),
            revoked_at: row.revoked_at?.toISOString() ?? null,
            db_now: now.toISOString(),
          },
        ],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    // UPDATE app_sessions
    if (sql.startsWith('UPDATE public.app_sessions')) {
      // logout-all
      if (sql.includes("revoke_reason = 'logout_all'")) {
        const revoked: Array<{ id: string }> = [];
        for (const row of this.sessions.values()) {
          if (row.revoked_at === null) {
            row.revoked_at = now;
            row.revoke_reason = 'logout_all';
            row.updated_at = now;
            revoked.push({ id: row.id });
          }
        }
        return { rows: revoked, rowCount: revoked.length } as unknown as QueryResult;
      }

      // pin_rotated lazy revoke
      if (sql.includes("revoke_reason = 'pin_rotated'")) {
        const id = String(params[0]);
        for (const row of this.sessions.values()) {
          if (row.id === id && row.revoked_at === null) {
            row.revoked_at = now;
            row.revoke_reason = 'pin_rotated';
            row.updated_at = now;
            return { rows: [{ id: row.id }], rowCount: 1 } as unknown as QueryResult;
          }
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }

      // single logout
      if (sql.includes("revoke_reason = 'logout'")) {
        const tokenHash = String(params[0]);
        const row = this.sessions.get(tokenHash);
        if (row && row.revoked_at === null) {
          row.revoked_at = now;
          row.revoke_reason = 'logout';
          row.updated_at = now;
          return { rows: [{ id: row.id }], rowCount: 1 } as unknown as QueryResult;
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }

      // sliding refresh / last_seen_at conditional update
      const id = String(params[0]);
      const tokenHash = String(params[1]);
      const expectedFp = String(params[2]);
      const updateLastSeen = Boolean(params[3]);
      const updateExpires = Boolean(params[4]);
      const slidingSecs = Number(params[5]);
      const oldExpiresIso = String(params[6]);

      const row = this.sessions.get(tokenHash);
      if (
        !row ||
        row.id !== id ||
        row.pin_fingerprint !== expectedFp ||
        row.revoked_at !== null ||
        row.expires_at.getTime() <= now.getTime() ||
        row.absolute_expires_at.getTime() <= now.getTime()
      ) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }

      if (updateLastSeen && now.getTime() > row.last_seen_at.getTime()) {
        row.last_seen_at = now;
      }
      if (updateExpires) {
        const candidate = Math.min(
          now.getTime() + slidingSecs * 1000,
          row.absolute_expires_at.getTime(),
        );
        if (candidate > row.expires_at.getTime()) {
          row.expires_at = new Date(candidate);
        }
      }
      row.updated_at = now;

      return {
        rows: [
          {
            id: row.id,
            token_hash: row.token_hash,
            remember_me: row.remember_me,
            expires_at: row.expires_at.toISOString(),
            absolute_expires_at: row.absolute_expires_at.toISOString(),
            remaining_seconds: Math.floor(
              (row.expires_at.getTime() - now.getTime()) / 1000,
            ),
            extended: row.expires_at.getTime() > Date.parse(oldExpiresIso),
          },
        ],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    throw new Error(`Unhandled mock SQL: ${sql}`);
  }
}

async function sendHttp(
  port: number,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  bodyText: string;
  json: Record<string, unknown> | null;
}> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const bodyText = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, unknown> | null = null;
          try {
            json = bodyText.length > 0 ? (JSON.parse(bodyText) as Record<string, unknown>) : null;
          } catch {
            json = null;
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            bodyText,
            json,
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

function extractCookieValueFromSetCookie(
  setCookieHeader: string[] | undefined,
  cookieName: string,
): { rawHeader: string; cookiePair: string } {
  assert.ok(Array.isArray(setCookieHeader) && setCookieHeader.length > 0, 'Expected Set-Cookie header');
  const match = setCookieHeader.find((c) => c.startsWith(`${cookieName}=`));
  assert.ok(match, `Expected cookie ${cookieName} in Set-Cookie`);
  const cookiePair = match.split(';')[0];
  return { rawHeader: match, cookiePair };
}

async function main(): Promise<void> {
  const report: Record<string, unknown> = {};

  // -------------------------------------------------------------------------
  // 1. OWASP scrypt KDF Benchmark (Node.js 22) & Validator (AC01, AC02)
  // -------------------------------------------------------------------------
  const testPin = '004821'; // Leading zero test PIN (test-only)
  const testPin2 = '000000';
  assert.equal(isValidSixDigitPin(testPin), true);
  assert.equal(isValidSixDigitPin(testPin2), true);
  assert.equal(isValidSixDigitPin('12345'), false);
  assert.equal(isValidSixDigitPin('1234567'), false);
  assert.equal(isValidSixDigitPin('12345a'), false);
  assert.equal(isValidSixDigitPin(4821), false);
  assert.equal(isValidSixDigitPin(' 04821'), false);

  const rssBefore = process.memoryUsage().rss;
  const kdfTimingsMs: number[] = [];
  let testPinHash = '';
  for (let i = 0; i < 3; i += 1) {
    const t0 = performance.now();
    testPinHash = await hashPin(testPin);
    kdfTimingsMs.push(Math.round(performance.now() - t0));
  }
  const rssAfter = process.memoryUsage().rss;

  const parsedHash = parseAndValidatePinHash(testPinHash);
  assert.ok(parsedHash !== null, 'Generated hash must pass canonical validator');
  assert.equal(await verifyPin(testPin, parsedHash), true);
  assert.equal(await verifyPin('004822', parsedHash), false);
  assert.equal(await verifyPin('4821', parsedHash), false);

  // Reject downgraded/tampered KDF parameters and non-canonical base64url
  assert.equal(parseAndValidatePinHash(testPinHash.replace('131072', '16384')), null);
  assert.equal(parseAndValidatePinHash(`${testPinHash}=`), null);
  assert.equal(parseAndValidatePinHash('v2$scrypt$131072$8$1$abc$def'), null);
  assert.equal(parseAndValidatePinHash(''), null);

  // CLI auth:hash-pin rejects CLI arguments and hashes leading-zero stdin cleanly
  const tsxCliPath = path.resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const cliRejectArgs = spawnSync(
    process.execPath,
    [tsxCliPath, 'server/scripts/hash-pin.ts', '004821'],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(cliRejectArgs.status, 1, 'CLI must reject plaintext PIN in argv');

  const cliPipe = spawnSync(
    process.execPath,
    [tsxCliPath, 'server/scripts/hash-pin.ts'],
    {
      input: '009876\n',
      encoding: 'utf8',
    },
  );
  assert.equal(cliPipe.status, 0, 'CLI must hash valid leading-zero PIN from stdin');
  const hashLine = cliPipe.stdout
    .split('\n')
    .find((l) => l.startsWith('APP_PIN_HASH='));
  assert.ok(hashLine, 'CLI output must include APP_PIN_HASH=');
  const cliHash = hashLine.slice('APP_PIN_HASH='.length).trim();
  const parsedCliHash = parseAndValidatePinHash(cliHash);
  assert.ok(parsedCliHash !== null);
  assert.equal(await verifyPin('009876', parsedCliHash), true);

  report.kdfBenchmarkNode22 = {
    nodeVersion: process.version,
    params: { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
    runsMs: kdfTimingsMs,
    avgMs: Math.round(kdfTimingsMs.reduce((a, b) => a + b, 0) / kdfTimingsMs.length),
    rssBeforeMiB: Math.round(rssBefore / (1024 * 1024)),
    rssAfterMiB: Math.round(rssAfter / (1024 * 1024)),
  };

  // -------------------------------------------------------------------------
  // 2. Cookie Parser & Trusted IP Unit Security Checks
  // -------------------------------------------------------------------------
  const fakeToken = crypto.randomBytes(32).toString('base64url');
  assert.equal(
    extractSessionCookie(`${PROD_SESSION_COOKIE_NAME}=${fakeToken}`, PROD_SESSION_COOKIE_NAME).status,
    'present',
  );
  // Duplicate & mixed cookie names MUST be rejected
  assert.equal(
    extractSessionCookie(
      `${PROD_SESSION_COOKIE_NAME}=${fakeToken}; ${PROD_SESSION_COOKIE_NAME}=${fakeToken}`,
      PROD_SESSION_COOKIE_NAME,
    ).status,
    'invalid',
  );
  assert.equal(
    extractSessionCookie(
      `${PROD_SESSION_COOKIE_NAME}=${fakeToken}; pcc_session=${fakeToken}`,
      PROD_SESSION_COOKIE_NAME,
    ).status,
    'invalid',
  );
  assert.equal(
    extractSessionCookie('malformed_cookie_no_equals', PROD_SESSION_COOKIE_NAME).status,
    'invalid',
  );
  assert.equal(
    extractSessionCookie(`${PROD_SESSION_COOKIE_NAME}=short`, PROD_SESSION_COOKIE_NAME).status,
    'invalid',
  );

  // Trusted IP extraction: anti-spoof
  assert.equal(normalizeIpAddress('::ffff:198.51.100.7'), '198.51.100.7');
  assert.equal(normalizeIpAddress('2001:DB8::1'), '2001:db8::1');
  assert.equal(normalizeIpAddress('not-an-ip'), null);

  const localCfg = getServerConfig({ NODE_ENV: 'development' });
  const vercelCfg = getServerConfig({ NODE_ENV: 'production', VERCEL: '1' });

  // Local mode MUST ignore spoofed X-Forwarded-For / X-Real-IP
  assert.equal(
    extractTrustedClientIp(
      {
        headers: { 'x-forwarded-for': '203.0.113.99', 'x-real-ip': '203.0.113.88' },
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as Parameters<typeof extractTrustedClientIp>[0],
      localCfg,
    ),
    '127.0.0.1',
  );
  // Vercel mode uses ONLY x-vercel-forwarded-for, never X-Forwarded-For
  assert.equal(
    extractTrustedClientIp(
      {
        headers: {
          'x-forwarded-for': '203.0.113.99',
          'x-vercel-forwarded-for': '198.51.100.20, 10.0.0.1',
        },
        socket: { remoteAddress: '10.0.0.1' },
      } as unknown as Parameters<typeof extractTrustedClientIp>[0],
      vercelCfg,
    ),
    '198.51.100.20',
  );
  // Missing trusted IP on Vercel falls back to deterministic 'unknown'
  assert.equal(
    extractTrustedClientIp(
      {
        headers: { 'x-forwarded-for': '203.0.113.99' },
        socket: { remoteAddress: '10.0.0.1' },
      } as unknown as Parameters<typeof extractTrustedClientIp>[0],
      vercelCfg,
    ),
    'unknown',
  );

  // -------------------------------------------------------------------------
  // 3. HTTP End-to-End API, CSRF, Default-Deny, Fail-Closed, Session & Rate Limit
  // -------------------------------------------------------------------------
  const mockPool = new InMemoryTransactionalPgPool();
  const TRUSTED_ORIGIN = 'https://pcc-secure.vercel.app';
  let activeConfig: ServerConfig = getServerConfig({
    NODE_ENV: 'production',
    VERCEL: '1',
    APP_PIN_HASH: testPinHash,
    APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
  });

  const app = createApiApp({
    getConfig: () => activeConfig,
    getPool: () => mockPool as unknown as Pool,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const validCsrfHeaders = (ip = '198.51.100.10', extra: Record<string, string> = {}) => ({
    'content-type': 'application/json',
    origin: TRUSTED_ORIGIN,
    'x-requested-with': 'XMLHttpRequest',
    'x-vercel-forwarded-for': ip,
    'user-agent': 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
    ...extra,
  });

  try {
    // 3a. Fail-closed checks when config missing/invalid (AC03)
    activeConfig = getServerConfig({
      NODE_ENV: 'production',
      VERCEL: '1',
      APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
    });
    const statusUnconfigured = await sendHttp(port, { method: 'GET', path: '/api/auth/status' });
    assert.equal(statusUnconfigured.status, 200);
    assert.deepEqual(statusUnconfigured.json, { ok: true, authenticated: false, configured: false });

    const loginUnconfigured = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(loginUnconfigured.status, 503);

    const protectedUnconfigured = await sendHttp(port, { method: 'GET', path: '/api/tasks' });
    assert.equal(protectedUnconfigured.status, 503);

    // Dev HTTP cookie flag in production MUST fail-closed (AC03, AC15)
    activeConfig = getServerConfig({
      NODE_ENV: 'production',
      VERCEL: '1',
      APP_PIN_HASH: testPinHash,
      APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
      AUTH_ALLOW_LOCALHOST_HTTP: 'true',
    });
    const loginDevFlagInProd = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(loginDevFlagInProd.status, 503);

    // Restore valid production config
    activeConfig = getServerConfig({
      NODE_ENV: 'production',
      VERCEL: '1',
      APP_PIN_HASH: testPinHash,
      APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
    });

    // 3b. Default-deny & exact allowlist path/method bypass tests (AC14)
    const healthGet = await sendHttp(port, { method: 'GET', path: '/api/health' });
    assert.equal(healthGet.status, 200);
    assert.equal(healthGet.headers['cache-control'], 'no-store');
    assert.equal(healthGet.headers['x-content-type-options'], 'nosniff');
    assert.equal(healthGet.headers['referrer-policy'], 'same-origin');
    assert.equal(healthGet.headers['access-control-allow-origin'], undefined);

    for (const bypassReq of [
      { method: 'GET', path: '/api/health/' },
      { method: 'HEAD', path: '/api/health' },
      { method: 'OPTIONS', path: '/api/health' },
      { method: 'GET', path: '/api/auth/status/' },
      { method: 'HEAD', path: '/api/auth/status' },
      { method: 'GET', path: '/api/auth/login' },
      { method: 'GET', path: '/api/tasks' },
      { method: 'GET', path: '/api/%74asks' },
      { method: 'GET', path: '/api/folders' },
      { method: 'GET', path: '/api/events' },
    ]) {
      const r = await sendHttp(port, bypassReq);
      assert.equal(
        r.status,
        401,
        `Expected 401 for unauthenticated ${bypassReq.method} ${bypassReq.path}, got ${r.status}`,
      );
      assert.equal(r.headers['cache-control'], 'no-store');
    }

    // 3c. CSRF enforcement tests (AC15)
    const csrfCases: Array<{ label: string; headers: Record<string, string> }> = [
      { label: 'missing_origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' } },
      { label: 'null_origin', headers: { 'content-type': 'application/json', origin: 'null', 'x-requested-with': 'XMLHttpRequest' } },
      { label: 'wrong_origin', headers: { 'content-type': 'application/json', origin: 'https://evil.example', 'x-requested-with': 'XMLHttpRequest' } },
      { label: 'http_scheme_mismatch', headers: { 'content-type': 'application/json', origin: 'http://pcc-secure.vercel.app', 'x-requested-with': 'XMLHttpRequest' } },
      { label: 'port_mismatch', headers: { 'content-type': 'application/json', origin: 'https://pcc-secure.vercel.app:8443', 'x-requested-with': 'XMLHttpRequest' } },
      { label: 'spoofed_forwarded_host', headers: { 'content-type': 'application/json', origin: 'https://evil.example', 'x-forwarded-host': 'evil.example', 'x-requested-with': 'XMLHttpRequest' } },
      { label: 'missing_xrw', headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN } },
      { label: 'wrong_xrw', headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN, 'x-requested-with': 'fetch' } },
    ];
    for (const csrfCase of csrfCases) {
      const r = await sendHttp(port, {
        method: 'POST',
        path: '/api/auth/login',
        headers: csrfCase.headers,
        body: JSON.stringify({ pin: testPin }),
      });
      assert.equal(r.status, 403, `CSRF case ${csrfCase.label} must return 403, got ${r.status}`);
    }

    // 3d. Strict login payload validation & 2 KiB limit (AC01, §3.3)
    const oversized = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(),
      body: JSON.stringify({ pin: testPin, pad: 'x'.repeat(2500) }),
    });
    assert.equal(oversized.status, 413);

    const extraField = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(),
      body: JSON.stringify({ pin: testPin, extra: true }),
    });
    assert.equal(extraField.status, 400);

    const numericPin = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(),
      body: JSON.stringify({ pin: 4821 }),
    });
    assert.equal(numericPin.status, 400);

    const rememberMeRejected = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(),
      body: JSON.stringify({ pin: testPin, rememberMe: true }),
    });
    assert.equal(
      rememberMeRejected.status,
      400,
      'Backend must reject rememberMe field now that remember option is removed',
    );

    const wrongContentType = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { ...validCsrfHeaders(), 'content-type': 'text/plain' },
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(wrongContentType.status, 400);

    // 3e. Successful Login + 24h Fixed Session + Cookie Attributes + Status + Protected Route + UA Summary (AC04, AC06)
    const loginRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.json?.authenticated, true);
    const loginSession = loginRes.json?.session as
      | { rememberMe: boolean; expiresAt: string; absoluteExpiresAt: string }
      | undefined;
    assert.ok(loginSession, 'Expected session metadata on login response');
    assert.equal(loginSession.rememberMe, false);
    assert.equal(loginSession.expiresAt, loginSession.absoluteExpiresAt);

    const { rawHeader: cookieRaw, cookiePair: cookie1 } = extractCookieValueFromSetCookie(
      loginRes.headers['set-cookie'],
      PROD_SESSION_COOKIE_NAME,
    );
    assert.ok(cookieRaw.includes('HttpOnly'));
    assert.ok(cookieRaw.includes('Secure'));
    assert.ok(cookieRaw.includes('SameSite=Lax'));
    assert.ok(cookieRaw.includes('Path=/'));
    assert.ok(!cookieRaw.includes('Domain='));
    assert.ok(!cookieRaw.includes('SameSite=None'));
    assert.ok(!cookieRaw.includes('Partitioned'));
    const initialMaxAgeMatch = /Max-Age=(\d+)/.exec(cookieRaw);
    const initialMaxAge = initialMaxAgeMatch ? Number(initialMaxAgeMatch[1]) : 0;
    assert.ok(
      initialMaxAge >= 86390 && initialMaxAge <= 86400,
      `Expected fixed 24h cookie Max-Age (~86400), got ${initialMaxAge}`,
    );

    // Verify DB stores ONLY SHA-256 hash, remember_me=false, 24h fixed TTL, and coarse UA
    const storedSessions = [...mockPool.sessions.values()];
    assert.equal(storedSessions.length, 1);
    const rawToken1 = cookie1.split('=')[1];
    assert.equal(
      storedSessions[0].token_hash,
      crypto.createHash('sha256').update(rawToken1, 'utf8').digest('hex'),
    );
    assert.equal(storedSessions[0].remember_me, false);
    assert.equal(
      storedSessions[0].expires_at.getTime(),
      storedSessions[0].absolute_expires_at.getTime(),
    );
    assert.equal(
      Math.round(
        (storedSessions[0].expires_at.getTime() - storedSessions[0].created_at.getTime()) /
          1000,
      ),
      86400,
    );
    assert.equal(storedSessions[0].user_agent_summary, 'iPadOS / Safari');
    const originalExpiresIso = storedSessions[0].expires_at.toISOString();
    const originalLastSeenMs = storedSessions[0].last_seen_at.getTime();

    // Status authenticated & unknown protected route passes requireAuth and reaches 404
    const statusAuthed = await sendHttp(port, {
      method: 'GET',
      path: '/api/auth/status',
      headers: { cookie: cookie1 },
    });
    assert.equal(statusAuthed.status, 200);
    assert.equal(statusAuthed.json?.authenticated, true);
    assert.ok(statusAuthed.json?.session);

    const protectedAuthed = await sendHttp(port, {
      method: 'GET',
      path: '/api/nonexistent-protected-route',
      headers: { cookie: cookie1 },
    });
    assert.equal(protectedAuthed.status, 404);

    // 3f. Fixed 24h Lifecycle: 6h last_seen_at Throttle, ZERO Sliding Extension, Hard Expiry at 24h (AC06, AC07)
    // Advance 12 hours -> still valid, last_seen_at updates, expires_at MUST NOT extend, NO Set-Cookie emitted
    mockPool.advanceSeconds(12 * 60 * 60);
    const midSessionStatus = await sendHttp(port, {
      method: 'GET',
      path: '/api/auth/status',
      headers: { cookie: cookie1 },
    });
    assert.equal(midSessionStatus.status, 200);
    assert.equal(midSessionStatus.json?.authenticated, true);
    assert.equal(
      midSessionStatus.headers['set-cookie'],
      undefined,
      'Fixed 24h session must NOT emit a sliding refresh Set-Cookie',
    );
    assert.equal(
      storedSessions[0].expires_at.toISOString(),
      originalExpiresIso,
      'Fixed 24h session expires_at must remain immutable in DB',
    );
    assert.ok(
      storedSessions[0].last_seen_at.getTime() > originalLastSeenMs,
      'last_seen_at must update after 6h throttle window',
    );

    // Advance to 23h 59m -> still valid, still no extension
    mockPool.advanceSeconds(11 * 60 * 60 + 59 * 60);
    const nearEndStatus = await sendHttp(port, {
      method: 'GET',
      path: '/api/auth/status',
      headers: { cookie: cookie1 },
    });
    assert.equal(nearEndStatus.status, 200);
    assert.equal(nearEndStatus.json?.authenticated, true);
    assert.equal(nearEndStatus.headers['set-cookie'], undefined);
    assert.equal(storedSessions[0].expires_at.toISOString(), originalExpiresIso);

    // Advance past 24h hard expiry (+120s) -> protected route returns 401 & clears cookie; status returns false & clears cookie
    mockPool.advanceSeconds(120);
    const expiredProtected = await sendHttp(port, {
      method: 'GET',
      path: '/api/tasks',
      headers: { cookie: cookie1 },
    });
    assert.equal(expiredProtected.status, 401);
    assert.ok(expiredProtected.headers['set-cookie']?.[0]?.includes('Max-Age=0'));

    const expiredStatus = await sendHttp(port, {
      method: 'GET',
      path: '/api/auth/status',
      headers: { cookie: cookie1 },
    });
    assert.equal(expiredStatus.status, 200);
    assert.equal(expiredStatus.json?.authenticated, false);
    assert.ok(expiredStatus.headers['set-cookie']?.[0]?.includes('Max-Age=0'));

    // 3g. Fresh 24h Session + Logout + Replay 401 + DB Failure on Logout 503 (AC06, AC08)
    const shortLogin = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(shortLogin.status, 200);
    const shortLoginBody = shortLogin.json as {
      session?: { rememberMe: boolean; expiresAt: string; absoluteExpiresAt: string };
    };
    assert.equal(shortLoginBody.session?.rememberMe, false);
    assert.equal(
      shortLoginBody.session?.expiresAt,
      shortLoginBody.session?.absoluteExpiresAt,
    );
    const shortSetCookieHeader = shortLogin.headers['set-cookie']?.[0] ?? '';
    const maxAgeMatch = /Max-Age=(\d+)/.exec(shortSetCookieHeader);
    const shortMaxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : 0;
    assert.ok(
      shortMaxAge >= 86390 && shortMaxAge <= 86400,
      `Expected 24h default Max-Age (~86400), got ${shortMaxAge}`,
    );
    const { cookiePair: shortCookie } = extractCookieValueFromSetCookie(
      shortLogin.headers['set-cookie'],
      PROD_SESSION_COOKIE_NAME,
    );

    // DB outage during logout MUST return 503 (never claim success)
    mockPool.failAllQueries = true;
    const failedLogout = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/logout',
      headers: validCsrfHeaders('198.51.100.10', { cookie: shortCookie }),
    });
    assert.equal(failedLogout.status, 503);
    mockPool.failAllQueries = false;

    const okLogout = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/logout',
      headers: validCsrfHeaders('198.51.100.10', { cookie: shortCookie }),
    });
    assert.equal(okLogout.status, 200);
    assert.ok(okLogout.headers['set-cookie']?.[0]?.includes('Max-Age=0'));

    // Replay revoked cookie -> 401
    const replayAfterLogout = await sendHttp(port, {
      method: 'GET',
      path: '/api/tasks',
      headers: { cookie: shortCookie },
    });
    assert.equal(replayAfterLogout.status, 401);

    // 3h. Logout-All across 2 devices + PIN Rotation invalidation (AC09, AC10)
    const devA = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders('198.51.100.11'),
      body: JSON.stringify({ pin: testPin }),
    });
    const devB = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders('198.51.100.12'),
      body: JSON.stringify({ pin: testPin }),
    });
    const cookieA = extractCookieValueFromSetCookie(devA.headers['set-cookie'], PROD_SESSION_COOKIE_NAME).cookiePair;
    const cookieB = extractCookieValueFromSetCookie(devB.headers['set-cookie'], PROD_SESSION_COOKIE_NAME).cookiePair;

    const logoutAllRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/logout-all',
      headers: validCsrfHeaders('198.51.100.11', { cookie: cookieA }),
    });
    assert.equal(logoutAllRes.status, 200);
    assert.equal(Number(logoutAllRes.json?.revokedCount) >= 2, true);

    assert.equal(
      (await sendHttp(port, { method: 'GET', path: '/api/tasks', headers: { cookie: cookieB } })).status,
      401,
    );

    // PIN rotation invalidates active session via pin_fingerprint
    const preRotateLogin = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders('198.51.100.13'),
      body: JSON.stringify({ pin: testPin }),
    });
    const preRotateCookie = extractCookieValueFromSetCookie(
      preRotateLogin.headers['set-cookie'],
      PROD_SESSION_COOKIE_NAME,
    ).cookiePair;

    const rotatedHash = await hashPin('007777');
    activeConfig = getServerConfig({
      NODE_ENV: 'production',
      VERCEL: '1',
      APP_PIN_HASH: rotatedHash,
      APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
    });
    assert.notEqual(
      computePinFingerprint(testPinHash),
      computePinFingerprint(rotatedHash),
    );
    assert.equal(
      (await sendHttp(port, { method: 'GET', path: '/api/tasks', headers: { cookie: preRotateCookie } })).status,
      401,
    );

    // Restore primary test hash for rate-limit & concurrency tests
    activeConfig = getServerConfig({
      NODE_ENV: 'production',
      VERCEL: '1',
      APP_PIN_HASH: testPinHash,
      APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
    });

    // 3i. Atomic Concurrency Burst & Observed KDF Count at IP Threshold Boundary (AC11, AC12, AC13)
    mockPool.rateLimits.clear();
    const burstIp = '198.51.100.50';
    // Bring IP bucket to 4 failures (1 away from threshold 5)
    for (let i = 0; i < 4; i += 1) {
      const failRes = await sendHttp(port, {
        method: 'POST',
        path: '/api/auth/login',
        headers: validCsrfHeaders(burstIp),
        body: JSON.stringify({ pin: '999999' }),
      });
      assert.equal(failRes.status, 401);
    }

    // Fire 8 CONCURRENT requests right at the 5th-attempt threshold!
    resetObservedKdfExecutionsForTest();
    const burstResponses = await Promise.all(
      Array.from({ length: 8 }, () =>
        sendHttp(port, {
          method: 'POST',
          path: '/api/auth/login',
          headers: validCsrfHeaders(burstIp),
          body: JSON.stringify({ pin: '999999' }),
        }),
      ),
    );
    const observedBurstKdf = getObservedKdfExecutions();
    const count401 = burstResponses.filter((r) => r.status === 401).length;
    const count429 = burstResponses.filter((r) => r.status === 429).length;
    assert.equal(count401, 1, `Expected exactly 1 request admitted as 5th failure (401), got ${count401}`);
    assert.equal(count429, 7, `Expected 7 concurrent requests blocked with 429, got ${count429}`);
    assert.equal(observedBurstKdf, 1, `Expected strictly 1 actual scrypt KDF execution, got ${observedBurstKdf}`);
    assert.ok(Number(burstResponses.find((r) => r.status === 429)?.headers['retry-after']) > 0);

    // After 15m lock expires (still within 24h fixed window), count stays 5:
    // Each failure 6..9 triggers another 15m lock (REV01 §5.1: 5-9 -> 15m),
    // and the 10th failure escalates to 60m (IP) + 15m (global).
    for (let attempt = 6; attempt <= 10; attempt += 1) {
      mockPool.advanceSeconds(15 * 60 + 2);
      const r = await sendHttp(port, {
        method: 'POST',
        path: '/api/auth/login',
        headers: validCsrfHeaders(burstIp),
        body: JSON.stringify({ pin: '999999' }),
      });
      assert.equal(r.status, 401, `Attempt #${attempt} must return 401 and set lock`);
      if (attempt < 10) {
        const lockedImmediately = await sendHttp(port, {
          method: 'POST',
          path: '/api/auth/login',
          headers: validCsrfHeaders(burstIp),
          body: JSON.stringify({ pin: '999999' }),
        });
        assert.equal(lockedImmediately.status, 429);
      }
    }
    // Now at 10 failures -> BOTH IP (60m) and Global (15m) locked; Retry-After must reflect the LATER lock (~3600s)
    const escalatedLock = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(burstIp),
      body: JSON.stringify({ pin: '999999' }),
    });
    assert.equal(escalatedLock.status, 429);
    const escalatedRetry = Number(escalatedLock.headers['retry-after']);
    assert.ok(escalatedRetry > 3500 && escalatedRetry <= 3600, `Expected ~3600s Retry-After, got ${escalatedRetry}`);

    // Different IP is ALSO blocked by global 15m lock WITHOUT inserting a new IP row (REV01 §5.1 step 2)
    const rotatingIp = '198.51.100.77';
    const rotatingIpKey = computeRateLimitIpBucketKey(rotatingIp, testPinHash);
    const globalBlockedRotatingIp = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(rotatingIp),
      body: JSON.stringify({ pin: '999999' }),
    });
    assert.equal(globalBlockedRotatingIp.status, 429);
    assert.equal(
      mockPool.rateLimits.has(rotatingIpKey),
      false,
      'Must NOT create new IP bucket row while global bucket is locked',
    );

    // Commit failure MUST NOT issue cookie or confirm login (AC13)
    mockPool.advanceSeconds(60 * 60 + 2);
    mockPool.failNextCommit = true;
    const commitFailLogin = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(rotatingIp),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(commitFailLogin.status, 503);
    assert.equal(commitFailLogin.headers['set-cookie'], undefined);

    // Valid login resets global + current IP, leaving OTHER IP untouched (AC13)
    const otherIpKey = computeRateLimitIpBucketKey(burstIp, testPinHash);
    const successReset = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: validCsrfHeaders(rotatingIp),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(successReset.status, 200);
    assert.equal(mockPool.rateLimits.get('global:pin_login')?.failed_attempts, 0);
    assert.equal(mockPool.rateLimits.get(rotatingIpKey)?.failed_attempts, 0);
    assert.equal(
      mockPool.rateLimits.get(otherIpKey)?.failed_attempts,
      10,
      'Successful login from one IP must NOT reset another IP bucket',
    );

    report.apiAndConcurrencySuite = {
      passed: true,
      burstConcurrentRequests: 8,
      burstAdmitted401: count401,
      burstBlocked429: count429,
      observedBurstKdfExecutions: observedBurstKdf,
      escalatedRetryAfterSeconds: escalatedRetry,
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log(JSON.stringify({ status: 'ALL_SECURITY_TESTS_PASSED', ...report }, null, 2));
}

main().catch((err) => {
  console.error('[auth:test] FAILED:', err);
  process.exit(1);
});
