'use client';

import { LANGUAGES } from '@/lib/i18n';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useGame } from './game-state';
import { useInstall } from './pwa';
import SteerPicker from './steer-picker';

// Ikon hanya tampil di HP, saat navigasi pindah ke bilah tab bawah.
const pages = [
  { href: '/', label: 'Menu', icon: 'M4 11 12 4l8 7v9h-5.5v-6h-5v6H4z' },
  { href: '/mobil', label: 'Mobil', icon: 'M3 16.5V13l2.6-1.2L8.4 8h7.4l3 3.8 2.2 1.2v3.5h-2.2M7.8 16.5h8.4M5.6 16.5a2 2 0 1 0 4 0 2 2 0 1 0-4 0m8.8 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0' },
  { href: '/driver', label: 'Driver', icon: 'M4 16a8 8 0 0 1 16-3.2V17h-9.5L8 15H4.2zm8.5-4H20' },
  { href: '/sirkuit', label: 'Sirkuit', icon: 'M7 19.5c-2.2 0-3.5-1.5-3.5-3.2S4.8 13 7 13h10c2.2 0 3.5-1.5 3.5-3.2S19.2 6.5 17 6.5h-6.5M8.5 6.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0' },
  { href: '/balapan', label: 'Balapan', icon: 'M5.5 21V4m0 .5h13l-2.6 4 2.6 4h-13' },
];

