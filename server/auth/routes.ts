import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import { getServerConfig } from '../config.ts';
import { getRuntimeDbPool } from '../db/client.ts';
import {
  buildClearSessionCookieHeader,
  buildSetSessionCookieHeader,
  extractSessionCookie,
  resolveSessionCookiePolicy,
} from './cookies.ts';
import {
  createRequireAuthMiddleware,
  resolveAuthRuntimeContext,
  type AuthDependencies,
  type AuthenticatedRequest,
} from './middleware.ts';
import { isValidSixDigitPin, verifyPin } from './pin.ts';
import {
  executeAtomicPinLogin,
  extractTrustedClientIp,
} from './rateLimit.ts';
import {
  revokeAllActiveSessions,
  revokeSingleSession,
  summarizeUserAgent,
  verifyAndMaybeRefreshSession,
  type PublicSessionInfo,
} from './session.ts';

export interface AuthRouterDependencies extends AuthDependencies {
  verifyPinFn?: typeof verifyPin;
}

const ALLOWED_LOGIN_FIELDS = new Set(['pin']);

function toPublicSessionInfo(session: {
  expiresAt: string;
  absoluteExpiresAt: string;
  rememberMe: boolean;
}): PublicSessionInfo {
  return {
    expiresAt: session.expiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    rememberMe: session.rememberMe,
  };
}

function validateStrictLoginPayload(
  body: unknown,
): { ok: true; pin: string } | { ok: false } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false };
  }

  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_LOGIN_FIELDS.has(key)) {
      return { ok: false };
    }
  }

  if (!isValidSixDigitPin(record.pin)) {
    return { ok: false };
  }

  return { ok: true, pin: record.pin };
}

function requireJsonContentType(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const contentType = req.headers['content-type'];
  if (
    typeof contentType !== 'string' ||
    !contentType.toLowerCase().startsWith('application/json')
  ) {
    res.status(400).json({
      ok: false,
      error: 'Content-Type must be application/json.',
    });
    return;
  }
  next();
}

/**
 * Auth API router implementing F06.2-A REV01 §3.2:
 *  - GET  /status     (public)
 *  - POST /login      (public, CSRF-checked, strict 2 KiB JSON limit)
 *  - POST /logout     (public idempotent, CSRF-checked)
 *  - POST /logout-all (requireAuth, CSRF-checked)
 */
