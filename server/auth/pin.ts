import crypto from 'node:crypto';

/**
 * Approved OWASP scrypt parameters from F06.2-A REV01 (§1.1, D-F06.2-01).
 * NEVER downgrade these parameters automatically at runtime.
 */
export const PIN_HASH_VERSION = 'v1';
export const PIN_HASH_ALGORITHM = 'scrypt';
export const SCRYPT_N = 131072; // 2^17
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
export const SCRYPT_KEYLEN = 32;
export const SCRYPT_SALT_BYTES = 16;
export const SCRYPT_MAXMEM = 201326592; // 192 MiB (~128 MiB algorithmic memory)

const PIN_ASCII_6_REGEX = /^[0-9]{6}$/;
const CANONICAL_B64URL_REGEX = /^[A-Za-z0-9_-]+$/;
const RATE_IP_HMAC_DOMAIN = 'pcc-rate-ip-v1';

export interface ParsedPinHash {
  raw: string;
  version: 'v1';
  algorithm: 'scrypt';
  cost: typeof SCRYPT_N;
  blockSize: typeof SCRYPT_R;
  parallelization: typeof SCRYPT_P;
  salt: Buffer;
  derivedKey: Buffer;
}

export class KdfConcurrencyLimitError extends Error {
  constructor() {
    super('Authentication service is busy processing another verification.');
    this.name = 'KdfConcurrencyLimitError';
  }
}

export class KdfTimeoutError extends Error {
  constructor() {
    super('Authentication verification exceeded time budget.');
    this.name = 'KdfTimeoutError';
  }
}

let inFlightKdfCount = 0;
let observedKdfExecutions = 0;

/**
 * Strict validator for 6-digit ASCII PIN strings. Preserves leading zeros
 * and rejects numeric coercion or whitespace.
 */
export function isValidSixDigitPin(value: unknown): value is string {
  return typeof value === 'string' && PIN_ASCII_6_REGEX.test(value);
}

/**
 * Decodes canonical base64url (no padding, exact byte length, round-trip equal).
 */
export function decodeCanonicalBase64Url(
  encoded: string,
  expectedByteLength: number,
): Buffer | null {
  if (!CANONICAL_B64URL_REGEX.test(encoded)) {
    return null;
  }
  const buf = Buffer.from(encoded, 'base64url');
  if (buf.length !== expectedByteLength) {
    return null;
  }
  if (buf.toString('base64url') !== encoded) {
    return null;
  }
  return buf;
}

/**
 * Shared validator used by both CLI (`auth:hash-pin`) and backend runtime.
 * Accepts ONLY the exact approved format:
 *   v1$scrypt$131072$8$1$<salt_base64url>$<derived_key_base64url>
 */
export function parseAndValidatePinHash(
  rawHash: string | null | undefined,
): ParsedPinHash | null {
  if (typeof rawHash !== 'string' || rawHash.length === 0) {
    return null;
  }

  const parts = rawHash.split('$');
  if (parts.length !== 7) {
    return null;
  }

  const [version, algorithm, nStr, rStr, pStr, saltB64, keyB64] = parts;
  if (
    version !== PIN_HASH_VERSION ||
    algorithm !== PIN_HASH_ALGORITHM ||
    nStr !== String(SCRYPT_N) ||
    rStr !== String(SCRYPT_R) ||
    pStr !== String(SCRYPT_P)
  ) {
    return null;
  }

  const salt = decodeCanonicalBase64Url(saltB64, SCRYPT_SALT_BYTES);
  const derivedKey = decodeCanonicalBase64Url(keyB64, SCRYPT_KEYLEN);
  if (salt === null || derivedKey === null) {
    return null;
  }

  return {
    raw: rawHash,
    version: PIN_HASH_VERSION,
    algorithm: PIN_HASH_ALGORITHM,
    cost: SCRYPT_N,
    blockSize: SCRYPT_R,
    parallelization: SCRYPT_P,
    salt,
    derivedKey,
  };
}

function runScryptAsync(pin: string, salt: Buffer): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      pin,
      salt,
      SCRYPT_KEYLEN,
      {
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
        maxmem: SCRYPT_MAXMEM,
      },
      (err, derivedKey) => {
        if (err !== null) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

/**
 * Generates a fresh self-describing scrypt hash for a valid 6-digit PIN string.
 */
export async function hashPin(pin: string): Promise<string> {
  if (!isValidSixDigitPin(pin)) {
    throw new Error('PIN must be exactly 6 ASCII digits.');
  }

  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  const derivedKey = await runScryptAsync(pin, salt);
  const formatted = [
    PIN_HASH_VERSION,
    PIN_HASH_ALGORITHM,
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString('base64url'),
    derivedKey.toString('base64url'),
  ].join('$');

  if (parseAndValidatePinHash(formatted) === null) {
    throw new Error('Generated PIN hash failed canonical validation.');
  }
  return formatted;
}

/**
 * Verifies a 6-digit PIN string against a validated ParsedPinHash using async scrypt
 * and constant-time comparison. Enforces a per-instance limit of 1 in-flight KDF
 * and a hard timeout budget so memory (~128 MiB/op) cannot spike unboundedly.
 */
export async function verifyPin(
  pin: string,
  parsedHash: ParsedPinHash,
  timeoutMs = 10_000,
): Promise<boolean> {
  if (!isValidSixDigitPin(pin)) {
    return false;
  }

  if (inFlightKdfCount >= 1) {
    throw new KdfConcurrencyLimitError();
  }

  inFlightKdfCount += 1;
  observedKdfExecutions += 1;

  let timer: NodeJS.Timeout | undefined;
  const kdfPromise = runScryptAsync(pin, parsedHash.salt).finally(() => {
    inFlightKdfCount = Math.max(0, inFlightKdfCount - 1);
  });

  // Prevent unhandled rejection if timeout wins the race
  kdfPromise.catch(() => {});

  try {
    const derived = await Promise.race<Buffer>([
      kdfPromise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new KdfTimeoutError());
        }, timeoutMs);
      }),
    ]);

    if (derived.length !== parsedHash.derivedKey.length) {
      return false;
    }

    return crypto.timingSafeEqual(derived, parsedHash.derivedKey);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Non-reversible 64-char hex fingerprint of APP_PIN_HASH bound to each DB session.
 */
export function computePinFingerprint(rawPinHash: string): string {
  return crypto.createHash('sha256').update(rawPinHash, 'utf8').digest('hex');
}

/**
 * Derives a domain-separated HMAC key from APP_PIN_HASH and hashes the normalized
 * client IP so raw IPs are never stored in PostgreSQL (REV01 §5.1).
 */
export function computeRateLimitIpBucketKey(
  normalizedIp: string,
  rawPinHash: string,
): string {
  const derivedKey = crypto
    .createHmac('sha256', rawPinHash)
    .update(RATE_IP_HMAC_DOMAIN, 'utf8')
    .digest();
  const digest = crypto
    .createHmac('sha256', derivedKey)
    .update(normalizedIp, 'utf8')
    .digest('hex');
  return `ip:${digest}`;
}

export function getObservedKdfExecutions(): number {
  return observedKdfExecutions;
}

export function resetObservedKdfExecutionsForTest(): void {
  observedKdfExecutions = 0;
}

export function getInFlightKdfCount(): number {
  return inFlightKdfCount;
}
