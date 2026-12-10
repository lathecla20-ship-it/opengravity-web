import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'OpenGravity Web — Multi-Provider AI IDE & Agent Platform',
  description:
    'Plataforma web completa de OpenGravity con soporte multi-proveedor, modelos de IA 100% personalizables, editor de código, vista previa en vivo y seguridad 2FA.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="dark">
      <body className="antialiased bg-[#070812] text-slate-100">{children}</body>
    </html>
  );
}
