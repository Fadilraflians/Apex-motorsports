'use client';

import { useEffect, useRef, useState } from 'react';

const STEPS = ['Menyalakan mesin', 'Membuka garasi', 'Memanaskan ban', 'Menyiapkan sirkuit', 'Siap balapan'];
const MIN_TIME = 2600;
const MAX_TIME = 7000;

/**
 * Layar pembuka saat game dibuka sebagai aplikasi terpasang (PWA). Markup-nya ikut dirender di server, tetapi
 * hanya tampil lewat CSS `display-mode` aplikasi, jadi di browser biasa tidak pernah berkedip. Juga meminta
 * layar mendatar; di iPhone (yang tidak bisa dikunci) muncul petunjuk untuk memutar HP.
 */
export default function AppSplash() {
  const [percent, setPercent] = useState(0);
  const [state, setState] = useState<'run' | 'out' | 'gone'>('run');
  const target = useRef(8);

  useEffect(() => {
    const app = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!app) {
      setState('gone');
      return;
    }

    // Android: manifest sudah meminta mendatar; kunci ini menjaga posisi bila aplikasi dibuka dari mode lain.
    const lock = () => {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      orientation?.lock?.('landscape').catch(() => {});
    };
    lock();
    window.addEventListener('pointerdown', lock, { once: true });

    const started = performance.now();
    let loaded = document.readyState === 'complete';
    let fonts = false;
    const onLoad = () => { loaded = true; };
    window.addEventListener('load', onLoad);
    document.fonts?.ready.then(() => { fonts = true; }).catch(() => { fonts = true; });

    let frame = 0;
    let shown = 0;
    let finished = false;
    const tick = () => {
      const elapsed = performance.now() - started;
      const ready = (loaded && fonts) || elapsed > MAX_TIME;
      // Target naik perlahan menurut waktu, dan baru boleh 100% setelah halaman siap dan waktu minimum lewat.
      const timed = Math.min(1, elapsed / MIN_TIME);
      target.current = ready && timed >= 1 ? 100 : Math.min(92, 8 + timed * 70 + (loaded ? 10 : 0) + (fonts ? 6 : 0));
      shown += (target.current - shown) * 0.08;
      if (target.current === 100 && shown > 99.4) shown = 100;
      setPercent(Math.round(shown));
      if (shown >= 100 && !finished) {
        finished = true;
        window.setTimeout(() => setState('out'), 260);
        window.setTimeout(() => setState('gone'), 1300);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('load', onLoad);
      window.removeEventListener('pointerdown', lock);
    };
  }, []);

  const step = STEPS[Math.min(STEPS.length - 1, Math.floor((percent / 100) * (STEPS.length - 1) + 0.0001))];

  return (
    <>
      {state !== 'gone' && (
        <div className="app-splash" data-state={state} role="status" aria-label={`Memuat APEX Motorsport ${percent}%`}>
          <div className="app-splash-glow" aria-hidden="true" />
          <div className="app-splash-streaks" aria-hidden="true">
            {Array.from({ length: 9 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}
          </div>
          <div className="app-splash-core">
            <svg className="app-splash-mark" viewBox="0 0 48 48" aria-hidden="true">
              <defs>
                <linearGradient id="splash-gold" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#f7e8c4" />
                  <stop offset=".45" stopColor="#d7b472" />
                  <stop offset=".75" stopColor="#9c7841" />
                  <stop offset="1" stopColor="#ecd6a2" />
                </linearGradient>
              </defs>
              <circle className="ring" cx="24" cy="24" r="22" pathLength={100} />
              <path className="core" d="M24 6.5 39.5 15.5v17L24 41.5 8.5 32.5v-17z" />
              <path className="letter" d="m14 32 8.2-17h3.6L34 32h-4.6l-1.6-3.4h-7.6L18.6 32zm8-7.2h4l-2-4.4z" />
              <path className="cut" d="m29.6 13.6 2.4 1.4-10.6 19.2-2.4-1.4z" />
            </svg>
            <div className="app-splash-name">
              <b>APEX</b>
              <span>MOTORSPORT</span>
            </div>
          </div>
          <div className="app-splash-foot">
            <div className="app-splash-bar"><i style={{ width: `${percent}%` }} /></div>
            <p>
              <span>{step}</span>
              <b>{String(percent).padStart(3, '0')}%</b>
            </p>
          </div>
        </div>
      )}
      <div className="app-rotate" aria-hidden="true">
        <svg viewBox="0 0 64 64">
          <rect className="phone" x="22" y="10" width="20" height="36" rx="4" />
          <path className="arrow" d="M48 40a18 18 0 0 1-14 14m0 0 4-5m-4 5 6 2" />
        </svg>
        <b>Putar HP-mu</b>
        <span>APEX dimainkan dalam posisi mendatar</span>
      </div>
    </>
  );
}
