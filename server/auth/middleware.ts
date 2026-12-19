import type { NextFunction, Request, Response } from 'express';
import type { Pool } from 'pg';
import {
  getServerConfig,
  validateTrustedOriginConfig,
  type ServerConfig,
  type ValidatedTrustedOrigin,
} from '../config.ts';
import { getRuntimeDbPool } from '../db/client.ts';
import {
  buildClearSessionCookieHeader,
  buildSetSessionCookieHeader,
  extractSessionCookie,
  resolveSessionCookiePolicy,
  type SessionCookiePolicy,
} from './cookies.ts';
import {
  computePinFingerprint,
  parseAndValidatePinHash,
  type ParsedPinHash,
} from './pin.ts';
import {
  verifyAndMaybeRefreshSession,
  type VerifiedSessionRecord,
} from './session.ts';

export interface ResolvedAuthRuntimeContext {
  config: ServerConfig;
  parsedPinHash: ParsedPinHash;
  pinFingerprint: string;
  trustedOrigin: ValidatedTrustedOrigin;
}

export interface AuthDependencies {
  getConfig?: () => ServerConfig;
  getPool?: () => Pool;
}

export interface AuthenticatedRequest extends Request {
  authSession?: VerifiedSessionRecord;
  authCookiePolicy?: SessionCookiePolicy;
  authPinFingerprint?: string;
}

export function resolveAuthRuntimeContext(
  config: ServerConfig,
): { ok: true; value: ResolvedAuthRuntimeContext } | { ok: false; reason: string } {
  const originCheck = validateTrustedOriginConfig(config);
  if (!originCheck.ok) {
    return { ok: false, reason: originCheck.reason };
  }

  const parsedPinHash = parseAndValidatePinHash(config.appPinHash);
  if (parsedPinHash === null) {
    return {
      ok: false,
      reason: 'APP_PIN_HASH is missing or does not match approved scrypt format.',
    };
  }

  return {
    ok: true,
    value: {
      config,
      parsedPinHash,
      pinFingerprint: computePinFingerprint(parsedPinHash.raw),
      trustedOrigin: originCheck.value,
    },
  };
}

/**
 * Default-deny authentication guard protecting `/api/auth/logout-all` and every
 * `/api/*` route outside the explicit 4-endpoint public allowlist (REV01 §3.1).
 *
 * Behavior:
 *  - Missing/invalid auth config or DB outage -> 503 Service Unavailable (fail-closed)
 *  - Missing/malformed/expired/revoked/rotated session -> 401 Unauthorized (+ clear cookie)
 *  - Valid session -> attaches `req.authSession`, optionally emits refreshed cookie
 *    ONLY after DB confirmation, and calls `next()`.
 */
export function createRequireAuthMiddleware(deps: AuthDependencies = {}) {
  const getConfig = deps.getConfig ?? (() => getServerConfig());
  const getPool = deps.getPool ?? (() => getRuntimeDbPool());

  return async function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const config = getConfig();
    const ctxResult = resolveAuthRuntimeContext(config);
    if (!ctxResult.ok) {
      res.status(503).json({
        ok: false,
        error: 'Authentication service is not configured.',
      });
      return;
    }

    const { pinFingerprint, trustedOrigin } = ctxResult.value;
    const cookiePolicy = resolveSessionCookiePolicy(config, trustedOrigin, req);
    if (cookiePolicy === null) {
      res.status(503).json({
        ok: false,
        error: 'Secure cookie policy cannot be satisfied for this request.',
      });
      return;
    }

    const parsedCookie = extractSessionCookie(req.headers.cookie, cookiePolicy.name);
    if (parsedCookie.status === 'missing') {
      res.status(401).json({
        ok: false,
        error: 'Authentication required.',
      });
      return;
    }

    if (parsedCookie.status === 'invalid') {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(cookiePolicy));
      res.status(401).json({
        ok: false,
        error: 'Authentication required.',
      });
      return;
    }

    try {
      const pool = getPool();
      const verification = await verifyAndMaybeRefreshSession(
        pool,
        parsedCookie.tokenHash,
        pinFingerprint,
      );

      if (verification.status !== 'valid') {
        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(cookiePolicy));
        res.status(401).json({
          ok: false,
          error: 'Authentication required.',
        });
        return;
      }

      if (verification.refreshedCookieMaxAgeSeconds !== null) {
        res.setHeader(
          'Set-Cookie',
          buildSetSessionCookieHeader(
            cookiePolicy,
            parsedCookie.token,
            verification.refreshedCookieMaxAgeSeconds,
          ),
        );
      }

      req.authSession = verification.session;
      req.authCookiePolicy = cookiePolicy;
      req.authPinFingerprint = pinFingerprint;
      next();
    } catch {
      res.status(503).json({
        ok: false,
        error: 'Authentication service is temporarily unavailable.',
      });
    }
  };
}
