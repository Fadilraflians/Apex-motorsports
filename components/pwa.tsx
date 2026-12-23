'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
type Install = {
  /** Browser menawarkan tombol pasang (Chrome/Edge/Samsung Internet di Android dan desktop). */
  canInstall: boolean;
  /** iPhone/iPad di Safari: dipasang lewat Bagikan → Tambah ke Layar Utama. */
  ios: boolean;
  /** Sedang berjalan sebagai aplikasi terpasang. */
  installed: boolean;
  install: () => Promise<void>;
};

const InstallContext = createContext<Install>({ canInstall: false, ios: false, installed: false, install: async () => {} });

/** Mendaftarkan service worker (hanya build produksi) dan menangkap tawaran pasang aplikasi. */
export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setIos(!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent));

    const offer = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const done = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', done);

    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', done);
    };
  }, []);

  const install = useCallback(async () => {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') setInstalled(true);
    setPrompt(null);
  }, [prompt]);

  return (
    <InstallContext.Provider value={{ canInstall: prompt !== null && !installed, ios, installed, install }}>
      {children}
    </InstallContext.Provider>
  );
}

export const useInstall = () => useContext(InstallContext);
