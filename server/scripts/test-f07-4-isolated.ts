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
import { businessYearOf } from '../../src/utils/businessCalendar.ts';
import { getServerConfig, type ServerConfig } from '../config.ts';
import { createDbPool } from '../db/client.ts';
import { addDays } from '../../src/utils/dateUtils.ts';
import {
  buildOverdueUnits,
  groupSubtasksByTaskId,
} from '../../src/selectors/dashboardSelectors.ts';

/**
 * Isolated PostgreSQL integration suite for F07.4 — GET /api/reports/summary (REP-01…REP-04, AC-HS-04,
 * AC-CV-06, AC-R05/R06/R07/R13, AC-SEC-01).
 *
 * LOCAL disposable PostgreSQL only (ISOLATED_PG_ADMIN_URL on 127.0.0.1/localhost). All business writes and all report
 * reads go through the real HTTP stack as role pcc_app_runtime. To observe "past periods" the harness time-shifts
 * already-written journal rows as the disposable-DB superuser (append-only trigger disabled only inside the shift helper);
 * the application code is never altered for the test.
 */

const { Client } = pg;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const REPO_ROOT = process.cwd();
const PRE_MIGRATIONS = [
  'supabase/migrations/202612160001_f06_1_business_schema.sql',
  'supabase/migrations/202612160002_f06_1_runtime_role.sql',
  'supabase/migrations/202612190003_f06_2_auth_security_schema.sql',
  'supabase/migrations/202612190004_f06_2_auth_runtime_grants.sql',
  'supabase/migrations/202612190005_f06_4_event_status_and_folder.sql',
];
const MIGRATION_0007 = 'supabase/migrations/202612220007_f08_completion_date_and_optional_subtask_due.sql';
const MIGRATION_0006 = 'supabase/migrations/202612200006_f07_1_folder_task_hierarchy_and_lifecycle.sql';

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

