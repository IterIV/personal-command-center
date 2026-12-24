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
 * Isolated PostgreSQL integration suite for F07.3 (Subtasks T1–T8, R03/R04/R08/R09/R10, journal).
 *
 * Runs only against a LOCAL disposable PostgreSQL (ISOLATED_PG_ADMIN_URL on 127.0.0.1/localhost).
 * Every business write goes through the real HTTP stack as role pcc_app_runtime.
 * Journal assertions read work_lifecycle_events through the admin connection.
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
    throw new Error('Missing ISOLATED_PG_ADMIN_URL (local disposable PostgreSQL only).');
  }
  const parsed = new URL(rawUrl.trim());
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`Refusing to run against non-local host "${parsed.hostname}".`);
  }
  return parsed;
}

function buildDbUrl(base: URL, dbName: string, user?: string, password?: string): string {
  const copy = new URL(base.toString());
  copy.pathname = `/${dbName}`;
  if (user !== undefined) copy.username = user;
  if (password !== undefined) copy.password = password;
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
  json: Record<string, any> | null;
}

function sendHttp(
  port: number,
  options: { method: string; path: string; headers?: Record<string, string>; body?: string },
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method: options.method, path: options.path, headers: options.headers ?? {} },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, any> | null = null;
          try {
            json = JSON.parse(text) as Record<string, any>;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, json });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

function extractCookiePair(setCookieHeaders: string[] | undefined, cookieName: string): string {
  const matched = (setCookieHeaders ?? []).find((h) => h.startsWith(`${cookieName}=`));
  assert.ok(matched, `Expected Set-Cookie for ${cookieName}`);
  return matched.split(';')[0];
}

