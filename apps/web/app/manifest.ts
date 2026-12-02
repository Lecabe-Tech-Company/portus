import type { MetadataRoute } from 'next';

/** Manifesto do PWA: permite instalar o painel do Plugway como app (desktop e celular). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/dashboard',
    name: 'Plugway',
    short_name: 'Plugway',
    description: 'Ferramentas, APIs e skills sob demanda para seus agentes.',
    lang: 'pt-BR',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    background_color: '#FAF7F2',
    theme_color: '#0F3D3A',
    categories: ['developer', 'productivity'],
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Credenciais', url: '/credentials' },
      { name: 'Instalar MCP', url: '/installations/new' },
    ],
  };
}
