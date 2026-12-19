import { createApiApp } from '../server/app.ts';

/**
 * Vercel Serverless Function entrypoint for all `/api` and `/api/*` routes.
 * Reuses the exact Express security pipeline (headers, CSRF, Auth API, default-deny
 * requireAuth) without starting a listener or exposing SPA fallback on `/api/*`.
 */
const app = createApiApp();

export default app;
