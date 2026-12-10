const encoder = new TextEncoder();

export const SESSION_COOKIE_NAME = 'owner_session';
const DEFAULT_TTL_HOURS = 168;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function isAuthConfigured(): boolean {
  if (process.env.NODE_ENV !== 'production' && process.env.OWNER_AUTH_BYPASS_DEV === 'true') {
    return true;
  }
  return Boolean(
    process.env.OWNER_PASSWORD_HASH?.trim() &&
      process.env.OWNER_TOTP_SECRET?.trim() &&
      process.env.AUTH_SESSION_SECRET?.trim()
  );
}

export function isDevBypassEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.OWNER_AUTH_BYPASS_DEV === 'true';
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.trim().split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10000) return false;
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    expected.length * 8
  );

  return timingSafeEqual(new Uint8Array(derived), expected);
}

function decodeBase32(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = alphabet.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(output);
}

async function generateTotpAt(secretBytes: Uint8Array, counter: number): Promise<string> {
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, buf));
  const offset = sig[sig.length - 1] & 0x0f;
  const code =
    (((sig[offset] & 0x7f) << 24) |
      ((sig[offset + 1] & 0xff) << 16) |
      ((sig[offset + 2] & 0xff) << 8) |
      (sig[offset + 3] & 0xff)) %
    1000000;

  return code.toString().padStart(6, '0');
}

export async function verifyTotp(
  code: string,
  base32Secret: string,
  windowSteps = 1
): Promise<boolean> {
  const cleanCode = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;

  const secretBytes = decodeBase32(base32Secret);
  if (secretBytes.length === 0) return false;

  const currentStep = Math.floor(Date.now() / 1000 / 30);
  const codeBytes = encoder.encode(cleanCode);

  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const expected = await generateTotpAt(secretBytes, currentStep + offset);
    if (timingSafeEqual(codeBytes, encoder.encode(expected))) {
      return true;
    }
  }
  return false;
}

export async function createSessionToken(secret: string): Promise<{ token: string; maxAge: number }> {
  const ttlHours = Number(process.env.AUTH_SESSION_TTL_HOURS) || DEFAULT_TTL_HOURS;
  const maxAge = Math.max(300, Math.floor(ttlHours * 3600));
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: 'owner',
    iat: now,
    exp: now + maxAge,
  };
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64)));
  const sigB64 = toBase64Url(sig);
  return { token: `${payloadB64}.${sigB64}`, maxAge };
}

export async function verifySessionToken(token: string | undefined, secret: string): Promise<boolean> {
  if (!token || !secret) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64))
    );
    const providedSig = fromBase64Url(sigB64);
    if (!timingSafeEqual(expectedSig, providedSig)) return false;

    const payloadJson = new TextDecoder().decode(fromBase64Url(payloadB64));
    const payload = JSON.parse(payloadJson) as { sub?: string; exp?: number };
    const now = Math.floor(Date.now() / 1000);
    return payload.sub === 'owner' && typeof payload.exp === 'number' && payload.exp > now;
  } catch {
    return false;
  }
}

// Simple in-memory rate limiter (5 failed attempts per 15 minutes per IP)
const attempts = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= 5) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    attempts.set(ip, { count: 1, resetAt: now + windowMs });
  } else {
    entry.count += 1;
  }
}

export function clearFailedAttempts(ip: string): void {
  attempts.delete(ip);
}

export { toHex };
