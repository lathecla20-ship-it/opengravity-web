import { NextResponse, type NextRequest } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  isAuthConfigured,
  isDevBypassEnabled,
  verifySessionToken,
} from '@/lib/owner-auth';

const PUBLIC_PATHS = [
  '/login',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/status',
  '/api/cron/automations',
  '/api/bridge',
  '/api/webhooks/telegram',
  '/api/webhooks/whatsapp',
  '/desktop/enhancements.js',
  '/assets/icon-512.png',
  '/assets/icon.ico',
  '/assets/logo.svg',
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/_next/static') ||
    pathname.startsWith('/_next/image') ||
    pathname === '/favicon.ico' ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return NextResponse.next();
  }

  if (isDevBypassEnabled() || process.env.OWNER_AUTH_REQUIRED !== 'true') {
    return NextResponse.next();
  }

  if (!isAuthConfigured()) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Autenticación de propietario no configurada en el servidor.' },
        { status: 503 }
      );
    }
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('unconfigured', '1');
    return NextResponse.redirect(loginUrl);
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const secret = process.env.AUTH_SESSION_SECRET ?? '';
  const valid = await verifySessionToken(token, secret);

  if (!valid) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }
    const loginUrl = new URL('/login', request.url);
    if (pathname !== '/') {
      loginUrl.searchParams.set('next', pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
