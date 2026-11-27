import './globals.css';
import 'react-toastify/dist/ReactToastify.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import { ToastContainer } from 'react-toastify';

const geistSans = Geist({ subsets: ['latin'], variable: '--font-geist-sans', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Plugway · Todos os seus MCPs num endpoint só', template: '%s · Plugway' },
  description:
    'Instale MCPs de npm, PyPI, GitHub ou remotos, libere por credencial e conecte qualquer agente com duas tools: list_mcp_tools e call_mcp_tool.',
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Plugway', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#0B0A1A' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        {children}
        <ToastContainer position="bottom-right" theme="light" newestOnTop closeOnClick={false} hideProgressBar />
      </body>
    </html>
  );
}
