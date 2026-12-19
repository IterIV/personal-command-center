import type { NextFunction, Request, Response } from 'express';
import {
  getServerConfig,
  validateTrustedOriginConfig,
  type ServerConfig,
} from '../config.ts';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const REQUIRED_CSRF_HEADER_NAME = 'x-requested-with';
export const REQUIRED_CSRF_HEADER_VALUE = 'XMLHttpRequest';

export function isUnsafeHttpMethod(method: string): boolean {
  return !SAFE_HTTP_METHODS.has(method.toUpperCase());
}

/**
 * Enforces strict same-origin CSRF protection on all unsafe methods under /api/*:
 *  1. Server-side APP_TRUSTED_ORIGIN must be validly configured (fail-closed 503).
 *  2. Custom header X-Requested-With: XMLHttpRequest is mandatory (403).
 *  3. Request Origin header must be a single exact canonical origin matching
 *     APP_TRUSTED_ORIGIN (exact scheme, host, port). Never trusts Host or
 *     X-Forwarded-Host headers (REV01 §5.3).
 */
export function createSameOriginCsrfMiddleware(
  getConfig: () => ServerConfig = () => getServerConfig(),
) {
  return function enforceSameOriginCsrf(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    if (!isUnsafeHttpMethod(req.method)) {
      next();
      return;
    }

    const config = getConfig();
    const originCheck = validateTrustedOriginConfig(config);
    if (!originCheck.ok) {
      res.status(503).json({
        ok: false,
        error: 'Authentication service is not configured.',
      });
      return;
    }

    const rawXrw = req.headers[REQUIRED_CSRF_HEADER_NAME];
    if (
      typeof rawXrw !== 'string' ||
      rawXrw !== REQUIRED_CSRF_HEADER_VALUE
    ) {
      res.status(403).json({
        ok: false,
        error: 'Cross-site request rejected.',
      });
      return;
    }

    const rawOrigin = req.headers.origin;
    if (
      typeof rawOrigin !== 'string' ||
      rawOrigin.length === 0 ||
      rawOrigin === 'null'
    ) {
      res.status(403).json({
        ok: false,
        error: 'Cross-site request rejected.',
      });
      return;
    }

    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(rawOrigin);
    } catch {
      res.status(403).json({
        ok: false,
        error: 'Cross-site request rejected.',
      });
      return;
    }

    if (
      parsedOrigin.origin !== rawOrigin ||
      parsedOrigin.origin !== originCheck.value.origin
    ) {
      res.status(403).json({
        ok: false,
        error: 'Cross-site request rejected.',
      });
      return;
    }

    next();
  };
}
