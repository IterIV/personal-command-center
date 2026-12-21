import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import pg from 'pg';

/**
 * Re-runnable Isolated PostgreSQL Verification Suite for F07.1-A (DB-01, DB-02, DB-03 & Concurrency).
 *
 * Safety boundary:
 *   - Strictly requires ISOLATED_PG_ADMIN_URL pointing to a local disposable PostgreSQL instance
 *     (localhost / 127.0.0.1 / ::1). Refuses any remote host so real Supabase can never be touched.
 *   - Creates disposable UTF-8 databases, runs migrations 0001..0006 + 0006_down + verify-schema.ts --expect-f07,
 *     and drops all disposable databases in finally.
 *   - Zero embedded binaries or data files stored in the repository.
 *
 * Usage:
 *   ISOLATED_PG_ADMIN_URL="postgresql://postgres:postgres@127.0.0.1:54399/postgres" \
 *     npx tsx server/scripts/test-f07-1-migration.ts
 */

const { Client } = pg;

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const REPO_ROOT = process.cwd();

const MIGRATIONS_0001_0005 = [
  'supabase/migrations/202612160001_f06_1_business_schema.sql',
  'supabase/migrations/202612160002_f06_1_runtime_role.sql',
  'supabase/migrations/202612190003_f06_2_auth_security_schema.sql',
  'supabase/migrations/202612190004_f06_2_auth_runtime_grants.sql',
  'supabase/migrations/202612190005_f06_4_event_status_and_folder.sql',
];
const MIGRATION_0006 =
  'supabase/migrations/202612200006_f07_1_folder_task_hierarchy_and_lifecycle.sql';
const ROLLBACK_0006 =
  'supabase/rollbacks/202612200006_f07_1_folder_task_hierarchy_and_lifecycle_down.sql';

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
      `Refusing to run destructive isolated DB tests against non-local host "${parsed.hostname}".`,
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

