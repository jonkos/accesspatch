import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import 'fastify';

export type AuthContext =
  | { kind: 'open' }
  | { kind: 'admin' }
  | { kind: 'anonymous' }
  | {
      kind: 'user';
      userId: string;
      email: string;
      name: string | null;
      sessionId: string;
      tokenHash: string;
    };

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, expected] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !expected) return false;
  const derived = scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expected, 'hex');
  return expectedBuf.length === derived.length && timingSafeEqual(derived, expectedBuf);
}

export function newSessionToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionExpiry(now = Date.now()): string {
  return new Date(now + SESSION_TTL_MS).toISOString();
}

export function newPasswordResetToken(): string {
  return randomBytes(32).toString('hex');
}

export function passwordResetExpiry(now = Date.now()): string {
  return new Date(now + PASSWORD_RESET_TTL_MS).toISOString();
}

export function newInviteToken(): string {
  return randomBytes(32).toString('hex');
}

export function inviteExpiry(now = Date.now()): string {
  return new Date(now + INVITE_TTL_MS).toISOString();
}
