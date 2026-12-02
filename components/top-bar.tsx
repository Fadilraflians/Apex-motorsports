'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useGame } from './game-state';

const pages = [
  { href: '/', label: 'Menu' },
  { href: '/mobil', label: 'Mobil' },
  { href: '/sirkuit', label: 'Sirkuit' },
  { href: '/balapan', label: 'Balapan' },
];

export default function TopBar() {
  const path = usePathname();
  const { sound, music, update, updateMusic } = useGame();
  const [settingsOpen, setSettingsOpen] = useState(false);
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
          <circle className="brand-mark-ring" cx="24" cy="24" r="21" />
          <path className="brand-mark-core" d="M24 7 40 16v16l-16 9L8 32V16z" />
          <path className="brand-mark-letter" d="m14 31 8-16h4l8 16h-5l-1.5-3h-7L19 31zm8.4-7h3.2L24 20.7z" />
          <path className="brand-mark-cut" d="m30 14 3 1.7-11 18.8-3-1.7z" />
        </svg>
        <span className="brand-name">APEX<small>MOTORSPORT</small></span>
      </Link>
      <nav className="top-nav" aria-label="Halaman">
        {pages.map((page, i) => (
          <Link key={page.href} href={page.href} aria-current={path === page.href ? 'page' : undefined}>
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
        <button className="settings-row" onClick={() => updateMusic(!music)} aria-pressed={music} aria-label={`Musik ${music ? 'on' : 'off'}`}>
          <span aria-hidden="true">♪</span> Musik {music ? 'on' : 'off'}
        </button>
        <button className="settings-row" onClick={() => update({ sound: !sound })} aria-pressed={sound}>
          <span aria-hidden="true">{sound ? '♪' : '✕'}</span> Audio {sound ? 'on' : 'off'}
        </button>
        </div>
        <div className="profile">
          <span className="profile-text">Pembalap<b>GUEST_01</b></span>
          <span className="profile-avatar">G</span>
        </div>
      </div>
    </header>
  );
}