async function main(): Promise<void> {
  const adminParsed = parseLocalAdminUrl(process.env.ISOLATED_PG_ADMIN_URL);
  const adminUrl = adminParsed.toString();
  const runtimePassword = `pcc_rt_${crypto.randomBytes(8).toString('hex')}`;
  const dbName = `pcc_f073_${crypto.randomBytes(4).toString('hex')}`;

  await withClient(adminUrl, async (client) => {
    for (const role of ['anon', 'authenticated']) {
      const exists = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [role]);
      if (exists.rows.length === 0) await client.query(`CREATE ROLE "${role}" NOLOGIN NOINHERIT`);
    }
    const rtExists = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime'`);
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
  const checks: Record<string, string> = {};

  try {
    await withClient(migUrl, async (client) => {
      for (const rel of MIGRATIONS) {
        await client.query(await fs.readFile(path.join(REPO_ROOT, rel), 'utf8'));
      }
    });

    const TRUSTED_ORIGIN = 'https://pcc-preview.vercel.app';
    const testPin = '004821';
    const activeConfig: ServerConfig = getServerConfig({
      NODE_ENV: 'production',
      VERCEL: '1',
      DATABASE_URL: rtUrl,
      APP_PIN_HASH: await hashPin(testPin),
      APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
    });
    const app = createApiApp({ getConfig: () => activeConfig, getPool: () => runtimePool });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    const csrf = (cookie?: string): Record<string, string> => ({
      'content-type': 'application/json',
      origin: TRUSTED_ORIGIN,
      'x-requested-with': 'XMLHttpRequest',
      'x-forwarded-proto': 'https',
      'x-vercel-forwarded-for': '203.0.113.30',
      ...(cookie ? { cookie } : {}),
    });

    const login = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: csrf(),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(login.status, 200);
    const cookie = extractCookiePair(login.headers['set-cookie'], PROD_SESSION_COOKIE_NAME);

    const post = (p: string, body: unknown) =>
      sendHttp(port, { method: 'POST', path: p, headers: csrf(cookie), body: JSON.stringify(body) });
    const patch = (p: string, body: unknown) =>
      sendHttp(port, { method: 'PATCH', path: p, headers: csrf(cookie), body: JSON.stringify(body) });
    const postEmpty = (p: string) =>
      sendHttp(port, { method: 'POST', path: p, headers: csrf(cookie), body: '' });

    // PATCH /api/tasks/:id is a full-replace contract (F06.3-A): always send mandatory fields.
    const taskPatch = (status: string) =>
      patch(`/api/tasks/${taskId}`, {
        title: 'Công việc lớn F07.3',
        status,
        priority: 'normal',
        dueDate: '2026-12-30',
        folderId,
        businessYear: 2026,
        notes: '',
      });

    const journalCount = async (sql: string, params: unknown[] = []): Promise<number> =>
      withClient(migUrl, async (c) => Number((await c.query(sql, params)).rows[0].n));

    // Fixture: thematic root (2026) → task in it
    const folderRes = await post('/api/folders', {
      name: 'Hồ sơ F07.3',
      parentId: null,
      folderType: 'thematic',
      businessYear: 2026,
      dueDate: '2026-12-31',
      notes: '',
      clientRequestId: crypto.randomUUID(),
    });
    assert.equal(folderRes.status, 201);
    const folderId = folderRes.json!.data.id as string;

    const taskRes = await post('/api/tasks', {
      title: 'Công việc lớn F07.3',
      folderId,
      businessYear: 2026,
      dueDate: '2026-12-30',
      priority: 'normal',
      notes: '',
      clientRequestId: crypto.randomUUID(),
    });
    assert.equal(taskRes.status, 201, JSON.stringify(taskRes.json));
    const taskId = taskRes.json!.data.id as string;

    // F08 R17.5 (supersedes R10): subtask due_date is OPTIONAL; a malformed date is still rejected.
    const badDue = await post(`/api/tasks/${taskId}/subtasks`, {
      title: 'Hạn sai định dạng',
      dueDate: '22/12/2026',
      clientRequestId: crypto.randomUUID(),
    });
    assert.equal(badDue.status, 400, 'malformed dueDate must be rejected');
    checks['F08_R17_5_SUBTASK_BAD_DUE_DATE_REJECTED_API'] = 'PASS';

    // Create s1, s2
    const s1Res = await post(`/api/tasks/${taskId}/subtasks`, {
      title: 'Việc con 1',
      dueDate: '2026-12-22',
      notes: '',
      clientRequestId: crypto.randomUUID(),
    });
    assert.equal(s1Res.status, 201, JSON.stringify(s1Res.json));
    const s1 = s1Res.json!.data.subtask.id as string;
    const s2Res = await post(`/api/tasks/${taskId}/subtasks`, {
      title: 'Việc con 2',
      dueDate: '2026-12-23',
      notes: '',
      clientRequestId: crypto.randomUUID(),
    });
    assert.equal(s2Res.status, 201);
    const s2 = s2Res.json!.data.subtask.id as string;

    // Idempotent replay of create (same clientRequestId) -> 200 with same subtask id
    const replayId = crypto.randomUUID();
    const r1 = await post(`/api/tasks/${taskId}/subtasks`, {
      title: 'Replay',
      dueDate: '2026-12-24',
      notes: '',
      clientRequestId: replayId,
    });
    const r2 = await post(`/api/tasks/${taskId}/subtasks`, {
      title: 'Replay',
      dueDate: '2026-12-24',
      notes: '',
      clientRequestId: replayId,
    });
    assert.equal(r1.status, 201);
    assert.equal(r2.status, 200);
    assert.equal(r2.json!.data.subtask.id, r1.json!.data.subtask.id);
    const s3 = r1.json!.data.subtask.id as string;
    checks['AC-CV-03_CREATE_IDEMPOTENT'] = 'PASS';

    // T5 / R08: manual done with open subtasks -> 409
    const t5 = await taskPatch('done');
    assert.equal(t5.status, 409, JSON.stringify(t5.json));
    assert.equal(t5.json!.code, 'TASK_HAS_OPEN_SUBTASKS');
    checks['AC-R08_TASK_HAS_OPEN_SUBTASKS'] = 'PASS';

    // T1: s1 done → parent becomes in_progress (0 < done < active)
    const t1 = await patch(`/api/subtasks/${s1}`, { status: 'done' });
    assert.equal(t1.status, 200);
    assert.equal(t1.json!.data.parentTask.status, 'in_progress');
    // Spec §3.3 (T1): auto-transition sets previous_status = 'in_progress' (never 'done'/'cancelled')
    assert.equal(t1.json!.data.parentTask.previousStatus, 'in_progress');
    assert.ok(t1.json!.data.subtask.completedAt, 'completedAt must be set on done');
    checks['AC-CV-03_SERVER_COMPLETED_AT'] = 'PASS';

    // T1b: retry with the same target status is a no-op (200, no journal row)
    const jBefore = await journalCount(
      `SELECT count(*)::int AS n FROM public.work_lifecycle_events WHERE entity_type = 'subtask' AND entity_id = $1`,
      [s1],
    );
    const t1b = await patch(`/api/subtasks/${s1}`, { status: 'done' });
    assert.equal(t1b.status, 200);
    assert.equal(t1b.json!.data.subtask.status, 'done');
    const jAfter = await journalCount(
      `SELECT count(*)::int AS n FROM public.work_lifecycle_events WHERE entity_type = 'subtask' AND entity_id = $1`,
      [s1],
    );
    assert.equal(jAfter, jBefore, 'T1b retry must not write journal rows');
    checks['T1b_IDEMPOTENT_RETRY_NO_JOURNAL'] = 'PASS';

    // T1 auto-complete: s2 & s3 done (s3 closes all active) → parent done (previousStatus in_progress)
    const t1s2 = await patch(`/api/subtasks/${s2}`, { status: 'done' });
    assert.equal(t1s2.status, 200);
    assert.equal(t1s2.json!.data.parentTask.status, 'in_progress');
    // s3 still open; cancel it (T4) to close the set → parent auto-completes (T4 rule)
    const t4s3 = await patch(`/api/subtasks/${s3}`, { status: 'cancelled' });
    assert.equal(t4s3.status, 200);
    assert.equal(t4s3.json!.data.parentTask.status, 'done');
    assert.equal(t4s3.json!.data.parentTask.previousStatus, 'in_progress');
    assert.ok(t4s3.json!.data.parentTask.completedAtTs, 'completedAtTs set on auto-complete');
    checks['AC-CV-04_AUTO_COMPLETE_T1_T4'] = 'PASS';

    // T3 / R04: edits on done parent blocked
    const t3add = await post(`/api/tasks/${taskId}/subtasks`, {
      title: 'Thêm khi đã xong',
      dueDate: '2026-12-25',
      notes: '',
      clientRequestId: crypto.randomUUID(),
    });
    assert.equal(t3add.status, 409);
    assert.equal(t3add.json!.code, 'PARENT_TASK_COMPLETED');
    const t3upd = await patch(`/api/subtasks/${s2}`, { status: 'open' });
    assert.equal(t3upd.status, 409);
    assert.equal(t3upd.json!.code, 'PARENT_TASK_COMPLETED');
    checks['AC-R04_PARENT_COMPLETED_BLOCKS_CHILD_EDITS'] = 'PASS';

    // T4b while parent done -> 409 PARENT_TASK_COMPLETED (restoring cancelled child)
    const t4bDone = await patch(`/api/subtasks/${s3}`, { status: 'open' });
    assert.equal(t4bDone.status, 409);
    assert.equal(t4bDone.json!.code, 'PARENT_TASK_COMPLETED');

    // T6: reopen parent → in_progress, children keep state
    const t6 = await taskPatch('in_progress');
    assert.equal(t6.status, 200);
    assert.equal(t6.json!.data.status, 'in_progress');
    assert.equal(t6.json!.data.completedAt, null);
    const childrenAfterT6 = await sendHttp(port, {
      method: 'GET',
      path: '/api/subtasks',
      headers: csrf(cookie),
    });
    const subsAfterT6 = childrenAfterT6.json!.data as Array<{ id: string; status: string }>;
    assert.equal(subsAfterT6.find((s) => s.id === s1)!.status, 'done');
    assert.equal(subsAfterT6.find((s) => s.id === s2)!.status, 'done');
    assert.equal(subsAfterT6.find((s) => s.id === s3)!.status, 'cancelled');
    checks['AC-R04_T6_REOPEN_KEEPS_CHILD_STATE'] = 'PASS';

    // T2: reopen s2 → parent remains in_progress
    const t2 = await patch(`/api/subtasks/${s2}`, { status: 'open' });
    assert.equal(t2.status, 200);
    assert.equal(t2.json!.data.subtask.completedAt, null);
    assert.equal(t2.json!.data.parentTask.status, 'in_progress');
    checks['CV_T2_REOPEN_SUBTASK'] = 'PASS';

    // T4b restore s3 under in_progress parent → open, parent unchanged (no auto-done)
    const t4b = await patch(`/api/subtasks/${s3}`, { status: 'open' });
    assert.equal(t4b.status, 200);
    assert.equal(t4b.json!.data.subtask.status, 'open');
    assert.equal(t4b.json!.data.subtask.cancelledAt, null);
    assert.equal(t4b.json!.data.parentTask.status, 'in_progress');
    checks['CV_T4b_RESTORE_CANCELLED_SUBTASK'] = 'PASS';

    // Direct cancelled -> done on a subtask is forbidden: cancel s3, then try done
    await patch(`/api/subtasks/${s3}`, { status: 'cancelled' });
    const cancelToDone = await patch(`/api/subtasks/${s3}`, { status: 'done' });
    assert.ok(
      cancelToDone.status === 400 || cancelToDone.status === 409,
      `cancelled subtask must not go directly to done (got ${cancelToDone.status})`,
    );
    checks['CV_CANCELLED_TO_DONE_BLOCKED_SUBTASK'] = `PASS (${cancelToDone.status} ${cancelToDone.json?.code ?? ''})`;

    // T7: cancel parent → parent cancelled, children state preserved, child edits blocked
    const t7 = await taskPatch('cancelled');
    assert.equal(t7.status, 200);
    assert.equal(t7.json!.data.status, 'cancelled');
    assert.ok(t7.json!.data.cancelledAt);
    const childOnCancelled = await patch(`/api/subtasks/${s2}`, { status: 'done' });
    assert.equal(childOnCancelled.status, 409);
    assert.equal(childOnCancelled.json!.code, 'PARENT_TASK_CANCELLED');
    const cancelledToDone = await taskPatch('done');
    assert.equal(cancelledToDone.status, 409);
    checks['AC-R09_T7_CANCEL_PARENT_LOCKS_CHILDREN'] = 'PASS';

    // T8: restore parent → back to previous_status (in_progress); 0 < done < active → in_progress
    const t8 = await postEmpty(`/api/tasks/${taskId}/restore`);
    assert.equal(t8.status, 200, JSON.stringify(t8.json));
    assert.equal(t8.json!.data.status, 'in_progress');
    assert.equal(t8.json!.data.cancelledAt, null);
    checks['AC-R09_T8_RESTORE_PARENT'] = 'PASS';

    // All active children cancelled → parent stays in_progress, progress is 0 (R03)
    await patch(`/api/subtasks/${s1}`, { status: 'cancelled' });
    await patch(`/api/subtasks/${s2}`, { status: 'cancelled' });
    const allCancelled = await patch(`/api/subtasks/${s3}`, { status: 'cancelled' });
    assert.equal(allCancelled.status, 200);
    assert.equal(allCancelled.json!.data.parentTask.status, 'in_progress');
    checks['AC-R03_ALL_CHILDREN_CANCELLED_NO_AUTO_DONE'] = 'PASS';

    // Journal: subtask completions/cancellations/restores recorded with entity fields
    const journalTypes = await withClient(migUrl, async (c) =>
      (
        await c.query(
          `SELECT event_type, count(*)::int AS n FROM public.work_lifecycle_events
           WHERE entity_type = 'subtask' AND entity_id = ANY($1::uuid[]) GROUP BY event_type ORDER BY event_type`,
          [[s1, s2, s3]],
        )
      ).rows,
    );
    const typeMap = Object.fromEntries(journalTypes.map((r) => [r.event_type, r.n]));
    assert.ok(typeMap.created >= 3, 'created journal rows for 3 subtasks');
    assert.ok(typeMap.completed >= 2, 'completed journal rows');
    assert.ok(typeMap.cancelled >= 3, 'cancelled journal rows');
    assert.ok(typeMap.restored >= 1, 'restored journal row');
    assert.ok(typeMap.reopened >= 1, 'reopened journal row');
    checks['AC-R07_SUBTASK_JOURNAL_EVENTS'] = `PASS ${JSON.stringify(typeMap)}`;

    // Task journal rows for parent lifecycle
    const taskJournal = await withClient(migUrl, async (c) =>
      (
        await c.query(
          `SELECT event_type FROM public.work_lifecycle_events
           WHERE entity_type = 'task' AND entity_id = $1 ORDER BY occurred_at, id`,
          [taskId],
        )
      ).rows.map((r) => r.event_type as string),
    );
    assert.ok(taskJournal.includes('completed'), 'parent completed journal');
    assert.ok(taskJournal.includes('reopened'), 'parent reopened journal');
    assert.ok(taskJournal.includes('cancelled'), 'parent cancelled journal');
    assert.ok(taskJournal.includes('restored'), 'parent restored journal');
    checks['AC-R07_TASK_LIFECYCLE_JOURNAL'] = `PASS ${taskJournal.join(' > ')}`;

    // ------------------------------------------------------------------
    // F07.3 FINAL VERIFY delta (APP-01 task part, §5.2 contract, R07 propagation, T8 ordering)
    // ------------------------------------------------------------------
    const adminRows = async (sql: string, params: unknown[] = []): Promise<Array<Record<string, any>>> =>
      withClient(migUrl, async (c) => (await c.query(sql, params)).rows);

    const taskPatchFor = (id: string, over: Record<string, unknown>) =>
      patch(`/api/tasks/${id}`, {
        title: 'Công việc delta',
        status: 'in_progress',
        priority: 'normal',
        dueDate: '2026-12-30',
        folderId,
        businessYear: 2026,
        notes: '',
        ...over,
      });

    const mkTask = async (title: string, over: Record<string, unknown> = {}): Promise<string> => {
      const r = await post('/api/tasks', {
        title,
        folderId,
        businessYear: 2026,
        dueDate: '2026-12-30',
        priority: 'normal',
        notes: '',
        clientRequestId: crypto.randomUUID(),
        ...over,
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json!.data.id as string;
    };
    const mkSub = async (tId: string, title: string, due: string): Promise<string> => {
      const r = await post(`/api/tasks/${tId}/subtasks`, {
        title,
        dueDate: due,
        notes: '',
        clientRequestId: crypto.randomUUID(),
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json!.data.subtask.id as string;
    };
    const countJournal = async (entityType: string, ids: string[], eventType?: string): Promise<number> =>
      Number(
        (
          await adminRows(
            `SELECT count(*)::int AS n FROM public.work_lifecycle_events
              WHERE entity_type = $1 AND entity_id = ANY($2::uuid[])
                AND ($3::text IS NULL OR event_type = $3)`,
            [entityType, ids, eventType ?? null],
          )
        )[0].n,
      );
    const taskRow = async (id: string) =>
      (await adminRows(`SELECT status, previous_status, completed_at::text AS completed_at, completed_at_ts, cancelled_at FROM public.tasks WHERE id = $1`, [id]))[0];
    const subRow = async (id: string) =>
      (await adminRows(`SELECT status, completed_at, cancelled_at FROM public.task_subtasks WHERE id = $1`, [id]))[0];

    // --- APP-01 (task part): concurrent final ticks, repeated rounds ---
    const RACE_ROUNDS = 6;
    for (let round = 1; round <= RACE_ROUNDS; round += 1) {
      const rt = await mkTask(`Race cuối ${round}`);
      const a = await mkSub(rt, 'a', '2026-12-22');
      const b = await mkSub(rt, 'b', '2026-12-23');
      const c = await mkSub(rt, 'c', '2026-12-24');
      assert.equal((await patch(`/api/subtasks/${a}`, { status: 'done' })).status, 200);
      const [rb, rc] = await Promise.all([
        patch(`/api/subtasks/${b}`, { status: 'done' }),
        patch(`/api/subtasks/${c}`, { status: 'done' }),
      ]);
      assert.equal(rb.status, 200, JSON.stringify(rb.json));
      assert.equal(rc.status, 200, JSON.stringify(rc.json));
      const doneResponses = [rb, rc].filter((r) => r.json!.data.parentTask.status === 'done').length;
      assert.equal(doneResponses, 1, 'exactly the later-serialised tick observes the auto-completed parent');
      const tr = await taskRow(rt);
      assert.equal(tr.status, 'done');
      assert.ok(tr.completed_at_ts, 'completed_at_ts set exactly once');
      assert.ok(['not_started', 'in_progress'].includes(tr.previous_status));
      for (const sid of [a, b, c]) assert.equal((await subRow(sid)).status, 'done');
      assert.equal(await countJournal('task', [rt], 'completed'), 1, 'one task/completed row per race round');
      assert.equal(await countJournal('subtask', [a, b, c], 'completed'), 3);
    }
    checks['APP-01_CONCURRENT_FINAL_TICKS_x6'] = 'PASS';

    // --- APP-01: double-submit of the same last tick, then T1b retry after parent auto-done ---
    {
      const rt = await mkTask('Double submit');
      const a = await mkSub(rt, 'a', '2026-12-22');
      const b = await mkSub(rt, 'b', '2026-12-23');
      await patch(`/api/subtasks/${a}`, { status: 'done' });
      const [d1, d2] = await Promise.all([
        patch(`/api/subtasks/${b}`, { status: 'done' }),
        patch(`/api/subtasks/${b}`, { status: 'done' }),
      ]);
      assert.equal(d1.status, 200);
      assert.equal(d2.status, 200);
      assert.equal(await countJournal('subtask', [b], 'completed'), 1, 'no duplicate subtask/completed on double submit');
      assert.equal(await countJournal('task', [rt], 'completed'), 1, 'no duplicate task/completed on double submit');
      checks['APP-01_DOUBLE_SUBMIT_SAME_TARGET'] = 'PASS';

      // T1b after the parent already auto-completed: must be 200 no-op (not 409 PARENT_TASK_COMPLETED)
      const before = await subRow(b);
      const jBefore2 = (await countJournal('task', [rt])) + (await countJournal('subtask', [a, b]));
      const retry = await patch(`/api/subtasks/${b}`, { status: 'done' });
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json!.ok, true);
      assert.equal(retry.json!.data.parentTask.status, 'done', 'T1b must not reverse the auto-completed parent');
      assert.equal(retry.json!.data.subtask.status, 'done');
      const after = await subRow(b);
      assert.equal(String(after.completed_at), String(before.completed_at), 'T1b keeps completed_at');
      assert.equal((await taskRow(rt)).status, 'done');
      assert.equal((await countJournal('task', [rt])) + (await countJournal('subtask', [a, b])), jBefore2);
      checks['T1b_RETRY_AFTER_PARENT_AUTO_DONE_NOOP'] = 'PASS';
    }

    // --- APP-01: atomic rollback when the journal insert of the auto-completion fails ---
    {
      const rt = await mkTask('Rollback atomic');
      const a = await mkSub(rt, 'a', '2026-12-22');
      const b = await mkSub(rt, 'b', '2026-12-23');
      assert.equal((await patch(`/api/subtasks/${a}`, { status: 'done' })).status, 200);
      const jTaskBefore = await countJournal('task', [rt]);
      const jSubBefore = await countJournal('subtask', [a, b]);
      await adminRows(`
        CREATE FUNCTION public.f07_3_verify_inject_failure() RETURNS trigger LANGUAGE plpgsql AS $fn$
        BEGIN
          IF NEW.entity_type = 'task' AND NEW.event_type = 'completed' THEN
            RAISE EXCEPTION 'f07_3_verify injected journal failure';
          END IF;
          RETURN NEW;
        END $fn$`);
      await adminRows(`
        CREATE TRIGGER f07_3_verify_inject_failure BEFORE INSERT ON public.work_lifecycle_events
        FOR EACH ROW EXECUTE FUNCTION public.f07_3_verify_inject_failure()`);
      try {
        const failed = await patch(`/api/subtasks/${b}`, { status: 'done' });
        assert.ok(failed.status >= 500, `expected safe 5xx on journal failure, got ${failed.status}`);
        assert.equal(JSON.stringify(failed.json).includes('injected'), false, 'internal error text must not leak');
        const sb = await subRow(b);
        assert.equal(sb.status, 'open', 'subtask write rolled back');
        assert.equal(sb.completed_at, null);
        const tb = await taskRow(rt);
        assert.equal(tb.status, 'in_progress', 'parent auto-completion rolled back');
        assert.equal(tb.completed_at_ts, null);
        assert.equal(await countJournal('task', [rt]), jTaskBefore, 'no partial task journal rows');
        assert.equal(await countJournal('subtask', [a, b]), jSubBefore, 'no partial subtask journal rows');
      } finally {
        await adminRows(`DROP TRIGGER IF EXISTS f07_3_verify_inject_failure ON public.work_lifecycle_events`);
        await adminRows(`DROP FUNCTION IF EXISTS public.f07_3_verify_inject_failure()`);
      }
      const ok = await patch(`/api/subtasks/${b}`, { status: 'done' });
      assert.equal(ok.status, 200, 'retry after failure succeeds (lock released)');
      assert.equal(ok.json!.data.parentTask.status, 'done');
      assert.equal(await countJournal('task', [rt], 'completed'), 1);
      checks['APP-01_ATOMIC_ROLLBACK_ON_JOURNAL_FAILURE'] = 'PASS';
    }

    // --- §5.2 status-only PATCH contract ---
    {
      const rt = await mkTask('Contract PATCH');
      const a = await mkSub(rt, 'a', '2026-12-22');
      await mkSub(rt, 'b', '2026-12-23');
      const bad = async (body: unknown, label: string) => {
        const r = await patch(`/api/subtasks/${a}`, body);
        assert.equal(r.status, 400, `${label} must be 400, got ${r.status}`);
      };
      await bad({}, 'empty body');
      await bad({ status: 'bogus' }, 'invalid status');
      await bad({ status: null }, 'null status');
      await bad({ status: 'done', taskId: crypto.randomUUID() }, 'immutable task_id / unknown field');
      // F08 R17.5: `dueDate: null` is now valid (optional deadline); an empty string stays invalid.
      await bad({ dueDate: '' }, 'empty dueDate string');
      const missing = await patch(`/api/subtasks/${crypto.randomUUID()}`, { status: 'done' });
      assert.equal(missing.status, 404);
      const okRes = await patch(`/api/subtasks/${a}`, { status: 'done' });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.json!.ok, true);
      assert.deepEqual(Object.keys(okRes.json!.data).sort(), ['parentTask', 'subtask']);
      // Mixed payload (status equals current + another field) is NOT the T1b shortcut: the field is applied.
      const jb = await countJournal('subtask', [a], 'snapshot_updated');
      const mixed = await patch(`/api/subtasks/${a}`, { status: 'done', title: 'a (đổi tên)' });
      assert.equal(mixed.status, 200);
      assert.equal(mixed.json!.data.subtask.title, 'a (đổi tên)');
      assert.equal(await countJournal('subtask', [a], 'snapshot_updated'), jb + 1);
      // Same status-only retry stays a no-op for the journal
      const jc = await countJournal('subtask', [a]);
      assert.equal((await patch(`/api/subtasks/${a}`, { status: 'done' })).status, 200);
      assert.equal(await countJournal('subtask', [a]), jc);
      checks['SEC_5_2_STATUS_ONLY_PATCH_CONTRACT'] = 'PASS';
    }

    // --- R07: dependent snapshot propagation + timestamps ---
    {
      const folderBRes = await post('/api/folders', {
        name: 'Hồ sơ B (đích chuyển)',
        parentId: null,
        folderType: 'thematic',
        businessYear: 2026,
        dueDate: '2026-12-31',
        notes: '',
        clientRequestId: crypto.randomUUID(),
      });
      assert.equal(folderBRes.status, 201);
      const folderB = folderBRes.json!.data.id as string;
      const rt = await mkTask('R07 task');
      const a = await mkSub(rt, 'a', '2026-12-22');
      const b = await mkSub(rt, 'b', '2026-12-23');
      assert.equal((await patch(`/api/subtasks/${a}`, { status: 'done' })).status, 200);
      const aDone = await subRow(a);

      const watermark = async () =>
        Number((await adminRows(`SELECT COALESCE(max(id),0)::bigint AS m FROM public.work_lifecycle_events`))[0].m);
      const frozenHash = async (upTo: number) =>
        String(
          (
            await adminRows(
              `SELECT md5(string_agg(t::text, '|' ORDER BY id)) AS h
                 FROM (SELECT * FROM public.work_lifecycle_events WHERE id <= $1) t`,
              [upTo],
            )
          )[0].h,
        );
      const newSubRows = async (afterId: number) =>
        adminRows(
          `SELECT id, entity_id, event_type, occurred_at, occurred_at::text AS occurred_txt, parent_title_snapshot,
                  parent_status_snapshot, folder_id_snapshot, folder_name_snapshot, root_folder_name_snapshot,
                  completed_at_ts, previous_status, next_status
             FROM public.work_lifecycle_events
            WHERE entity_type = 'subtask' AND entity_id = ANY($1::uuid[]) AND id > $2
            ORDER BY occurred_at, id`,
          [[a, b], afterId],
        );
      const assertOneClock = (rows: Array<Record<string, any>>, label: string) => {
        assert.ok(rows.length >= 2, `${label}: expected rows for both subtasks`);
        assert.equal(new Set(rows.map((r) => r.occurred_txt)).size, 1, `${label}: one occurred_at per operation`);
        const ids = rows.map((r) => Number(r.id));
        assert.deepEqual([...ids].sort((x, y) => x - y), ids, `${label}: (occurred_at, id) order deterministic`);
        assert.equal(new Set(ids).size, ids.length);
      };
      const subStatesIntact = async () => {
        assert.equal(String((await subRow(a)).completed_at), String(aDone.completed_at), 'subtask completed_at never rewritten');
        assert.equal((await subRow(a)).status, 'done');
        assert.equal((await subRow(b)).status, 'open');
      };

      // 1. folder rename
      let w = await watermark();
      let h = await frozenHash(w);
      const rn = await patch(`/api/folders/${folderId}`, {
        name: 'Hồ sơ F07.3 (đã đổi tên)',
        folderType: 'thematic',
        businessYear: 2026,
        dueDate: '2026-12-31',
        notes: '',
      });
      assert.equal(rn.status, 200, JSON.stringify(rn.json));
      let rows = await newSubRows(w);
      assertOneClock(rows, 'folder rename');
      for (const r of rows) {
        assert.equal(r.event_type, 'snapshot_updated');
        assert.equal(r.folder_name_snapshot, 'Hồ sơ F07.3 (đã đổi tên)');
        assert.equal(r.next_status, r.previous_status, 'snapshot rows never fake a status transition');
      }
      assert.equal(await frozenHash(w), h, 'earlier journal rows are immutable');
      const aRow = rows.find((r) => r.entity_id === a)!;
      assert.equal(new Date(aRow.completed_at_ts).getTime(), new Date(aDone.completed_at).getTime(), 'true completion time kept');
      await subStatesIntact();

      // 2. parent rename
      w = await watermark();
      h = await frozenHash(w);
      assert.equal((await taskPatchFor(rt, { title: 'R07 task (đổi tên)' })).status, 200);
      rows = await newSubRows(w);
      assertOneClock(rows, 'task rename');
      for (const r of rows) assert.equal(r.parent_title_snapshot, 'R07 task (đổi tên)');
      assert.equal(await frozenHash(w), h);
      await subStatesIntact();

      // 3. move task to folder B
      w = await watermark();
      assert.equal((await taskPatchFor(rt, { title: 'R07 task (đổi tên)', folderId: folderB })).status, 200);
      rows = await newSubRows(w);
      assertOneClock(rows, 'task move');
      for (const r of rows) {
        assert.equal(r.folder_id_snapshot, folderB);
        assert.equal(r.folder_name_snapshot, 'Hồ sơ B (đích chuyển)');
        assert.equal(r.root_folder_name_snapshot, 'Hồ sơ B (đích chuyển)');
      }
      await subStatesIntact();

      // 4. cancel parent (T7) then restore (T8): children keep own status, parent_status_snapshot follows
      w = await watermark();
      assert.equal(
        (await taskPatchFor(rt, { title: 'R07 task (đổi tên)', folderId: folderB, status: 'cancelled' })).status,
        200,
      );
      rows = await newSubRows(w);
      assertOneClock(rows, 'parent cancel');
      for (const r of rows) {
        assert.equal(r.parent_status_snapshot, 'cancelled');
        assert.equal(r.next_status, r.entity_id === a ? 'done' : 'open', 'child own status preserved in snapshot');
      }
      await subStatesIntact();
      w = await watermark();
      assert.equal((await postEmpty(`/api/tasks/${rt}/restore`)).status, 200);
      rows = await newSubRows(w);
      assertOneClock(rows, 'parent restore');
      for (const r of rows) assert.equal(r.parent_status_snapshot, 'in_progress');
      await subStatesIntact();
      checks['R07_DEPENDENT_SNAPSHOT_PROPAGATION_AND_CLOCK'] = 'PASS';
    }

    // --- R07/T8: restore that auto-completes writes restored BEFORE completed on one clock ---
    {
      const rt = await mkTask('T8 auto-complete');
      const a = await mkSub(rt, 'a', '2026-12-22');
      const b = await mkSub(rt, 'b', '2026-12-23');
      await patch(`/api/subtasks/${a}`, { status: 'done' });
      await patch(`/api/subtasks/${b}`, { status: 'done' });
      assert.equal((await taskRow(rt)).status, 'done');
      const aDoneTs = (await subRow(a)).completed_at;
      assert.equal((await taskPatchFor(rt, { title: 'Công việc delta', status: 'cancelled' })).status, 200);
      const w = Number(
        (await adminRows(`SELECT COALESCE(max(id),0)::bigint AS m FROM public.work_lifecycle_events`))[0].m,
      );
      const rs = await postEmpty(`/api/tasks/${rt}/restore`);
      assert.equal(rs.status, 200, JSON.stringify(rs.json));
      assert.equal(rs.json!.data.status, 'done', 'T8: 100% active children done => restored to done');
      const t = await taskRow(rt);
      assert.ok(t.completed_at_ts && t.completed_at, 'completed_at / completed_at_ts reissued on T8 auto-complete');
      assert.equal(t.cancelled_at, null);
      const evs = await adminRows(
        `SELECT id, event_type, occurred_at::text AS occ FROM public.work_lifecycle_events
          WHERE entity_type = 'task' AND entity_id = $1 AND id > $2 ORDER BY occurred_at, id`,
        [rt, w],
      );
      assert.deepEqual(evs.map((e) => e.event_type), ['restored', 'completed']);
      assert.equal(evs[0].occ, evs[1].occ, 'restored and completed share the operation clock');
      assert.ok(Number(evs[0].id) < Number(evs[1].id), 'restored precedes completed by identity id');
      assert.equal(String((await subRow(a)).completed_at), String(aDoneTs), 'child completion time untouched by T7/T8');
      checks['T8_RESTORE_THEN_COMPLETED_ORDER'] = 'PASS';
    }

    // Security: runtime role has no DELETE/UPDATE on journal
    const runtimeSec = await withClient(rtUrl, async (c) => {
      try {
        await c.query(`DELETE FROM public.work_lifecycle_events`);
        return 'FAIL';
      } catch (err) {
        return (err as { code?: string }).code === '42501' ? 'PASS' : 'FAIL';
      }
    });
    assert.equal(runtimeSec, 'PASS');
    checks['AC-SEC-01_JOURNAL_NO_DELETE'] = 'PASS';

    console.log(
      JSON.stringify(
        { status: 'ALL_F07_3_ISOLATED_PG_TESTS_PASSED', dbName, checks },
        null,
        2,
      ),
    );
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await runtimePool.end().catch(() => {});
    await withClient(adminUrl, async (client) => {
      await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    }).catch(() => {});
  }
}

main().catch((err) => {
  console.error('[f07-3-isolated] FAILED:', err);
  process.exit(1);
});
