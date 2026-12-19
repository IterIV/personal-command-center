import pg from 'pg';
import type { Pool as PgPool, PoolConfig } from 'pg';
import {
  getServerConfig,
  resolveDatabaseConnectionConfig,
} from '../config.ts';

const { Pool, types } = pg;

// Preserve PostgreSQL DATE (OID 1082) as raw 'YYYY-MM-DD' strings.
// Prevents pg from converting DATE columns into local-timezone JS Date objects.
types.setTypeParser(types.builtins.DATE, (value: string) => value);

// Serialize PostgreSQL TIMESTAMPTZ (OID 1184) consistently as ISO-8601 UTC strings.
types.setTypeParser(types.builtins.TIMESTAMPTZ, (value: string) =>
  new Date(value).toISOString(),
);

let runtimePool: PgPool | null = null;

export function createDbPool(
  rawConnectionString: string,
  caCert: string | null = null,
): PgPool {
  const safeConfig = resolveDatabaseConnectionConfig(rawConnectionString, caCert);

  const poolConfig: PoolConfig = {
    connectionString: safeConfig.connectionString,
    ssl: safeConfig.ssl,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  };

  return new Pool(poolConfig);
}

export function getRuntimeDbPool(): PgPool {
  if (runtimePool !== null) {
    return runtimePool;
  }

  const config = getServerConfig();
  if (config.databaseUrl === null) {
    throw new Error(
      'DATABASE_URL is not configured in server environment variables.',
    );
  }

  runtimePool = createDbPool(config.databaseUrl, config.databaseCaCert);
  return runtimePool;
}

export async function closeRuntimeDbPool(): Promise<void> {
  if (runtimePool !== null) {
    const poolToClose = runtimePool;
    runtimePool = null;
    await poolToClose.end();
  }
}
