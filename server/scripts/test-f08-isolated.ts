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
 * Isolated PostgreSQL integration suite for F08-01 (Addendum v1.3-F08 R17): actual completion date,
 * server confirmation time, optional subtask deadline, parent auto-complete date, result year,
 * late confirmation, idempotent retry and migration 0007 (+ rollback guard).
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
  const dbName = `pcc_f08_${crypto.randomBytes(4).toString('hex')}`;
  const dbDown = `pcc_f08d_${crypto.randomBytes(4).toString('hex')}`;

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
    for (const name of [dbName, dbDown]) {
      await client.query(
        `CREATE DATABASE "${name}" ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`,
      );
    }
  });

  const migUrl = buildDbUrl(adminParsed, dbName);
  const downUrl = buildDbUrl(adminParsed, dbDown);
  const rtUrl = buildDbUrl(adminParsed, dbName, 'pcc_app_runtime', runtimePassword);
  const runtimePool = createDbPool(rtUrl, null);
  let server: http.Server | null = null;
  const checks: Record<string, string> = {};

  try {
    const applyAll = async (url: string): Promise<void> =>
      withClient(url, async (client) => {
        for (const rel of MIGRATIONS) {
          await client.query(await fs.readFile(path.join(REPO_ROOT, rel), 'utf8'));
        }
      });
    await applyAll(migUrl);
    await applyAll(downUrl);

    const serverToday: string = await withClient(migUrl, async (c) =>
      String(
        (await c.query(`SELECT to_char((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS d`))
          .rows[0].d,
      ),
    );
    const dayShift = (iso: string, n: number): string => {
      const d = new Date(`${iso}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };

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
      'x-vercel-forwarded-for': '203.0.113.31',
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

    const post = (p: string, body?: unknown) =>
      sendHttp(port, {
        method: 'POST',
        path: p,
        headers: csrf(cookie),
        body: body === undefined ? '' : JSON.stringify(body),
      });
    const patch = (p: string, body: unknown) =>
      sendHttp(port, { method: 'PATCH', path: p, headers: csrf(cookie), body: JSON.stringify(body) });
    const getAuthed = (p: string) =>
      sendHttp(port, { method: 'GET', path: p, headers: { cookie, 'x-forwarded-proto': 'https' } });
    const q = async <T = any>(sql: string, params: unknown[] = []): Promise<T[]> =>
      withClient(migUrl, async (c) => (await c.query(sql, params)).rows as T[]);

    const mkTask = async (title: string, over: Record<string, unknown> = {}): Promise<string> => {
      const r = await post('/api/tasks', {
        title,
        folderId: null,
        businessYear: 2026,
        dueDate: null,
        priority: 'normal',
        notes: '',
        clientRequestId: crypto.randomUUID(),
        ...over,
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json!.data.id as string;
    };
    const mkSub = async (tId: string, title: string, dueDate?: string | null): Promise<string> => {
      const r = await post(`/api/tasks/${tId}/subtasks`, {
        title,
        ...(dueDate !== undefined ? { dueDate } : {}),
        notes: '',
        clientRequestId: crypto.randomUUID(),
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json!.data.subtask.id as string;
    };
    const taskRow = async (id: string) =>
      (await q(`SELECT status, completed_at::text AS completed_at, completed_at_ts, due_date::text AS due_date FROM public.tasks WHERE id = $1`, [id]))[0];
    const subRow = async (id: string) =>
      (await q(`SELECT status, due_date::text AS due_date, completed_on::text AS completed_on, completed_at FROM public.task_subtasks WHERE id = $1`, [id]))[0];
    const journal = async (entityType: string, id: string) =>
      q(
        `SELECT event_type, effective_date::text AS effective_date, completed_at_ts, occurred_at
           FROM public.work_lifecycle_events WHERE entity_type = $1 AND entity_id = $2 ORDER BY id`,
        [entityType, id],
      );
    const report = async (query: string): Promise<any> => {
      const res = await getAuthed(`/api/reports/summary?${query}`);
      assert.equal(res.status, 200, `${query} → ${res.status} ${JSON.stringify(res.json)}`);
      return res.json!.data;
    };

    assert.ok(serverToday >= '2026-12-16', `precondition: server date ${serverToday} must be >= 2026-12-16`);

    // ---------------------------------------------------------------- AC-03: manual date, future rejected
    {
      const t = await mkTask('Hoàn thành bù 3 ngày trước');
      const past = dayShift(serverToday, -3);
      const future = dayShift(serverToday, 1);

      const fut = await post(`/api/tasks/${t}/toggle`, { completed: true, completedOn: future });
      assert.equal(fut.status, 400);
      assert.equal(fut.json!.code, 'COMPLETION_DATE_FUTURE');
      assert.equal((await taskRow(t)).status, 'not_started', 'future date leaves the task untouched');

      const ok = await post(`/api/tasks/${t}/toggle`, { completed: true, completedOn: past });
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      const row = await taskRow(t);
      assert.equal(row.status, 'done');
      assert.equal(row.completed_at, past, 'actual completion date stored as chosen');
      assert.ok(row.completed_at_ts, 'server confirmation timestamp stored separately');
      const confirmDate = new Date(row.completed_at_ts).toISOString().slice(0, 10);
      assert.ok(confirmDate >= past, 'confirmation is not before the actual date');
      const j = await journal('task', t);
      const done = j.find((e) => e.event_type === 'completed');
      assert.equal(done.effective_date, past, 'journal effective_date = actual completion date');
      assert.ok(done.completed_at_ts, 'journal keeps the confirmation instant');

      // Idempotent retry with explicit target: no inversion, no new journal row, date preserved.
      const before = (await journal('task', t)).length;
      const retry = await post(`/api/tasks/${t}/toggle`, { completed: true, completedOn: dayShift(serverToday, -1) });
      assert.equal(retry.status, 200);
      assert.equal((await taskRow(t)).completed_at, past, 'retry does not rewrite the actual date');
      assert.equal((await journal('task', t)).length, before, 'retry writes no journal row');
      const noopReopen = await post(`/api/tasks/${(await mkTask('Chưa xong'))}/toggle`, { completed: false });
      assert.equal(noopReopen.status, 200);
      checks['AC03_MANUAL_DATE_FUTURE_REJECTED_RETRY_IDEMPOTENT'] = 'PASS';

      // Reopen + complete again with another date: still one object, journal chain preserved.
      const reopen = await post(`/api/tasks/${t}/toggle`, { completed: false });
      assert.equal(reopen.status, 200);
      assert.equal((await taskRow(t)).completed_at, null);
      const again = await post(`/api/tasks/${t}/toggle`, { completed: true, completedOn: dayShift(serverToday, -2) });
      assert.equal(again.status, 200);
      assert.equal((await taskRow(t)).completed_at, dayShift(serverToday, -2));
      checks['AC03_REOPEN_RECOMPLETE_NEW_DATE'] = 'PASS';

      // PATCH full-replace contract also carries completedOn and rejects the future.
      const t2 = await mkTask('PATCH done có ngày');
      const body = (completedOn?: string) => ({
        title: 'PATCH done có ngày', status: 'done', priority: 'normal', dueDate: null,
        folderId: null, businessYear: 2026, notes: '', ...(completedOn ? { completedOn } : {}),
      });
      assert.equal((await patch(`/api/tasks/${t2}`, body(future))).status, 400);
      assert.equal((await patch(`/api/tasks/${t2}`, body(past))).status, 200);
      assert.equal((await taskRow(t2)).completed_at, past);
      // legacy invert (no body) is still supported and defaults to the server VN date
      const t3 = await mkTask('Toggle cũ không thân');
      assert.equal((await post(`/api/tasks/${t3}/toggle`)).status, 200);
      assert.equal((await taskRow(t3)).completed_at, serverToday);
      checks['AC03_PATCH_AND_LEGACY_TOGGLE_DEFAULT_TODAY'] = 'PASS';
    }

    // ---------------------------------------------------------------- AC-02: subtasks, optional deadline, cross-year parent
    {
      const parent = await mkTask('Cha xuyên năm', { dueDate: '2026-12-30' });
      const sNoDue = await mkSub(parent, 'Con không hạn');
      const sNull = await mkSub(parent, 'Con hạn null', null);
      const sDue = await mkSub(parent, 'Con có hạn', '2026-12-20');
      assert.equal((await subRow(sNoDue)).due_date, null);
      assert.equal((await subRow(sNull)).due_date, null);
      assert.equal((await patch(`/api/subtasks/${sDue}`, { dueDate: null })).status, 200);
      assert.equal((await subRow(sDue)).due_date, null, 'deadline can be cleared');
      assert.equal((await patch(`/api/subtasks/${sDue}`, { dueDate: '2026-12-20' })).status, 200);
      checks['AC02_SUBTASK_OPTIONAL_DEADLINE'] = 'PASS';

      const d14 = '2026-12-14';
      const d15 = '2026-12-15';
      assert.equal((await patch(`/api/subtasks/${sNoDue}`, { status: 'done', completedOn: dayShift(serverToday, 1) })).status, 400);
      assert.equal((await subRow(sNoDue)).status, 'open');

      const r1 = await patch(`/api/subtasks/${sNoDue}`, { status: 'done', completedOn: d15 });
      assert.equal(r1.status, 200, JSON.stringify(r1.json));
      assert.equal(r1.json!.data.subtask.completedOn, d15);
      const s1 = await subRow(sNoDue);
      assert.equal(s1.completed_on, d15);
      assert.ok(s1.completed_at, 'confirmation timestamp separate from the actual date');
      assert.equal((await journal('subtask', sNoDue)).find((e) => e.event_type === 'completed').effective_date, d15);

      assert.equal((await patch(`/api/subtasks/${sNull}`, { status: 'done', completedOn: d14 })).status, 200);
      assert.equal((await taskRow(parent)).status, 'in_progress');
      // Last one auto-completes the parent with the LATEST actual date of the eligible subtasks.
      const last = await patch(`/api/subtasks/${sDue}`, { status: 'done', completedOn: d14 });
      assert.equal(last.status, 200);
      const pr = await taskRow(parent);
      assert.equal(pr.status, 'done');
      assert.equal(pr.completed_at, d15, 'parent date = latest actual subtask date (15/12 → business year 2027)');
      assert.ok(pr.completed_at_ts);
      assert.equal((await journal('task', parent)).filter((e) => e.event_type === 'completed')[0].effective_date, d15);
      // Idempotent retry of the last tick after the parent auto-completed.
      const retry = await patch(`/api/subtasks/${sDue}`, { status: 'done', completedOn: d14 });
      assert.equal(retry.status, 200);
      assert.equal((await taskRow(parent)).completed_at, d15);
      checks['AC02_CROSS_YEAR_PARENT_USES_LATEST_SUBTASK_DATE'] = 'PASS';
    }

    // ---------------------------------------------------------------- AC-01/04/06: boundaries, result year, late confirmation
    {
      const tA = await mkTask('Biên A 14/12', { businessYear: 2026 });
      const tB = await mkTask('Biên B 15/12', { businessYear: 2026 });
      assert.equal((await post(`/api/tasks/${tA}/toggle`, { completed: true, completedOn: '2026-12-14' })).status, 200);
      assert.equal((await post(`/api/tasks/${tB}/toggle`, { completed: true, completedOn: '2026-12-15' })).status, 200);

      const y2026 = await report('periodType=year&businessYear=2026');
      const y2027 = await report('periodType=year&businessYear=2027');
      const names = (r: any) => r.periodResults.details.completedTasks.map((t: any) => t.title);
      assert.ok(names(y2026).includes('Biên A 14/12') && !names(y2026).includes('Biên B 15/12'), '14/12 ∈ năm 2026');
      assert.ok(names(y2027).includes('Biên B 15/12') && !names(y2027).includes('Biên A 14/12'), '15/12 ∈ năm 2027');
      const itemB = y2027.periodResults.details.completedTasks.find((t: any) => t.title === 'Biên B 15/12');
      assert.equal(itemB.businessYear, 2026, 'assigned business year preserved');
      assert.equal(itemB.resultYear, 2027);
      // The same object is never counted in two business years.
      assert.equal(
        names(y2026).filter((n: string) => n === 'Biên B 15/12').length + names(y2027).filter((n: string) => n === 'Biên B 15/12').length,
        1,
      );
      checks['AC01_BUSINESS_YEAR_14_15_DEC_BY_ACTUAL_DATE'] = 'PASS';

      // Reporting month 15–14 (current period contains "now"): late confirmation list, no double count.
      const cur = await report(`periodType=month&from=${serverToday}`);
      const curFrom = cur.period.fromDate as string;
      const curNames = names(cur);
      const late = cur.periodResults.details.lateConfirmedResults.map((r: any) => r.title);
      assert.equal(curFrom, '2026-12-15', 'fixture assumes the current reporting month starts 15/12');
      if (curFrom === '2026-12-15') {
        assert.ok(curNames.includes('Biên B 15/12'), '15/12 belongs to the 15/12–14/01 month');
        assert.ok(!curNames.includes('Biên A 14/12') && late.includes('Biên A 14/12'),
          '14/12 confirmed late: listed under late confirmation, not counted');
        assert.equal(curNames.filter((n: string) => n === 'Biên A 14/12').length, 0);
      }
      // Historical cutoff: the closed month 15/11–14/12 was reported before the confirmation.
      const prev = await report('periodType=month&from=2026-12-14');
      assert.equal(prev.period.fromDate, '2026-11-15');
      assert.equal(prev.period.toDate, '2026-12-14');
      assert.ok(!names(prev).includes('Biên A 14/12'), 'immutable journal + historical cutoff: closed period unchanged');
      checks['AC04_LATE_CONFIRMATION_NO_DOUBLE_COUNT_HISTORICAL_CUTOFF'] = 'PASS';
    }

    // ---------------------------------------------------------------- AC-06: 5A / KPI source rows untouched by the new columns
    {
      const snap = (await getAuthed('/api/dashboard')).json!.data;
      assert.ok(Array.isArray(snap.subtasks) && snap.subtasks.every((s: any) => 'completedOn' in s));
      assert.ok(snap.subtasks.some((s: any) => s.dueDate === null), 'snapshot exposes undated subtasks');
      checks['AC06_SNAPSHOT_EXPOSES_COMPLETED_ON_AND_NULL_DUE'] = 'PASS';
    }

    // ---------------------------------------------------------------- migration 0007: constraints + rollback guard
    {
      const bad = await withClient(migUrl, async (c) => {
        try {
          await c.query(
            `INSERT INTO public.tasks (title, status, previous_status, priority, business_year, due_date, completed_at, completed_at_ts, client_request_id)
             VALUES ('x', 'done', 'in_progress', 'normal', 2026, NULL, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 2, now(), gen_random_uuid())`,
          );
          return 'NO_ERROR';
        } catch (err) {
          return (err as { code?: string }).code ?? 'ERR';
        }
      });
      assert.ok(bad === '23514' || bad === 'P0001' || bad === '23514', `future actual date must violate a constraint (got ${bad})`);
      checks['MIG0007_FUTURE_ACTUAL_DATE_CONSTRAINT'] = 'PASS';

      // Down on a pristine 0007 database succeeds and restores the 0006 shape.
      const down = await fs.readFile(
        path.join(REPO_ROOT, 'supabase/rollbacks/202612220007_f08_completion_date_and_optional_subtask_due_down.sql'),
        'utf8',
      );
      // Down is refused while F08 data exists (manual dates / undated subtasks).
      let refused = false;
      try {
        await withClient(migUrl, (c) => c.query(down).then(() => undefined));
      } catch (err) {
        refused = /ABORT ROLLBACK 0007/.test((err as Error).message);
      }
      assert.ok(refused, 'rollback aborts when F08 data exists');
      await withClient(downUrl, async (c) => {
        await c.query(down);
        const cols = await c.query(
          `SELECT column_name FROM information_schema.columns WHERE table_name = 'task_subtasks' AND column_name = 'completed_on'`,
        );
        assert.equal(cols.rows.length, 0, 'completed_on dropped');
        const nn = await c.query(
          `SELECT is_nullable FROM information_schema.columns WHERE table_name = 'task_subtasks' AND column_name = 'due_date'`,
        );
        assert.equal(nn.rows[0].is_nullable, 'NO', 'due_date NOT NULL restored');
      });
      checks['MIG0007_ROLLBACK_GUARD_AND_RESTORE'] = 'PASS';
    }

    console.log(JSON.stringify({ status: 'ALL_F08_ISOLATED_PG_TESTS_PASSED', serverToday, checks }, null, 2));
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await runtimePool.end().catch(() => {});
    await withClient(adminUrl, async (client) => {
      await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      await client.query(`DROP DATABASE IF EXISTS "${dbDown}" WITH (FORCE)`);
    }).catch(() => {});
  }
}

main().catch((err) => {
  console.error('[f08-isolated] FAILED:', err);
  process.exit(1);
});
