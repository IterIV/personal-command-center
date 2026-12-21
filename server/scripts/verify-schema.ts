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
  const expectF07 = process.argv.includes('--expect-f07');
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
    const hasF07Tables =
      tableNames.includes('task_subtasks') &&
      tableNames.includes('work_lifecycle_events');
    const verifyF07Schema = expectF07 || hasF07Tables;
    const verifyF062Schema = expectF062 || hasAuthTables || verifyF07Schema;

    if (verifyF07Schema) {
      const expectedSeven = [
        'app_sessions',
        'auth_rate_limits',
        'events',
        'folders',
        'task_subtasks',
        'tasks',
        'work_lifecycle_events',
      ];
      record(
        'schema_contains_exact_seven_tables',
        tableNames.length === expectedSeven.length &&
          expectedSeven.every((name, idx) => tableNames[idx] === name),
        `public tables: [${tableNames.join(', ')}]`,
      );
    } else if (verifyF062Schema) {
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
    if (verifyF07Schema) {
      record(
        'events_has_folder_id_column',
        eventsFolderColRes.rows.length === 1,
        `matching cols: ${eventsFolderColRes.rows.length}`,
      );
    } else {
      record(
        'events_has_no_folder_id_column',
        eventsFolderColRes.rows.length === 0,
        `matching cols: ${eventsFolderColRes.rows.length}`,
      );
    }

    const fkTableScope = verifyF07Schema
      ? ['folders', 'tasks', 'events', 'task_subtasks']
      : ['folders', 'tasks', 'events'];
    const fkRes = await client.query<{
      conname: string;
      relname: string;
      confdeltype: string;
    }>(
      `
      SELECT con.conname, cls.relname, con.confdeltype::text AS confdeltype
      FROM pg_constraint con
      JOIN pg_class cls ON cls.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = cls.relnamespace
      WHERE nsp.nspname = 'public'
        AND con.contype = 'f'
        AND cls.relname = ANY($1::text[])
      ORDER BY cls.relname, con.conname
      `,
      [fkTableScope],
    );
    const expectedFkCount = verifyF07Schema ? 4 : 2;
    // In pg_constraint, 'r' = RESTRICT
    record(
      'foreign_keys_use_on_delete_restrict',
      fkRes.rows.length === expectedFkCount &&
        fkRes.rows.every((r) => r.confdeltype === 'r'),
      JSON.stringify(fkRes.rows),
    );

    const targetTableNames = verifyF07Schema
      ? [
          'folders',
          'tasks',
          'events',
          'task_subtasks',
          'work_lifecycle_events',
          'app_sessions',
          'auth_rate_limits',
        ]
      : verifyF062Schema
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
      verifyF07Schema
        ? 'rls_enabled_all_seven'
        : verifyF062Schema
          ? 'rls_enabled_all_five'
          : 'rls_enabled_all_three',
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
    if (verifyF07Schema) {
      const wlePolicies = runtimePoliciesRes.rows.filter(
        (p) => p.tablename === 'work_lifecycle_events',
      );
      const otherPolicies = runtimePoliciesRes.rows.filter(
        (p) => p.tablename !== 'work_lifecycle_events',
      );
      const wleExact =
        wlePolicies.length === 2 &&
        wlePolicies.every(
          (p) =>
            p.roles.length === 1 &&
            p.roles[0] === 'pcc_app_runtime' &&
            ['SELECT', 'INSERT'].includes(p.cmd),
        );
      const otherExact =
        otherPolicies.length === (targetTableNames.length - 1) * 3 &&
        otherPolicies.every(
          (p) =>
            p.roles.length === 1 &&
            p.roles[0] === 'pcc_app_runtime' &&
            ['SELECT', 'INSERT', 'UPDATE'].includes(p.cmd),
        );
      record(
        'runtime_rls_policies_f07_exact_scoped',
        wleExact && otherExact,
        `total=${runtimePoliciesRes.rows.length}, wle=${wlePolicies.map((p) => p.cmd).join(',')}`,
      );
    } else {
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
    }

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

    if (verifyF07Schema) {
      const f07FnPrivRes = await client.query<{
        role_name: string;
        fn_sig: string;
        can_execute: boolean;
      }>(`
        WITH target_roles(role_name) AS (
          SELECT unnest(ARRAY['public', 'anon', 'authenticated', 'pcc_app_runtime'])
        ),
        target_fns(fn_sig) AS (
          SELECT unnest(ARRAY[
            'public.enforce_task_lifecycle_guards()',
            'public.enforce_event_lifecycle_guards()',
            'public.enforce_task_subtask_parent_guards()',
            'public.enforce_work_lifecycle_events_append_only()'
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
        'f07_trigger_functions_no_excessive_execute',
        f07FnPrivRes.rows.length > 0 &&
          f07FnPrivRes.rows.every((r) => !r.can_execute),
        JSON.stringify(f07FnPrivRes.rows),
      );

      const seqPrivRes = await client.query<{
        role_name: string;
        can_usage: boolean;
        can_select: boolean;
        can_update: boolean;
      }>(`
        WITH target_roles(role_name) AS (
          SELECT unnest(ARRAY['public', 'anon', 'authenticated'])
        )
        SELECT
          r.role_name,
          has_sequence_privilege(r.role_name, 'public.work_lifecycle_events_id_seq', 'USAGE') AS can_usage,
          has_sequence_privilege(r.role_name, 'public.work_lifecycle_events_id_seq', 'SELECT') AS can_select,
          has_sequence_privilege(r.role_name, 'public.work_lifecycle_events_id_seq', 'UPDATE') AS can_update
        FROM target_roles r
        WHERE r.role_name = 'public'
           OR EXISTS (SELECT 1 FROM pg_roles pr WHERE pr.rolname = r.role_name)
      `);
      record(
        'public_anon_authenticated_zero_wle_sequence_privileges',
        seqPrivRes.rows.length > 0 &&
          seqPrivRes.rows.every((r) => !r.can_usage && !r.can_select && !r.can_update),
        JSON.stringify(seqPrivRes.rows),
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
      runtimePrivRows.every((r) => {
        if (verifyF07Schema && r.table_name === 'public.work_lifecycle_events') {
          return (
            r.can_select &&
            r.can_insert &&
            !r.can_update &&
            !r.can_delete &&
            !r.can_truncate
          );
        }
        return (
          r.can_select &&
          r.can_insert &&
          r.can_update &&
          !r.can_delete &&
          !r.can_truncate
        );
      });
    record(
      verifyF07Schema
        ? 'runtime_role_f07_exact_least_privilege'
        : 'runtime_role_exact_select_insert_update_only',
      runtimePrivExact,
      JSON.stringify(runtimePrivRows),
    );

    const idxRes = await client.query<{ indexname: string }>(
      `
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = ANY($1::text[])
      ORDER BY indexname
      `,
      [
        verifyF07Schema
          ? ['folders', 'tasks', 'events', 'task_subtasks', 'work_lifecycle_events']
          : ['folders', 'tasks', 'events'],
      ],
    );
    const indexes = idxRes.rows.map((r) => r.indexname);
    const expectedIndexes = verifyF07Schema
      ? [
          'idx_folders_parent_id',
          'idx_folders_type_status',
          'idx_folders_business_year',
          'idx_tasks_folder_id',
          'idx_tasks_due_date',
          'idx_tasks_status_completed_at',
          'idx_tasks_business_year',
          'idx_tasks_status_due_date',
          'idx_events_event_date',
          'idx_events_folder_id',
          'idx_events_business_year',
          'idx_task_subtasks_task_id_position',
          'idx_task_subtasks_status_due_date',
          'idx_task_subtasks_completed_at',
          'idx_wle_history_marker',
          'idx_wle_baseline_entity',
          'idx_wle_entity_occurred',
          'idx_wle_occurred_at',
        ]
      : [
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

    const triggersRes = await client.query<{ tgname: string; relname: string }>(
      `
      SELECT t.tgname, c.relname
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND NOT t.tgisinternal
        AND c.relname = ANY($1::text[])
      ORDER BY c.relname, t.tgname
      `,
      [
        verifyF07Schema
          ? ['folders', 'tasks', 'events', 'task_subtasks', 'work_lifecycle_events']
          : ['folders', 'tasks', 'events'],
      ],
    );
    if (verifyF07Schema) {
      const actualTriggerNames = triggersRes.rows.map((r) => `${r.relname}.${r.tgname}`);
      const expectedF07Triggers = [
        'folders.trg_folders_immutable_and_updated_at',
        'folders.trg_folders_hierarchy_rules',
        'tasks.trg_tasks_immutable_and_updated_at',
        'tasks.trg_tasks_lifecycle_guards',
        'events.trg_events_immutable_and_updated_at',
        'events.trg_events_lifecycle_guards',
        'task_subtasks.trg_task_subtasks_immutable_and_updated_at',
        'task_subtasks.trg_task_subtasks_parent_guards',
        'work_lifecycle_events.trg_wle_append_only',
      ];
      record(
        'required_f07_triggers_present',
        expectedF07Triggers.every((t) => actualTriggerNames.includes(t)) &&
          !actualTriggerNames.includes('events.trg_events_completed_time_immutable'),
        JSON.stringify(actualTriggerNames),
      );

      const markerRes = await client.query<{ cnt: string; occurred_at: string | null }>(`
        SELECT count(*)::text AS cnt, max(occurred_at)::text AS occurred_at
        FROM public.work_lifecycle_events
        WHERE event_type = 'history_started' AND entity_type = 'system'
      `);
      record(
        'f07_history_started_marker_exact_one',
        markerRes.rows[0].cnt === '1' && markerRes.rows[0].occurred_at !== null,
        JSON.stringify(markerRes.rows[0]),
      );
    } else {
      record(
        'required_triggers_present',
        triggersRes.rows.length === 4,
        JSON.stringify(triggersRes.rows),
      );
    }

    // Capture baseline row counts before transactional checks so rollback integrity works on both empty and fixture DBs
    const preCountRes = await client.query<{
      folders: string;
      tasks: string;
      events: string;
      task_subtasks: string;
      work_lifecycle_events: string;
    }>(
      verifyF07Schema
        ? `
          SELECT
            (SELECT count(*) FROM public.folders)::text AS folders,
            (SELECT count(*) FROM public.tasks)::text AS tasks,
            (SELECT count(*) FROM public.events)::text AS events,
            (SELECT count(*) FROM public.task_subtasks)::text AS task_subtasks,
            (SELECT count(*) FROM public.work_lifecycle_events)::text AS work_lifecycle_events
        `
        : `
          SELECT
            (SELECT count(*) FROM public.folders)::text AS folders,
            (SELECT count(*) FROM public.tasks)::text AS tasks,
            (SELECT count(*) FROM public.events)::text AS events,
            '0'::text AS task_subtasks,
            '0'::text AS work_lifecycle_events
        `,
    );
    const preCounts = preCountRes.rows[0];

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
    const validTaskRes = verifyF07Schema
      ? await (async () => {
          const inserted = await client.query<{ id: string }>(
            `INSERT INTO public.tasks (title, folder_id, status, previous_status, priority, due_date, business_year, client_request_id)
             VALUES ($1, $2, 'in_progress', 'in_progress', 'high', '2026-12-16', 2026, $3)
             RETURNING id`,
            ['Valid Done Task', childFolderId, taskReqId],
          );
          return client.query<{
            id: string;
            due_date: string | null;
            completed_at: string | null;
          }>(
            `UPDATE public.tasks
                SET status = 'done',
                    previous_status = 'in_progress',
                    completed_at = '2026-12-16',
                    completed_at_ts = '2026-12-16T08:30:00+07:00'::timestamptz
              WHERE id = $1
              RETURNING id, due_date, completed_at`,
            [inserted.rows[0].id],
          );
        })()
      : await client.query<{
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

    // F07.1 transactional schema guard & lifecycle invariant checks (ALWAYS ROLLED BACK)
    if (verifyF07Schema) {
      // 1. Folder F07 constraints & triggers
      const recWithYear = await expectSqlFailure(
        client,
        'sp_f07_rec_with_year',
        `INSERT INTO public.folders (name, folder_type, business_year) VALUES ('Bad Recurring', 'recurring', 2026)`,
        [],
      );
      record(
        'f07_recurring_folder_forbids_business_year',
        recWithYear.rejected && recWithYear.code === '23514',
        `code=${recWithYear.code ?? 'none'}`,
      );

      const folderBornCompleted = await expectSqlFailure(
        client,
        'sp_f07_folder_born_completed',
        `INSERT INTO public.folders (name, folder_type, status, completed_at) VALUES ('Born Closed', 'thematic', 'completed', clock_timestamp())`,
        [],
      );
      record(
        'f07_folder_blocks_insert_completed',
        folderBornCompleted.rejected && folderBornCompleted.code === '23514',
        `code=${folderBornCompleted.code ?? 'none'}`,
      );

      const thematicRootRes = await client.query<{ id: string }>(
        `INSERT INTO public.folders (name, folder_type, business_year) VALUES ('Thematic Root 2026', 'thematic', 2026) RETURNING id`,
      );
      const thematicRootId = thematicRootRes.rows[0].id;

      const thematicMultiYearRes = await client.query<{ id: string }>(
        `INSERT INTO public.folders (name, folder_type, business_year) VALUES ('Thematic Multi-Year', 'thematic', NULL) RETURNING id`,
      );
      record(
        'f07_thematic_folder_allows_year_and_null',
        Boolean(thematicRootId) && Boolean(thematicMultiYearRes.rows[0]?.id),
        'year=2026 & null ok',
      );

      const recUnderThematic = await expectSqlFailure(
        client,
        'sp_f07_rec_under_thematic',
        `INSERT INTO public.folders (name, parent_id, folder_type) VALUES ('Bad Rec Child', $1, 'recurring')`,
        [thematicRootId],
      );
      record(
        'f07_blocks_recurring_child_under_thematic_root',
        recUnderThematic.rejected && recUnderThematic.code === '23514',
        `code=${recUnderThematic.code ?? 'none'}`,
      );

      const thematicChildRes = await client.query<{ id: string }>(
        `INSERT INTO public.folders (name, parent_id, folder_type, business_year) VALUES ('Thematic Child', $1, 'thematic', 2026) RETURNING id`,
        [thematicRootId],
      );
      const thematicChildId = thematicChildRes.rows[0].id;

      const patchChildToRec = await expectSqlFailure(
        client,
        'sp_f07_patch_child_rec',
        `UPDATE public.folders SET folder_type = 'recurring', business_year = NULL WHERE id = $1`,
        [thematicChildId],
      );
      record(
        'f07_blocks_patch_child_to_recurring_under_thematic',
        patchChildToRec.rejected && patchChildToRec.code === '23514',
        `code=${patchChildToRec.code ?? 'none'}`,
      );

      const rootToThematicWithRecChild = await expectSqlFailure(
        client,
        'sp_f07_root_to_thematic_with_rec_child',
        `UPDATE public.folders SET folder_type = 'thematic' WHERE id = $1`,
        [rootFolder.id],
      );
      record(
        'f07_blocks_converting_root_to_thematic_with_recurring_child',
        rootToThematicWithRecChild.rejected &&
          rootToThematicWithRecChild.code === '23514',
        `code=${rootToThematicWithRecChild.code ?? 'none'}`,
      );

      // 2. Task & Subtask F07 constraints & triggers
      const taskBornDone = await expectSqlFailure(
        client,
        'sp_f07_task_born_done',
        `INSERT INTO public.tasks (title, status, completed_at, business_year) VALUES ('Born Done', 'done', '2026-12-20', 2026)`,
        [],
      );
      const taskBornCancelled = await expectSqlFailure(
        client,
        'sp_f07_task_born_cancelled',
        `INSERT INTO public.tasks (title, status, cancelled_at, business_year) VALUES ('Born Cancelled', 'cancelled', clock_timestamp(), 2026)`,
        [],
      );
      record(
        'f07_task_blocks_insert_terminal_status',
        taskBornDone.rejected &&
          taskBornDone.code === '23514' &&
          taskBornCancelled.rejected &&
          taskBornCancelled.code === '23514',
        `done=${taskBornDone.code ?? 'none'}, cancelled=${taskBornCancelled.code ?? 'none'}`,
      );

      const openTaskRes = await client.query<{ id: string }>(
        `INSERT INTO public.tasks (title, folder_id, status, previous_status, business_year)
         VALUES ('Thematic Parent Task', $1, 'in_progress', 'in_progress', 2026)
         RETURNING id`,
        [thematicChildId],
      );
      const openTaskId = openTaskRes.rows[0].id;

      const mismatchCompletedTs = await expectSqlFailure(
        client,
        'sp_f07_task_mismatch_ts',
        `UPDATE public.tasks
            SET status = 'done',
                completed_at = '2026-12-20',
                completed_at_ts = '2026-12-21T01:00:00+07:00'::timestamptz
          WHERE id = $1`,
        [openTaskId],
      );
      record(
        'f07_task_completed_at_ts_must_match_vietnam_date',
        mismatchCompletedTs.rejected && mismatchCompletedTs.code === '23514',
        `code=${mismatchCompletedTs.code ?? 'none'}`,
      );

      const subtaskNullDue = await expectSqlFailure(
        client,
        'sp_f07_subtask_null_due',
        `INSERT INTO public.task_subtasks (task_id, title, due_date, client_request_id)
         VALUES ($1, 'Missing Due', NULL, $2)`,
        [openTaskId, randomUUID()],
      );
      record(
        'f07_subtask_requires_due_date_not_null',
        subtaskNullDue.rejected && subtaskNullDue.code === '23502',
        `code=${subtaskNullDue.code ?? 'none'}`,
      );

      const sub1Res = await client.query<{ id: string }>(
        `INSERT INTO public.task_subtasks (task_id, title, due_date, client_request_id)
         VALUES ($1, 'Subtask 1', '2026-12-20', $2)
         RETURNING id`,
        [openTaskId, randomUUID()],
      );
      const sub1Id = sub1Res.rows[0].id;

      const taskDoneWithOpenSub = await expectSqlFailure(
        client,
        'sp_f07_task_done_with_open_sub',
        `UPDATE public.tasks SET status = 'done', completed_at = '2026-12-20' WHERE id = $1`,
        [openTaskId],
      );
      record(
        'f07_task_blocks_done_with_open_subtask_r08',
        taskDoneWithOpenSub.rejected && taskDoneWithOpenSub.code === '23514',
        `code=${taskDoneWithOpenSub.code ?? 'none'}`,
      );

      // Complete subtask -> complete task -> confirm R04 blocks adding/editing subtasks on done parent
      await client.query(
        `UPDATE public.task_subtasks SET status = 'done', completed_at = clock_timestamp() WHERE id = $1`,
        [sub1Id],
      );
      await client.query(
        `UPDATE public.tasks SET status = 'done', completed_at = '2026-12-20', completed_at_ts = '2026-12-20T10:00:00+07:00'::timestamptz WHERE id = $1`,
        [openTaskId],
      );

      const subInsertOnDoneParent = await expectSqlFailure(
        client,
        'sp_f07_sub_insert_done_parent',
        `INSERT INTO public.task_subtasks (task_id, title, due_date, client_request_id)
         VALUES ($1, 'Late Subtask', '2026-12-21', $2)`,
        [openTaskId, randomUUID()],
      );
      const subReopenOnDoneParent = await expectSqlFailure(
        client,
        'sp_f07_sub_reopen_done_parent',
        `UPDATE public.task_subtasks SET status = 'open', completed_at = NULL WHERE id = $1`,
        [sub1Id],
      );
      record(
        'f07_subtask_blocks_mutation_on_done_parent_r04',
        subInsertOnDoneParent.rejected &&
          subInsertOnDoneParent.code === '23514' &&
          subReopenOnDoneParent.rejected &&
          subReopenOnDoneParent.code === '23514',
        `insert=${subInsertOnDoneParent.code ?? 'none'}, update=${subReopenOnDoneParent.code ?? 'none'}`,
      );

      // Idempotent no-op UPDATE on subtask of done parent succeeds (T1b)
      await client.query(
        `UPDATE public.task_subtasks SET status = 'done' WHERE id = $1`,
        [sub1Id],
      );
      record('f07_subtask_idempotent_noop_allowed_t1b', true, 'no-op ok');

      // Cancelled task with an open subtask must NOT block closing thematic folder (R09),
      // and cancelled -> done direct jump must be blocked on both task & subtask
      const cancelTaskRes = await client.query<{ id: string }>(
        `INSERT INTO public.tasks (title, folder_id, status, previous_status, business_year)
         VALUES ('Task To Cancel', $1, 'not_started', 'not_started', 2026)
         RETURNING id`,
        [thematicChildId],
      );
      const cancelTaskId = cancelTaskRes.rows[0].id;
      const cancelTaskSubRes = await client.query<{ id: string }>(
        `INSERT INTO public.task_subtasks (task_id, title, due_date, client_request_id)
         VALUES ($1, 'Subtask Under Cancelled Parent', '2026-12-22', $2)
         RETURNING id`,
        [cancelTaskId, randomUUID()],
      );
      const cancelTaskSubId = cancelTaskSubRes.rows[0].id;

      // Test cancelled -> done blocked on subtask
      await client.query(
        `UPDATE public.task_subtasks SET status = 'cancelled', cancelled_at = clock_timestamp() WHERE id = $1`,
        [cancelTaskSubId],
      );
      const subCancelToDone = await expectSqlFailure(
        client,
        'sp_f07_sub_cancel_to_done',
        `UPDATE public.task_subtasks SET status = 'done', completed_at = clock_timestamp(), cancelled_at = NULL WHERE id = $1`,
        [cancelTaskSubId],
      );
      record(
        'f07_subtask_blocks_direct_cancelled_to_done',
        subCancelToDone.rejected && subCancelToDone.code === '23514',
        `code=${subCancelToDone.code ?? 'none'}`,
      );
      // Restore subtask to open, then cancel parent task (leaving child open under cancelled parent)
      await client.query(
        `UPDATE public.task_subtasks SET status = 'open', cancelled_at = NULL WHERE id = $1`,
        [cancelTaskSubId],
      );
      await client.query(
        `UPDATE public.tasks SET status = 'cancelled', cancelled_at = clock_timestamp() WHERE id = $1`,
        [cancelTaskId],
      );
      const taskCancelToDone = await expectSqlFailure(
        client,
        'sp_f07_task_cancel_to_done',
        `UPDATE public.tasks SET status = 'done', completed_at = '2026-12-20', cancelled_at = NULL WHERE id = $1`,
        [cancelTaskId],
      );
      record(
        'f07_task_blocks_direct_cancelled_to_done',
        taskCancelToDone.rejected && taskCancelToDone.code === '23514',
        `code=${taskCancelToDone.code ?? 'none'}`,
      );

      // 3. Event F07 guards & thematic folder closure / closed-scope read-only
      const schedEventRes = await client.query<{ id: string }>(
        `INSERT INTO public.events (title, event_date, is_all_day, folder_id, business_year)
         VALUES ('Thematic Event', '2026-12-20', true, $1, 2026)
         RETURNING id`,
        [thematicChildId],
      );
      const schedEventId = schedEventRes.rows[0].id;

      const closeWithScheduledEvent = await expectSqlFailure(
        client,
        'sp_f07_close_with_event',
        `UPDATE public.folders SET status = 'completed', completed_at = clock_timestamp() WHERE id = $1`,
        [thematicChildId],
      );
      record(
        'f07_folder_blocks_close_with_scheduled_event_d_htr_02',
        closeWithScheduledEvent.rejected &&
          closeWithScheduledEvent.code === '23514',
        `code=${closeWithScheduledEvent.code ?? 'none'}`,
      );

      // Cancel event -> blocks schedule edit & direct cancelled -> completed; unblocks folder closure (R09)
      await client.query(
        `UPDATE public.events SET status = 'cancelled', cancelled_at = clock_timestamp() WHERE id = $1`,
        [schedEventId],
      );
      const editCancelledEventDate = await expectSqlFailure(
        client,
        'sp_f07_edit_cancelled_event',
        `UPDATE public.events SET event_date = '2026-12-21' WHERE id = $1`,
        [schedEventId],
      );
      const eventCancelToCompleted = await expectSqlFailure(
        client,
        'sp_f07_event_cancel_to_completed',
        `UPDATE public.events SET status = 'completed', cancelled_at = NULL WHERE id = $1`,
        [schedEventId],
      );
      record(
        'f07_event_cancelled_guards_r09',
        editCancelledEventDate.rejected &&
          editCancelledEventDate.code === '23514' &&
          eventCancelToCompleted.rejected &&
          eventCancelToCompleted.code === '23514',
        `timeEdit=${editCancelledEventDate.code ?? 'none'}, jump=${eventCancelToCompleted.code ?? 'none'}`,
      );

      // Root thematic folder still blocked because thematic child is active
      const closeRootWithActiveChild = await expectSqlFailure(
        client,
        'sp_f07_close_root_active_child',
        `UPDATE public.folders SET status = 'completed', completed_at = clock_timestamp() WHERE id = $1`,
        [thematicRootId],
      );
      record(
        'f07_root_folder_blocks_close_with_active_child',
        closeRootWithActiveChild.rejected &&
          closeRootWithActiveChild.code === '23514',
        `code=${closeRootWithActiveChild.code ?? 'none'}`,
      );

      // Now close child thematic folder (cancelled task has open subtask -> allowed per R09!) then close root
      await client.query(
        `UPDATE public.folders SET status = 'completed', completed_at = clock_timestamp() WHERE id = $1`,
        [thematicChildId],
      );
      await client.query(
        `UPDATE public.folders SET status = 'completed', completed_at = clock_timestamp() WHERE id = $1`,
        [thematicRootId],
      );
      record(
        'f07_thematic_hierarchy_closes_cleanly_with_cancelled_items',
        true,
        'child & root closed ok',
      );

      // Closed scope guards (§3.2): cannot reopen child while root is closed, cannot add/edit task in closed scope
      const reopenChildWhileRootClosed = await expectSqlFailure(
        client,
        'sp_f07_reopen_child_root_closed',
        `UPDATE public.folders SET status = 'active', completed_at = NULL WHERE id = $1`,
        [thematicChildId],
      );
      const insertTaskInClosedScope = await expectSqlFailure(
        client,
        'sp_f07_task_in_closed_folder',
        `INSERT INTO public.tasks (title, folder_id, business_year) VALUES ('Blocked Task', $1, 2026)`,
        [thematicChildId],
      );
      const editTaskInClosedScope = await expectSqlFailure(
        client,
        'sp_f07_edit_task_in_closed_folder',
        `UPDATE public.tasks SET title = 'Mutated' WHERE id = $1`,
        [openTaskId],
      );
      record(
        'f07_closed_folder_scope_read_only_guards',
        reopenChildWhileRootClosed.rejected &&
          reopenChildWhileRootClosed.code === '23514' &&
          insertTaskInClosedScope.rejected &&
          insertTaskInClosedScope.code === '23514' &&
          editTaskInClosedScope.rejected &&
          editTaskInClosedScope.code === '23514',
        `reopenChild=${reopenChildWhileRootClosed.code ?? 'none'}, insertTask=${insertTaskInClosedScope.code ?? 'none'}, editTask=${editTaskInClosedScope.code ?? 'none'}`,
      );

      // 4. Lifecycle events append-only & identity ordering checks (DB-01, DB-03)
      const sameTs = '2026-12-20T12:00:00.000Z';
      const wle1 = await client.query<{ id: string }>(
        `INSERT INTO public.work_lifecycle_events (
           entity_type, entity_id, event_type, occurred_at, is_legacy,
           effective_date, business_year, title_snapshot, next_status
         )
         VALUES ('task', $1, 'restored', $2::timestamptz, false, '2026-12-20', 2026, 'Order Check', 'in_progress')
         RETURNING id::text AS id`,
        [openTaskId, sameTs],
      );
      const wle2 = await client.query<{ id: string }>(
        `INSERT INTO public.work_lifecycle_events (
           entity_type, entity_id, event_type, occurred_at, is_legacy,
           effective_date, completed_at_ts, business_year, title_snapshot, previous_status, next_status
         )
         VALUES ('task', $1, 'completed', $2::timestamptz, false, '2026-12-20', $2::timestamptz, 2026, 'Order Check', 'in_progress', 'done')
         RETURNING id::text AS id`,
        [openTaskId, sameTs],
      );
      record(
        'f07_wle_identity_deterministic_order_same_timestamp',
        BigInt(wle2.rows[0].id) > BigInt(wle1.rows[0].id),
        `id1=${wle1.rows[0].id}, id2=${wle2.rows[0].id}`,
      );

      const wleUpdateBlocked = await expectSqlFailure(
        client,
        'sp_f07_wle_update_blocked',
        `UPDATE public.work_lifecycle_events SET title_snapshot = 'Tampered' WHERE id = $1::bigint`,
        [wle1.rows[0].id],
      );
      const wleDeleteBlocked = await expectSqlFailure(
        client,
        'sp_f07_wle_delete_blocked',
        `DELETE FROM public.work_lifecycle_events WHERE id = $1::bigint`,
        [wle1.rows[0].id],
      );
      const expectedWleBlockCode = useMigrationUrl ? '23514' : '42501';
      record(
        'f07_wle_append_only_blocks_update_and_delete',
        wleUpdateBlocked.rejected &&
          wleUpdateBlocked.code === expectedWleBlockCode &&
          wleDeleteBlocked.rejected &&
          wleDeleteBlocked.code === expectedWleBlockCode,
        `update=${wleUpdateBlocked.code ?? 'none'}, delete=${wleDeleteBlocked.code ?? 'none'} (expected=${expectedWleBlockCode})`,
      );

      if (!useMigrationUrl) {
        const wleSpoofMarker = await expectSqlFailure(
          client,
          'sp_f07_wle_spoof_marker',
          `INSERT INTO public.work_lifecycle_events (entity_type, entity_id, event_type, occurred_at, is_legacy, title_snapshot)
           VALUES ('system', $1, 'history_started', clock_timestamp(), false, 'Spoof')`,
          [randomUUID()],
        );
        const wleSpoofBaseline = await expectSqlFailure(
          client,
          'sp_f07_wle_spoof_baseline',
          `INSERT INTO public.work_lifecycle_events (entity_type, entity_id, event_type, occurred_at, is_legacy, business_year, title_snapshot, next_status)
           VALUES ('task', $1, 'baseline', clock_timestamp(), true, 2026, 'Spoof Baseline', 'not_started')`,
          [randomUUID()],
        );
        const subDeleteDenied = await expectSqlFailure(
          client,
          'sp_f07_sub_delete_denied',
          `DELETE FROM public.task_subtasks WHERE id = $1`,
          [sub1Id],
        );
        const wleTruncateDenied = await expectSqlFailure(
          client,
          'sp_f07_wle_truncate_denied',
          `TRUNCATE TABLE public.work_lifecycle_events`,
          [],
        );
        const wleDdlDenied = await expectSqlFailure(
          client,
          'sp_f07_wle_ddl_denied',
          `ALTER TABLE public.work_lifecycle_events ADD COLUMN unauthorized_col text`,
          [],
        );
        record(
          'f07_runtime_cannot_spoof_marker_baseline_or_delete_truncate_ddl',
          wleSpoofMarker.rejected &&
            wleSpoofMarker.code === '42501' &&
            wleSpoofBaseline.rejected &&
            wleSpoofBaseline.code === '42501' &&
            subDeleteDenied.rejected &&
            subDeleteDenied.code === '42501' &&
            wleTruncateDenied.rejected &&
            wleTruncateDenied.code === '42501' &&
            wleDdlDenied.rejected &&
            wleDdlDenied.code === '42501',
          `marker=${wleSpoofMarker.code ?? 'none'}, baseline=${wleSpoofBaseline.code ?? 'none'}, subDel=${subDeleteDenied.code ?? 'none'}, wleTrunc=${wleTruncateDenied.code ?? 'none'}, wleDdl=${wleDdlDenied.code ?? 'none'}`,
        );
      }
    }

    await client.query('ROLLBACK');

    // Confirm database remains completely unchanged from pre-verification state
    const countRes = await client.query<{
      folders: string;
      tasks: string;
      events: string;
      task_subtasks: string;
      work_lifecycle_events: string;
    }>(
      verifyF07Schema
        ? `
          SELECT
            (SELECT count(*) FROM public.folders)::text AS folders,
            (SELECT count(*) FROM public.tasks)::text AS tasks,
            (SELECT count(*) FROM public.events)::text AS events,
            (SELECT count(*) FROM public.task_subtasks)::text AS task_subtasks,
            (SELECT count(*) FROM public.work_lifecycle_events)::text AS work_lifecycle_events
        `
        : `
          SELECT
            (SELECT count(*) FROM public.folders)::text AS folders,
            (SELECT count(*) FROM public.tasks)::text AS tasks,
            (SELECT count(*) FROM public.events)::text AS events,
            '0'::text AS task_subtasks,
            '0'::text AS work_lifecycle_events
        `,
    );
    const postCounts = countRes.rows[0];
    record(
      'zero_test_rows_remaining',
      postCounts.folders === preCounts.folders &&
        postCounts.tasks === preCounts.tasks &&
        postCounts.events === preCounts.events &&
        postCounts.task_subtasks === preCounts.task_subtasks &&
        postCounts.work_lifecycle_events === preCounts.work_lifecycle_events,
      JSON.stringify({ pre: preCounts, post: postCounts }),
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
