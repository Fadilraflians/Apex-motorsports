'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import InstallGuide, { type InstallBrowser } from './install-guide';

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
type Install = {
  /** Browser menawarkan pemasangan langsung (Chrome/Edge/Samsung Internet di Android dan desktop). */
  canInstall: boolean;
  /** HP atau tablet: tombol pasang selalu ditampilkan. */
  mobile: boolean;
  /** Sedang berjalan sebagai aplikasi terpasang. */
  installed: boolean;
  /** Memasang langsung bila bisa; kalau tidak (iPhone, browser dalam aplikasi lain) membuka jendela unduh dan panduannya. */
  install: () => void;
};

const InstallContext = createContext<Install>({ canInstall: false, mobile: false, installed: false, install: () => {} });

function readBrowser(): InstallBrowser {
  const ua = navigator.userAgent;
  // iPadOS mengaku sebagai Mac; bedanya layar sentuh.
  const ipad = /ipad/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const ios = ipad || /iphone|ipod/i.test(ua);
  const other = /crios|fxios|edgios|opt\/|duckduckgo/i.test(ua);
  // GSA = aplikasi Google (kotak pencarian): menyebut "Safari/" tetapi bukan browser yang bisa memasang aplikasi.
  const chat = /GSA\/|FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|TikTok|musical_ly|BytedanceWebview|Snapchat|Twitter|LinkedInApp|; wv\)/i.test(ua);
  return {
    target: ios ? 'ios' : /android/i.test(ua) ? 'android' : 'desktop',
    safari: ios && !other,
    chrome: ios && /crios/i.test(ua),
    ipad,
    // Tampilan web di dalam aplikasi iPhone tidak menyebut "Safari/" di identitasnya.
    inApp: chat || (ios && !other && !/safari\//i.test(ua)),
  };
}

/** Mendaftarkan service worker (hanya build produksi), menangkap tawaran pasang, dan menampilkan panduan pasang. */
export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [browser, setBrowser] = useState<InstallBrowser | null>(null);
  const [guide, setGuide] = useState(false);

  useEffect(() => {
    // Layar penuh biasa (tombol layar penuh saat balapan) juga cocok dengan display-mode: fullscreen.
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || (window.matchMedia('(display-mode: fullscreen)').matches && !document.fullscreenElement)
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setBrowser(readBrowser());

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
      setGuide(false);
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

  const ask = useCallback(async () => {
    if (!prompt) return;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch {
      // Tawaran sudah pernah dipakai: panduan tetap bisa dibuka.
      setGuide(true);
    }
    setPrompt(null);
    (window as Window & { __apexInstall?: InstallPrompt }).__apexInstall = undefined;
  }, [prompt]);
  const install = useCallback(() => {
    if (prompt) void ask();
    else setGuide(true);
  }, [prompt, ask]);
  const closeGuide = useCallback(() => setGuide(false), []);

  return (
    <InstallContext.Provider value={{ canInstall: prompt !== null && !installed, mobile: browser !== null && browser.target !== 'desktop', installed, install }}>
      {children}
      {guide && browser && <InstallGuide browser={browser} onInstall={prompt ? () => void ask() : null} onClose={closeGuide} />}
    </InstallContext.Provider>
  );
}

export const useInstall = () => useContext(InstallContext);
