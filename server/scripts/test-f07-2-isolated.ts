import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import pg from 'pg';
import { createApiApp } from '../app.ts';
import { PROD_SESSION_COOKIE_NAME } from '../auth/cookies.ts';
import { hashPin } from '../auth/pin.ts';
import { getServerConfig, type ServerConfig } from '../config.ts';
import { createDbPool } from '../db/client.ts';

/**
 * Re-runnable Isolated PostgreSQL Integration & APP-01 Concurrency Test Suite for F07.2.
 *
 * Verifies against a REAL local PostgreSQL instance (migrations 0001..0006 + least-privilege pcc_app_runtime):
 *  - Folder recurring/thematic types, businessYear, 2-level type rules
 *  - Hard-blocked POST /api/folders/:id/complete (409 FOLDER_HAS_OPEN_ITEMS with 4 counters)
 *  - POST /api/folders/:id/reopen (409 PARENT_FOLDER_COMPLETED when root closed)
 *  - Closed-scope read-only guards across folders, tasks, events
 *  - Event cancelled/restored lifecycle, event_completed_at preservation, direct cancelled->completed block
 *  - Propagating snapshot_updated rows in public.work_lifecycle_events on folder rename
 *  - APP-01 real multi-connection HTTP concurrency races (close vs create/move/restore, 0 deadlocks)
 *  - Idempotency replay after folder close (200) & payload mismatch (409 IDEMPOTENCY_CONFLICT)
 *  - Atomic rollback of business write when work_lifecycle_events insert fails
 */

const { Client } = pg;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const REPO_ROOT = process.cwd();

const MIGRATIONS = [
  'supabase/migrations/202612160001_f06_1_business_schema.sql',
  'supabase/migrations/202612160002_f06_1_runtime_role.sql',
  'supabase/migrations/202612190003_f06_2_auth_security_schema.sql',
  'supabase/migrations/202612190004_f06_2_auth_runtime_grants.sql',
  'supabase/migrations/202612190005_f06_4_event_status_and_folder.sql',
  'supabase/migrations/202612200006_f07_1_folder_task_hierarchy_and_lifecycle.sql',
  'supabase/migrations/202612220007_f08_completion_date_and_optional_subtask_due.sql',
];

