import crypto from 'node:crypto';

export type UserRole = 'PARTICIPANT' | 'STARTUP' | 'ADMIN';

export interface AuthenticatedSession {
  tokenHash: string;
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  expiresAt: number;
}

export const DEFAULT_SESSION_TTL_MS =
  Number(process.env.SESSION_TTL_MS) || 8 * 60 * 60 * 1000; // 8 horas padrão

/**
 * Normaliza o papel (role) de usuário vindo do banco para os 3 perfis válidos do RBAC.
 */
export function normalizeUserRole(rawRole: unknown): UserRole {
  const upper = String(rawRole || 'PARTICIPANT').toUpperCase();
  if (upper === 'ADMIN') return 'ADMIN';
  if (upper === 'STARTUP') return 'STARTUP';
  return 'PARTICIPANT';
}

/**
 * Gera hash seguro de senha utilizando scrypt nativo do Node.js com salt aleatório de 16 bytes.
 */
export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derivedKey}`;
}

/**
 * Verifica senha contra hash scrypt utilizando comparação em tempo constante (timingSafeEqual).
 */
export function verifyPassword(
  plainPassword: string,
  storedHash: string | null | undefined
): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, keyHex] = parts;
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(plainPassword, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

/**
 * Gera hash SHA-256 determinístico para armazenar tokens de sessão sem expor o token bruto.
 */
export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Gera um novo token de sessão criptograficamente seguro (256 bits de entropia).
 */
export function generateRawSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}