export function createAuthRouter(deps: AuthRouterDependencies = {}): Router {
  const router = express.Router();
  const getConfig = deps.getConfig ?? (() => getServerConfig());
  const getPool = deps.getPool ?? (() => getRuntimeDbPool());
  const requireAuth = createRequireAuthMiddleware({ getConfig, getPool });

  const loginJsonParser = express.json({
    limit: '2kb',
    strict: true,
    type: 'application/json',
  });

  // 1. GET /api/auth/status (public allowlist)
  router.get('/status', async (req: Request, res: Response) => {
    const config = getConfig();
    const ctxResult = resolveAuthRuntimeContext(config);
    if (!ctxResult.ok) {
      res.status(200).json({
        ok: true,
        authenticated: false,
        configured: false,
      });
      return;
    }

    const { pinFingerprint, trustedOrigin } = ctxResult.value;
    const cookiePolicy = resolveSessionCookiePolicy(config, trustedOrigin, req);
    if (cookiePolicy === null) {
      res.status(200).json({
        ok: true,
        authenticated: false,
        configured: false,
      });
      return;
    }

    const parsedCookie = extractSessionCookie(req.headers.cookie, cookiePolicy.name);
    if (parsedCookie.status === 'missing') {
      res.status(200).json({
        ok: true,
        authenticated: false,
        configured: true,
      });
      return;
    }

    if (parsedCookie.status === 'invalid') {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(cookiePolicy));
      res.status(200).json({
        ok: true,
        authenticated: false,
        configured: true,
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
        res.status(200).json({
          ok: true,
          authenticated: false,
          configured: true,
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

      res.status(200).json({
        ok: true,
        authenticated: true,
        configured: true,
        session: toPublicSessionInfo(verification.session),
      });
    } catch {
      // Fail-closed on DB/infrastructure error: never guess unauthenticated or valid
      res.status(503).json({
        ok: false,
        error: 'Authentication service is temporarily unavailable.',
      });
    }
  });

  // 2. POST /api/auth/login (public allowlist; CSRF already checked upstream)
  router.post(
    '/login',
    (req: Request, res: Response, next: NextFunction) => {
      const config = getConfig();
      const ctxResult = resolveAuthRuntimeContext(config);
      if (!ctxResult.ok) {
        res.status(503).json({
          ok: false,
          error: 'Authentication service is not configured.',
        });
        return;
      }
      const cookiePolicy = resolveSessionCookiePolicy(
        config,
        ctxResult.value.trustedOrigin,
        req,
      );
      if (cookiePolicy === null) {
        res.status(503).json({
          ok: false,
          error: 'Secure cookie policy cannot be satisfied for this request.',
        });
        return;
      }
      next();
    },
    requireJsonContentType,
    loginJsonParser,
    async (req: Request, res: Response) => {
      const payload = validateStrictLoginPayload(req.body);
      if (!payload.ok) {
        res.status(400).json({
          ok: false,
          error: 'PIN must be a 6-digit string.',
        });
        return;
      }

      const config = getConfig();
      const ctxResult = resolveAuthRuntimeContext(config);
      if (!ctxResult.ok) {
        res.status(503).json({
          ok: false,
          error: 'Authentication service is not configured.',
        });
        return;
      }

      const { parsedPinHash, trustedOrigin } = ctxResult.value;
      const cookiePolicy = resolveSessionCookiePolicy(config, trustedOrigin, req);
      if (cookiePolicy === null) {
        res.status(503).json({
          ok: false,
          error: 'Secure cookie policy cannot be satisfied for this request.',
        });
        return;
      }

      // If the browser already holds a valid-format session cookie, revoke it
      // atomically inside the login transaction when creating the fresh session.
      const existingCookie = extractSessionCookie(
        req.headers.cookie,
        cookiePolicy.name,
      );
      const previousTokenHashToRevoke =
        existingCookie.status === 'present' ? existingCookie.tokenHash : null;

      let pool;
      try {
        pool = getPool();
      } catch {
        res.status(503).json({
          ok: false,
          error: 'Authentication service is temporarily unavailable.',
        });
        return;
      }

      const normalizedIp = extractTrustedClientIp(req, config);
      const userAgentSummary = summarizeUserAgent(req.headers['user-agent']);

      const result = await executeAtomicPinLogin({
        pool,
        pin: payload.pin,
        parsedPinHash,
        normalizedIp,
        userAgentSummary,
        previousTokenHashToRevoke,
        verifyPinFn: deps.verifyPinFn,
      });

      if (result.outcome === 'locked') {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
        res.status(429).json({
          ok: false,
          error: 'Too many failed attempts. Please try again later.',
          retryAfterSeconds: result.retryAfterSeconds,
        });
        return;
      }

      if (result.outcome === 'invalid_pin') {
        res.status(401).json({
          ok: false,
          error: 'Invalid PIN.',
        });
        return;
      }

      if (result.outcome === 'unavailable') {
        res.status(503).json({
          ok: false,
          error: 'Authentication service is temporarily unavailable.',
        });
        return;
      }

      res.setHeader(
        'Set-Cookie',
        buildSetSessionCookieHeader(
          cookiePolicy,
          result.rawToken,
          result.session.remainingSeconds,
        ),
      );
      res.status(200).json({
        ok: true,
        authenticated: true,
        session: toPublicSessionInfo(result.session),
      });
    },
  );

  // 3. POST /api/auth/logout (public idempotent; CSRF checked upstream)
  router.post('/logout', async (req: Request, res: Response) => {
    const config = getConfig();
    const ctxResult = resolveAuthRuntimeContext(config);
    if (!ctxResult.ok) {
      res.status(503).json({
        ok: false,
        error: 'Authentication service is not configured.',
      });
      return;
    }

    const cookiePolicy = resolveSessionCookiePolicy(
      config,
      ctxResult.value.trustedOrigin,
      req,
    );
    if (cookiePolicy === null) {
      res.status(503).json({
        ok: false,
        error: 'Secure cookie policy cannot be satisfied for this request.',
      });
      return;
    }

    const parsedCookie = extractSessionCookie(req.headers.cookie, cookiePolicy.name);

    if (parsedCookie.status === 'present') {
      try {
        const pool = getPool();
        await revokeSingleSession(pool, parsedCookie.tokenHash);
      } catch {
        // REV01 §1.3 & §3.2: never claim logout succeeded when DB revocation failed
        res.status(503).json({
          ok: false,
          error: 'Unable to confirm session revocation. Please retry.',
        });
        return;
      }
    }

    res.setHeader('Set-Cookie', buildClearSessionCookieHeader(cookiePolicy));
    res.status(200).json({
      ok: true,
      authenticated: false,
    });
  });

  // 4. POST /api/auth/logout-all (protected by requireAuth; CSRF checked upstream)
  router.post(
    '/logout-all',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const session = req.authSession;
      const cookiePolicy = req.authCookiePolicy;
      const pinFingerprint = req.authPinFingerprint;

      if (!session || !cookiePolicy || !pinFingerprint) {
        res.status(401).json({
          ok: false,
          error: 'Authentication required.',
        });
        return;
      }

      try {
        const pool = getPool();
        const result = await revokeAllActiveSessions(
          pool,
          session.tokenHash,
          pinFingerprint,
        );

        if (result.status !== 'revoked') {
          res.setHeader('Set-Cookie', buildClearSessionCookieHeader(cookiePolicy));
          res.status(401).json({
            ok: false,
            error: 'Authentication required.',
          });
          return;
        }

        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(cookiePolicy));
        res.status(200).json({
          ok: true,
          revokedCount: result.revokedCount,
        });
      } catch {
        res.status(503).json({
          ok: false,
          error: 'Unable to confirm global session revocation. Please retry.',
        });
      }
    },
  );

  return router;
}
