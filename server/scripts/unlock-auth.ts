import 'dotenv/config';
import readline from 'node:readline';
import { getServerConfig } from '../config.ts';
import { createDbPool } from '../db/client.ts';
import {
  GLOBAL_RATE_LIMIT_BUCKET_KEY,
  lockGlobalRateLimitRow,
} from '../auth/session.ts';

/**
 * Out-of-band admin CLI to clear PIN rate-limit lockout via DATABASE_MIGRATION_URL.
 * Uses the exact same lock ordering (`global:pin_login` -> IP buckets) required by
 * F06.2-A REV01 §4 and §5.1, requires explicit confirmation, and never logs raw IPs
 * or secrets.
 *
 * Usage:
 *   npm run auth:unlock -- --confirm
 */

async function askConfirmation(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    return false;
  }
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise<boolean>((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim().toUpperCase() === 'UNLOCK');
    });
  });
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const hasConfirmFlag = args.has('--confirm');
  const includeIpBuckets = !args.has('--global-only');

  const config = getServerConfig();
  if (config.databaseMigrationUrl === null) {
    console.error(
      '[auth:unlock] Error: DATABASE_MIGRATION_URL is not configured. Admin unlock must run via the migration/admin connection, never runtime.',
    );
    process.exitCode = 1;
    return;
  }

  const pool = createDbPool(config.databaseMigrationUrl, config.databaseCaCert);

  try {
    const targetRes = await pool.query<{
      db_name: string;
      current_role: string;
      locked_count: string;
    }>(`
      SELECT
        current_database() AS db_name,
        current_user AS current_role,
        (SELECT count(*)::text FROM public.auth_rate_limits WHERE locked_until > clock_timestamp() OR failed_attempts > 0) AS locked_count
    `);

    const target = targetRes.rows[0];
    console.log(
      JSON.stringify(
        {
          action: 'auth:unlock',
          databaseName: target.db_name,
          currentRole: target.current_role,
          activeOrLockedBuckets: Number(target.locked_count),
          scope: includeIpBuckets ? 'global_and_ip' : 'global_only',
        },
        null,
        2,
      ),
    );

    if (!hasConfirmFlag) {
      const confirmed = await askConfirmation(
        'Type UNLOCK to confirm clearing rate-limit lockouts on this database: ',
      );
      if (!confirmed) {
        console.log('[auth:unlock] Aborted by operator.');
        return;
      }
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '2000ms'");
      await client.query("SET LOCAL statement_timeout = '10000ms'");

      // Acquire global lock FIRST per REV01 §5.1 lock ordering
      const globalRow = await lockGlobalRateLimitRow(client);
      const resetNowIso = globalRow.db_now;

      let resetCount = 0;

      const globalReset = await client.query(
        `UPDATE public.auth_rate_limits
            SET failed_attempts = 0,
                window_started_at = $2::timestamptz,
                last_failed_at = NULL,
                locked_until = NULL
          WHERE bucket_key = $1`,
        [GLOBAL_RATE_LIMIT_BUCKET_KEY, resetNowIso],
      );
      resetCount += globalReset.rowCount ?? 0;

      if (includeIpBuckets) {
        const ipReset = await client.query(
          `UPDATE public.auth_rate_limits
              SET failed_attempts = 0,
                  window_started_at = $1::timestamptz,
                  last_failed_at = NULL,
                  locked_until = NULL
            WHERE scope = 'ip'
              AND (failed_attempts > 0 OR locked_until IS NOT NULL)`,
          [resetNowIso],
        );
        resetCount += ipReset.rowCount ?? 0;
      }

      await client.query('COMMIT');
      console.log(
        JSON.stringify(
          {
            status: 'UNLOCKED',
            bucketsReset: resetCount,
            timestamp: resetNowIso,
          },
          null,
          2,
        ),
      );
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : 'Unknown error';
  console.error(`[auth:unlock] Failed: ${message}`);
  process.exitCode = 1;
});