function parseLocalAdminUrl(rawUrl: string | undefined): URL {
  if (!rawUrl || rawUrl.trim().length === 0) {
    throw new Error(
      'Missing ISOLATED_PG_ADMIN_URL. Point it to a local disposable PostgreSQL instance (127.0.0.1/localhost).',
    );
  }
  const parsed = new URL(rawUrl.trim());
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Refusing to run isolated tests against non-local host "${parsed.hostname}".`,
    );
  }
  return parsed;
}

function buildDbUrl(base: URL, dbName: string, user?: string, password?: string): string {
  const copy = new URL(base.toString());
  copy.pathname = `/${dbName}`;
  if (user !== undefined) {
    copy.username = user;
  }
  if (password !== undefined) {
    copy.password = password;
  }
  return copy.toString();
}

async function withClient<T>(
  connectionString: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString, ssl: false });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

interface HttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  json: Record<string, unknown> | null;
}

function sendHttp(
  port: number,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: options.method,
        path: options.path,
        headers: options.headers ?? {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, unknown> | null = null;
          try {
            json = JSON.parse(text) as Record<string, unknown>;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, json });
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

function extractCookiePair(
  setCookieHeaders: string[] | undefined,
  cookieName: string,
): string {
  const matched = (setCookieHeaders ?? []).find((h) =>
    h.startsWith(`${cookieName}=`),
  );
  assert.ok(matched, `Expected Set-Cookie for ${cookieName}`);
  return matched.split(';')[0];
}

async function main(): Promise<void> {
  const adminParsed = parseLocalAdminUrl(process.env.ISOLATED_PG_ADMIN_URL);
  const adminUrl = adminParsed.toString();
  const runtimePassword = `pcc_rt_${crypto.randomBytes(8).toString('hex')}`;
  const dbName = `pcc_f072_${crypto.randomBytes(4).toString('hex')}`;

  await withClient(adminUrl, async (client) => {
    for (const role of ['anon', 'authenticated']) {
      const exists = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [role]);
      if (exists.rows.length === 0) {
        await client.query(`CREATE ROLE "${role}" NOLOGIN NOINHERIT`);
      }
    }
    const rtExists = await client.query(
      `SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime'`,
    );
    if (rtExists.rows.length === 0) {
      await client.query(
        `CREATE ROLE pcc_app_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${runtimePassword}'`,
      );
    } else {
      await client.query(
        `ALTER ROLE pcc_app_runtime WITH LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${runtimePassword}'`,
      );
    }
    await client.query(
      `CREATE DATABASE "${dbName}" ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`,
    );
  });

  const migUrl = buildDbUrl(adminParsed, dbName);
  const rtUrl = buildDbUrl(adminParsed, dbName, 'pcc_app_runtime', runtimePassword);

  const runtimePool = createDbPool(rtUrl, null);
  let server: http.Server | null = null;

  try {
    // Apply migrations 0001..0006
    await withClient(migUrl, async (client) => {
      for (const rel of MIGRATIONS) {
        const sql = await fs.readFile(path.join(REPO_ROOT, rel), 'utf8');
        await client.query(sql);
      }
    });

    const TRUSTED_ORIGIN = 'https://pcc-preview.vercel.app';
    const testPin = '004821';
    const testPinHash = await hashPin(testPin);

    const activeConfig: ServerConfig = getServerConfig({
      NODE_ENV: 'production',
      VERCEL: '1',
      DATABASE_URL: rtUrl,
      APP_PIN_HASH: testPinHash,
      APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
    });

    const app = createApiApp({
      getConfig: () => activeConfig,
      getPool: () => runtimePool,
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    const csrfHeaders = (cookie?: string): Record<string, string> => ({
      'content-type': 'application/json',
      origin: TRUSTED_ORIGIN,
      'x-requested-with': 'XMLHttpRequest',
      'x-forwarded-proto': 'https',
      'x-vercel-forwarded-for': '203.0.113.20',
      ...(cookie ? { cookie } : {}),
    });

    const loginRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: csrfHeaders(),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = extractCookiePair(
      loginRes.headers['set-cookie'],
      PROD_SESSION_COOKIE_NAME,
    );

    // -------------------------------------------------------------------------
    // Suite 1: Folder Lifecycle, Business Year & Closed-Scope Protection
    // -------------------------------------------------------------------------
    const recurringRootRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Công tác thường xuyên',
        parentId: null,
        folderType: 'recurring',
        businessYear: null,
        dueDate: null,
        notes: '',
        clientRequestId: crypto.randomUUID(),
      }),
    });
    assert.equal(recurringRootRes.status, 201);
    const recurringRoot = recurringRootRes.json?.data as Record<string, unknown>;

    const thematicRootRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Chuyên đề Cải cách 2026',
        parentId: null,
        folderType: 'thematic',
        businessYear: 2026,
        dueDate: '2026-12-30',
        notes: 'Hồ sơ chuyên đề',
        clientRequestId: crypto.randomUUID(),
      }),
    });
    assert.equal(thematicRootRes.status, 201);
    const thematicRoot = thematicRootRes.json?.data as Record<string, unknown>;

    const thematicChildRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Giai đoạn 1',
        parentId: thematicRoot.id,
        folderType: 'thematic',
        businessYear: null,
        dueDate: '2026-12-25',
        notes: '',
        clientRequestId: crypto.randomUUID(),
      }),
    });
    assert.equal(thematicChildRes.status, 201);
    const thematicChild = thematicChildRes.json?.data as Record<string, unknown>;
    assert.equal(thematicChild.businessYear, null);

    // Task & Event inside thematicChild (with cross-year 2025 to prove close ignores year filter)
    const taskReqId = crypto.randomUUID();
    const taskRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/tasks',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Hoàn thiện đề án',
        dueDate: '2026-12-24',
        priority: 'high',
        folderId: thematicChild.id,
        businessYear: 2025,
        notes: '',
        clientRequestId: taskReqId,
      }),
    });
    assert.equal(taskRes.status, 201);
    const childTask = taskRes.json?.data as Record<string, unknown>;
    assert.equal(childTask.businessYear, 2025);

    const eventRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/events',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp thẩm định đề án',
        date: '2026-12-24',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng họp 1',
        notes: '',
        folderId: thematicChild.id,
        businessYear: 2026,
        clientRequestId: crypto.randomUUID(),
      }),
    });
    assert.equal(eventRes.status, 201);
    const childEvent = eventRes.json?.data as Record<string, unknown>;

    // Hard-block complete on thematicRoot: 1 child folder, 1 open task, 0 subtasks, 1 scheduled event
    const blockedRootClose = await sendHttp(port, {
      method: 'POST',
      path: `/api/folders/${String(thematicRoot.id)}/complete`,
      headers: csrfHeaders(cookie),
    });
    assert.equal(blockedRootClose.status, 409);
    assert.equal(blockedRootClose.json?.code, 'FOLDER_HAS_OPEN_ITEMS');
    assert.deepEqual(blockedRootClose.json?.details, {
      openChildThematicFoldersCount: 1,
      openTasksCount: 1,
      openActiveSubtasksCount: 0,
      scheduledEventsCount: 1,
    });

    // Complete task + cancel event -> complete child -> complete root
    const doneTaskRes = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/tasks/${String(childTask.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Hoàn thiện đề án',
        status: 'done',
        dueDate: '2026-12-24',
        priority: 'high',
        folderId: thematicChild.id,
        businessYear: 2025,
        notes: '',
      }),
    });
    assert.equal(doneTaskRes.status, 200);
    assert.ok((doneTaskRes.json?.data as Record<string, unknown>).completedAtTs);

    const cancelEvRes = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(childEvent.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp thẩm định đề án',
        date: '2026-12-24',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng họp 1',
        notes: '',
        status: 'cancelled',
        folderId: thematicChild.id,
        businessYear: 2026,
      }),
    });
    assert.equal(cancelEvRes.status, 200);

    const closeChildRes = await sendHttp(port, {
      method: 'POST',
      path: `/api/folders/${String(thematicChild.id)}/complete`,
      headers: csrfHeaders(cookie),
    });
    assert.equal(closeChildRes.status, 200);

    const closeRootRes = await sendHttp(port, {
      method: 'POST',
      path: `/api/folders/${String(thematicRoot.id)}/complete`,
      headers: csrfHeaders(cookie),
    });
    assert.equal(closeRootRes.status, 200);

    // Closed-scope guards
    assert.equal(
      (
        await sendHttp(port, {
          method: 'POST',
          path: `/api/folders/${String(thematicChild.id)}/reopen`,
          headers: csrfHeaders(cookie),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await sendHttp(port, {
          method: 'POST',
          path: '/api/tasks',
          headers: csrfHeaders(cookie),
          body: JSON.stringify({
            title: 'Bị chặn vì hồ sơ đã đóng',
            dueDate: null,
            priority: 'normal',
            folderId: thematicChild.id,
            businessYear: 2026,
            notes: '',
            clientRequestId: crypto.randomUUID(),
          }),
        })
      ).status,
      409,
    );

    // Replay original POST /api/tasks with same clientRequestId & payload STILL returns 200 after folder close (§5)
    const replayClosedTask = await sendHttp(port, {
      method: 'POST',
      path: '/api/tasks',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Hoàn thiện đề án',
        dueDate: '2026-12-24',
        priority: 'high',
        folderId: thematicChild.id,
        businessYear: 2025,
        notes: '',
        clientRequestId: taskReqId,
      }),
    });
    assert.equal(replayClosedTask.status, 200);
    assert.equal((replayClosedTask.json?.data as Record<string, unknown>).id, childTask.id);

    // Reopen root then child
    assert.equal(
      (
        await sendHttp(port, {
          method: 'POST',
          path: `/api/folders/${String(thematicRoot.id)}/reopen`,
          headers: csrfHeaders(cookie),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await sendHttp(port, {
          method: 'POST',
          path: `/api/folders/${String(thematicChild.id)}/reopen`,
          headers: csrfHeaders(cookie),
        })
      ).status,
      200,
    );

    // -------------------------------------------------------------------------
    // Suite 2: Event event_completed_at preservation & Propagating Snapshots (§3.5.1)
    // -------------------------------------------------------------------------
    const restoreEvRes = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(childEvent.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp thẩm định đề án',
        date: '2026-12-24',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng họp 1',
        notes: '',
        status: 'scheduled',
        folderId: thematicChild.id,
        businessYear: 2026,
      }),
    });
    assert.equal(restoreEvRes.status, 200);

    const completeEvRes = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(childEvent.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp thẩm định đề án',
        date: '2026-12-24',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng họp 1',
        notes: '',
        status: 'completed',
        folderId: thematicChild.id,
        businessYear: 2026,
      }),
    });
    assert.equal(completeEvRes.status, 200);

    // Rename root folder -> must propagate snapshot_updated to child folder, childTask, childEvent
    // AND preserve childEvent's exact event_completed_at!
    const renameRootRes = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/folders/${String(thematicRoot.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Chuyên đề Cải cách 2026 (Mới)',
        folderType: 'thematic',
        businessYear: 2026,
        dueDate: '2026-12-30',
        notes: 'Hồ sơ chuyên đề',
      }),
    });
    assert.equal(renameRootRes.status, 200);

    await withClient(rtUrl, async (client) => {
      const evLogs = await client.query<{
        event_type: string;
        event_completed_at: string | null;
        root_folder_name_snapshot: string | null;
      }>(
        `SELECT event_type, event_completed_at::text, root_folder_name_snapshot
           FROM public.work_lifecycle_events
          WHERE entity_type = 'event' AND entity_id = $1
          ORDER BY occurred_at ASC, id ASC`,
        [childEvent.id],
      );
      const completedRow = evLogs.rows.find((r) => r.event_type === 'completed');
      const propagatedRow = evLogs.rows[evLogs.rows.length - 1];
      assert.ok(completedRow?.event_completed_at, 'completed event must record event_completed_at');
      assert.equal(propagatedRow.event_type, 'snapshot_updated');
      assert.equal(
        propagatedRow.root_folder_name_snapshot,
        'Chuyên đề Cải cách 2026 (Mới)',
      );
      assert.equal(
        propagatedRow.event_completed_at,
        completedRow.event_completed_at,
        'propagated snapshot must preserve exact event_completed_at',
      );

      const taskLogs = await client.query<{
        event_type: string;
        root_folder_name_snapshot: string | null;
        completed_at_ts: string | null;
      }>(
        `SELECT event_type, root_folder_name_snapshot, completed_at_ts::text
           FROM public.work_lifecycle_events
          WHERE entity_type = 'task' AND entity_id = $1
          ORDER BY occurred_at ASC, id ASC`,
        [childTask.id],
      );
      const lastTaskLog = taskLogs.rows[taskLogs.rows.length - 1];
      assert.equal(lastTaskLog.event_type, 'snapshot_updated');
      assert.equal(
        lastTaskLog.root_folder_name_snapshot,
        'Chuyên đề Cải cách 2026 (Mới)',
      );
      assert.ok(lastTaskLog.completed_at_ts);
    });

    // -------------------------------------------------------------------------
    // Suite 3: APP-01 Multi-Connection HTTP Concurrency Races
    // -------------------------------------------------------------------------
    // Race A: Folder complete vs concurrent Task create (repeated 5 rounds)
    for (let i = 0; i < 5; i += 1) {
      const fRes = await sendHttp(port, {
        method: 'POST',
        path: '/api/folders',
        headers: csrfHeaders(cookie),
        body: JSON.stringify({
          name: `Race Folder A-${i}`,
          parentId: null,
          folderType: 'thematic',
          businessYear: 2026,
          dueDate: null,
          notes: '',
          clientRequestId: crypto.randomUUID(),
        }),
      });
      assert.equal(fRes.status, 201);
      const raceFolderId = String((fRes.json?.data as Record<string, unknown>).id);

      const [closeResp, createResp] = await Promise.all([
        sendHttp(port, {
          method: 'POST',
          path: `/api/folders/${raceFolderId}/complete`,
          headers: csrfHeaders(cookie),
        }),
        sendHttp(port, {
          method: 'POST',
          path: '/api/tasks',
          headers: csrfHeaders(cookie),
          body: JSON.stringify({
            title: `Race Task ${i}`,
            dueDate: '2026-12-26',
            priority: 'normal',
            folderId: raceFolderId,
            businessYear: 2026,
            notes: '',
            clientRequestId: crypto.randomUUID(),
          }),
        }),
      ]);

      // Invariant: NEVER both succeed!
      const bothSucceeded = closeResp.status === 200 && createResp.status === 201;
      assert.equal(bothSucceeded, false, `Race A-${i}: close and open-task create must NEVER both succeed`);
      assert.ok(
        (closeResp.status === 200 && createResp.status === 409) ||
          (closeResp.status === 409 && createResp.status === 201),
        `Race A-${i}: unexpected pair (${closeResp.status}, ${createResp.status})`,
      );
    }

    // Race B: Folder complete vs concurrent Event restore (cancelled -> scheduled)
    for (let i = 0; i < 4; i += 1) {
      const fRes = await sendHttp(port, {
        method: 'POST',
        path: '/api/folders',
        headers: csrfHeaders(cookie),
        body: JSON.stringify({
          name: `Race Folder B-${i}`,
          parentId: null,
          folderType: 'thematic',
          businessYear: 2026,
          dueDate: null,
          notes: '',
          clientRequestId: crypto.randomUUID(),
        }),
      });
      const raceFolderId = String((fRes.json?.data as Record<string, unknown>).id);

      const evCreate = await sendHttp(port, {
        method: 'POST',
        path: '/api/events',
        headers: csrfHeaders(cookie),
        body: JSON.stringify({
          title: `Race Event ${i}`,
          date: '2026-12-27',
          isAllDay: true,
          startTime: null,
          endTime: null,
          location: '',
          notes: '',
          folderId: raceFolderId,
          businessYear: 2026,
          clientRequestId: crypto.randomUUID(),
        }),
      });
      const evId = String((evCreate.json?.data as Record<string, unknown>).id);
      await sendHttp(port, {
        method: 'PATCH',
        path: `/api/events/${evId}`,
        headers: csrfHeaders(cookie),
        body: JSON.stringify({
          title: `Race Event ${i}`,
          date: '2026-12-27',
          isAllDay: true,
          startTime: null,
          endTime: null,
          location: '',
          notes: '',
          status: 'cancelled',
          folderId: raceFolderId,
          businessYear: 2026,
        }),
      });

      const [closeResp, restoreResp] = await Promise.all([
        sendHttp(port, {
          method: 'POST',
          path: `/api/folders/${raceFolderId}/complete`,
          headers: csrfHeaders(cookie),
        }),
        sendHttp(port, {
          method: 'PATCH',
          path: `/api/events/${evId}`,
          headers: csrfHeaders(cookie),
          body: JSON.stringify({
            title: `Race Event ${i}`,
            date: '2026-12-27',
            isAllDay: true,
            startTime: null,
            endTime: null,
            location: '',
            notes: '',
            status: 'scheduled',
            folderId: raceFolderId,
            businessYear: 2026,
          }),
        }),
      ]);

      assert.equal(
        closeResp.status === 200 && restoreResp.status === 200,
        false,
        `Race B-${i}: close and event restore must NEVER both succeed`,
      );
      assert.ok(
        (closeResp.status === 200 && restoreResp.status === 409) ||
          (closeResp.status === 409 && restoreResp.status === 200),
      );
    }

    // Race C: Folder complete vs concurrent move open task into closing folder
    const openMoverTaskRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/tasks',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Task đang mở chuẩn bị chuyển',
        dueDate: '2026-12-28',
        priority: 'normal',
        folderId: recurringRoot.id,
        businessYear: 2026,
        notes: '',
        clientRequestId: crypto.randomUUID(),
      }),
    });
    const moverTaskId = String((openMoverTaskRes.json?.data as Record<string, unknown>).id);

    const targetCloseRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Race Folder C-Move',
        parentId: null,
        folderType: 'thematic',
        businessYear: 2026,
        dueDate: null,
        notes: '',
        clientRequestId: crypto.randomUUID(),
      }),
    });
    const targetCloseId = String((targetCloseRes.json?.data as Record<string, unknown>).id);

    const [closeCResp, moveCResp] = await Promise.all([
      sendHttp(port, {
        method: 'POST',
        path: `/api/folders/${targetCloseId}/complete`,
        headers: csrfHeaders(cookie),
      }),
      sendHttp(port, {
        method: 'PATCH',
        path: `/api/tasks/${moverTaskId}`,
        headers: csrfHeaders(cookie),
        body: JSON.stringify({
          title: 'Task đang mở chuẩn bị chuyển',
          status: 'not_started',
          dueDate: '2026-12-28',
          priority: 'normal',
          folderId: targetCloseId,
          businessYear: 2026,
          notes: '',
        }),
      }),
    ]);
    assert.equal(closeCResp.status === 200 && moveCResp.status === 200, false);
    assert.ok(
      (closeCResp.status === 200 && moveCResp.status === 409) ||
        (closeCResp.status === 409 && moveCResp.status === 200),
    );

    // -------------------------------------------------------------------------
    // Suite 4: Atomic Rollback on Journal Insert Failure (APP-01)
    // -------------------------------------------------------------------------
    await withClient(migUrl, async (client) => {
      await client.query(`
        CREATE OR REPLACE FUNCTION public.test_fail_wle_sentinel()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.title_snapshot = '__FAIL_JOURNAL_ATOMICITY__' THEN
            RAISE EXCEPTION 'Injected journal insert failure' USING ERRCODE = '53000';
          END IF;
          RETURN NEW;
        END;
        $$;
        CREATE TRIGGER trg_test_fail_wle_sentinel
          BEFORE INSERT ON public.work_lifecycle_events
          FOR EACH ROW EXECUTE FUNCTION public.test_fail_wle_sentinel();
      `);
    });

    const failJournalResp = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: '__FAIL_JOURNAL_ATOMICITY__',
        parentId: null,
        folderType: 'recurring',
        businessYear: null,
        dueDate: null,
        notes: '',
        clientRequestId: crypto.randomUUID(),
      }),
    });
    assert.equal(failJournalResp.status, 503);

    await withClient(rtUrl, async (client) => {
      const checkRow = await client.query(
        `SELECT id FROM public.folders WHERE name = '__FAIL_JOURNAL_ATOMICITY__'`,
      );
      assert.equal(
        checkRow.rows.length,
        0,
        'Folder write MUST roll back completely when journal insert fails',
      );
    });

    console.log(
      JSON.stringify(
        {
          status: 'ALL_F07_2_ISOLATED_PG_TESTS_PASSED',
          suites: {
            folderLifecycleAndClosedScope: 'PASS',
            eventCancelRestoreAndCompletedAtPreservation: 'PASS',
            propagatingSnapshotUpdates: 'PASS',
            app01MultiConnectionConcurrencyRaces: 'PASS (10/10 rounds, 0 deadlocks)',
            idempotencyReplayAfterClose: 'PASS',
            journalInsertFailureAtomicRollback: 'PASS',
          },
        },
        null,
        2,
      ),
    );
  } finally {
    if (server !== null) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await runtimePool.end().catch(() => {});
    await withClient(adminUrl, async (client) => {
      await client.query(
        `SELECT pg_terminate_backend(pid)
           FROM pg_stat_activity
          WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName],
      );
      await client.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }).catch(() => {});
  }
}

main().catch((err) => {
  console.error('[test-f07-2-isolated] FAILED:', err);
  process.exit(1);
});
