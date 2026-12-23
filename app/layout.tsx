import type { Metadata, Viewport } from 'next';
import { GameProvider } from '@/components/game-state';
import MenuMusic from '@/components/menu-music';
import { PwaProvider } from '@/components/pwa';
import TopBar from '@/components/top-bar';
import './globals.css';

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

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>
        <PwaProvider>
          <GameProvider>
            <MenuMusic />
            <TopBar />
            {children}
          </GameProvider>
        </PwaProvider>
      </body>
    </html>
  );
}
