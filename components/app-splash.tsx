'use client';

import { useEffect, useRef, useState } from 'react';
import { createEngineIntro } from '@/lib/engine-intro';

const STEPS = ['Menyalakan mesin', 'Membuka garasi', 'Memanaskan ban', 'Menyiapkan sirkuit', 'Siap balapan'];
const MIN_TIME = 2600;
const TIPS = [
  'Rem sebelum tikungan, gas lagi saat keluar',
  'Ikuti panah hijau: itu garis balap tercepat',
  'Atur kemudi Tombol, Setir, atau Gyro di pengaturan',
];
// Muat ulang dalam sesi yang sama: pembuka tetap tampil tapi singkat.
const REPEAT_TIME = 1100;
const MAX_TIME = 7000;
// Tarikan gas: jarum takometer naik ke garis merah selama ini, lalu layar terbuka selagi mesin masih meraung.
const REV_TIME = 1700;
// Tidak ada sentuhan selama ini: masuk ke menu tanpa suara, supaya tidak pernah tersangkut.
const WAIT_TIME = 9000;

/** Suara dimatikan pemain (components/game-state.tsx). Dibaca langsung: pembuka tampil sebelum GameProvider. */
function soundOn() {
  try {
    return JSON.parse(localStorage.getItem('apex-selection-v1') ?? 'null')?.sound !== false;
  } catch {
    return true;
  }
}

/**
 * Layar pembuka sebelum masuk game, di browser maupun aplikasi terpasang (PWA). Markup-nya ikut dirender di
 * server sehingga langsung menutup halaman sejak bingkai pertama. Di aplikasi terpasang juga meminta layar mendatar.
 *
 * Ditutup dengan satu tarikan gas mesin (lib/engine-intro.ts). Browser melarang suara sebelum layar disentuh:
 * bila belum diizinkan, setelah selesai memuat muncul ajakan mengetuk layar dan mesin meraung pada ketukan itu.
 * Musik menu ditahan (data-engine di <html>) sampai raungan selesai.
 */
