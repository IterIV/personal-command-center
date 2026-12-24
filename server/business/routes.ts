import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import type { Pool } from 'pg';
import { buildClearSessionCookieHeader } from '../auth/cookies.ts';
import type { AuthenticatedRequest } from '../auth/middleware.ts';
import { getRuntimeDbPool } from '../db/client.ts';
import {
  BusinessSessionInvalidError,
  completeFolderInDb,
  createEventInDb,
  createFolderInDb,
  createSubtaskInDb,
  createTaskInDb,
  fetchDashboardSnapshot,
  listEvents,
  listFolders,
  listSubtasks,
  listTasks,
  mapPgErrorToBusinessError,
  reopenFolderInDb,
  restoreTaskInDb,
  toggleTaskCompletionInDb,
  updateEventInDb,
  updateFolderInDb,
  updateSubtaskInDb,
  updateTaskInDb,
} from './repository.ts';
import { fetchPeriodicReport, parseReportQuery } from './reports.ts';
import type { SessionWriteContext } from './types.ts';
import {
  normalizeUuid,
  validateCreateEventPayload,
  validateCreateFolderPayload,
  validateCreateSubtaskPayload,
  validateCreateTaskPayload,
  validateUpdateEventPayload,
  validateUpdateFolderPayload,
  validateToggleTaskPayload,
  validateUpdateSubtaskPayload,
  validateUpdateTaskPayload,
} from './validation.ts';

export interface BusinessRouterDependencies {
  getPool?: () => Pool;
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
      code: 'VALIDATION_ERROR',
      error: 'Content-Type must be application/json.',
    });
    return;
  }
  next();
}

function rejectNonEmptyBody(
  req: Request,
  res: Response,
  errorMessage: string,
): boolean {
  if (
    req.body !== undefined &&
    req.body !== null &&
    typeof req.body === 'object' &&
    (Array.isArray(req.body) ||
      Object.keys(req.body as Record<string, unknown>).length > 0)
  ) {
    res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: errorMessage,
    });
    return true;
  }
  return false;
}

function extractSessionWriteContext(
  req: AuthenticatedRequest,
): SessionWriteContext {
  const tokenHash = req.authSession?.tokenHash;
  const pinFingerprint = req.authPinFingerprint;
  if (
    typeof tokenHash !== 'string' ||
    tokenHash.length === 0 ||
    typeof pinFingerprint !== 'string' ||
    pinFingerprint.length === 0
  ) {
    throw new BusinessSessionInvalidError();
  }
  return { tokenHash, pinFingerprint };
}

function sendBusinessError(
  req: AuthenticatedRequest,
  res: Response,
  err: unknown,
): void {
  const mapped = mapPgErrorToBusinessError(err);

  if (mapped instanceof BusinessSessionInvalidError) {
    if (req.authCookiePolicy !== undefined) {
      res.setHeader(
        'Set-Cookie',
        buildClearSessionCookieHeader(req.authCookiePolicy),
      );
    }
    res.status(401).json({
      ok: false,
      code: 'UNAUTHORIZED',
      error: 'Authentication required.',
    });
    return;
  }

  if (mapped !== null) {
    const payload: Record<string, unknown> = {
      ok: false,
      code: mapped.code,
      error: mapped.message,
    };
    if (mapped.details !== undefined) {
      payload.details = mapped.details;
    }
    res.status(mapped.statusCode).json(payload);
    return;
  }

  res.status(503).json({
    ok: false,
    code: 'SERVICE_UNAVAILABLE',
    error: 'Dịch vụ dữ liệu tạm thời không khả dụng.',
  });
}

/**
 * Authenticated Business CRUD API router (F06.3-A REV01 + F07.2 Folder & Event Lifecycle).
 * Must be mounted strictly AFTER `enforceSameOriginCsrf`, `requireAuth`,
 * and `express.json({ limit: '64kb', strict: true })`.
 * Supports SELECT/INSERT/UPDATE only (no DELETE endpoints).
 */
