import type { Metadata, Viewport } from 'next';
import AppSplash from '@/components/app-splash';
import ForceLandscape from '@/components/force-landscape';
import { GameProvider } from '@/components/game-state';
import LanguageSync from '@/components/language-sync';
import MenuMusic from '@/components/menu-music';
import { PwaProvider } from '@/components/pwa';
import TopBar from '@/components/top-bar';
import './globals.css';
import './sheet.css';

export const metadata: Metadata = {
  title: { default: 'APEX — Motorsport', template: '%s · APEX Motorsport' },
  description: 'Pilih mobil impianmu dan bersiaplah untuk balapan.',
  applicationName: 'APEX Motorsport',
  appleWebApp: { capable: true, title: 'APEX', statusBarStyle: 'black-translucent' },
  icons: { apple: '/icons/apple-touch-icon.png' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Game: cubit/ketuk ganda tidak boleh memperbesar layar saat menekan tombol gas dan kemudi.
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#050507',
  colorScheme: 'dark',
};

// Chrome bisa menawarkan pemasangan sebelum React selesai dimuat: tangkap tawarannya sedini mungkin,
// lalu PwaProvider mengambilnya dari window. Service worker juga didaftarkan di sini agar tidak menunggu hidrasi.
const EARLY_PWA = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__apexInstall=e;window.dispatchEvent(new Event('apex-install'));});${
  process.env.NODE_ENV === 'production'
    ? "if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){});});}"
    // Mode dev: service worker sisa versi produksi di localhost menyimpan JS dev (nama berkas tanpa hash)
    // selamanya, sehingga halaman memakai kode lama dan hidrasi gagal. Hapus, lalu muat ulang sekali.
    : "if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(r){if(!r.length)return;Promise.all(r.map(function(x){return x.unregister();}).concat(window.caches?caches.keys().then(function(k){return Promise.all(k.map(function(n){return caches.delete(n);}));}):[])).then(function(){location.reload();});});}"
}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <head>
        <script dangerouslySetInnerHTML={{ __html: EARLY_PWA }} />
      </head>
      <body>
        <ForceLandscape />
        <AppSplash />
        <PwaProvider>
          <GameProvider>
            <LanguageSync />
            <MenuMusic />
            <TopBar />
            {children}
          </GameProvider>
        </PwaProvider>
      </body>
    </html>
  );
}
