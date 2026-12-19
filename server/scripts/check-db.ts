import 'dotenv/config';
import { getServerConfig } from '../config.ts';
import { createDbPool } from '../db/client.ts';

const TARGET_BUSINESS_TABLES = ['folders', 'tasks', 'events'] as const;

async function main(): Promise<void> {
  const config = getServerConfig();
  const useMigrationUrl = process.argv.includes('--migration');
  const selectedUrl = useMigrationUrl
    ? config.databaseMigrationUrl
    : config.databaseUrl;
  const selectedVarName = useMigrationUrl
    ? 'DATABASE_MIGRATION_URL'
    : 'DATABASE_URL';

  if (selectedUrl === null) {
    console.error(
      `[db:check] Missing server environment variable ${selectedVarName}. Configure it via Google AI Studio Secrets before running this check.`,
    );
    process.exit(1);
  }

  const pool = createDbPool(selectedUrl, config.databaseCaCert);

  try {
    // 1. Connectivity + DATE/TIMESTAMPTZ driver parser check (strictly read-only)
    const ping = await pool.query<{
      ok: number;
      current_role_name: string;
      db_name: string;
      pg_version: string;
      sample_date: string;
      sample_ts: string;
    }>(`
      SELECT
        1 AS ok,
        current_user AS current_role_name,
        current_database() AS db_name,
        current_setting('server_version') AS pg_version,
        DATE '2026-12-16' AS sample_date,
        now() AS sample_ts
    `);

    const row = ping.rows[0];
    const datePreserved =
      typeof row.sample_date === 'string' && row.sample_date === '2026-12-16';
    const tsIsoValid =
      typeof row.sample_ts === 'string' &&
      !Number.isNaN(Date.parse(row.sample_ts));

    // 2. Read-only inventory of existing public schema tables
    const tablesRes = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);

    const existingPublicTables = tablesRes.rows.map((r) => r.table_name);
    const existingTargetTables = TARGET_BUSINESS_TABLES.filter((t) =>
      existingPublicTables.includes(t),
    );

    // 3. Check role attributes (without printing secrets)
    const roleRes = await pool.query<{
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }>(
      `
      SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
      FROM pg_roles
      WHERE rolname = current_user
    `,
    );

    const summary = {
      status: 'CONNECTED',
      envVarUsed: selectedVarName,
      tlsCertificateVerification: 'ENABLED',
      postgresVersion: row.pg_version,
      databaseName: row.db_name,
      currentRole: row.current_role_name,
      roleFlags: roleRes.rows[0] ?? null,
      dateParserPreservesIsoString: datePreserved,
      timestamptzParserIsoValid: tsIsoValid,
      publicTablesCount: existingPublicTables.length,
      publicTables: existingPublicTables,
      targetBusinessTablesPresent: existingTargetTables,
      hasBusinessTableConflict: existingTargetTables.length > 0,
    };

    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    const safeMessage =
      err instanceof Error ? err.message : 'Unknown database connection error.';
    // Never output credentials or connection strings.
    console.error(`[db:check] Connection failed: ${safeMessage}`);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

void main();
