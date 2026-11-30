import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { SignJWT, jwtVerify } from 'jose';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

export class Tokens {
  private key: Uint8Array;
  constructor(secret: string) {
    if (secret.length < 32) throw new Error('JWT secret must be at least 32 characters');
    this.key = new TextEncoder().encode(secret);
  }
  /** `tokenVersion` is embedded so a password reset (which bumps the user's version) invalidates older sessions. */
  sign(userId: string, tokenVersion = 0): Promise<string> {
    return new SignJWT({ tv: tokenVersion })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime('30d')
      .setIssuer('starticks')
      .sign(this.key);
  }
  async verify(token: string): Promise<{ userId: string; tokenVersion: number } | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: 'starticks', algorithms: ['HS256'] });
      return payload.sub ? { userId: payload.sub, tokenVersion: typeof payload.tv === 'number' ? payload.tv : 0 } : null;
    } catch {
      return null;
    }
  }
}
