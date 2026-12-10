'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, Sparkles, AlertTriangle } from 'lucide-react';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next') || '/';
  const isUnconfiguredParam = searchParams.get('unconfigured') === '1';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState(!isUnconfiguredParam);

  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((data) => {
        if (typeof data.configured === 'boolean') setConfigured(data.configured);
        if (data.authenticated) router.replace(nextPath);
      })
      .catch(() => {});
  }, [router, nextPath]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, totp }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Error de autenticación');
      } else {
        router.replace(nextPath);
        router.refresh();
      }
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#070710] text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(124,58,237,0.22),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(79,70,229,0.16),_transparent_50%)]" />

      <div className="relative w-full max-w-md rounded-2xl border border-violet-500/25 bg-[#0e0f1d]/90 backdrop-blur-xl shadow-2xl shadow-violet-950/40 p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-500/30">
            <Sparkles className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">OpenGravity Web</h1>
            <p className="text-xs text-violet-300/80">Acceso privado de propietario · 2FA</p>
          </div>
        </div>

        {!configured && (
          <div className="mb-5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
            <div>
              <p className="font-semibold mb-1">Autenticación 2FA aún no configurada</p>
              <p className="text-amber-200/80 leading-relaxed">
                Ejecutá <code className="bg-black/40 px-1.5 py-0.5 rounded">npm run auth:setup</code>{' '}
                y cargá <code className="bg-black/40 px-1 rounded">OWNER_PASSWORD_HASH</code>,{' '}
                <code className="bg-black/40 px-1 rounded">OWNER_TOTP_SECRET</code> y{' '}
                <code className="bg-black/40 px-1 rounded">AUTH_SESSION_SECRET</code> en las
                variables de entorno de Vercel.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="tu@correo.com"
                className="w-full rounded-xl border border-slate-700/80 bg-[#080914] pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Contraseña Maestra
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                placeholder="••••••••••••••••"
                className="w-full rounded-xl border border-slate-700/80 bg-[#080914] pl-10 pr-10 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label="Mostrar u ocultar contraseña"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Código 2FA (Google Authenticator / Authy)
            </label>
            <div className="relative">
              <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                placeholder="000000"
                className="w-full rounded-xl border border-slate-700/80 bg-[#080914] pl-10 pr-4 py-2.5 text-sm tracking-[0.35em] font-mono text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !configured}
            className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-600/25 transition"
          >
            {loading ? 'Verificando...' : 'Ingresar a OpenGravity'}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#070710] flex items-center justify-center text-slate-400 text-sm">
          Cargando...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
