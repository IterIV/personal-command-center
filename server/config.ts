import type { ConnectionOptions } from 'node:tls';

export type RuntimeEnvironment = 'development' | 'production' | 'test';

export interface ServerConfig {
  nodeEnv: RuntimeEnvironment;
  port: number;
  appUrl: string | null;
  databaseUrl: string | null;
  databaseMigrationUrl: string | null;
  databaseCaCert: string | null;
  appPinHash: string | null;
  appTrustedOrigin: string | null;
  authAllowLocalhostHttp: boolean;
  isVercelRuntime: boolean;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const INSECURE_SSL_MODES = new Set(['disable', 'allow', 'prefer', 'no-verify']);

function normalizeOptionalEnv(value: string | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseNodeEnv(value: string | undefined): RuntimeEnvironment {
  if (value === 'production' || value === 'test') {
    return value;
  }
  return 'development';
}

function parsePort(value: string | undefined): number {
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
    return parsed;
  }
  return 3000;
}

function parseBooleanFlag(value: string | undefined): boolean {
  return value === 'true' || value === '1';
}

function normalizeCaCert(value: string | undefined): string | null {
  const normalized = normalizeOptionalEnv(value);
  if (normalized === null) {
    return null;
  }

  const withNewlines = normalized.replace(/\\n/g, '\n');
  const pemBlocks = [
    ...withNewlines.matchAll(
      /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g,
    ),
  ];

  if (pemBlocks.length === 0) {
    return withNewlines;
  }

  return pemBlocks
    .map((match) => {
      const base64Body = match[1].replace(/[^A-Za-z0-9+/=]/g, '');
      const wrappedLines = base64Body.match(/.{1,64}/g) ?? [];
      return `-----BEGIN CERTIFICATE-----\n${wrappedLines.join('\n')}\n-----END CERTIFICATE-----`;
    })
    .join('\n');
}

export function getServerConfig(
  env: NodeJS.ProcessEnv = process.env,
): ServerConfig {
  return {
    nodeEnv: parseNodeEnv(env.NODE_ENV),
    port: parsePort(env.PORT),
    appUrl: normalizeOptionalEnv(env.APP_URL),
    databaseUrl: normalizeOptionalEnv(env.DATABASE_URL),
    databaseMigrationUrl: normalizeOptionalEnv(env.DATABASE_MIGRATION_URL),
    databaseCaCert: normalizeCaCert(env.DATABASE_CA_CERT),
    appPinHash: normalizeOptionalEnv(env.APP_PIN_HASH),
    appTrustedOrigin: normalizeOptionalEnv(env.APP_TRUSTED_ORIGIN),
    authAllowLocalhostHttp: parseBooleanFlag(env.AUTH_ALLOW_LOCALHOST_HTTP),
    isVercelRuntime: parseBooleanFlag(env.VERCEL),
  };
}

export function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return LOCAL_HOSTS.has(normalized);
}

export interface ValidatedTrustedOrigin {
  origin: string;
  protocol: 'https:' | 'http:';
  hostname: string;
  isLocalhostHttp: boolean;
}

export function validateTrustedOriginConfig(
  config: ServerConfig,
): { ok: true; value: ValidatedTrustedOrigin } | { ok: false; reason: string } {
  // Dev HTTP cookie override MUST NEVER appear in production (fail-closed, REV01 §1.2)
  if (config.nodeEnv === 'production' && config.authAllowLocalhostHttp) {
    return {
      ok: false,
      reason: 'Development HTTP cookie flag is forbidden in production.',
    };
  }

  if (config.appTrustedOrigin === null) {
    return {
      ok: false,
      reason: 'APP_TRUSTED_ORIGIN is not configured.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(config.appTrustedOrigin);
  } catch {
    return {
      ok: false,
      reason: 'APP_TRUSTED_ORIGIN is malformed.',
    };
  }

  // Must be a pure canonical origin without trailing path, query, hash, or credentials
  if (
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.pathname !== '/' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    parsed.origin !== config.appTrustedOrigin
  ) {
    return {
      ok: false,
      reason: 'APP_TRUSTED_ORIGIN must be an exact canonical origin (scheme://host[:port]).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      reason: 'APP_TRUSTED_ORIGIN must use https: (or explicit localhost http: in dev).',
    };
  }

  const isLocal = isLocalHostname(parsed.hostname);
  const isLocalhostHttp = parsed.protocol === 'http:' && isLocal;

  if (parsed.protocol === 'http:') {
    if (config.nodeEnv === 'production') {
      return {
        ok: false,
        reason: 'HTTP APP_TRUSTED_ORIGIN is forbidden in production.',
      };
    }
    if (!isLocal || !config.authAllowLocalhostHttp) {
      return {
        ok: false,
        reason:
          'HTTP APP_TRUSTED_ORIGIN requires localhost and explicit AUTH_ALLOW_LOCALHOST_HTTP=true in development.',
      };
    }
  }

  return {
    ok: true,
    value: {
      origin: parsed.origin,
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      isLocalhostHttp,
    },
  };
}

export interface SafeDatabaseConnectionConfig {
  connectionString: string;
  ssl: ConnectionOptions | false;
  isRemote: boolean;
}

/**
 * Validates database connection string and enforces strict TLS certificate
 * verification for all remote PostgreSQL connections (e.g. Supabase).
 * Never disables certificate verification (`rejectUnauthorized: false`).
 */
export function resolveDatabaseConnectionConfig(
  rawConnectionString: string,
  caCert: string | null = null,
): SafeDatabaseConnectionConfig {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawConnectionString);
  } catch {
    throw new Error(
      'Database connection URL is malformed. Check server environment configuration.',
    );
  }

  if (parsedUrl.protocol !== 'postgres:' && parsedUrl.protocol !== 'postgresql:') {
    throw new Error(
      'Unsupported database protocol. Only postgres:// and postgresql:// are permitted.',
    );
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const isRemote = !LOCAL_HOSTS.has(hostname);

  const rawSslMode = parsedUrl.searchParams.get('sslmode')?.toLowerCase() ?? null;
  if (isRemote && rawSslMode !== null && INSECURE_SSL_MODES.has(rawSslMode)) {
    throw new Error(
      'Insecure sslmode is not allowed for remote database connections. TLS certificate verification is mandatory.',
    );
  }

  // Remove sslmode from query string so pg uses our explicit TLS ConnectionOptions
  // with rejectUnauthorized: true and optional custom CA certificate cleanly.
  if (isRemote && parsedUrl.searchParams.has('sslmode')) {
    parsedUrl.searchParams.delete('sslmode');
  }

  const ssl: ConnectionOptions | false = isRemote
    ? {
        rejectUnauthorized: true,
        ...(caCert !== null ? { ca: caCert } : {}),
      }
    : false;

  return {
    connectionString: parsedUrl.toString(),
    ssl,
    isRemote,
  };
}
