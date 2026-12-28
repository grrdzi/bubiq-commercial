import { createHmac, timingSafeEqual } from 'node:crypto';

/** Commercial JWT validation. No signing secrets are embedded in source. */
let cached: string | null = null;
export function getJwtSecret(): string {
  if (cached) return cached;
  const value = String(process.env.JWT_SECRET || '').trim();
  if (value.length < 32 || /^(secret|password|changeme|bubiq|123456)/i.test(value)) {
    throw new Error('BUBIQ_COMMERCIAL_LOCKED: configure a random JWT_SECRET of at least 32 characters.');
  }
  cached = value;
  return value;
}

// M5K: domain-separated HMAC binding; the JWT never contains the password hash.
export function sessionBinding(id: number, passwordHash: string): string {
  return createHmac('sha256', getJwtSecret())
    .update('bubiq-session-v1:' + JSON.stringify([id, passwordHash])).digest('hex');
}

function equalHex(a: string, b: unknown): boolean {
  return typeof b === 'string' && /^[0-9a-f]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export function validSessionBinding(id: number, passwordHash: string, value: unknown): boolean {
  return equalHex(sessionBinding(id, passwordHash), value);
}

// A fresh independent launch key is supplied only by the Electron parent.
// No generic fallback, persistent token, default secret, or renderer exposure.
let desktopKey: Buffer | undefined;
export function getDesktopLaunchKey(): Buffer {
  if (desktopKey) return desktopKey;
  const raw = process.env.BUBIQ_COMMERCIAL_DESKTOP_KEY || '';
  if (!/^[0-9a-f]{64}$/.test(raw)) throw new Error('BUBIQ_COMMERCIAL_LOCKED: desktop launch key missing.');
  desktopKey = Buffer.from(raw, 'hex');
  delete process.env.BUBIQ_COMMERCIAL_DESKTOP_KEY;
  return desktopKey;
}

export function desktopIdentityProof(challenge: string): string {
  return createHmac('sha256', getDesktopLaunchKey())
    .update(`bubiq-backend-v1:${process.pid}:${challenge}`).digest('hex');
}

const usedSetupNonces = new Map<string, number>();
const SETUP_PROOF_WINDOW = 30_000;
export function consumeDesktopSetupProof(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const match = /^(\d{13})\.([0-9a-f]{64})\.([0-9a-f]{64})$/.exec(value);
  if (!match) return false;
  const [, timestampText, nonce, mac] = match;
  const timestamp = Number(timestampText);
  const now = Date.now();
  if (timestamp < now - SETUP_PROOF_WINDOW || timestamp > now + 5000) return false;
  const expected = createHmac('sha256', getDesktopLaunchKey())
    .update(`bubiq-setup-owner-v1:${timestampText}:${nonce}`).digest('hex');
  if (!equalHex(expected, mac)) return false;
  for (const [key, expires] of usedSetupNonces) {
    if (expires < now) usedSetupNonces.delete(key);
  }
  if (usedSetupNonces.has(nonce) || usedSetupNonces.size >= 256) return false;
  // Synchronous, single-use reservation before any awaited query or password hash.
  usedSetupNonces.set(nonce, timestamp + SETUP_PROOF_WINDOW);
  return true;
}
