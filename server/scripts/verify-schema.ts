import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { getServerConfig } from '../config.ts';
import { createDbPool } from '../db/client.ts';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function expectSqlFailure(
  client: PoolClient,
  savepointName: string,
  sql: string,
  params: unknown[],
): Promise<{ rejected: boolean; code?: string; message?: string }> {
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    await client.query(sql, params);
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
    return { rejected: false };
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
    const pgErr = err as { code?: string; message?: string };
    return {
      rejected: true,
      code: pgErr.code,
      message: pgErr.message,
    };
  }
}

async function main(): Promise<void> {
  const config = getServerConfig();
  const useMigrationUrl = process.argv.includes('--migration');
  const expectF062 = process.argv.includes('--expect-f06-2');
  const selectedUrl = useMigrationUrl
    ? config.databaseMigrationUrl
    : config.databaseUrl;
  const selectedVarName = useMigrationUrl
    ? 'DATABASE_MIGRATION_URL'
    : 'DATABASE_URL';

  if (selectedUrl === null) {
    console.error(
      `[db:verify] Missing server environment variable ${selectedVarName}.`,
    );
    process.exit(1);
  }

  const pool = createDbPool(selectedUrl, config.databaseCaCert);
  const results: CheckResult[] = [];
  const record = (name: string, passed: boolean, detail: string) => {
    results.push({ name, passed, detail });
  };

  const client = await pool.connect();

  try {
    // -----------------------------------------------------------------------
    // 0. Identity & Runtime Role Inspection
    // -----------------------------------------------------------------------
    const whoAmI = await client.query<{ current_user_name: string }>(
      `SELECT current_user AS current_user_name`,
    );
    const currentUser = whoAmI.rows[0].current_user_name;

    if (!useMigrationUrl) {
      record(
        'runtime_uses_pcc_app_runtime_not_postgres',
        currentUser === 'pcc_app_runtime',
        `current_user=${currentUser}`,
      );
    }

    const runtimeRoleRes = await client.query<{
      rolname: string;
      rolcanlogin: boolean;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
      rolinherit: boolean;
    }>(`
      SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolinherit
      FROM pg_roles
      WHERE rolname = 'pcc_app_runtime'
    `);
    const rt = runtimeRoleRes.rows[0];
    record(
      'runtime_role_exists_and_least_privilege_flags',
      Boolean(rt) &&
        !rt.rolsuper &&
        !rt.rolbypassrls &&
        !rt.rolcreatedb &&
        !rt.rolcreaterole &&
        !rt.rolinherit,
      rt ? JSON.stringify(rt) : 'role pcc_app_runtime not found',
    );

    const membershipRes = await client.query<{ parent_role: string }>(`
      SELECT r_parent.rolname AS parent_role
      FROM pg_auth_members m
      JOIN pg_roles r_member ON r_member.oid = m.member
      JOIN pg_roles r_parent ON r_parent.oid = m.roleid
      WHERE r_member.rolname = 'pcc_app_runtime'
    `);
    record(
      'runtime_role_has_zero_parent_memberships',
      membershipRes.rows.length === 0,
      `memberships: ${JSON.stringify(membershipRes.rows.map((r) => r.parent_role))}`,
    );

    // -----------------------------------------------------------------------
    // 1. Schema, PK/FK/Triggers, Indexes, RLS, and Privilege Checks (Read-Only)
    // -----------------------------------------------------------------------
    const tablesRes = await client.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    const tableNames = tablesRes.rows.map((r) => r.table_name);
    const hasAuthTables =
      tableNames.includes('app_sessions') &&
      tableNames.includes('auth_rate_limits');
    const verifyF062Schema = expectF062 || hasAuthTables;

    if (verifyF062Schema) {
      const expectedFive = [
        'app_sessions',
        'auth_rate_limits',
        'events',
        'folders',
        'tasks',
      ];
      record(
        'schema_contains_exact_five_tables',
        tableNames.length === expectedFive.length &&
          expectedFive.every((name, idx) => tableNames[idx] === name),
        `public tables: [${tableNames.join(', ')}]`,
      );
    } else {
      record(
        'schema_contains_exact_three_business_tables',
        tableNames.length === 3 &&
          tableNames[0] === 'events' &&
          tableNames[1] === 'folders' &&
          tableNames[2] === 'tasks',
        `public tables: [${tableNames.join(', ')}]`,
      );
    }

    const eventsFolderColRes = await client.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'folder_id'
    `);
    record(
      'events_has_no_folder_id_column',
      eventsFolderColRes.rows.length === 0,
      `matching cols: ${eventsFolderColRes.rows.length}`,
    );

    const fkRes = await client.query<{
      conname: string;
      relname: string;
      confdeltype: string;
    }>(`
      SELECT con.conname, cls.relname, con.confdeltype::text AS confdeltype
      FROM pg_constraint con
      JOIN pg_class cls ON cls.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = cls.relnamespace
      WHERE nsp.nspname = 'public'
        AND con.contype = 'f'
        AND cls.relname IN ('folders', 'tasks', 'events')
      ORDER BY cls.relname, con.conname
    `);
    // In pg_constraint, 'r' = RESTRICT
    record(
      'foreign_keys_use_on_delete_restrict',
      fkRes.rows.length === 2 && fkRes.rows.every((r) => r.confdeltype === 'r'),
      JSON.stringify(fkRes.rows),
    );

    const targetTableNames = verifyF062Schema
      ? ['folders', 'tasks', 'events', 'app_sessions', 'auth_rate_limits']
      : ['folders', 'tasks', 'events'];
    const targetQualifiedTables = targetTableNames.map((t) => `public.${t}`);

    const rlsRes = await client.query<{ relname: string; relrowsecurity: boolean }>(
      `
      SELECT c.relname, c.relrowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = ANY($1::text[])
      ORDER BY c.relname
      `,
      [targetTableNames],
    );
    record(
      verifyF062Schema ? 'rls_enabled_all_five' : 'rls_enabled_all_three',
      rlsRes.rows.length === targetTableNames.length &&
        rlsRes.rows.every((r) => r.relrowsecurity),
      JSON.stringify(rlsRes.rows),
    );

    const anonPoliciesRes = await client.query<{
      tablename: string;
      policyname: string;
      roles: string[];
    }>(
      `
      SELECT tablename, policyname, roles::text[] AS roles
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = ANY($1::text[])
        AND (roles && ARRAY['anon', 'authenticated', 'public']::name[])
      `,
      [targetTableNames],
    );
    record(
      'zero_rls_policies_for_anon_authenticated_public',
      anonPoliciesRes.rows.length === 0,
      `matching policies: ${anonPoliciesRes.rows.length}`,
    );

    const runtimePoliciesRes = await client.query<{
      tablename: string;
      cmd: string;
      roles: string[];
    }>(
      `
      SELECT tablename, cmd, roles::text[] AS roles
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = ANY($1::text[])
        AND 'pcc_app_runtime' = ANY(roles)
      ORDER BY tablename, cmd
      `,
      [targetTableNames],
    );
    record(
      'runtime_rls_policies_scoped_select_insert_update_only',
      runtimePoliciesRes.rows.length === targetTableNames.length * 3 &&
        runtimePoliciesRes.rows.every(
          (p) =>
            p.roles.length === 1 &&
            p.roles[0] === 'pcc_app_runtime' &&
            ['SELECT', 'INSERT', 'UPDATE'].includes(p.cmd),
        ),
      `runtime policies count: ${runtimePoliciesRes.rows.length}`,
    );

    // Accurate privilege audit using has_table_privilege across PUBLIC, anon, authenticated, and pcc_app_runtime
    const privAuditRes = await client.query<{
      role_name: string;
      table_name: string;
      can_select: boolean;
      can_insert: boolean;
      can_update: boolean;
      can_delete: boolean;
      can_truncate: boolean;
    }>(
      `
      WITH target_roles(role_name) AS (
        SELECT unnest(ARRAY['public', 'anon', 'authenticated', 'pcc_app_runtime'])
      ),
      target_tables(table_name) AS (
        SELECT unnest($1::text[])
      )
      SELECT
        r.role_name,
        t.table_name,
        has_table_privilege(r.role_name, t.table_name, 'SELECT') AS can_select,
        has_table_privilege(r.role_name, t.table_name, 'INSERT') AS can_insert,
        has_table_privilege(r.role_name, t.table_name, 'UPDATE') AS can_update,
        has_table_privilege(r.role_name, t.table_name, 'DELETE') AS can_delete,
        has_table_privilege(r.role_name, t.table_name, 'TRUNCATE') AS can_truncate
      FROM target_roles r
      CROSS JOIN target_tables t
      WHERE r.role_name = 'public'
         OR EXISTS (SELECT 1 FROM pg_roles pr WHERE pr.rolname = r.role_name)
      ORDER BY r.role_name, t.table_name
      `,
      [targetQualifiedTables],
    );

    if (verifyF062Schema) {
      const fnPrivRes = await client.query<{
        role_name: string;
        fn_sig: string;
        can_execute: boolean;
      }>(`
        WITH target_roles(role_name) AS (
          SELECT unnest(ARRAY['public', 'anon', 'authenticated', 'pcc_app_runtime'])
        ),
        target_fns(fn_sig) AS (
          SELECT unnest(ARRAY[
            'public.enforce_app_sessions_invariants()',
            'public.enforce_auth_rate_limits_invariants()'
          ])
        )
        SELECT
          r.role_name,
          f.fn_sig,
          has_function_privilege(r.role_name, f.fn_sig, 'EXECUTE') AS can_execute
        FROM target_roles r
        CROSS JOIN target_fns f
        WHERE r.role_name = 'public'
           OR EXISTS (SELECT 1 FROM pg_roles pr WHERE pr.rolname = r.role_name)
      `);
      record(
        'auth_trigger_functions_no_excessive_execute',
        fnPrivRes.rows.length > 0 &&
          fnPrivRes.rows.every((r) => !r.can_execute),
        JSON.stringify(fnPrivRes.rows),
      );
    }

    const deniedRoles = privAuditRes.rows.filter((r) =>
      ['public', 'anon', 'authenticated'].includes(r.role_name),
    );
    const anonBlocked =
      deniedRoles.length > 0 &&
      deniedRoles.every(
        (r) =>
          !r.can_select &&
          !r.can_insert &&
          !r.can_update &&
          !r.can_delete &&
          !r.can_truncate,
      );
    record(
      'public_anon_authenticated_zero_table_privileges',
      anonBlocked,
      `checked ${deniedRoles.length} role-table pairs`,
    );

    const runtimePrivRows = privAuditRes.rows.filter(
      (r) => r.role_name === 'pcc_app_runtime',
    );
    const runtimePrivExact =
      runtimePrivRows.length === targetTableNames.length &&
      runtimePrivRows.every(
        (r) =>
          r.can_select &&
          r.can_insert &&
          r.can_update &&
          !r.can_delete &&
          !r.can_truncate,
      );
    record(
      'runtime_role_exact_select_insert_update_only',
      runtimePrivExact,
      JSON.stringify(runtimePrivRows),
    );

    const idxRes = await client.query<{ indexname: string }>(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename IN ('folders', 'tasks', 'events')
      ORDER BY indexname
    `);
    const indexes = idxRes.rows.map((r) => r.indexname);
    const expectedIndexes = [
      'idx_folders_parent_id',
      'idx_tasks_folder_id',
      'idx_tasks_due_date',
      'idx_tasks_status_completed_at',
      'idx_events_event_date',
    ];
    record(
      'required_indexes_present',
      expectedIndexes.every((idx) => indexes.includes(idx)),
      `indexes: [${indexes.join(', ')}]`,
    );

    const triggersRes = await client.query<{ tgname: string; relname: string }>(`
      SELECT t.tgname, c.relname
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND NOT t.tgisinternal
        AND c.relname IN ('folders', 'tasks', 'events')
      ORDER BY c.relname, t.tgname
    `);
    record(
      'required_triggers_present',
      triggersRes.rows.length === 4,
      JSON.stringify(triggersRes.rows),
    );

    // -----------------------------------------------------------------------
    // 2. Transactional Constraint, Trigger & Round-Trip Tests (ALWAYS ROLLBACK)
    // -----------------------------------------------------------------------
    await client.query('BEGIN');

    const rootReqId = randomUUID();
    const rootFolderRes = await client.query<{
      id: string;
      due_date: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `INSERT INTO public.folders (name, parent_id, due_date, notes, client_request_id)
       VALUES ($1, NULL, $2, $3, $4)
       RETURNING id, due_date, created_at, updated_at`,
      ['Test Root Folder', '2026-12-20', 'Root notes', rootReqId],
    );
    const rootFolder = rootFolderRes.rows[0];
    record(
      'folder_root_insert_and_date_roundtrip',
      typeof rootFolder.due_date === 'string' &&
        rootFolder.due_date === '2026-12-20' &&
        !Number.isNaN(Date.parse(rootFolder.created_at)),
      `due_date=${String(rootFolder.due_date)}, created_at=${rootFolder.created_at}`,
    );

    const dupFolderReq = await expectSqlFailure(
      client,
      'sp_dup_folder_req',
      `INSERT INTO public.folders (name, client_request_id) VALUES ($1, $2)`,
      ['Dup Folder Req', rootReqId],
    );
    record(
      'folder_client_request_id_unique',
      dupFolderReq.rejected && dupFolderReq.code === '23505',
      `code=${dupFolderReq.code ?? 'none'}`,
    );

    const childFolderRes = await client.query<{ id: string }>(
      `INSERT INTO public.folders (name, parent_id) VALUES ($1, $2) RETURNING id`,
      ['Test Child Folder', rootFolder.id],
    );
    const childFolderId = childFolderRes.rows[0].id;
    record('folder_child_insert_allowed', Boolean(childFolderId), 'level-2 ok');

    const level3 = await expectSqlFailure(
      client,
      'sp_level3',
      `INSERT INTO public.folders (name, parent_id) VALUES ($1, $2)`,
      ['Level 3 Invalid', childFolderId],
    );
    record(
      'folder_blocks_level_3',
      level3.rejected && level3.code === '23514',
      `code=${level3.code ?? 'none'}`,
    );

    const selfRefId = randomUUID();
    const selfRef = await expectSqlFailure(
      client,
      'sp_self_ref',
      `INSERT INTO public.folders (id, name, parent_id) VALUES ($1, $2, $1)`,
      [selfRefId, 'Self Ref Folder'],
    );
    record(
      'folder_blocks_self_reference',
      selfRef.rejected && selfRef.code === '23514',
      `code=${selfRef.code ?? 'none'}`,
    );

    const parentImmutable = await expectSqlFailure(
      client,
      'sp_parent_immutable',
      `UPDATE public.folders SET parent_id = NULL WHERE id = $1`,
      [childFolderId],
    );
    record(
      'folder_parent_id_immutable',
      parentImmutable.rejected && parentImmutable.code === '23514',
      `code=${parentImmutable.code ?? 'none'}`,
    );

    const idImmutable = await expectSqlFailure(
      client,
      'sp_folder_id_immutable',
      `UPDATE public.folders SET id = $1 WHERE id = $2`,
      [randomUUID(), rootFolder.id],
    );
    record(
      'folder_id_immutable',
      idImmutable.rejected && idImmutable.code === '23514',
      `code=${idImmutable.code ?? 'none'}`,
    );

    const createdImmutable = await expectSqlFailure(
      client,
      'sp_folder_created_immutable',
      `UPDATE public.folders SET created_at = now() - interval '1 day' WHERE id = $1`,
      [rootFolder.id],
    );
    record(
      'folder_created_at_immutable',
      createdImmutable.rejected && createdImmutable.code === '23514',
      `code=${createdImmutable.code ?? 'none'}`,
    );

    const updatedFolderRes = await client.query<{ updated_at: string }>(
      `UPDATE public.folders SET name = $1 WHERE id = $2 RETURNING updated_at`,
      ['Test Root Folder Updated', rootFolder.id],
    );
    record(
      'updated_at_auto_advances',
      Date.parse(updatedFolderRes.rows[0].updated_at) >
        Date.parse(rootFolder.updated_at),
      `before=${rootFolder.updated_at}, after=${updatedFolderRes.rows[0].updated_at}`,
    );

    // Task constraints
    const taskDoneNoCompletedAt = await expectSqlFailure(
      client,
      'sp_task_done_null',
      `INSERT INTO public.tasks (title, status, completed_at) VALUES ($1, 'done', NULL)`,
      ['Invalid Done Task'],
    );
    record(
      'task_done_requires_completed_at',
      taskDoneNoCompletedAt.rejected && taskDoneNoCompletedAt.code === '23514',
      `code=${taskDoneNoCompletedAt.code ?? 'none'}`,
    );

    const taskActiveWithCompletedAt = await expectSqlFailure(
      client,
      'sp_task_active_completed',
      `INSERT INTO public.tasks (title, status, completed_at) VALUES ($1, 'in_progress', '2026-12-16')`,
      ['Invalid Active Task'],
    );
    record(
      'task_active_forbids_completed_at',
      taskActiveWithCompletedAt.rejected &&
        taskActiveWithCompletedAt.code === '23514',
      `code=${taskActiveWithCompletedAt.code ?? 'none'}`,
    );

    const taskInvalidEnum = await expectSqlFailure(
      client,
      'sp_task_bad_priority',
      `INSERT INTO public.tasks (title, priority) VALUES ($1, 'critical')`,
      ['Invalid Priority Task'],
    );
    record(
      'task_enum_constraints',
      taskInvalidEnum.rejected && taskInvalidEnum.code === '23514',
      `code=${taskInvalidEnum.code ?? 'none'}`,
    );

    const taskReqId = randomUUID();
    const validTaskRes = await client.query<{
      id: string;
      due_date: string | null;
      completed_at: string | null;
    }>(
      `INSERT INTO public.tasks (title, folder_id, status, previous_status, priority, due_date, completed_at, client_request_id)
       VALUES ($1, $2, 'done', 'in_progress', 'high', '2026-12-16', '2026-12-16', $3)
       RETURNING id, due_date, completed_at`,
      ['Valid Done Task', childFolderId, taskReqId],
    );
    record(
      'task_valid_insert_and_dates',
      validTaskRes.rows[0].due_date === '2026-12-16' &&
        validTaskRes.rows[0].completed_at === '2026-12-16',
      `due_date=${String(validTaskRes.rows[0].due_date)}, completed_at=${String(validTaskRes.rows[0].completed_at)}`,
    );

    const dupTaskReq = await expectSqlFailure(
      client,
      'sp_dup_task_req',
      `INSERT INTO public.tasks (title, client_request_id) VALUES ($1, $2)`,
      ['Dup Task Req', taskReqId],
    );
    record(
      'task_client_request_id_unique',
      dupTaskReq.rejected && dupTaskReq.code === '23505',
      `code=${dupTaskReq.code ?? 'none'}`,
    );

    const taskIdImmutable = await expectSqlFailure(
      client,
      'sp_task_id_immutable',
      `UPDATE public.tasks SET id = $1 WHERE id = $2`,
      [randomUUID(), validTaskRes.rows[0].id],
    );
    record(
      'task_id_immutable',
      taskIdImmutable.rejected && taskIdImmutable.code === '23514',
      `code=${taskIdImmutable.code ?? 'none'}`,
    );

    // Event constraints
    const validAllDay = await client.query<{
      id: string;
      event_date: string;
      start_time: string | null;
      end_time: string | null;
    }>(
      `INSERT INTO public.events (title, event_date, is_all_day, start_time, end_time)
       VALUES ($1, '2026-12-16', true, NULL, NULL)
       RETURNING id, event_date, start_time, end_time`,
      ['All-day Test Event'],
    );
    record(
      'event_all_day_valid',
      validAllDay.rows[0].event_date === '2026-12-16' &&
        validAllDay.rows[0].start_time === null &&
        validAllDay.rows[0].end_time === null,
      'all-day null times ok',
    );

    const allDayWithTime = await expectSqlFailure(
      client,
      'sp_event_allday_time',
      `INSERT INTO public.events (title, event_date, is_all_day, start_time, end_time)
       VALUES ($1, '2026-12-16', true, '08:00', '09:00')`,
      ['Bad All-day Event'],
    );
    record(
      'event_all_day_rejects_times',
      allDayWithTime.rejected && allDayWithTime.code === '23514',
      `code=${allDayWithTime.code ?? 'none'}`,
    );

    const timedMissingEnd = await expectSqlFailure(
      client,
      'sp_event_missing_end',
      `INSERT INTO public.events (title, event_date, is_all_day, start_time, end_time)
       VALUES ($1, '2026-12-16', false, '08:00', NULL)`,
      ['Missing End Time'],
    );
    record(
      'event_timed_rejects_null_time',
      timedMissingEnd.rejected && timedMissingEnd.code === '23514',
      `code=${timedMissingEnd.code ?? 'none'}`,
    );

    const timedEqual = await expectSqlFailure(
      client,
      'sp_event_equal_time',
      `INSERT INTO public.events (title, event_date, is_all_day, start_time, end_time)
       VALUES ($1, '2026-12-16', false, '10:00', '10:00')`,
      ['Equal Time Event'],
    );
    record(
      'event_timed_rejects_equal_time',
      timedEqual.rejected && timedEqual.code === '23514',
      `code=${timedEqual.code ?? 'none'}`,
    );

    const timedOvernight = await expectSqlFailure(
      client,
      'sp_event_overnight',
      `INSERT INTO public.events (title, event_date, is_all_day, start_time, end_time)
       VALUES ($1, '2026-12-16', false, '23:00', '01:00')`,
      ['Overnight Event'],
    );
    record(
      'event_timed_rejects_overnight',
      timedOvernight.rejected && timedOvernight.code === '23514',
      `code=${timedOvernight.code ?? 'none'}`,
    );

    const eventReqId = randomUUID();
    const validTimed = await client.query<{
      id: string;
      event_date: string;
      start_time: string | null;
      end_time: string | null;
    }>(
      `INSERT INTO public.events (title, event_date, is_all_day, start_time, end_time, client_request_id)
       VALUES ($1, '2026-12-16', false, '08:00', '09:30', $2)
       RETURNING id, event_date, start_time, end_time`,
      ['Timed Test Event', eventReqId],
    );
    record(
      'event_timed_valid_roundtrip',
      validTimed.rows[0].event_date === '2026-12-16' &&
        validTimed.rows[0].start_time === '08:00' &&
        validTimed.rows[0].end_time === '09:30',
      `${String(validTimed.rows[0].start_time)}-${String(validTimed.rows[0].end_time)}`,
    );

    const dupEventReq = await expectSqlFailure(
      client,
      'sp_dup_event_req',
      `INSERT INTO public.events (title, event_date, is_all_day, client_request_id)
       VALUES ($1, '2026-12-16', true, $2)`,
      ['Dup Event Req', eventReqId],
    );
    record(
      'event_client_request_id_unique',
      dupEventReq.rejected && dupEventReq.code === '23505',
      `code=${dupEventReq.code ?? 'none'}`,
    );

    const eventCreatedImmutable = await expectSqlFailure(
      client,
      'sp_event_created_immutable',
      `UPDATE public.events SET created_at = now() - interval '1 day' WHERE id = $1`,
      [validTimed.rows[0].id],
    );
    record(
      'event_created_at_immutable',
      eventCreatedImmutable.rejected && eventCreatedImmutable.code === '23514',
      `code=${eventCreatedImmutable.code ?? 'none'}`,
    );

    // If running as runtime role (pcc_app_runtime), confirm DELETE, TRUNCATE, and DDL are denied
    if (!useMigrationUrl) {
      const deleteDenied = await expectSqlFailure(
        client,
        'sp_runtime_delete_denied',
        `DELETE FROM public.tasks WHERE id = $1`,
        [validTaskRes.rows[0].id],
      );
      record(
        'runtime_role_cannot_delete',
        deleteDenied.rejected && deleteDenied.code === '42501',
        `code=${deleteDenied.code ?? 'none'}`,
      );

      const truncateDenied = await expectSqlFailure(
        client,
        'sp_runtime_truncate_denied',
        `TRUNCATE TABLE public.events`,
        [],
      );
      record(
        'runtime_role_cannot_truncate',
        truncateDenied.rejected && truncateDenied.code === '42501',
        `code=${truncateDenied.code ?? 'none'}`,
      );

      const ddlDenied = await expectSqlFailure(
        client,
        'sp_runtime_ddl_denied',
        `ALTER TABLE public.events ADD COLUMN unauthorized_col text`,
        [],
      );
      record(
        'runtime_role_cannot_ddl',
        ddlDenied.rejected && ddlDenied.code === '42501',
        `code=${ddlDenied.code ?? 'none'}`,
      );
      if (verifyF062Schema) {
        const authDeleteDenied = await expectSqlFailure(
          client,
          'sp_runtime_auth_delete_denied',
          `DELETE FROM public.app_sessions`,
          [],
        );
        record(
          'runtime_role_cannot_delete_auth_tables',
          authDeleteDenied.rejected && authDeleteDenied.code === '42501',
          `code=${authDeleteDenied.code ?? 'none'}`,
        );

        const authTruncateDenied = await expectSqlFailure(
          client,
          'sp_runtime_auth_truncate_denied',
          `TRUNCATE TABLE public.auth_rate_limits`,
          [],
        );
        record(
          'runtime_role_cannot_truncate_auth_tables',
          authTruncateDenied.rejected && authTruncateDenied.code === '42501',
          `code=${authTruncateDenied.code ?? 'none'}`,
        );

        const authDdlDenied = await expectSqlFailure(
          client,
          'sp_runtime_auth_ddl_denied',
          `ALTER TABLE public.app_sessions ADD COLUMN unauthorized_col text`,
          [],
        );
        record(
          'runtime_role_cannot_ddl_auth_tables',
          authDdlDenied.rejected && authDdlDenied.code === '42501',
          `code=${authDdlDenied.code ?? 'none'}`,
        );
      }
    }

    // F06.2 transactional schema invariant tests (rolled back cleanly)
    if (verifyF062Schema) {
      const testTokenHash = 'a'.repeat(64);
      const testPinFp = 'b'.repeat(64);
      const testIpKey = `ip:${'c'.repeat(64)}`;

      const sessInsert = await client.query<{ id: string }>(
        `INSERT INTO public.app_sessions (
           token_hash, pin_fingerprint, remember_me, expires_at, absolute_expires_at, user_agent_summary
         )
         VALUES (
           $1, $2, true,
           clock_timestamp() + interval '30 days',
           clock_timestamp() + interval '90 days',
           'iPadOS / Safari'
         )
         RETURNING id`,
        [testTokenHash, testPinFp],
      );
      record(
        'auth_session_valid_insert',
        sessInsert.rows.length === 1,
        `id=${sessInsert.rows[0]?.id ?? 'none'}`,
      );

      const badTokenHash = await expectSqlFailure(
        client,
        'sp_bad_token_hash',
        `INSERT INTO public.app_sessions (token_hash, pin_fingerprint, expires_at, absolute_expires_at)
         VALUES ('not-hex', $1, clock_timestamp() + interval '1 day', clock_timestamp() + interval '2 days')`,
        [testPinFp],
      );
      record(
        'auth_session_rejects_non_hex_token_hash',
        badTokenHash.rejected && badTokenHash.code === '23514',
        `code=${badTokenHash.code ?? 'none'}`,
      );

      const sessTokenImmutable = await expectSqlFailure(
        client,
        'sp_sess_token_immutable',
        `UPDATE public.app_sessions SET token_hash = $1 WHERE id = $2`,
        ['d'.repeat(64), sessInsert.rows[0].id],
      );
      record(
        'auth_session_token_hash_immutable',
        sessTokenImmutable.rejected && sessTokenImmutable.code === '23514',
        `code=${sessTokenImmutable.code ?? 'none'}`,
      );

      const sessShrinkExpires = await expectSqlFailure(
        client,
        'sp_sess_shrink_expires',
        `UPDATE public.app_sessions SET expires_at = expires_at - interval '1 hour' WHERE id = $1`,
        [sessInsert.rows[0].id],
      );
      record(
        'auth_session_expires_cannot_move_backwards',
        sessShrinkExpires.rejected && sessShrinkExpires.code === '23514',
        `code=${sessShrinkExpires.code ?? 'none'}`,
      );

      await client.query(
        `UPDATE public.app_sessions
            SET revoked_at = clock_timestamp(), revoke_reason = 'logout'
          WHERE id = $1`,
        [sessInsert.rows[0].id],
      );

      const sessReviveBlocked = await expectSqlFailure(
        client,
        'sp_sess_revive_blocked',
        `UPDATE public.app_sessions SET revoked_at = NULL, revoke_reason = NULL WHERE id = $1`,
        [sessInsert.rows[0].id],
      );
      record(
        'auth_session_revoked_cannot_be_revived',
        sessReviveBlocked.rejected && sessReviveBlocked.code === '23514',
        `code=${sessReviveBlocked.code ?? 'none'}`,
      );

      await client.query(
        `INSERT INTO public.auth_rate_limits (bucket_key, scope, failed_attempts)
         VALUES ($1, 'ip', 1)`,
        [testIpKey],
      );
      const lockedRow = await client.query<{ bucket_key: string }>(
        `SELECT bucket_key FROM public.auth_rate_limits WHERE bucket_key = $1 FOR UPDATE`,
        [testIpKey],
      );
      record(
        'auth_rate_limits_insert_and_row_lock',
        lockedRow.rows.length === 1 && lockedRow.rows[0].bucket_key === testIpKey,
        `locked=${lockedRow.rows.length}`,
      );

      const badBucketScope = await expectSqlFailure(
        client,
        'sp_bad_bucket_scope',
        `INSERT INTO public.auth_rate_limits (bucket_key, scope, failed_attempts)
         VALUES ('global:pin_login', 'ip', 0)`,
        [],
      );
      record(
        'auth_rate_limits_enforces_scope_bucket_consistency',
        badBucketScope.rejected && badBucketScope.code === '23514',
        `code=${badBucketScope.code ?? 'none'}`,
      );

      const rlScopeImmutable = await expectSqlFailure(
        client,
        'sp_rl_scope_immutable',
        `UPDATE public.auth_rate_limits SET scope = 'global' WHERE bucket_key = $1`,
        [testIpKey],
      );
      record(
        'auth_rate_limits_scope_immutable',
        rlScopeImmutable.rejected && rlScopeImmutable.code === '23514',
        `code=${rlScopeImmutable.code ?? 'none'}`,
      );
    }

    await client.query('ROLLBACK');

    // Confirm database remains completely clean of any newly inserted test rows
    const countRes = await client.query<{
      folders: string;
      tasks: string;
      events: string;
    }>(`
      SELECT
        (SELECT count(*) FROM public.folders)::text AS folders,
        (SELECT count(*) FROM public.tasks)::text AS tasks,
        (SELECT count(*) FROM public.events)::text AS events
    `);
    record(
      'zero_test_rows_remaining',
      countRes.rows[0].folders === '0' &&
        countRes.rows[0].tasks === '0' &&
        countRes.rows[0].events === '0',
      JSON.stringify(countRes.rows[0]),
    );

    const failed = results.filter((r) => !r.passed);
    console.log(
      JSON.stringify(
        {
          envVarUsed: selectedVarName,
          currentUser,
          total: results.length,
          passed: results.length - failed.length,
          failed: failed.length,
          results,
        },
        null,
        2,
      ),
    );

    if (failed.length > 0) {
      process.exit(1);
    }
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error if transaction was not active
    }
    const safeMessage =
      err instanceof Error ? err.message : 'Unknown verification error.';
    console.error(`[db:verify] Failed: ${safeMessage}`);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

void main();