async function readSql(relPath: string): Promise<string> {
  return fs.readFile(path.join(REPO_ROOT, relPath), 'utf8');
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

async function createTempDatabase(adminUrl: string, dbName: string): Promise<void> {
  assert.match(dbName, /^[a-z0-9_]+$/);
  await withClient(adminUrl, async (client) => {
    await client.query(
      `CREATE DATABASE "${dbName}" ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`,
    );
  });
}

async function dropTempDatabase(adminUrl: string, dbName: string): Promise<void> {
  await withClient(adminUrl, async (client) => {
    await client.query(
      `SELECT pg_terminate_backend(pid)
         FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName],
    );
    await client.query(`DROP DATABASE IF EXISTS "${dbName}"`);
  });
}

async function ensureSupabaseCompatibleRoles(
  adminUrl: string,
  runtimePassword: string,
): Promise<void> {
  await withClient(adminUrl, async (client) => {
    for (const role of ['anon', 'authenticated']) {
      const exists = await client.query(
        `SELECT 1 FROM pg_roles WHERE rolname = $1`,
        [role],
      );
      if (exists.rows.length === 0) {
        await client.query(`CREATE ROLE "${role}" NOLOGIN NOINHERIT`);
      }
    }

    const rtExists = await client.query(
      `SELECT 1 FROM pg_roles WHERE rolname = 'pcc_app_runtime'`,
    );
    if (rtExists.rows.length === 0) {
      await client.query(
        `CREATE ROLE pcc_app_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${runtimePassword.replace(/'/g, "''")}'`,
      );
    } else {
      await client.query(
        `ALTER ROLE pcc_app_runtime WITH LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${runtimePassword.replace(/'/g, "''")}'`,
      );
    }
  });
}

function runVerifySchema(
  runtimeUrl: string,
  migrationUrl: string,
  extraArgs: string[],
): string {
  const tsxBin =
    process.platform === 'win32'
      ? path.join(REPO_ROOT, 'node_modules', '.bin', 'tsx.cmd')
      : path.join(REPO_ROOT, 'node_modules', '.bin', 'tsx');
  const res = spawnSync(
    tsxBin,
    ['server/scripts/verify-schema.ts', ...extraArgs],
    {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        DATABASE_URL: runtimeUrl,
        DATABASE_MIGRATION_URL: migrationUrl,
      },
      encoding: 'utf8',
      shell: process.platform === 'win32',
    },
  );
  if (res.status !== 0) {
    throw new Error(
      `verify-schema.ts ${extraArgs.join(' ')} failed (exit ${res.status}):\n${res.stdout}\n${res.stderr}`,
    );
  }
  return res.stdout;
}

async function computeBaselineChecksums(client: pg.Client): Promise<Record<string, string>> {
  const folders = await client.query<{ h: string }>(
    `SELECT md5(COALESCE(string_agg(
       id::text || '|' || name || '|' || COALESCE(parent_id::text, '') || '|' ||
       COALESCE(due_date::text, '') || '|' || notes || '|' || created_at::text || '|' || updated_at::text,
       E'\n' ORDER BY id
     ), '')) AS h FROM public.folders`,
  );
  const tasks = await client.query<{ h: string }>(
    `SELECT md5(COALESCE(string_agg(
       id::text || '|' || title || '|' || COALESCE(folder_id::text, '') || '|' ||
       status || '|' || previous_status || '|' || priority || '|' ||
       COALESCE(due_date::text, '') || '|' || COALESCE(completed_at::text, '') || '|' ||
       notes || '|' || created_at::text || '|' || updated_at::text,
       E'\n' ORDER BY id
     ), '')) AS h FROM public.tasks`,
  );
  const events = await client.query<{ h: string }>(
    `SELECT md5(COALESCE(string_agg(
       id::text || '|' || title || '|' || event_date::text || '|' || is_all_day::text || '|' ||
       COALESCE(start_time, '') || '|' || COALESCE(end_time, '') || '|' ||
       location || '|' || notes || '|' || status || '|' || COALESCE(folder_id::text, '') || '|' ||
       created_at::text || '|' || updated_at::text,
       E'\n' ORDER BY id
     ), '')) AS h FROM public.events`,
  );
  return {
    folders: folders.rows[0].h,
    tasks: tasks.rows[0].h,
    events: events.rows[0].h,
  };
}

async function expectRollbackAbort(
  migrationUrl: string,
  rollbackSql: string,
  mutateSql: string,
  label: string,
): Promise<void> {
  await withClient(migrationUrl, async (client) => {
    await client.query(mutateSql);
    let abortedCode: string | null = null;
    try {
      await client.query(rollbackSql);
    } catch (err) {
      abortedCode = (err as { code?: string }).code ?? 'UNKNOWN';
      await client.query('ROLLBACK').catch(() => {});
    }
    assert.equal(
      abortedCode,
      '23514',
      `Expected 0006_down to abort with 23514 for guard "${label}", got: ${String(abortedCode)}`,
    );

    const tablesRes = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_tables
        WHERE schemaname = 'public'`,
    );
    assert.equal(
      Number(tablesRes.rows[0].count),
      7,
      `Guard "${label}" must abort before DROP (expected 7 tables intact).`,
    );
  });
}

async function main(): Promise<void> {
  const adminParsed = parseLocalAdminUrl(process.env.ISOLATED_PG_ADMIN_URL);
  const adminUrl = adminParsed.toString();
  const runtimePassword = `pcc_rt_${crypto.randomBytes(8).toString('hex')}`;
  const runId = crypto.randomBytes(4).toString('hex');

  const sql0001To0005 = await Promise.all(MIGRATIONS_0001_0005.map(readSql));
  const sql0006 = await readSql(MIGRATION_0006);
  const sql0006Down = await readSql(ROLLBACK_0006);

  await ensureSupabaseCompatibleRoles(adminUrl, runtimePassword);

  const createdDbs: string[] = [];
  const createTrackedDb = async (suffix: string): Promise<string> => {
    const dbName = `pcc_f071_${suffix}_${runId}`;
    await createTempDatabase(adminUrl, dbName);
    createdDbs.push(dbName);
    return dbName;
  };

  try {
    // -------------------------------------------------------------------------
    // Suite A: Empty DB (DB-01, DB-03, empty rollback)
    // -------------------------------------------------------------------------
    const emptyDb = await createTrackedDb('empty');
    const emptyMigUrl = buildDbUrl(adminParsed, emptyDb);
    const emptyRtUrl = buildDbUrl(adminParsed, emptyDb, 'pcc_app_runtime', runtimePassword);

    await withClient(emptyMigUrl, async (client) => {
      for (const sql of sql0001To0005) {
        await client.query(sql);
      }
      await client.query(sql0006);
    });

    const rtVerify = JSON.parse(
      runVerifySchema(emptyRtUrl, emptyMigUrl, ['--expect-f07']),
    ) as { total: number; passed: number; failed: number };
    const migVerify = JSON.parse(
      runVerifySchema(emptyRtUrl, emptyMigUrl, ['--migration', '--expect-f07']),
    ) as { total: number; passed: number; failed: number };
    assert.equal(rtVerify.failed, 0);
    assert.equal(rtVerify.passed, rtVerify.total);
    assert.equal(migVerify.failed, 0);
    assert.equal(migVerify.passed, migVerify.total);

    // DB-03: direct SET ROLE anon / authenticated denied on all 7 tables
    const all7Tables = [
      'folders',
      'tasks',
      'events',
      'task_subtasks',
      'work_lifecycle_events',
      'app_sessions',
      'auth_rate_limits',
    ];
    await withClient(emptyMigUrl, async (client) => {
      for (const role of ['anon', 'authenticated']) {
        await client.query(`SET ROLE "${role}"`);
        for (const tbl of all7Tables) {
          await assert.rejects(
            () => client.query(`SELECT 1 FROM public."${tbl}" LIMIT 1`),
            (err: { code?: string }) => err.code === '42501',
            `Expected ${role} SELECT on public.${tbl} to fail with 42501`,
          );
        }
        await client.query('RESET ROLE');
      }
    });

    // Rollback on empty DB restores exact 5 tables
    await withClient(emptyMigUrl, async (client) => {
      await client.query(sql0006Down);
      const tbls = await client.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
      );
      assert.deepEqual(
        tbls.rows.map((r) => r.tablename),
        ['app_sessions', 'auth_rate_limits', 'events', 'folders', 'tasks'],
      );
    });

    // -------------------------------------------------------------------------
    // Suite B: Pre-0006 Fixture DB (DB-01, DB-02: R05, checksums, 7 abort guards + valid rollback)
    // -------------------------------------------------------------------------
    const setupFixtureDb = async (suffix: string) => {
      const dbName = await createTrackedDb(suffix);
      const migUrl = buildDbUrl(adminParsed, dbName);
      const rtUrl = buildDbUrl(adminParsed, dbName, 'pcc_app_runtime', runtimePassword);

      const ids = {
        rootFolder: crypto.randomUUID(),
        childFolder: crypto.randomUUID(),
        doneTask: crypto.randomUUID(),
        openTask: crypto.randomUUID(),
        scheduledEvent: crypto.randomUUID(),
        completedEvent: crypto.randomUUID(),
      };

      const preChecksums = await withClient(migUrl, async (client) => {
        for (const sql of sql0001To0005) {
          await client.query(sql);
        }

        await client.query(
          `INSERT INTO public.folders (id, name, parent_id, due_date, notes)
           VALUES ($1, 'Công tác Đảng', NULL, NULL, 'Hồ sơ gốc'),
                  ($2, 'Báo cáo Quý IV', $1, '2026-12-28', 'Hồ sơ con')`,
          [ids.rootFolder, ids.childFolder],
        );
        await client.query(
          `INSERT INTO public.tasks (id, title, folder_id, status, previous_status, priority, due_date, completed_at, notes)
           VALUES ($1, 'Nộp báo cáo tháng 11', $2, 'done', 'in_progress', 'high', '2026-11-15', '2026-11-15', ''),
                  ($3, 'Chuẩn bị kế hoạch năm', $4, 'in_progress', 'in_progress', 'normal', NULL, NULL, '')`,
          [ids.doneTask, ids.rootFolder, ids.openTask, ids.childFolder],
        );
        await client.query(
          `INSERT INTO public.events (id, title, event_date, is_all_day, start_time, end_time, location, notes, status, folder_id)
           VALUES ($1, 'Họp giao ban', '2026-12-22', false, '08:30', '09:30', 'Phòng A', '', 'scheduled', $2),
                  ($3, 'Tổng kết tháng 11', '2026-11-30', true, NULL, NULL, '', '', 'completed', $4)`,
          [ids.scheduledEvent, ids.rootFolder, ids.completedEvent, ids.childFolder],
        );
        await client.query(
          `INSERT INTO public.auth_rate_limits (bucket_key, scope, failed_attempts)
           VALUES ('global:pin_login', 'global', 0)`,
        );

        const hashes = await computeBaselineChecksums(client);
        await client.query(sql0006);
        return hashes;
      });

      return { dbName, migUrl, rtUrl, ids, preChecksums };
    };

    const fixture = await setupFixtureDb('fixture');

    await withClient(fixture.migUrl, async (client) => {
      const postChecksums = await computeBaselineChecksums(client);
      assert.deepEqual(postChecksums, fixture.preChecksums, 'Pre-0006 data checksums must match 100%');

      const doneTaskRow = await client.query<{
        completed_at: string;
        completed_at_ts: string | null;
        business_year: number;
      }>(
        `SELECT completed_at::text, completed_at_ts, business_year
           FROM public.tasks
          WHERE id = $1`,
        [fixture.ids.doneTask],
      );
      assert.equal(doneTaskRow.rows[0].completed_at, '2026-11-15');
      assert.equal(doneTaskRow.rows[0].completed_at_ts, null, 'R05: must never fabricate completed_at_ts');
      assert.equal(doneTaskRow.rows[0].business_year, 2026);

      const wleCounts = await client.query<{
        total: string;
        markers: string;
        baselines: string;
      }>(
        `SELECT count(*)::text AS total,
                count(*) FILTER (WHERE event_type = 'history_started')::text AS markers,
                count(*) FILTER (WHERE event_type = 'baseline' AND is_legacy = true)::text AS baselines
           FROM public.work_lifecycle_events`,
      );
      assert.equal(Number(wleCounts.rows[0].total), 7);
      assert.equal(Number(wleCounts.rows[0].markers), 1);
      assert.equal(Number(wleCounts.rows[0].baselines), 6);
    });

    runVerifySchema(fixture.rtUrl, fixture.migUrl, ['--expect-f07']);

    // Valid rollback restores exact 5 tables + 100% checksums + 0005 trigger
    await withClient(fixture.migUrl, async (client) => {
      await client.query(sql0006Down);
      const restoredChecksums = await computeBaselineChecksums(client);
      assert.deepEqual(restoredChecksums, fixture.preChecksums);
      const trigRes = await client.query<{ tgname: string }>(
        `SELECT tgname FROM pg_trigger WHERE tgname = 'trg_events_completed_time_immutable' AND NOT tgisinternal`,
      );
      assert.equal(trigRes.rows.length, 1);
    });

    // 7 Pre-flight Rollback Abort Guards (DB-02)
    const abortCases: Array<{
      name: string;
      sql: (ids: typeof fixture.ids) => string;
    }> = [
      {
        name: 'subtasks_present',
        sql: (ids) =>
          `INSERT INTO public.task_subtasks (task_id, title, due_date, client_request_id)
           VALUES ('${ids.openTask}', 'Subtask 1', '2026-12-25', gen_random_uuid())`,
      },
      {
        name: 'post_baseline_wle',
        sql: (ids) =>
          `INSERT INTO public.work_lifecycle_events (
             entity_type, entity_id, event_type, occurred_at, is_legacy,
             business_year, title_snapshot, next_status
           ) VALUES ('task', '${ids.openTask}', 'snapshot_updated', clock_timestamp(), false, 2026, 'Updated', 'in_progress')`,
      },
      {
        name: 'custom_business_year',
        sql: (ids) =>
          `UPDATE public.tasks SET business_year = 2025 WHERE id = '${ids.openTask}'`,
      },
      {
        name: 'thematic_folder',
        sql: (ids) =>
          `UPDATE public.folders SET folder_type = 'thematic' WHERE id = '${ids.childFolder}'`,
      },
      {
        name: 'cancelled_event',
        sql: (ids) =>
          `UPDATE public.events SET status = 'cancelled', cancelled_at = clock_timestamp() WHERE id = '${ids.scheduledEvent}'`,
      },
      {
        name: 'task_completed_at_ts',
        sql: (ids) =>
          `UPDATE public.tasks
              SET status = 'done',
                  completed_at = (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                  completed_at_ts = clock_timestamp()
            WHERE id = '${ids.openTask}'`,
      },
      {
        name: 'post_marker_folder_edit',
        sql: (ids) =>
          `UPDATE public.folders SET name = 'Công tác Đảng (sửa)' WHERE id = '${ids.rootFolder}'`,
      },
    ];

    for (let i = 0; i < abortCases.length; i += 1) {
      const abortFx = await setupFixtureDb(`abort${i}`);
      await expectRollbackAbort(
        abortFx.migUrl,
        sql0006Down,
        abortCases[i].sql(abortFx.ids),
        abortCases[i].name,
      );
    }

    // -------------------------------------------------------------------------
    // Suite C: Multi-connection Schema Concurrency (2 pcc_app_runtime clients)
    // -------------------------------------------------------------------------
    const concDb = await createTrackedDb('conc');
    const concMigUrl = buildDbUrl(adminParsed, concDb);
    const concRtUrl = buildDbUrl(adminParsed, concDb, 'pcc_app_runtime', runtimePassword);

    const thematicFolderId = crypto.randomUUID();
    await withClient(concMigUrl, async (client) => {
      for (const sql of sql0001To0005) {
        await client.query(sql);
      }
      await client.query(sql0006);
      await client.query(
        `INSERT INTO public.folders (id, name, folder_type, business_year, status)
         VALUES ($1, 'Chuyên đề tranh chấp', 'thematic', 2026, 'active')`,
        [thematicFolderId],
      );
    });

    const c1 = new Client({ connectionString: concRtUrl, ssl: false });
    const c2 = new Client({ connectionString: concRtUrl, ssl: false });
    await c1.connect();
    await c2.connect();
    try {
      // Scenario 1: Folder close holds advisory lock + FOR UPDATE -> concurrent task insert waits then fails 23514
      await c1.query('BEGIN');
      await c1.query('SELECT pg_advisory_xact_lock(707001, 1)');
      await c1.query(`SELECT id FROM public.folders WHERE id = $1 FOR UPDATE`, [
        thematicFolderId,
      ]);

      const c2Promise = (async () => {
        await c2.query('BEGIN');
        await c2.query('SELECT pg_advisory_xact_lock(707001, 1)');
        try {
          await c2.query(
            `INSERT INTO public.tasks (title, folder_id, status, previous_status, priority, business_year)
             VALUES ('Task tranh chấp', $1, 'not_started', 'not_started', 'normal', 2026)`,
            [thematicFolderId],
          );
          await c2.query('COMMIT');
          return { rejected: false, code: null as string | null };
        } catch (err) {
          await c2.query('ROLLBACK');
          return { rejected: true, code: (err as { code?: string }).code ?? null };
        }
      })();

      await new Promise((r) => setTimeout(r, 80));
      await c1.query(
        `UPDATE public.folders SET status = 'completed', completed_at = clock_timestamp() WHERE id = $1`,
        [thematicFolderId],
      );
      await c1.query('COMMIT');

      const res1 = await c2Promise;
      assert.equal(res1.rejected, true);
      assert.equal(res1.code, '23514');
    } finally {
      await c1.end().catch(() => {});
      await c2.end().catch(() => {});
    }

    console.log(
      JSON.stringify(
        {
          status: 'ALL_F07_1_MIGRATION_TESTS_PASSED',
          suites: {
            emptyDbVerifyAndRoleIsolation: 'PASS',
            pre0006FixtureChecksumsAndR05: 'PASS',
            rollbackAbortGuardsCount: abortCases.length,
            validFixtureRollbackRestore: 'PASS',
            multiConnectionConcurrency: 'PASS',
          },
        },
        null,
        2,
      ),
    );
  } finally {
    for (const dbName of createdDbs) {
      await dropTempDatabase(adminUrl, dbName).catch(() => {});
    }
  }
}

main().catch((err) => {
  console.error('[test-f07-1-migration] FAILED:', err);
  process.exit(1);
});
