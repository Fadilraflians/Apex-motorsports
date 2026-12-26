'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { translate, type Language } from '@/lib/i18n';

export type InstallTarget = 'ios' | 'android' | 'desktop';
export type InstallBrowser = {
  target: InstallTarget;
  /** iPhone/iPad: peramban selain Safari menaruh tombol Bagikan di tempat lain. */
  safari: boolean;
  /** Chrome di iPhone/iPad: bisa mengunduh pemasang APEX langsung, sama seperti Safari. */
  chrome: boolean;
  ipad: boolean;
  /** Dibuka di dalam aplikasi lain (Instagram, TikTok, WhatsApp, ...) yang tidak bisa memasang aplikasi. */
  inApp: boolean;
};

const ICONS = {
  share: 'M12 15V3.5m0 0L8 7.5m4-4 4 4M7.5 10.5H6v10h12v-10h-1.5',
  add: 'M5 4.5h14a.5.5 0 0 1 .5.5v14a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5zM12 8v8m-4-4h8',
  done: 'M4.5 12.5 10 18 20 6.5',
  more: 'M12 5v.01M12 12v.01M12 19v.01',
  phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2',
  download: 'M12 3.5V15m0 0-4.5-4.5M12 15l4.5-4.5M4.5 19.5h15',
  gear: 'M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM12 3.2v2.4m0 12.8v2.4M3.2 12h2.4m12.8 0h2.4M5.8 5.8l1.7 1.7m9 9 1.7 1.7m0-12.4-1.7 1.7m-9 9-1.7 1.7',
  bar: 'M3.5 6h17v12h-17zM3.5 9.5h17M15 14h3m-1.5-1.5v3',
} as const;

type Step = { icon: keyof typeof ICONS; title: string; text: string };

/** Pemasang iPhone/iPad (app/apex.mobileconfig/route.ts). */
const IOS_FILE = '/apex.mobileconfig';

/** Setelah tombol "Unduh APEX" ditekan di iPhone/iPad. */
function downloadSteps(safari: boolean): Step[] {
  return [
    safari
      ? { icon: 'download', title: 'Ketuk “Izinkan”', text: 'Safari bertanya dulu sebelum mengunduh.' }
      : { icon: 'download', title: 'Ketuk “Lanjutkan”, lalu “Izinkan”', text: 'Chrome bertanya dulu sebelum mengunduh. Setelah itu tutup jendelanya.' },
    { icon: 'gear', title: 'Buka Pengaturan, ketuk “Profil Diunduh”', text: 'Letaknya di bagian atas. Tidak ada? Unduh lagi, karena Apple menghapusnya setelah 8 menit.' },
    { icon: 'done', title: 'Ketuk “Instal”', text: 'Masukkan kode sandi HP. Ikon APEX muncul di layar utama dan terbuka layar penuh.' },
  ];
}

function stepsFor(browser: InstallBrowser, target: InstallTarget): Step[] {
  if (target === 'ios') {
    const known = browser.target === 'ios';
    return [
      {
        icon: 'share',
        title: 'Ketuk tombol Bagikan',
        text: known && !browser.safari
          ? 'Kotak dengan panah ke atas, di ujung bilah alamat.'
          : known && browser.ipad
            ? 'Kotak dengan panah ke atas, di kanan atas Safari.'
            : 'Kotak dengan panah ke atas, di bilah bawah Safari. Tidak terlihat? Ketuk ••• dulu.',
      },
      { icon: 'add', title: 'Pilih “Tambah ke Layar Utama”', text: 'Geser daftarnya ke bawah. Di iPhone berbahasa Inggris: “Add to Home Screen”.' },
      { icon: 'done', title: 'Ketuk “Tambah”', text: 'Ikon APEX muncul di layar utama. Buka dari sana: tampil layar penuh seperti aplikasi biasa.' },
    ];
  }
  if (target === 'android') {
    return [
      { icon: 'more', title: 'Buka menu browser', text: 'Tiga titik (⋮) di kanan atas Chrome. Di Samsung Internet: garis tiga di kanan bawah.' },
      { icon: 'add', title: 'Pilih “Instal aplikasi”', text: 'Di sebagian HP namanya “Tambahkan ke layar utama”.' },
      { icon: 'done', title: 'Ketuk “Instal”', text: 'APEX muncul di daftar aplikasi dan terbuka layar penuh.' },
    ];
  }
  return [
    { icon: 'bar', title: 'Klik ikon pasang', text: 'Di ujung kanan bilah alamat Chrome atau Edge.' },
    { icon: 'add', title: 'Atau lewat menu', text: 'Menu (⋮) lalu “Instal APEX Motorsport”.' },
    { icon: 'done', title: 'Klik “Instal”', text: 'APEX terbuka di jendelanya sendiri dan ada di menu Start.' },
  ];
}

const TABS: { id: InstallTarget; label: string }[] = [
  { id: 'ios', label: 'iPhone & iPad' }, { id: 'android', label: 'Android' }, { id: 'desktop', label: 'Laptop' },
];