export default function TopBar() {
  const path = usePathname();
  const { sound, music, update, updateMusic, driver, autoGas, autoSteer, steerMode, commentator, language } = useGame();
  const { canInstall, ios, android, inApp, installed, install } = useInstall();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installHelp, setInstallHelp] = useState(false);
  // Tombol mode landscape: hanya HP di browser yang punya layar penuh (Android). iPhone sudah diputar otomatis.
  const [canLandscape, setCanLandscape] = useState(false);
  const [landscapeOn, setLandscapeOn] = useState(false);
  useEffect(() => {
    setCanLandscape(window.matchMedia('(pointer: coarse)').matches && typeof document.documentElement.requestFullscreen === 'function');
    const sync = () => setLandscapeOn(Boolean(document.fullscreenElement));
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggleLandscape = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      await orientation?.lock?.('landscape');
    } catch {
      // Browser menolak: halaman tetap diputar lewat CSS saat HP tegak.
    }
  };
  const settings = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!settings.current?.contains(event.target as Node)) setSettingsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <header className="topbar">
      <Link className="brand" href="/" aria-label="APEX Motorsport, menu utama">
        <svg className="brand-mark" viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="brand-gold" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f7e8c4" />
              <stop offset=".45" stopColor="#d7b472" />
              <stop offset=".75" stopColor="#9c7841" />
              <stop offset="1" stopColor="#ecd6a2" />
            </linearGradient>
          </defs>
          <circle className="brand-mark-ring" cx="24" cy="24" r="22" />
          <path className="brand-mark-core" d="M24 6.5 39.5 15.5v17L24 41.5 8.5 32.5v-17z" />
          <path className="brand-mark-letter" d="m14 32 8.2-17h3.6L34 32h-4.6l-1.6-3.4h-7.6L18.6 32zm8-7.2h4l-2-4.4z" />
          <path className="brand-mark-cut" d="m29.6 13.6 2.4 1.4-10.6 19.2-2.4-1.4z" />
        </svg>
        <span className="brand-name">APEX<small>MOTORSPORT</small></span>
      </Link>
      <nav className="top-nav" aria-label="Halaman">
        {pages.map((page, i) => (
          <Link key={page.href} href={page.href} aria-current={path === page.href ? 'page' : undefined}>
            <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={page.icon} /></svg>
            <small>0{i}</small>
            {page.label}
          </Link>
        ))}
      </nav>
      <div className="top-tools" ref={settings}>
        <button
          className="settings-toggle"
          aria-label="Pengaturan"
          aria-expanded={settingsOpen}
          aria-controls="audio-settings"
          onClick={() => setSettingsOpen(open => !open)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M19.4 13a7.8 7.8 0 0 0 0-2l2-1.5-2-3.4-2.4 1a7 7 0 0 0-1.7-1L15 3.5h-4L10.6 6a7 7 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.5a7.8 7.8 0 0 0 0 2l-2 1.5 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7 7 0 0 0 1.7-1l2.4 1 2-3.4z" />
            <circle cx="13" cy="12" r="3" />
          </svg>
        </button>
        <div className="settings-popover" id="audio-settings" role="dialog" aria-label="Pengaturan suara" hidden={!settingsOpen}>
          <b className="settings-title">Pengaturan</b>
        <b className="settings-title">Bahasa</b>
        <div className="language-picker" role="radiogroup" aria-label="Bahasa">
          {LANGUAGES.map(item => (
            <button key={item.id} role="radio" aria-checked={language === item.id} className={language === item.id ? 'on' : ''} onClick={() => update({ language: item.id })} data-no-translate>
              <b>{item.id.toUpperCase()}</b> {item.label}
            </button>
          ))}
        </div>
        <button className="settings-row" onClick={() => updateMusic(!music)} aria-pressed={music} aria-label={`Musik ${music ? 'on' : 'off'}`}>
          <span aria-hidden="true">♪</span> Musik {music ? 'on' : 'off'}
        </button>
        <button className="settings-row" onClick={() => update({ sound: !sound })} aria-pressed={sound}>
          <span aria-hidden="true">{sound ? '♪' : '✕'}</span> Audio {sound ? 'on' : 'off'}
        </button>
        <button className="settings-row" onClick={() => update({ commentator: !commentator })} aria-pressed={commentator}>
          <span aria-hidden="true">🎙</span> Komentator {commentator ? 'on' : 'off'}
        </button>
        <b className="settings-title">Kemudi</b>
        <SteerPicker value={steerMode} onChange={mode => update({ steerMode: mode })} compact />
        <b className="settings-title">Autopilot</b>
        <button className="settings-row" onClick={() => update({ autoGas: !autoGas })} aria-pressed={autoGas}>
          <span aria-hidden="true">⇡</span> Gas otomatis {autoGas ? 'on' : 'off'}
        </button>
        <button className="settings-row" onClick={() => update({ autoSteer: !autoSteer })} aria-pressed={autoSteer}>
          <span aria-hidden="true">⟲</span> Kemudi otomatis {autoSteer ? 'on' : 'off'}
        </button>
        <p className="settings-note">Tombol gas, rem, dan belok tetap bisa mengambil alih kapan saja.</p>
        {canLandscape && !installed && (
          <>
            <b className="settings-title">Layar</b>
            <button className={`landscape-card${landscapeOn ? ' on' : ''}`} onClick={toggleLandscape} aria-pressed={landscapeOn}>
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <rect className="landscape-phone" x="17" y="8" width="14" height="26" rx="3" />
                <path className="landscape-arrow" d="M36 30a14 14 0 0 1-10 9m0 0 3.5-3.5M26 39l4.5 1.5" />
              </svg>
              <span>
                <b>{landscapeOn ? 'Mode landscape aktif' : 'Aktifkan landscape'}</b>
                <small>{landscapeOn ? 'Ketuk untuk keluar layar penuh' : 'Layar penuh, terkunci mendatar'}</small>
              </span>
              <i aria-hidden="true" />
            </button>
          </>
        )}
        {/* Di browser selalu ada tombol pasang; di aplikasi terpasang tidak ditampilkan. */}
        {!installed && (
          <>
            <b className="settings-title">Aplikasi</b>
            <button
              className="settings-row install"
              aria-expanded={canInstall ? undefined : installHelp}
              onClick={() => {
                if (canInstall) {
                  setSettingsOpen(false);
                  install();
                } else setInstallHelp(open => !open);
              }}
            >
              <span aria-hidden="true">⤓</span> Pasang aplikasi
            </button>
            {!canInstall && installHelp && (
              <p className="settings-note">
                {inApp
                  ? 'Buka halaman ini di Chrome atau Safari untuk memasang aplikasinya (browser bawaan aplikasi chat tidak bisa memasang).'
                  : ios
                    ? 'Di iPhone/iPad: buka di Safari, ketuk Bagikan lalu “Tambah ke Layar Utama”.'
                    : android
                      ? 'Di Android: buka menu browser (⋮) lalu pilih “Instal aplikasi” atau “Tambahkan ke layar utama”.'
                      : 'Di Chrome atau Edge: klik ikon pasang di ujung kanan bilah alamat, atau menu (⋮) → “Instal APEX”.'}
              </p>
            )}
          </>
        )}
        </div>
        <Link className="profile" href="/driver" title="Ganti driver">
          <span className="profile-text">Pembalap<b>{driver.name}</b></span>
          <span className="profile-avatar" style={{ '--suit': driver.suit } as React.CSSProperties}>{driver.number}</span>
        </Link>
      </div>
    </header>
  );
}