async function withClient<T>(connectionString: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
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
  const dbName = `pcc_f074_${crypto.randomBytes(4).toString('hex')}`;

  await withClient(adminUrl, async (client) => {
    for (const role of ['anon', 'authenticated']) {
      const exists = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [role]);
      if (exists.rows.length === 0) await client.query(`CREATE ROLE "${role}" NOLOGIN NOINHERIT`);
    }
    const rtExists = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime'`);
    const roleSql = rtExists.rows.length === 0 ? 'CREATE ROLE pcc_app_runtime LOGIN' : 'ALTER ROLE pcc_app_runtime WITH LOGIN';
    await client.query(
      `${roleSql} NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${runtimePassword}'`,
    );
    await client.query(`CREATE DATABASE "${dbName}" ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
  });

  const migUrl = buildDbUrl(adminParsed, dbName);
  const rtUrl = buildDbUrl(adminParsed, dbName, 'pcc_app_runtime', runtimePassword);
  const runtimePool = createDbPool(rtUrl, null);
  let server: http.Server | null = null;
  const checks: Record<string, string> = {};
  const admin = <T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = []) =>
    withClient(migUrl, async (c) => (await c.query<T>(sql, params)).rows);

  try {
    // -----------------------------------------------------------------
    // Fixture: legacy (pre-0006) data → apply 0006 → history marker moved 40 days back
    // -----------------------------------------------------------------
    const serverToday = (
      await withClient(migUrl, async (c) =>
        (await c.query(`SELECT to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS d`)).rows[0].d,
      )
    ) as string;
    const T = serverToday;
    const D = (n: number): string => addDays(T, n);
    const legacy = {
      folder: crypto.randomUUID(),
      doneTask: crypto.randomUUID(),
      openTask: crypto.randomUUID(),
      doneEvent: crypto.randomUUID(),
      schedEvent: crypto.randomUUID(),
    };
    await withClient(migUrl, async (client) => {
      for (const rel of PRE_MIGRATIONS) await client.query(await fs.readFile(path.join(REPO_ROOT, rel), 'utf8'));
      await client.query(`INSERT INTO public.folders (id, name, parent_id, due_date, notes) VALUES ($1, 'Hồ sơ cũ', NULL, NULL, '')`, [legacy.folder]);
      await client.query(
        `INSERT INTO public.tasks (id, title, folder_id, status, previous_status, priority, due_date, completed_at, notes)
         VALUES ($1, 'Việc cũ đã xong', $3, 'done', 'in_progress', 'normal', $4, $4, ''),
                ($2, 'Việc cũ đang làm', $3, 'in_progress', 'in_progress', 'normal', NULL, NULL, '')`,
        [legacy.doneTask, legacy.openTask, legacy.folder, D(-43)],
      );
      await client.query(
        `INSERT INTO public.events (id, title, event_date, is_all_day, start_time, end_time, location, notes, status, folder_id)
         VALUES ($1, 'Sự kiện cũ đã diễn ra', $3, true, NULL, NULL, '', '', 'completed', $4),
                ($2, 'Sự kiện cũ chờ', $5, true, NULL, NULL, '', '', 'scheduled', $4)`,
        [legacy.doneEvent, legacy.schedEvent, D(-42), legacy.folder, D(-41)],
      );
      await client.query(await fs.readFile(path.join(REPO_ROOT, MIGRATION_0006), 'utf8'));
      await client.query(await fs.readFile(path.join(REPO_ROOT, MIGRATION_0007), 'utf8'));
    });

    // History "began" 40 days ago: shift marker + baseline rows (disposable DB only).
    const shiftJournal = async (days: number, afterId: number, upToId: number): Promise<void> => {
      await withClient(migUrl, async (c) => {
        await c.query('ALTER TABLE public.work_lifecycle_events DISABLE TRIGGER trg_wle_append_only');
        try {
          await c.query(
            `UPDATE public.work_lifecycle_events
                SET occurred_at = occurred_at - make_interval(days => $1),
                    entity_created_at = entity_created_at - make_interval(days => $1),
                    completed_at_ts = completed_at_ts - make_interval(days => $1),
                    event_completed_at = event_completed_at - make_interval(days => $1),
                    effective_date = CASE
                      WHEN entity_type IN ('task','subtask') AND completed_at_ts IS NOT NULL
                        THEN ((completed_at_ts - make_interval(days => $1)) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                      ELSE effective_date END
              WHERE id > $2 AND id <= $3`,
            [days, afterId, upToId],
          );
          // Snapshot rows that merely carry a completion forward (rename/move/restore…) must keep the SAME completion
          // instant as the original `completed` row: the live tables hold the real (unshifted) value, so re-align them.
          await c.query(
            `UPDATE public.work_lifecycle_events AS r
                SET completed_at_ts = c.completed_at_ts,
                    effective_date = c.effective_date
               FROM public.work_lifecycle_events AS c
              WHERE r.id > $1 AND r.id <= $2
                AND r.entity_type IN ('task','subtask')
                AND r.event_type <> 'completed'
                AND r.completed_at_ts IS NOT NULL
                AND c.id = (
                  SELECT max(x.id) FROM public.work_lifecycle_events AS x
                   WHERE x.entity_type = r.entity_type AND x.entity_id = r.entity_id
                     AND x.event_type = 'completed' AND x.id < r.id)`,
            [afterId, upToId],
          );
        } finally {
          await c.query('ALTER TABLE public.work_lifecycle_events ENABLE TRIGGER trg_wle_append_only');
        }
      });
    };
    const maxJournalId = async (): Promise<number> =>
      Number((await admin(`SELECT COALESCE(max(id), 0) AS m FROM public.work_lifecycle_events`))[0].m);
    let cursor = 0;
    {
      const top = await maxJournalId();
      await shiftJournal(40, 0, top);
      cursor = top;
    }
    const markerDate = (
      await admin(`SELECT to_char(occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS d FROM public.work_lifecycle_events WHERE event_type='history_started'`)
    )[0].d as string;
    assert.equal(markerDate, D(-40));

    // -----------------------------------------------------------------
    // App + auth
    // -----------------------------------------------------------------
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
    const hdr = (cookie?: string): Record<string, string> => ({
      'content-type': 'application/json',
      origin: TRUSTED_ORIGIN,
      'x-requested-with': 'XMLHttpRequest',
      'x-forwarded-proto': 'https',
      'x-vercel-forwarded-for': '203.0.113.40',
      ...(cookie ? { cookie } : {}),
    });
    const login = await sendHttp(port, { method: 'POST', path: '/api/auth/login', headers: hdr(), body: JSON.stringify({ pin: testPin }) });
    assert.equal(login.status, 200);
    const cookie = extractCookiePair(login.headers['set-cookie'], PROD_SESSION_COOKIE_NAME);

    const post = (p: string, body: unknown) => sendHttp(port, { method: 'POST', path: p, headers: hdr(cookie), body: JSON.stringify(body) });
    const patch = (p: string, body: unknown) => sendHttp(port, { method: 'PATCH', path: p, headers: hdr(cookie), body: JSON.stringify(body) });
    const getAuthed = (p: string) => sendHttp(port, { method: 'GET', path: p, headers: hdr(cookie) });
    const report = async (query: string): Promise<any> => {
      const res = await getAuthed(`/api/reports/summary?${query}`);
      assert.equal(res.status, 200, `${query} → ${res.status} ${JSON.stringify(res.json)}`);
      assert.equal(res.json!.ok, true);
      return res.json!.data;
    };
    const range = (from: string, to: string, extra = ''): string => `periodType=custom&from=${from}&to=${to}${extra}`;
    const snapshot = async (): Promise<any> => (await getAuthed('/api/dashboard')).json!.data;

    const mkFolder = async (name: string, year = 2026): Promise<string> => {
      const r = await post('/api/folders', { name, parentId: null, folderType: 'thematic', businessYear: year, dueDate: null, notes: '', clientRequestId: crypto.randomUUID() });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json!.data.id as string;
    };
    const mkTask = async (title: string, folderId: string | null, over: Record<string, unknown> = {}): Promise<string> => {
      const r = await post('/api/tasks', { title, folderId, businessYear: 2026, dueDate: null, priority: 'normal', notes: '', clientRequestId: crypto.randomUUID(), ...over });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json!.data.id as string;
    };
    const taskBody = (t: any, over: Record<string, unknown>) => ({
      title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate, folderId: t.folderId, businessYear: t.businessYear, notes: t.notes ?? '', ...over,
    });
    const patchTask = async (id: string, over: Record<string, unknown>): Promise<HttpResponse> => {
      const t = (await snapshot()).tasks.find((x: any) => x.id === id);
      return patch(`/api/tasks/${id}`, taskBody(t, over));
    };
    const mkSub = async (taskId: string, title: string, dueDate: string): Promise<string> => {
      const r = await post(`/api/tasks/${taskId}/subtasks`, { title, dueDate, notes: '', clientRequestId: crypto.randomUUID() });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json!.data.subtask.id as string;
    };
    const setSub = async (id: string, status: string) => {
      const r = await patch(`/api/subtasks/${id}`, { status });
      assert.equal(r.status, 200, JSON.stringify(r.json));
    };
    const mkEvent = async (title: string, date: string, folderId: string | null, year = 2026): Promise<string> => {
      const r = await post('/api/events', { title, date, isAllDay: true, startTime: null, endTime: null, location: '', notes: '', folderId, businessYear: year, clientRequestId: crypto.randomUUID() });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json!.data.id as string;
    };
    const setEvent = async (id: string, status: string) => {
      const e = (await snapshot()).events.find((x: any) => x.id === id);
      const r = await patch(`/api/events/${id}`, {
        title: e.title, date: e.date, isAllDay: e.isAllDay, startTime: e.startTime, endTime: e.endTime, location: e.location, notes: e.notes, status, folderId: e.folderId, businessYear: e.businessYear,
      });
      assert.equal(r.status, 200, JSON.stringify(r.json));
    };
    const shiftPhase = async (days: number): Promise<void> => {
      const top = await maxJournalId();
      await shiftJournal(days, cursor, top);
      cursor = top;
    };

    // -----------------------------------------------------------------
    // REP-01 — legacy completion before 0006, later reopened / renamed
    // -----------------------------------------------------------------
    const preQ = range(D(-45), D(-41));
    const preBefore = await report(preQ);
    assert.equal(preBefore.period.filterKind, 'date_range');
    assert.equal(preBefore.periodResults.summary.completedTasksCount, 1);
    const legacyTaskRow = preBefore.periodResults.details.completedTasks[0];
    assert.equal(legacyTaskRow.title, 'Việc cũ đã xong');
    assert.equal(legacyTaskRow.folderName, 'Hồ sơ cũ');
    assert.equal(legacyTaskRow.completedAt, D(-43));
    assert.equal(legacyTaskRow.completedAtTs, null, 'R05: no fabricated timestamp');
    assert.equal(legacyTaskRow.isLegacyRecord, true);
    assert.equal(preBefore.periodResults.summary.completedEventsCount, 1);
    assert.equal(preBefore.periodResults.summary.scheduledEventsInPeriodCount, null);
    assert.equal(preBefore.periodResults.summary.cancelledEventsInPeriodCount, null);
    assert.equal(preBefore.periodResults.summary.lateConfirmedEventsCount, null);
    assert.equal(preBefore.historyCoverage.includesLegacyBaseline, true);
    assert.equal(preBefore.historyCoverage.historyStartDate, D(-40));
    assert.ok(String(preBefore.historyCoverage.legacyNotice).startsWith('Dữ liệu trước ngày bắt đầu nhật ký'));
    assert.equal(preBefore.activeWorkSnapshot.asOfDate, T);

    // mutate legacy rows: reopen task, rename folder, move to another folder
    const reopen = await patchTask(legacy.doneTask, { status: 'in_progress' });
    assert.equal(reopen.status, 200, JSON.stringify(reopen.json));
    const renameLegacyFolder = await patch(`/api/folders/${legacy.folder}`, { name: 'Hồ sơ cũ (đổi tên)', dueDate: null, notes: '' });
    assert.equal(renameLegacyFolder.status, 200, JSON.stringify(renameLegacyFolder.json));
    const folderMoveTarget = await mkFolder('Hồ sơ chuyển đến');
    const moveLegacy = await patchTask(legacy.doneTask, { folderId: folderMoveTarget });
    assert.equal(moveLegacy.status, 200, JSON.stringify(moveLegacy.json));
    await shiftPhase(30); // all of this happened "30 days ago" → still after the marker (T-40)

    const preAfter = await report(preQ);
    assert.deepEqual(preAfter.periodResults.details.completedTasks, preBefore.periodResults.details.completedTasks, 'baseline result preserved after reopen/rename/move');
    assert.deepEqual(preAfter.periodResults.summary, preBefore.periodResults.summary);
    assert.equal(preAfter.periodResults.details.completedTasks.length, 1, 'no double counting');
    // period cutting across the marker: reopened legacy task no longer counted, legacy event still counted & flagged
    const crossing = await report(range(D(-45), D(-20)));
    assert.equal(crossing.periodResults.summary.completedTasksCount, 0, 'reopened before cutoff → not counted (§3.5.2 A)');
    assert.equal(crossing.periodResults.summary.completedEventsCount, 1);
    assert.equal(crossing.periodResults.details.events.find((e: any) => e.status === 'completed').isLegacyRecord, true);
    assert.equal(crossing.periodResults.summary.scheduledEventsInPeriodCount, null, 'period starts before marker → unknown, not 0');
    assert.ok(crossing.historyCoverage.legacyNotice !== null);
    // period starting after the marker date → numbers
    const afterMarker = await report(range(D(-39), D(-20)));
    assert.equal(typeof afterMarker.periodResults.summary.scheduledEventsInPeriodCount, 'number');
    assert.equal(afterMarker.periodResults.summary.completedTasksCount, 0);
    checks['REP-01_LEGACY_BASELINE_PRESERVED_AFTER_REOPEN_RENAME_MOVE'] = 'PASS';

    // -----------------------------------------------------------------
    // REP-03 phase A (T-20): parent + subtasks, standalone task, events
    // -----------------------------------------------------------------
    const folderA = await mkFolder('Hồ sơ A');
    const folderB = await mkFolder('Hồ sơ B');
    const parent = await mkTask('Việc cha', folderA, { businessYear: 2026, dueDate: D(30) });
    const sub1 = await mkSub(parent, 'Việc con 1', D(-19));
    const sub2 = await mkSub(parent, 'Việc con 2', D(20));
    await setSub(sub1, 'done');
    const solo = await mkTask('Việc lẻ', folderA, { businessYear: 2026 });
    assert.equal((await patchTask(solo, { status: 'done' })).status, 200);
    const evLate = await mkEvent('Sự kiện xác nhận muộn', D(-12), folderA);
    const evPlain = await mkEvent('Sự kiện thường', D(-11), folderA);
    const evCancel = await mkEvent('Sự kiện hủy', D(-10), folderA);
    await shiftPhase(20);

    // phase B (T-10): rename parent, move to folder B, change business year, rename folder A, cancel event
    assert.equal((await patchTask(parent, { title: 'Việc cha (đổi tên)' })).status, 200);
    assert.equal((await patchTask(parent, { folderId: folderB })).status, 200);
    assert.equal((await patchTask(parent, { businessYear: 2027 })).status, 200);
    assert.equal((await patch(`/api/folders/${folderA}`, { name: 'Hồ sơ A (mới)', dueDate: null, notes: '' })).status, 200);
    await setEvent(evCancel, 'cancelled');
    await shiftPhase(10);

    // phase C (T-3): cancel parent
    assert.equal((await patchTask(parent, { status: 'cancelled' })).status, 200);
    await shiftPhase(3);

    // --- period reads (cutoff before each later phase)
    const pA = await report(range(D(-25), D(-15)));
    const subA = pA.periodResults.details.completedSubtasks;
    assert.equal(subA.length, 1);
    assert.equal(subA[0].title, 'Việc con 1');
    assert.equal(subA[0].parentTitleSnapshot, 'Việc cha');
    assert.equal(subA[0].folderName, 'Hồ sơ A');
    assert.equal(subA[0].businessYear, 2026);
    assert.deepEqual(pA.periodResults.details.completedTasks.map((t: any) => t.title), ['Việc lẻ']);
    const nodeA = pA.periodResults.byFolder.find((n: any) => n.folderId === folderA);
    assert.equal(nodeA.folderName, 'Hồ sơ A', 'old period keeps the folder name at its cutoff');
    assert.equal(nodeA.totalCounts.completedTasksCount, 1);
    assert.equal(nodeA.totalCounts.completedSubtasksCount, 1);
    assert.equal(pA.cutoffAt, new Date(`${D(-14)}T00:00:00+07:00`).toISOString());
    assert.equal(pA.period.isPastPeriod, true);

    const pB = await report(range(D(-14), D(-8)));
    assert.equal(pB.periodResults.summary.completedSubtasksCount, 0, 'rename/move/year change does not move the true completion date');
    assert.equal(pB.periodResults.summary.completedTasksCount, 0);

    const merged = await report(range(D(-25), D(-8)));
    assert.equal(merged.periodResults.summary.completedSubtasksCount, 1, 'merged period counts one object once');
    assert.equal(merged.periodResults.details.completedSubtasks[0].parentTitleSnapshot, 'Việc cha (đổi tên)');
    assert.equal(merged.periodResults.details.completedSubtasks[0].folderName, 'Hồ sơ B');
    assert.equal(merged.periodResults.details.completedSubtasks[0].businessYear, 2027);
    const nodeAMerged = merged.periodResults.byFolder.find((n: any) => n.folderId === folderA);
    assert.equal(nodeAMerged.folderName, 'Hồ sơ A (mới)', 'folder name taken from the snapshot at the period cutoff');
    assert.equal(merged.periodResults.byFolder.find((n: any) => n.folderId === folderB).totalCounts.completedSubtasksCount, 1);
    const sumTree =
      merged.periodResults.byFolder.reduce((a: number, n: any) => a + n.totalCounts.completedSubtasksCount, 0) +
      merged.periodResults.unassigned.counts.completedSubtasksCount;
    assert.equal(sumTree, merged.periodResults.summary.completedSubtasksCount, 'tree + unassigned equals summary');

    const afterCancel = await report(range(D(-25), D(-1)));
    assert.equal(afterCancel.periodResults.summary.completedSubtasksCount, 0, 'parent cancelled at cutoff → subtask not counted');
    assert.deepEqual(afterCancel.periodResults.details.completedTasks.map((t: any) => t.title), ['Việc lẻ']);
    checks['REP-03_PARENT_RENAME_FOLDER_YEAR_CANCEL_SNAPSHOTS'] = 'PASS';

    // phase D (now): restore parent, finish the checklist, extra fixtures
    assert.equal((await post(`/api/tasks/${parent}/restore`, {})).status, 200);
    await setSub(sub2, 'done');
    const parentNow = (await snapshot()).tasks.find((t: any) => t.id === parent);
    assert.equal(parentNow.status, 'done', 'last tick completes the parent');
    await setEvent(evLate, 'completed');
    await setEvent(evPlain, 'completed');

    const restored = await report(range(D(-25), T));
    assert.equal(restored.periodResults.summary.completedSubtasksCount, 2, 'restored parent → subtasks counted again');
    assert.ok(restored.periodResults.details.completedTasks.some((t: any) => t.title === 'Việc cha (đổi tên)'));
    const bizNow2027 = await report('periodType=year&yearMode=business&businessYear=2027');
    assert.equal(bizNow2027.period.filterKind, 'business_year');
    assert.equal(bizNow2027.period.fromDate, null);
    assert.equal(bizNow2027.period.toDate, null);
    assert.equal(bizNow2027.periodResults.summary.completedSubtasksCount, 2);
    assert.equal(bizNow2027.periodResults.summary.completedTasksCount, 1);
    const bizNow2026 = await report('periodType=year&yearMode=business&businessYear=2026');
    assert.deepEqual(bizNow2026.periodResults.details.completedTasks.map((t: any) => t.title).sort(), ['Việc lẻ']);
    assert.equal(bizNow2026.periodResults.summary.completedSubtasksCount, 0, 'parent moved to 2027 → child follows (propagated snapshot)');
    checks['REP-03_BUSINESS_YEAR_SNAPSHOT_PROPAGATION_AND_RESTORE'] = 'PASS';

    // -----------------------------------------------------------------
    // REP-02 — scheduled stays scheduled; late confirmation; merged period once
    // -----------------------------------------------------------------
    const oldWindow = await report(range(D(-14), D(-8)));
    assert.equal(oldWindow.periodResults.summary.completedEventsCount, 0, 'confirmation after cutoff does not rewrite the closed period');
    assert.equal(oldWindow.periodResults.summary.scheduledEventsInPeriodCount, 2, 'late+plain were scheduled at cutoff; cancelled one excluded');
    assert.equal(oldWindow.periodResults.summary.cancelledEventsInPeriodCount, 1);
    const confirmWindow = await report(range(D(-6), T));
    assert.equal(confirmWindow.periodResults.summary.completedEventsCount, 0, 'events dated before the window never count as in-window events');
    assert.equal(confirmWindow.periodResults.summary.lateConfirmedEventsCount, 2);
    assert.deepEqual(
      confirmWindow.periodResults.details.lateConfirmedEvents.map((e: any) => e.title).sort(),
      ['Sự kiện thường', 'Sự kiện xác nhận muộn'],
    );
    for (const item of confirmWindow.periodResults.details.lateConfirmedEvents) {
      assert.ok(item.confirmedAt && item.eventDate < D(-6));
    }
    const mergedEvents = await report(range(D(-14), T));
    assert.equal(mergedEvents.periodResults.summary.completedEventsCount, 2, 'merged period counts once');
    assert.equal(mergedEvents.periodResults.summary.lateConfirmedEventsCount, 0);
    const newEvent = await mkEvent('Sự kiện sắp tới', D(5), null);
    const upcomingWindow = await report(range(D(1), D(7)));
    assert.equal(upcomingWindow.periodResults.summary.scheduledEventsInPeriodCount, 1, 'creating an event never changes its status');
    assert.equal(upcomingWindow.periodResults.summary.completedEventsCount, 0);
    assert.equal((await snapshot()).events.find((e: any) => e.id === newEvent).status, 'scheduled');
    const folderFiltered = await report(range(D(-14), D(7), `&folderId=${folderA}`));
    assert.ok(folderFiltered.periodResults.details.events.every((e: any) => e.folderName !== null));
    checks['REP-02_EVENT_STATUS_LATE_CONFIRMATION_AND_FILTERS'] = 'PASS';

    // -----------------------------------------------------------------
    // REP-04 (DB): cutoff boundary, microsecond edge, identical timestamps, year crossing R13
    // -----------------------------------------------------------------
    const synthetic = async (rows: Array<{ id: string; event: string; status: string; at: string; doneAt: string | null; year?: number }>): Promise<void> => {
      const uuidOf = new Map<string, string>();
      await withClient(migUrl, async (c) => {
        for (const r of rows) {
          if (!uuidOf.has(r.id)) uuidOf.set(r.id, crypto.randomUUID());
          await c.query(
            `INSERT INTO public.work_lifecycle_events
               (entity_type, entity_id, event_type, occurred_at, entity_created_at, is_legacy, effective_date, completed_at_ts,
                business_year, title_snapshot, next_status)
             VALUES ('task', $1::uuid, $2, $4::timestamptz, $4::timestamptz, false,
                     CASE WHEN $5::timestamptz IS NULL THEN NULL ELSE ($5::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date END,
                     $5::timestamptz, $6, $7, $3)`,
            [uuidOf.get(r.id), r.event, r.status, r.at, r.doneAt, r.year ?? 2026, r.id],
          );
        }
      });
    };
    const edgeEnd = `${D(-31)}T17:00:00Z`; // = 00:00 VN of D(-30)
    const justBefore = `${D(-31)}T16:59:59.999999Z`;
    await synthetic([
      { id: 'edge-in', event: 'completed', status: 'done', at: justBefore, doneAt: justBefore },
      { id: 'edge-out', event: 'completed', status: 'done', at: edgeEnd, doneAt: edgeEnd },
      { id: 'tie-1', event: 'completed', status: 'done', at: `${D(-33)}T05:00:00Z`, doneAt: `${D(-33)}T05:00:00Z` },
      { id: 'tie-1', event: 'reopened', status: 'in_progress', at: `${D(-33)}T05:00:00Z`, doneAt: null },
      { id: 'tie-2', event: 'reopened', status: 'in_progress', at: `${D(-33)}T05:00:00Z`, doneAt: null },
      { id: 'tie-2', event: 'completed', status: 'done', at: `${D(-33)}T05:00:00Z`, doneAt: `${D(-33)}T05:00:00Z` },
    ]);
    const edgePrev = await report(range(D(-35), D(-31)));
    const titlesPrev = edgePrev.periodResults.details.completedTasks.map((t: any) => t.title);
    assert.ok(titlesPrev.includes('edge-in'));
    assert.ok(!titlesPrev.includes('edge-out'), 'row at exactly 00:00 VN belongs to the next half-open period');
    assert.ok(!titlesPrev.includes('tie-1'), 'completed then reopened with identical occurred_at → open (id order)');
    assert.ok(titlesPrev.includes('tie-2'), 'reopened then completed with identical occurred_at → done (id order)');
    const edgeNext = await report(range(D(-30), D(-26)));
    assert.deepEqual(edgeNext.periodResults.details.completedTasks.map((t: any) => t.title), ['edge-out']);
    checks['REP-04_DB_HALF_OPEN_CUTOFF_AND_IDENTITY_ORDER'] = 'PASS';

    const y2025 = await mkTask('Tổng kết năm 2025', null, { businessYear: 2025, dueDate: null });
    assert.equal((await patchTask(y2025, { status: 'done' })).status, 200);
    // F08 R17.7: a task assigned to business year 2025 but completed NOW is a result of the
    // business year of its actual completion date; the assigned year is preserved on the item.
    const bizNow = businessYearOf(T);
    assert.notEqual(bizNow, 2025);
    const biz2025 = await report('periodType=year&businessYear=2025');
    assert.equal(biz2025.period.yearMode, 'business');
    assert.equal(
      biz2025.periodResults.details.completedTasks.some((t: any) => t.title === 'Tổng kết năm 2025'),
      false,
      'result year follows the actual completion date, not the assigned year',
    );
    const bizCur = await report(`periodType=year&businessYear=${bizNow}`);
    const crossItem = bizCur.periodResults.details.completedTasks.find((t: any) => t.title === 'Tổng kết năm 2025');
    assert.ok(crossItem, 'counted in the business year of the completion date');
    assert.equal(crossItem.businessYear, 2025);
    assert.equal(crossItem.resultYear, bizNow);
    const cal2025 = await report('periodType=year&yearMode=calendar&businessYear=2025');
    assert.equal(cal2025.period.filterKind, 'date_range');
    assert.equal(cal2025.period.fromDate, '2025-01-01');
    assert.equal(cal2025.periodResults.summary.completedTasksCount, 0);
    checks['REP-04_R13_BUSINESS_YEAR_DB'] = 'PASS';

    // -----------------------------------------------------------------
    // R06 — blocks 2/3 are current-state only and consistent with Leaf-Unit selectors
    // -----------------------------------------------------------------
    const od1 = await mkTask('Quá hạn lẻ', null, { dueDate: D(-2), businessYear: Number(T.slice(0, 4)) });
    const od2 = await mkTask('Cha chưa đến hạn', null, { dueDate: D(10), businessYear: Number(T.slice(0, 4)) });
    await mkSub(od2, 'Con quá hạn', D(-1));
    const od3 = await mkTask('Cha quá hạn con chưa đến hạn', null, { dueDate: D(-5), businessYear: Number(T.slice(0, 4)) });
    await mkSub(od3, 'Con chưa đến hạn', D(3));
    assert.equal((await patchTask(od1, { status: 'in_progress' })).status, 200);
    const reportNow = await report(range(D(-7), T));
    const reportOld = await report(range(D(-45), D(-41)));
    const snap = await snapshot();
    const expectedUnits = buildOverdueUnits(
      snap.tasks.filter((t: any) => t.status !== 'cancelled'),
      groupSubtasksByTaskId(snap.subtasks),
      T,
    );
    assert.equal(reportNow.activeWorkSnapshot.openOverdueLeafCount, expectedUnits.length);
    assert.ok(reportNow.activeWorkSnapshot.openOverdueLeafCount >= 3);
    assert.ok(
      reportNow.activeWorkSnapshot.overdueLeafItems.some((i: any) => i.isParentOverdueSafeguard && i.title === 'Cha quá hạn con chưa đến hạn'),
      'R02 parent safeguard present',
    );
    assert.equal(reportNow.activeWorkSnapshot.inProgressTasksCount, snap.tasks.filter((t: any) => t.status === 'in_progress').length);
    assert.deepEqual(reportNow.activeWorkSnapshot, reportOld.activeWorkSnapshot, 'active snapshot ignores the report window');
    assert.deepEqual(reportNow.currentFolderProgress, reportOld.currentFolderProgress, 'current progress ignores the report window');
    const nodeFolderB = reportNow.currentFolderProgress.nodes.find((n: any) => n.folderId === folderB);
    assert.equal(nodeFolderB.totalCount, 1);
    assert.equal(nodeFolderB.completedCount, 1);
    assert.equal(nodeFolderB.percentage, 100);
    assert.equal(nodeFolderB.activeSubtaskCount, 2);
    assert.equal(nodeFolderB.completedSubtaskCount, 2);
    assert.ok(!('percentage' in reportNow.periodResults));
    const bizBlocks = await report(`periodType=year&businessYear=${Number(T.slice(0, 4)) - 5}`);
    assert.equal(bizBlocks.activeWorkSnapshot.openOverdueLeafCount, 0, 'business-year scope applies year Y to the active snapshot');
    checks['R06_THREE_BLOCKS_SEPARATE_AND_LEAF_UNIT_CONSISTENT'] = 'PASS';

    // -----------------------------------------------------------------
    // HTTP contract: validation, auth, read-only, no write verbs
    // -----------------------------------------------------------------
    const journalBefore = (await admin(`SELECT count(*)::int AS n FROM public.work_lifecycle_events`))[0].n as number;
    for (const q of [
      'periodType=week&businessYear=2026',
      'periodType=custom&from=2026-02-30&to=2026-03-01',
      `periodType=custom&from=2020-01-01&to=2026-12-31`,
      'periodType=year&yearMode=business&from=2026-01-01',
      'periodType=week&unknown=1',
      'periodType=week&periodType=month',
      'periodType=year&folderId=nope',
      '',
    ]) {
      const bad = await getAuthed(`/api/reports/summary?${q}`);
      assert.equal(bad.status, 400, q);
      assert.equal(bad.json!.code, 'VALIDATION_ERROR');
    }
    const anon = await sendHttp(port, { method: 'GET', path: '/api/reports/summary?periodType=week', headers: hdr() });
    assert.equal(anon.status, 401);
    assert.ok(!JSON.stringify(anon.json).includes('periodResults'));
    for (const method of ['POST', 'PATCH', 'DELETE', 'PUT']) {
      const r = await sendHttp(port, { method, path: '/api/reports/summary?periodType=week', headers: hdr(cookie), body: method === 'DELETE' ? undefined : '{}' });
      assert.ok(r.status >= 400 && r.status < 500, `${method} must not be a report route`);
    }
    const week = await report('periodType=week');
    assert.equal(week.period.fromDate <= T && T <= week.period.toDate, true);
    assert.equal(new Date(`${week.period.fromDate}T00:00:00Z`).getUTCDay(), 1, 'week starts on Monday');
    assert.equal(week.period.isPastPeriod, false);
    assert.equal(week.cutoffAt, week.reportAsOfTs, 'running period → cutoff = reportAsOfTs');
    const month = await report('periodType=month');
    assert.equal(month.period.fromDate.endsWith('-15'), true, 'R15 reporting month starts on the 15th');
    assert.equal(month.period.toDate.endsWith('-14'), true, 'R15 reporting month ends on the 14th');
    const journalAfter = (await admin(`SELECT count(*)::int AS n FROM public.work_lifecycle_events`))[0].n as number;
    assert.equal(journalAfter, journalBefore, 'reports are read-only');
    const grants = await admin(
      `SELECT privilege_type FROM information_schema.role_table_grants WHERE grantee = 'pcc_app_runtime' AND table_name = 'work_lifecycle_events' ORDER BY 1`,
    );
    assert.deepEqual(grants.map((g: any) => g.privilege_type), ['INSERT', 'SELECT'], 'AC-SEC-01 unchanged');
    checks['HTTP_CONTRACT_VALIDATION_AUTH_READ_ONLY_AC-SEC-01'] = 'PASS';

    console.log(JSON.stringify({ verdict: 'PASS', today: T, checks }, null, 2));
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await runtimePool.end().catch(() => {});
    await withClient(adminUrl, async (client) => {
      await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