/**
 * Panduan memasang aplikasi. Dipasang di luar <body>: saat HP dipegang tegak seluruh <body> diputar mendatar
 * (components/force-landscape.tsx), sedangkan tombol Bagikan milik Safari tetap tegak, jadi panduan ini ikut tegak.
 * Karena itu CSS-nya memakai container query, dan teksnya diterjemahkan di sini (LanguageSync hanya menjaga <body>).
 */
export default function InstallGuide({ browser, onInstall, onClose }: {
  browser: InstallBrowser;
  /** Ada bila browser menawarkan pemasangan langsung. */
  onInstall: (() => void) | null;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<InstallTarget>(browser.target);
  const [copied, setCopied] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const element = document.createElement('div');
    document.documentElement.append(element);
    setHost(element);
    return () => element.remove();
  }, []);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [onClose]);
  if (!host) return null;

  const language = document.documentElement.lang as Language;
  const t = (value: string) => translate(language, value) ?? value;
  const address = window.location.host;
  const mine = target === browser.target;
  const ios = browser.target === 'ios';
  const chromeLink = ios ? `googlechromes://${address}/` : `intent://${address}/#Intent;scheme=https;package=com.android.chrome;end`;
  // Hanya Chrome dan Safari yang meneruskan pemasang ke Pengaturan iPhone.
  const direct = mine && ios && !browser.inApp && (browser.chrome || browser.safari);
  const move = mine && (browser.inApp || (ios && !direct));

  const copy = async () => {
    const link = `${window.location.origin}/`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // Browser dalam aplikasi sering melarang papan klip: pakai cara lama.
      const field = document.createElement('textarea');
      field.value = link;
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.append(field);
      field.select();
      document.execCommand('copy');
      field.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  const steps = (list: Step[]) => (
    <ol className="guide-steps">
      {list.map((step, index) => (
        <li key={step.title}>
          <i aria-hidden="true"><svg viewBox="0 0 24 24"><path d={ICONS[step.icon]} /></svg></i>
          <span><b>{index + 1}. {t(step.title)}</b><small>{t(step.text)}</small></span>
        </li>
      ))}
    </ol>
  );

  return createPortal(
    <div className="guide" onPointerDown={event => event.target === event.currentTarget && onClose()}>
      <section className="guide-box" role="dialog" aria-modal="true" aria-label={t('Pasang APEX')}>
        <header className="guide-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/apple-touch-icon.png" alt="" width={52} height={52} />
          <div><b>{t('Pasang APEX')}</b><small>{t('Gratis, tanpa App Store atau Play Store')}</small></div>
          <button type="button" className="sheet-close" onClick={onClose} aria-label={t('Tutup')}>✕</button>
        </header>

        <div className="guide-tabs" role="tablist">
          {TABS.map(tab => (
            <button type="button" key={tab.id} role="tab" aria-selected={tab.id === target} onClick={() => setTarget(tab.id)}>{t(tab.label)}</button>
          ))}
        </div>

        <div className="guide-body">
          {move && (
            <div className="guide-alert">
              <b>{t(browser.inApp ? 'Buka di Chrome dulu' : 'Unduh langsung lewat Chrome')}</b>
              <p>{t(browser.inApp
                ? 'Halaman ini terbuka di dalam aplikasi lain yang tidak bisa memasang aplikasi. Buka di Chrome.'
                : 'Browser ini mungkin tidak bisa mengunduh pemasang APEX. Buka di Chrome, atau pakai langkah di bawah.')}</p>
              <div>
                <a className="button primary" href={chromeLink}>{t('Buka di Chrome')}</a>
                <button type="button" className="button ghost" onClick={copy}>{t(copied ? 'Tautan disalin' : 'Salin tautan')}</button>
              </div>
              {ios && <p className="guide-alt">{t('Tidak punya Chrome?')} <a href={`x-safari-https://${address}/`}>{t('Buka di Safari')}</a></p>}
            </div>
          )}
          {!mine && target !== 'desktop' && (
            <p className="guide-note">
              {t(target === 'ios' ? 'Buka alamat ini di Chrome iPhone, lalu ketuk “Pasang”:' : 'Buka alamat ini di Chrome HP:')} <button type="button" onClick={copy}>{copied ? t('Tautan disalin') : address}</button>
            </p>
          )}
          {direct && <a className="button primary guide-now" href={IOS_FILE}>{t('Unduh APEX')}</a>}
          {mine && onInstall
            ? <button type="button" className="button primary guide-now" onClick={onInstall}>{t('Pasang sekarang')}</button>
            : !(move && ios && browser.inApp) && steps(direct || (target === 'ios' && !mine) ? downloadSteps(mine && browser.safari) : stepsFor(browser, target))}
          {direct && (
            <>
              <p className="guide-note">{t('Berkas ini hanya menaruh ikon APEX di layar utama. iPhone menulis “Not Signed” (belum ditandatangani) karena game ini tidak lewat App Store.')}</p>
              <details className="guide-other">
                <summary>{t('Cara lain tanpa unduh: 3 ketukan')}</summary>
                {steps(stepsFor(browser, 'ios'))}
              </details>
            </>
          )}
        </div>
      </section>
    </div>,
    host,
  );
}
