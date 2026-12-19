import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import { getServerConfig } from './config.ts';
import { createSameOriginCsrfMiddleware } from './auth/csrf.ts';
import {
  createRequireAuthMiddleware,
  type AuthDependencies,
} from './auth/middleware.ts';
import {
  createAuthRouter,
  type AuthRouterDependencies,
} from './auth/routes.ts';
import {
  createBusinessRouter,
  type BusinessRouterDependencies,
} from './business/routes.ts';

export interface ApiAppDependencies
  extends AuthRouterDependencies,
    AuthDependencies,
    BusinessRouterDependencies {}

/**
 * Decoupled Express API application factory (F06.1 + F06.2-A REV01 §3.1–3.3).
 * Kept independent from Vite middleware and HTTP listener so the same API
 * boundary can run under Node/Cloud Run (server.ts) or Vercel Functions later.
 *
 * Middleware order:
 *  1. Security headers on `/api` before body parsing and error handling
 *  2. Exact public allowlist #1: `GET /api/health` (not HEAD/trailing slash)
 *  3. Strict same-origin CSRF enforcement on all unsafe methods under `/api`
 *  4. Strict `/api/auth` router (`GET /status`, `POST /login` [2 KiB], `POST /logout`,
 *     and `requireAuth`-protected `POST /logout-all`)
 *  5. Global default-deny `requireAuth` guard for ALL remaining `/api/*` routes
 *  6. 64 KiB strict JSON parser + authenticated Business CRUD router (F06.3)
 *  7. Authenticated 404 catch-all & safe JSON error handler (never SPA fallback)
 */
export function createApiApp(deps: ApiAppDependencies = {}): Express {
  const app = express();
  const getConfig = deps.getConfig ?? (() => getServerConfig());
  const initialConfig = getConfig();

  app.disable('x-powered-by');
  app.set('strict routing', true);
  app.set('case sensitive routing', true);
  // Configure trust proxy strictly by verified deployment topology (REV01 §3.3)
  app.set('trust proxy', initialConfig.isVercelRuntime ? 1 : false);

  // 1. Security headers applied to all /api responses (including errors) before parsing
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // 2. Public allowlist #1: exact `GET /api/health` only (no HEAD/POST/trailing slash bypass)
  app.use('/api/health', (req: Request, res: Response, next: NextFunction) => {
    const rawPath = req.originalUrl.split('?')[0];
    if (req.method === 'GET' && rawPath === '/api/health') {
      res.status(200).json({
        ok: true,
        service: 'personal-command-center',
        status: 'healthy',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    next();
  });

  // 3. Enforce same-origin CSRF on all unsafe HTTP methods across /api/*
  const enforceCsrf = createSameOriginCsrfMiddleware(getConfig);
  app.use('/api', enforceCsrf);

  // 4. Auth endpoints with strict exact method + path matching (no HEAD/trailing slash bypass)
  const authRouter = createAuthRouter(deps);
  app.use('/api/auth', (req: Request, res: Response, next: NextFunction) => {
    const rawPath = req.originalUrl.split('?')[0];
    const isExactPublicAuthRoute =
      (req.method === 'GET' && rawPath === '/api/auth/status') ||
      (req.method === 'POST' && rawPath === '/api/auth/login') ||
      (req.method === 'POST' && rawPath === '/api/auth/logout');
    const isExactProtectedLogoutAll =
      req.method === 'POST' && rawPath === '/api/auth/logout-all';

    if (isExactPublicAuthRoute || isExactProtectedLogoutAll) {
      authRouter(req, res, next);
      return;
    }
    next();
  });

  // 5. Global default-deny authentication guard for EVERY remaining /api/* route
  const requireAuth = createRequireAuthMiddleware(deps);
  app.use('/api', requireAuth);

  // 6. Standard 64 KiB strict JSON body parser & authenticated Business CRUD APIs (F06.3)
  app.use('/api', express.json({ limit: '64kb', strict: true }));
  const businessRouter = createBusinessRouter(deps);
  app.use('/api', businessRouter);

  // 7. Authenticated catch-all 404 (never SPA fallback; rejects DELETE/unknown paths)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      ok: false,
      error: 'Endpoint not found.',
    });
  });

  // 8. Centralized safe error handler: never expose stack traces, SQL errors, or secrets
  app.use(
    (
      err: unknown,
      _req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }

      if (typeof err === 'object' && err !== null) {
        const status =
          'status' in err ? (err as { status?: unknown }).status : undefined;
        const type =
          'type' in err ? (err as { type?: unknown }).type : undefined;

        if (status === 413 || type === 'entity.too.large') {
          res.status(413).json({
            ok: false,
            error: 'Request payload is too large.',
          });
          return;
        }

        if (status === 400) {
          res.status(400).json({
            ok: false,
            error: 'Invalid request payload.',
          });
          return;
        }
      }

      res.status(500).json({
        ok: false,
        error: 'Internal server error.',
      });
    },
  );

  return app;
}
