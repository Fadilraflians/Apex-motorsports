import type { MetadataRoute } from 'next';

// Aplikasi yang bisa dipasang (PWA): di HP muncul sebagai aplikasi layar penuh dengan ikon sendiri.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'APEX Motorsport',
    short_name: 'APEX',
    description: 'Game balapan 3D: pilih mobil, driver, dan sirkuit, lalu balapan.',
    lang: 'id',
    start_url: '/',
    scope: '/',
    display: 'fullscreen',
    display_override: ['fullscreen', 'standalone'],
    orientation: 'landscape',
    background_color: '#050507',
    theme_color: '#050507',
    categories: ['games', 'entertainment'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
