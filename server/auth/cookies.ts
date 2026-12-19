import crypto from 'node:crypto';
import type { Request } from 'express';
import type { ServerConfig, ValidatedTrustedOrigin } from '../config.ts';
import { decodeCanonicalBase64Url } from './pin.ts';

export const PROD_SESSION_COOKIE_NAME = '__Host-pcc_session';
export const DEV_LOCALHOST_SESSION_COOKIE_NAME = 'pcc_session';
export const SESSION_TOKEN_BYTES = 32;
export const SESSION_TOKEN_B64URL_LENGTH = 43;

const COOKIE_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const COOKIE_VALUE_REGEX = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/;

export interface SessionCookiePolicy {
  name: typeof PROD_SESSION_COOKIE_NAME | typeof DEV_LOCALHOST_SESSION_COOKIE_NAME;
  secure: boolean;
  sameSite: 'Lax';
  path: '/';
}

export type ParsedSessionCookieResult =
  | { status: 'missing' }
  | { status: 'invalid' }
  | { status: 'present'; token: string; tokenHash: string };

/**
 * Verifies true local loopback socket address directly from Node's socket.
 * Never trusts client-supplied X-Forwarded-For or Host headers (REV01 §1.2).
 */
export function isVerifiedLocalLoopbackRequest(req: Request): boolean {
  const remoteAddress = req.socket?.remoteAddress ?? '';
  return (
    remoteAddress === '127.0.0.1' ||
    remoteAddress === '::1' ||
    remoteAddress === '::ffff:127.0.0.1'
  );
}

/**
 * Resolves exact cookie policy for the validated environment.
 * - Remote HTTPS (Vercel / AI Studio Direct App URL): ALWAYS __Host-pcc_session + Secure + SameSite=Lax.
 * - Localhost HTTP dev: ONLY when NODE_ENV === 'development', explicit AUTH_ALLOW_LOCALHOST_HTTP=true,
 *   trusted origin is http://localhost|127.0.0.1, AND the TCP socket is a real loopback connection.
 * - NO SameSite=None, Partitioned, or cross-site iframe exception in REV01.
 */
export function resolveSessionCookiePolicy(
  config: ServerConfig,
  trustedOrigin: ValidatedTrustedOrigin,
  req: Request,
): SessionCookiePolicy | null {
  if (trustedOrigin.protocol === 'https:') {
    return {
      name: PROD_SESSION_COOKIE_NAME,
      secure: true,
      sameSite: 'Lax',
      path: '/',
    };
  }

  // HTTP is only ever permitted on explicit local loopback development
  if (
    config.nodeEnv === 'development' &&
    config.authAllowLocalhostHttp &&
    trustedOrigin.isLocalhostHttp &&
    isVerifiedLocalLoopbackRequest(req)
  ) {
    return {
      name: DEV_LOCALHOST_SESSION_COOKIE_NAME,
      secure: false,
      sameSite: 'Lax',
      path: '/',
    };
  }

  return null;
}

/**
 * Generates a fresh 256-bit CSPRNG opaque session token (43-char canonical base64url)
 * alongside its 64-char hex SHA-256 hash.
 */
export function generateSessionToken(): { token: string; tokenHash: string } {
  const rawBytes = crypto.randomBytes(SESSION_TOKEN_BYTES);
  const token = rawBytes.toString('base64url');
  const tokenHash = hashSessionToken(token);
  return { token, tokenHash };
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

/**
 * Strict minimal RFC-6265 Cookie header parser.
 * Rejects malformed cookie segments, duplicate session cookie names, or ambiguous
 * mixed session cookie names (`__Host-pcc_session` + `pcc_session`), and verifies
 * canonical 32-byte base64url token shape before touching the database (REV01 §1.2).
 */
export function extractSessionCookie(
  rawCookieHeader: string | string[] | undefined,
  expectedCookieName: SessionCookiePolicy['name'],
): ParsedSessionCookieResult {
  if (rawCookieHeader === undefined) {
    return { status: 'missing' };
  }

  if (Array.isArray(rawCookieHeader)) {
    return { status: 'invalid' };
  }

  if (rawCookieHeader.trim().length === 0) {
    return { status: 'missing' };
  }

  const segments = rawCookieHeader.split(';');
  let matchedValue: string | null = null;
  let sessionNameMatches = 0;

  for (const segment of segments) {
    const trimmed = segment.trim();
    if (trimmed.length === 0) {
      return { status: 'invalid' };
    }

    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) {
      return { status: 'invalid' };
    }

    const name = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();

    if (!COOKIE_NAME_REGEX.test(name) || !COOKIE_VALUE_REGEX.test(value)) {
      return { status: 'invalid' };
    }

    if (
      name === PROD_SESSION_COOKIE_NAME ||
      name === DEV_LOCALHOST_SESSION_COOKIE_NAME
    ) {
      sessionNameMatches += 1;
      if (name !== expectedCookieName || sessionNameMatches > 1) {
        return { status: 'invalid' };
      }
      matchedValue = value;
    }
  }

  if (matchedValue === null) {
    return { status: 'missing' };
  }

  if (
    matchedValue.length !== SESSION_TOKEN_B64URL_LENGTH ||
    decodeCanonicalBase64Url(matchedValue, SESSION_TOKEN_BYTES) === null
  ) {
    return { status: 'invalid' };
  }

  return {
    status: 'present',
    token: matchedValue,
    tokenHash: hashSessionToken(matchedValue),
  };
}

/**
 * Builds Set-Cookie header for an active session with Max-Age capped strictly to
 * the remaining DB lifetime (whole seconds, >= 1).
 */
export function buildSetSessionCookieHeader(
  policy: SessionCookiePolicy,
  rawToken: string,
  remainingSeconds: number,
): string {
  const maxAge = Math.max(1, Math.floor(remainingSeconds));
  const expiresUtc = new Date(Date.now() + maxAge * 1000).toUTCString();
  const parts = [
    `${policy.name}=${rawToken}`,
    `Path=${policy.path}`,
    `Max-Age=${maxAge}`,
    `Expires=${expiresUtc}`,
    'HttpOnly',
    `SameSite=${policy.sameSite}`,
  ];

  if (policy.secure) {
    parts.push('Secure');
  }

  return parts.join('; ');
}

/**
 * Builds Set-Cookie deletion header matching exact name, Path, Secure, and SameSite.
 */
export function buildClearSessionCookieHeader(
  policy: SessionCookiePolicy,
): string {
  const parts = [
    `${policy.name}=`,
    `Path=${policy.path}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    `SameSite=${policy.sameSite}`,
  ];

  if (policy.secure) {
    parts.push('Secure');
  }

  return parts.join('; ');
}
