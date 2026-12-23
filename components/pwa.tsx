'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
type Install = {
  /** Browser menawarkan tombol pasang (Chrome/Edge/Samsung Internet di Android dan desktop). */
  canInstall: boolean;
  /** iPhone/iPad di Safari: dipasang lewat Bagikan → Tambah ke Layar Utama. */
  ios: boolean;
  /** HP Android tanpa tawaran otomatis: pasang lewat menu browser (⋮ → Instal aplikasi). */
  android: boolean;
  /** Dibuka di browser bawaan aplikasi lain (WhatsApp, Instagram, dll.) yang tidak bisa memasang aplikasi. */
  inApp: boolean;
  /** Sedang berjalan sebagai aplikasi terpasang. */
  installed: boolean;
  install: () => Promise<void>;
};

const InstallContext = createContext<Install>({ canInstall: false, ios: false, android: false, inApp: false, installed: false, install: async () => {} });

/** Mendaftarkan service worker (hanya build produksi) dan menangkap tawaran pasang aplikasi. */
export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [android, setAndroid] = useState(false);
  const [inApp, setInApp] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    const ua = navigator.userAgent;
    const embedded = /FBAN|FBAV|Instagram|Line\/|WhatsApp|TikTok|musical_ly|; wv\)/i.test(ua);
    setInApp(!standalone && embedded);
    setIos(!standalone && !embedded && /iphone|ipad|ipod/i.test(ua) && !/crios|fxios|edgios/i.test(ua));
    setAndroid(!standalone && !embedded && /android/i.test(ua));

    const early = () => {
      const caught = (window as Window & { __apexInstall?: InstallPrompt }).__apexInstall;
      if (caught) setPrompt(caught);
    };
    early();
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
    window.addEventListener('apex-install', early);

    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    return () => {
      window.removeEventListener('apex-install', early);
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
    (window as Window & { __apexInstall?: InstallPrompt }).__apexInstall = undefined;
  }, [prompt]);

  return (
    <InstallContext.Provider value={{ canInstall: prompt !== null && !installed, ios, android: android && prompt === null && !installed, inApp, installed, install }}>
      {children}
    </InstallContext.Provider>
  );
}

export const useInstall = () => useContext(InstallContext);
