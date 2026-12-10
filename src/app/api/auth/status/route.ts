import { NextResponse, type NextRequest } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  isAuthConfigured,
  isDevBypassEnabled,
  verifySessionToken,
} from '@/lib/owner-auth';

export async function GET(request: NextRequest) {
  const configured = isAuthConfigured();
  if (isDevBypassEnabled()) {
    return NextResponse.json({ authenticated: true, configured: true });
  }
  if (!configured) {
    return NextResponse.json({ authenticated: false, configured: false });
  }
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const authenticated = await verifySessionToken(token, process.env.AUTH_SESSION_SECRET ?? '');
  return NextResponse.json({ authenticated, configured });
}