export function createBusinessRouter(
  deps: BusinessRouterDependencies = {},
): Router {
  const router = express.Router({ strict: true, caseSensitive: true });
  const getPool = deps.getPool ?? (() => getRuntimeDbPool());

  // 1. GET /api/dashboard — consistent read-only snapshot + serverToday
  router.get('/dashboard', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const snapshot = await fetchDashboardSnapshot(getPool());
      res.status(200).json({ ok: true, data: snapshot });
    } catch (err) {
      sendBusinessError(req, res, err);
    }
  });

  // 1b. GET /api/reports/summary — periodic report (F07.4, read-only snapshot)
  router.get(
    '/reports/summary',
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const query = parseReportQuery(req.query as Record<string, unknown>);
        const report = await fetchPeriodicReport(getPool(), query);
        res.status(200).json({ ok: true, data: report });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  // 2. Folders: GET, POST, PATCH, POST /:id/complete, POST /:id/reopen
  router.get('/folders', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const folders = await listFolders(getPool());
      res.status(200).json({ ok: true, data: folders });
    } catch (err) {
      sendBusinessError(req, res, err);
    }
  });

  router.post(
    '/folders',
    requireJsonContentType,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = validateCreateFolderPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const result = await createFolderInDb(
          getPool(),
          sessionCtx,
          parsed.value,
        );
        res
          .status(result.created ? 201 : 200)
          .json({ ok: true, data: result.folder });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  router.patch(
    '/folders/:id',
    requireJsonContentType,
    async (req: AuthenticatedRequest, res: Response) => {
      const folderId = normalizeUuid(req.params.id);
      if (folderId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã thư mục không đúng định dạng UUID.',
        });
        return;
      }

      const parsed = validateUpdateFolderPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const updated = await updateFolderInDb(
          getPool(),
          sessionCtx,
          folderId,
          parsed.value,
        );
        res.status(200).json({ ok: true, data: updated });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  router.post(
    '/folders/:id/complete',
    async (req: AuthenticatedRequest, res: Response) => {
      const folderId = normalizeUuid(req.params.id);
      if (folderId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã thư mục không đúng định dạng UUID.',
        });
        return;
      }

      if (
        rejectNonEmptyBody(
          req,
          res,
          'Yêu cầu kết thúc hồ sơ không chấp nhận dữ liệu thân bổ sung.',
        )
      ) {
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const result = await completeFolderInDb(
          getPool(),
          sessionCtx,
          folderId,
        );
        res.status(200).json({ ok: true, data: result.folder });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  router.post(
    '/folders/:id/reopen',
    async (req: AuthenticatedRequest, res: Response) => {
      const folderId = normalizeUuid(req.params.id);
      if (folderId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã thư mục không đúng định dạng UUID.',
        });
        return;
      }

      if (
        rejectNonEmptyBody(
          req,
          res,
          'Yêu cầu mở lại hồ sơ không chấp nhận dữ liệu thân bổ sung.',
        )
      ) {
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const result = await reopenFolderInDb(getPool(), sessionCtx, folderId);
        res.status(200).json({ ok: true, data: result.folder });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  // 3. Tasks: GET /api/tasks, POST /api/tasks, PATCH /api/tasks/:id, POST /api/tasks/:id/toggle
  router.get('/tasks', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const tasks = await listTasks(getPool());
      res.status(200).json({ ok: true, data: tasks });
    } catch (err) {
      sendBusinessError(req, res, err);
    }
  });

  router.post(
    '/tasks',
    requireJsonContentType,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = validateCreateTaskPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const result = await createTaskInDb(getPool(), sessionCtx, parsed.value);
        res
          .status(result.created ? 201 : 200)
          .json({ ok: true, data: result.task });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  router.patch(
    '/tasks/:id',
    requireJsonContentType,
    async (req: AuthenticatedRequest, res: Response) => {
      const taskId = normalizeUuid(req.params.id);
      if (taskId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã công việc không đúng định dạng UUID.',
        });
        return;
      }

      const parsed = validateUpdateTaskPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const updated = await updateTaskInDb(
          getPool(),
          sessionCtx,
          taskId,
          parsed.value,
        );
        res.status(200).json({ ok: true, data: updated });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  router.post(
    '/tasks/:id/toggle',
    async (req: AuthenticatedRequest, res: Response) => {
      const taskId = normalizeUuid(req.params.id);
      if (taskId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã công việc không đúng định dạng UUID.',
        });
        return;
      }

      // F08 R17.3: optional { completed, completedOn }; empty body = legacy invert.
      const toggleParsed = validateToggleTaskPayload(req.body);
      if (!toggleParsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: toggleParsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const updated = await toggleTaskCompletionInDb(
          getPool(),
          sessionCtx,
          taskId,
          toggleParsed.value,
        );
        res.status(200).json({ ok: true, data: updated });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  router.post(
    '/tasks/:id/restore',
    async (req: AuthenticatedRequest, res: Response) => {
      const taskId = normalizeUuid(req.params.id);
      if (taskId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã công việc không đúng định dạng UUID.',
        });
        return;
      }

      if (
        rejectNonEmptyBody(
          req,
          res,
          'Yêu cầu khôi phục công việc không chấp nhận dữ liệu thân bổ sung.',
        )
      ) {
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const result = await restoreTaskInDb(getPool(), sessionCtx, taskId);
        res.status(200).json({ ok: true, data: result.task });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  // 3b. Subtasks: GET /api/subtasks, POST /api/tasks/:taskId/subtasks, PATCH /api/subtasks/:id
  router.get('/subtasks', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const subtasks = await listSubtasks(getPool());
      res.status(200).json({ ok: true, data: subtasks });
    } catch (err) {
      sendBusinessError(req, res, err);
    }
  });

  router.post(
    '/tasks/:taskId/subtasks',
    requireJsonContentType,
    async (req: AuthenticatedRequest, res: Response) => {
      const taskId = normalizeUuid(req.params.taskId);
      if (taskId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã công việc lớn không đúng định dạng UUID.',
        });
        return;
      }

      const parsed = validateCreateSubtaskPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const result = await createSubtaskInDb(
          getPool(),
          sessionCtx,
          taskId,
          parsed.value,
        );
        res
          .status(result.created ? 201 : 200)
          .json({ ok: true, data: result.data });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  router.patch(
    '/subtasks/:id',
    requireJsonContentType,
    async (req: AuthenticatedRequest, res: Response) => {
      const subtaskId = normalizeUuid(req.params.id);
      if (subtaskId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã công việc con không đúng định dạng UUID.',
        });
        return;
      }

      const parsed = validateUpdateSubtaskPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const updated = await updateSubtaskInDb(
          getPool(),
          sessionCtx,
          subtaskId,
          parsed.value,
        );
        res.status(200).json({ ok: true, data: updated });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  // 4. Events: GET /api/events, POST /api/events, PATCH /api/events/:id
  router.get('/events', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const events = await listEvents(getPool());
      res.status(200).json({ ok: true, data: events });
    } catch (err) {
      sendBusinessError(req, res, err);
    }
  });

  router.post(
    '/events',
    requireJsonContentType,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = validateCreateEventPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const result = await createEventInDb(
          getPool(),
          sessionCtx,
          parsed.value,
        );
        res
          .status(result.created ? 201 : 200)
          .json({ ok: true, data: result.event });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  router.patch(
    '/events/:id',
    requireJsonContentType,
    async (req: AuthenticatedRequest, res: Response) => {
      const eventId = normalizeUuid(req.params.id);
      if (eventId === null) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Mã sự kiện không đúng định dạng UUID.',
        });
        return;
      }

      const parsed = validateUpdateEventPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error,
        });
        return;
      }

      try {
        const sessionCtx = extractSessionWriteContext(req);
        const updated = await updateEventInDb(
          getPool(),
          sessionCtx,
          eventId,
          parsed.value,
        );
        res.status(200).json({ ok: true, data: updated });
      } catch (err) {
        sendBusinessError(req, res, err);
      }
    },
  );

  return router;
}
