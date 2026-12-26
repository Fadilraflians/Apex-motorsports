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
import '@/components/install-guide.css';

/** Ukuran layar iPhone dan iPad (titik) dan kerapatan pikselnya. */
const IOS_SCREENS = [
  [375, 667, 2], [414, 736, 3], [375, 812, 3], [414, 896, 2], [414, 896, 3], [390, 844, 3], [393, 852, 3], [402, 874, 3], [420, 912, 3],
  [428, 926, 3], [430, 932, 3], [440, 956, 3], [768, 1024, 2], [810, 1080, 2], [820, 1180, 2], [834, 1194, 2], [1024, 1366, 2],
] as const;

export const metadata: Metadata = {
  title: { default: 'APEX — Motorsport', template: '%s · APEX Motorsport' },
  description: 'Pilih mobil impianmu dan bersiaplah untuk balapan.',
  applicationName: 'APEX Motorsport',
  appleWebApp: {
    capable: true, title: 'APEX', statusBarStyle: 'black-translucent',
    // Gambar saat aplikasi dibuka di iPhone/iPad; tanpa ini layarnya putih sebentar. Dibuat scripts/build_ios_splash.py.
    startupImage: IOS_SCREENS.map(([width, height, ratio]) => ({
      url: `/icons/ios/${width * ratio}x${height * ratio}.png`,
      media: `screen and (device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`,
    })),
  },
  // iPhone dengan iOS lama hanya mengenal nama lama ini; tanpa ini ikonnya membuka Safari biasa, bukan layar penuh.
  other: { 'apple-mobile-web-app-capable': 'yes' },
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
