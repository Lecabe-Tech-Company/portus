import './globals.css';
import 'react-toastify/dist/ReactToastify.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Bricolage_Grotesque, Geist_Mono } from 'next/font/google';
import { ToastContainer } from 'react-toastify';
import { ThemeProvider } from '@/lib/theme';

const plugwaySans = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-plugway-sans', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Plugway · Ferramentas e skills para seus agentes', template: '%s · Plugway' },
  description:
    'Centralize conectores MCP, APIs REST e skills, controle permissões por credencial e conecte qualquer agente em um único endpoint.',
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Plugway', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#0F3D3A' };

const THEME_INIT_SCRIPT = `(function(){try{if(localStorage.getItem('plugway-theme')==='dark'){document.documentElement.dataset.theme='dark';document.documentElement.style.colorScheme='dark';}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${plugwaySans.variable} ${geistMono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <ThemeProvider>
          {children}
          <ToastContainer position="bottom-right" newestOnTop closeOnClick={false} hideProgressBar />
        </ThemeProvider>
      </body>
    </html>
  );
}
