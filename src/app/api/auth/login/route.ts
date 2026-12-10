import { NextResponse, type NextRequest } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  checkRateLimit,
  clearFailedAttempts,
  createSessionToken,
  isAuthConfigured,
  recordFailedAttempt,
  verifyPassword,
  verifyTotp,
} from '@/lib/owner-auth';

export async function POST(request: NextRequest) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: 'Variables de autenticación de propietario no configuradas.' },
      { status: 503 }
    );
  }

  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown';

  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Demasiados intentos. Reintentá en ${limit.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  let body: { email?: string; password?: string; totp?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const totp = typeof body.totp === 'string' ? body.totp : '';

  const allowedEmails = (process.env.OWNER_EMAIL ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const emailOk = allowedEmails.length === 0 || allowedEmails.includes(email);

  const [passwordOk, totpOk] = await Promise.all([
    verifyPassword(password, process.env.OWNER_PASSWORD_HASH ?? ''),
    verifyTotp(totp, process.env.OWNER_TOTP_SECRET ?? '', 1),
  ]);

  if (!emailOk || !passwordOk || !totpOk) {
    recordFailedAttempt(ip);
    return NextResponse.json(
      { error: 'Correo, contraseña o código 2FA incorrecto.' },
      { status: 401 }
    );
  }

  clearFailedAttempts(ip);
  const { token, maxAge } = await createSessionToken(process.env.AUTH_SESSION_SECRET ?? '');

  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  });
  return response;
}
