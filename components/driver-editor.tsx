'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { countries, countryName } from '@/lib/countries';
import { cleanDriverName, driverById, DRIVER_NAME_MAX, shortDriverName, type Driver } from '@/lib/drivers';
import Flag from './flag';
import { useGame } from './game-state';

/** Kotak "Ubah nama & negara" driver. Kiri: papan nama dan isian nama; kanan: pilihan negara dengan pencarian. */
export default function DriverEditor({ driver, onClose }: { driver: Driver; onClose: () => void }) {
  const { language, renameDriver } = useGame();
  const original = driverById(driver.id);
  const [name, setName] = useState(driver.name);
  const [nation, setNation] = useState(driver.nation);
  const [search, setSearch] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const all = useMemo(() => countries
    .map(country => ({
      ...country,
      name: countryName(country.code, language),
      // Bisa dicari dengan nama Indonesia, nama Inggris, atau kodenya.
      find: `${countryName(country.code, 'id')} ${countryName(country.code, 'en')} ${country.code}`.toLowerCase(),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, language)), [language]);
  const wanted = search.trim().toLowerCase();
  const shown = wanted ? all.filter(country => country.find.includes(wanted)) : all;

  const clean = cleanDriverName(name);
  const changed = clean !== original.name || nation !== original.nation;

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // Papan ketik HP tidak langsung muncul; di laptop kursor langsung ada di isian nama.
    if (window.matchMedia('(pointer: fine)').matches) input.current?.select();
    const row = list.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (row && list.current) list.current.scrollTop = row.offsetTop - list.current.clientHeight / 2 + row.clientHeight / 2;
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', keydown);
    return () => {
      window.removeEventListener('keydown', keydown);
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!clean) return input.current?.focus();
    renameDriver(driver.id, { name: clean, nation });
    onClose();
  };

  return createPortal(
    <div className="sheet" onPointerDown={event => event.target === event.currentTarget && onClose()}>
      <form
        className="sheet-box driver-editor" role="dialog" aria-modal="true" aria-label="Ubah nama dan negara driver" onSubmit={save}
        style={{ '--suit': driver.suit, '--accent': driver.accent } as React.CSSProperties}
      >
        <header className="sheet-head">
          <div><p className="eyebrow">Driver #{driver.number}</p><h2>Nama &amp; negara</h2></div>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Tutup">✕</button>
        </header>

        <div className="driver-editor-main">
          {/* Papan nama seperti yang tampil di klasemen dan podium. */}
          <div className="driver-plate" aria-live="polite">
            <b>{driver.number}</b>
            <span data-no-translate>
              <small><Flag code={nation} size={1.25} /> {countryName(nation, language)}</small>
              <strong>{clean || '…'}</strong>
              <em>{clean ? shortDriverName(clean) : ''}</em>
            </span>
          </div>
          <label className="field">
            <span>Nama driver <small>{name.length}/{DRIVER_NAME_MAX}</small></span>
            <input
              ref={input} value={name} maxLength={DRIVER_NAME_MAX} onChange={event => setName(event.target.value)}
              placeholder="Tulis nama driver" autoComplete="off" autoCapitalize="words" spellCheck={false} enterKeyHint="done" aria-invalid={!clean}
            />
          </label>
          <p className="driver-editor-note">{clean ? 'Nama ini dipakai di menu, klasemen balapan, dan hasil akhir.' : 'Nama tidak boleh kosong.'}</p>
          <button type="button" className="driver-editor-reset" disabled={!changed} onClick={() => { setName(original.name); setNation(original.nation); }}>
            ↺ Kembalikan bawaan
          </button>
        </div>

        <div className="driver-editor-nations">
          <label className="field">
            <span>Negara</span>
            <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari negara" autoComplete="off" spellCheck={false}
              onKeyDown={event => {
                // Enter saat mencari = pilih hasil teratas, bukan menyimpan.
                if (event.key !== 'Enter') return;
                event.preventDefault();
                if (wanted && shown[0]) setNation(shown[0].code);
              }}
            />
          </label>
          <div className="nation-list" role="radiogroup" aria-label="Negara" ref={list} data-no-translate>
            {shown.map(country => (
              <button type="button" key={country.code} role="radio" aria-checked={country.code === nation} onClick={() => setNation(country.code)}>
                <Flag code={country.code} size={1.5} />
                <span>{country.name}</span>
                <small>{country.code}</small>
              </button>
            ))}
            {!shown.length && <p>{language === 'en' ? 'No country found.' : 'Negara tidak ditemukan.'}</p>}
          </div>
        </div>

        <footer className="sheet-foot">
          <button type="button" className="button ghost" onClick={onClose}>Batal</button>
          <button type="submit" className="button primary" disabled={!clean}>Simpan</button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}
