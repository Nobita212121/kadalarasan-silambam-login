import crypto from 'node:crypto';
import type { UserRole } from '../shared/types.ts';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12 hours

// Session signing key comes from process.env if configured, otherwise an in-memory CSPRNG secret
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 32
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const revokedTokenIds = new Set<string>();

export interface SessionTokenPayload {
  sub: number;
  role: UserRole;
  username: string;
  jti: string;
  iat: number;
  exp: number;
}

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(
      password,
      salt,
      KEY_LENGTH,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
      },
    );
  });
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      resolve(false);
      return;
    }
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) {
      resolve(false);
      return;
    }

    const expectedBuf = Buffer.from(hexHash, 'hex');
    crypto.scrypt(
      password,
      salt,
      expectedBuf.length,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, derivedKey) => {
        if (err) {
          resolve(false);
          return;
        }
        if (derivedKey.length !== expectedBuf.length) {
          resolve(false);
          return;
        }
        resolve(crypto.timingSafeEqual(derivedKey, expectedBuf));
      },
    );
  });
}

export function signSessionToken(params: {
  userId: number;
  role: UserRole;
  username: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionTokenPayload = {
    sub: params.userId,
    role: params.role,
    username: params.username,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const data = `${headerB64}.${payloadB64}`;
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(data)
    .digest('base64url');
  return `${data}.${signature}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, signatureB64] = parts;
    const data = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(data)
      .digest('base64url');

    const sigBuf = Buffer.from(signatureB64);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionTokenPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed.sub !== 'number' || !parsed.role || !parsed.jti || parsed.exp <= now) {
      return null;
    }
    if (revokedTokenIds.has(parsed.jti)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSessionToken(jti: string): void {
  revokedTokenIds.add(jti);
  if (revokedTokenIds.size > 5000) {
    // Keep bounded memory footprint
    const first = revokedTokenIds.values().next().value;
    if (first) revokedTokenIds.delete(first);
  }
}

export function generateTemporaryPassword(length = 10): string {
  // Unambiguous alphanumeric characters for easy verbal/printed delivery in academy
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
}

export function computePercentage(present: number, scheduled: number): number {
  if (scheduled <= 0) return 0;
  return Math.round((present / scheduled) * 1000) / 10;
}