export default function AppSplash() {
  const [percent, setPercent] = useState(0);
  const [state, setState] = useState<'run' | 'out' | 'gone'>('run');
  const [needle, setNeedle] = useState(0);
  const [phase, setPhase] = useState<'load' | 'wait' | 'rev' | 'go'>('load');
  const target = useRef(8);

  useEffect(() => {
    const app = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let seen = false;
    try {
      seen = sessionStorage.getItem('apex-splash') === '1';
      sessionStorage.setItem('apex-splash', '1');
    } catch {
      // Penyimpanan diblokir: pembuka penuh.
    }
    const root = document.documentElement;
    const intro = soundOn() ? createEngineIntro() : null;
    if (intro) root.dataset.engine = 'hold';

    // Android (aplikasi terpasang): manifest sudah meminta mendatar; kunci ini menjaga posisi bila dibuka dari mode lain.
    const lock = () => {
      if (!app) return;
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      orientation?.lock?.('landscape').catch(() => {});
    };
    lock();
    window.addEventListener('pointerdown', lock, { once: true });

    // Sentuhan pertama mengizinkan suara. Di HP yang dihitung baru saat jari diangkat, jadi semua jenis dicoba.
    let touched = 0;
    const touch = (event: Event) => {
      if (event.type !== 'pointerdown' || (event as PointerEvent).pointerType === 'mouse') touched ||= performance.now();
      intro?.unlock();
    };
    const gestures = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
    for (const type of gestures) window.addEventListener(type, touch, { capture: true, passive: true });

    const started = performance.now();
    let loaded = document.readyState === 'complete';
    let fonts = false;
    const onLoad = () => { loaded = true; };
    window.addEventListener('load', onLoad);
    document.fonts?.ready.then(() => { fonts = true; }).catch(() => { fonts = true; });

    let frame = 0;
    let shown = 0;
    let dial = 0;
    let stage: 'load' | 'wait' | 'rev' = 'load';
    let since = 0;
    let from = 0;
    const timers: number[] = [];
    const later = (run: () => void, ms: number) => timers.push(window.setTimeout(run, ms));

    const release = () => {
      if (root.dataset.engine === undefined) return;
      delete root.dataset.engine;
      window.dispatchEvent(new Event('apex-engine-done'));
    };
    const finish = (pause: number) => {
      setPhase('go');
      setPercent(100);
      later(() => setState('out'), pause);
      later(() => setState('gone'), pause + 1040);
    };
    const enter = (next: 'wait' | 'rev', now: number) => {
      stage = next;
      since = now;
      from = shown;
      setPhase(next);
      if (next !== 'rev') return;
      const lift = intro?.play() ?? 0;
      later(release, lift ? lift * 1000 : REV_TIME);
      later(() => intro?.close(), 5200);
    };

    const tick = () => {
      const now = performance.now();
      const elapsed = now - started;
      const ready = (loaded && fonts) || elapsed > MAX_TIME;
      const loud = intro?.ready() ?? false;
      // Suara sudah diizinkan: pemuatan singkat, sisanya diisi tarikan gas.
      const minTime = loud ? 900 : seen ? REPEAT_TIME : MIN_TIME;
      const timed = Math.min(1, elapsed / minTime);

      if (stage === 'load') {
        const full = ready && timed >= 1;
        if (full && loud) enter('rev', now);
        // Target naik perlahan menurut waktu, dan baru boleh 100% setelah halaman siap dan waktu minimum lewat.
        target.current = full ? 100 : Math.min(loud ? 64 : 92, 8 + timed * 70 + (loaded ? 10 : 0) + (fonts ? 6 : 0));
        shown += (target.current - shown) * 0.08;
        if (target.current === 100 && shown > 99.4) shown = 100;
        dial = shown;
        if (shown >= 100) {
          // Kunjungan pertama tanpa izin suara: tunggu ketukan. Muat ulang: langsung masuk seperti biasa.
          if (!intro || seen) {
            setNeedle(100);
            finish(260);
            release();
            return;
          }
          enter('wait', now);
        }
      } else if (stage === 'wait') {
        // Mesin menyala pelan menunggu gas.
        dial += (11 + Math.sin(now / 90) * 1.4 - dial) * 0.07;
        if (loud || (touched && now - touched > 700) || now - since > WAIT_TIME) enter('rev', now);
      } else {
        const t = Math.min(1, (now - since) / REV_TIME);
        const climb = 1 - (1 - t) ** 2.1;
        shown = Math.max(shown, from + (100 - from) * Math.min(1, t * 1.15));
        dial += (12 + 88 * climb + (t > 0.7 ? Math.sin(now / 21) * 1.6 : 0) - dial) * 0.3;
        if (t >= 1) {
          setNeedle(100);
          finish(140);
          return;
        }
      }
      setPercent(Math.round(shown));
      setNeedle(Math.round(dial * 2) / 2);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      window.removeEventListener('load', onLoad);
      window.removeEventListener('pointerdown', lock);
      for (const type of gestures) window.removeEventListener(type, touch, { capture: true });
      intro?.close();
      delete root.dataset.engine;
    };
  }, []);

  const step = STEPS[Math.min(STEPS.length - 1, Math.floor((percent / 100) * (STEPS.length - 1) + 0.0001))];
  const lights = Math.min(5, Math.floor(percent / 18));
  const tip = TIPS[Math.floor(percent / 34) % TIPS.length];

  return (
    <>
      {state !== 'gone' && (
        <div className="app-splash" data-state={state} data-phase={phase} data-go={phase === 'go' || undefined} role="status" aria-label={`Memuat APEX Motorsport ${percent}%`}>
          <div className="app-splash-carbon" aria-hidden="true" />
          <div className="app-splash-glow" aria-hidden="true" />
          <div className="app-splash-speed" aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => <i key={i} style={{ '--i': i, '--w': (i * 37) % 11, '--d': (i * 53) % 9 } as React.CSSProperties} />)}
          </div>
          <div className="app-splash-streaks" aria-hidden="true">
            {Array.from({ length: 9 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}
          </div>

          <div className="app-splash-core">
            {/* Takometer: jarum dan busur emas naik mengikuti progres; zona merah di ujung skala. */}
            <div className="app-splash-gauge" style={{ '--p': needle } as React.CSSProperties}>
              <svg viewBox="0 0 220 220" aria-hidden="true">
                <defs>
                  <linearGradient id="splash-gold" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#f7e8c4" />
                    <stop offset=".45" stopColor="#d7b472" />
                    <stop offset=".75" stopColor="#9c7841" />
                    <stop offset="1" stopColor="#ecd6a2" />
                  </linearGradient>
                </defs>
                <g className="ticks">
                  {Array.from({ length: 41 }, (_, i) => {
                    const major = i % 5 === 0;
                    return (
                      <line
                        key={i}
                        className={`${major ? 'major' : ''} ${i >= 34 ? 'red' : ''} ${i <= (needle / 100) * 40 ? 'lit' : ''}`}
                        x1="110" y1={major ? 14 : 18} x2="110" y2="26"
                        transform={`rotate(${-120 + i * 6} 110 110)`}
                      />
                    );
                  })}
                </g>
                <circle className="track" cx="110" cy="110" r="76" pathLength={100} />
                <circle className="arc" cx="110" cy="110" r="76" pathLength={100} style={{ strokeDasharray: `${(needle / 100) * 66.7} 100` }} />
                <line className="needle" x1="110" y1="110" x2="110" y2="40" />
                <circle className="hub" cx="110" cy="110" r="5" />
              </svg>
              <svg className="app-splash-mark" viewBox="0 0 48 48" aria-hidden="true">
                <circle className="ring" cx="24" cy="24" r="22" pathLength={100} />
                <path className="core" d="M24 6.5 39.5 15.5v17L24 41.5 8.5 32.5v-17z" />
                <path className="letter" d="m14 32 8.2-17h3.6L34 32h-4.6l-1.6-3.4h-7.6L18.6 32zm8-7.2h4l-2-4.4z" />
                <path className="cut" d="m29.6 13.6 2.4 1.4-10.6 19.2-2.4-1.4z" />
              </svg>
            </div>
            <div className="app-splash-name">
              <small>Season 01 · 2025</small>
              <b>APEX</b>
              <span>MOTORSPORT</span>
              <div className="app-splash-lights" aria-hidden="true">
                {Array.from({ length: 5 }, (_, i) => <i key={i} className={i < lights ? 'on' : ''} />)}
              </div>
            </div>
          </div>

          <div className="app-splash-foot">
            <div className="app-splash-readout">
              <span>{step}</span>
              <b>{String(percent).padStart(3, '0')}<small>%</small></b>
            </div>
            <div className="app-splash-bar"><i style={{ width: `${percent}%` }} /></div>
            {phase === 'wait'
              ? <p className="app-splash-start"><span>Ketuk layar untuk nyalakan mesin</span></p>
              : <p className="app-splash-tip" key={tip}><em>Tips</em>{tip}</p>}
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
