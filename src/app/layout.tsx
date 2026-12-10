import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'OpenGravity',
  description:
    'OpenGravity — IDE con agentes multi-proveedor y modelos personalizables.',
  icons: {
    icon: '/assets/icon-512.png',
    shortcut: '/assets/icon-512.png',
    apple: '/assets/icon-512.png',
  },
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
