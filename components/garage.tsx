'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AeroMode } from '@/lib/car-aero';
import { brands, cars, categories, paintColors } from '@/lib/game-data';
import CarViewer from './car-viewer';
import { useGame, type UpgradeStat } from './game-state';
import './hangar.css';

type Mode = 'studio' | AeroMode;

const MODES: { id: Mode; label: string; note: string }[] = [
  { id: 'studio', label: 'Studio', note: 'Cat dan bodi asli' },
  { id: 'smoke', label: 'Asap', note: 'Terowongan angin' },
  { id: 'pressure', label: 'Tekanan', note: 'Peta tekanan udara' },
];

const SEGMENTS = 20;
const PANELS_KEY = 'apex-garage-panels';

const Chevron = ({ flip = false }: { flip?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" style={flip ? { transform: 'scaleX(-1)' } : undefined}><path d="M15 4 7 12l8 8" /></svg>
);

export default function Garage() {
  const { ready, car, color, update, updateColor, upgradeLevels, upgradePoints, upgrade, resetUpgrades, driver, showDriver } = useGame();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('SEMUA');
  const [brand, setBrand] = useState('SEMUA');
  const [paintable, setPaintable] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [mode, setMode] = useState<Mode>('studio');
  // Panel kiri (daftar mobil) dan kanan (lembar teknis) bisa ditutup agar mobil tampil lebih lebar.
  const [panels, setPanels] = useState({ list: true, sheet: true });
  const list = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  // Gulir pertama (saat halaman dibuka) langsung ke tempatnya; berikutnya bergulir halus.
  const placed = useRef(false);

  useEffect(() => {
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(PANELS_KEY) ?? 'null');
      if (saved) setPanels({ list: saved.list !== false, sheet: saved.sheet !== false });
    } catch {
      // Penyimpanan tidak tersedia: panel terbuka seperti biasa.
    }
  }, []);

  const togglePanel = (key: 'list' | 'sheet') => {
    const next = { ...panels, [key]: !panels[key] };
    setPanels(next);
    try {
      window.localStorage.setItem(PANELS_KEY, JSON.stringify(next));
    } catch {
      // Pilihan tetap berlaku sampai halaman ditutup.
    }
  };

  const toggleFullscreen = async () => {
    const element = stage.current;
    if (!element) return;
    try {
      if (document.fullscreenElement === element) await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch {
      // Fullscreen tidak tersedia di browser ini.
    }
  };

  const visible = cars.filter(
    item =>
      (category === 'SEMUA' || item.category === category) &&
      (brand === 'SEMUA' || item.brand === brand) &&
      item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const onPaintable = useCallback((value: boolean) => setPaintable(value), []);

  // Mobil sesudah dan sebelum pilihan (menurut hasil filter) disiapkan lebih dulu, begitu juga mobil yang disorot.
  const at = visible.findIndex(item => item.slug === car.slug);
  const nearby = [1, -1].map(offset => visible[(at + offset + visible.length) % visible.length]?.file).filter(name => name && name !== car.file);
  // Versi ringan semua mobil disiapkan, mulai dari yang terdekat di daftar.
  const away = (file: string) => {
    const index = visible.findIndex(item => item.file === file);
    const gap = Math.abs(index - Math.max(0, at));
    return index < 0 ? cars.length : Math.min(gap, visible.length - gap);
  };
  const choices = cars.map(item => item.file).sort((a, b) => away(a) - away(b));
  const [hovered, setHovered] = useState<string | null>(null);
  const hoverTimer = useRef(0);
  const hover = (file: string | null, delay = 90) => {
    window.clearTimeout(hoverTimer.current);
    // Kursor yang hanya melintas di atas daftar tidak memicu pemuatan.
    if (file) hoverTimer.current = window.setTimeout(() => setHovered(file), delay);
  };
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  useEffect(() => setPaintable(true), [car.slug]);

  // Panah kiri/kanan berpindah mobil di dalam hasil filter.
  const step = (direction: 1 | -1) => {
    if (!visible.length) return;
    const index = visible.findIndex(item => item.slug === car.slug);
    const next = index < 0 ? 0 : (index + direction + visible.length) % visible.length;
    update({ car: visible[next].slug });
  };

  // Dengan mouse, mobil berganti begitu tombol ditekan (tidak menunggu dilepas).
  const pressed = useRef(false);
  const press = (run: () => void) => ({
    onPointerDown: (event: React.PointerEvent) => {
      pressed.current = event.pointerType === 'mouse' && event.button === 0;
      if (pressed.current) run();
    },
    onClick: () => {
      if (!pressed.current) run();
      pressed.current = false;
    },
  });

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight') step(1);
      if (event.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  // Gulirkan film strip (bukan halaman) agar mobil terpilih terlihat.
  useEffect(() => {
    const box = list.current;
    const active = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !active) return;
    const outer = box.getBoundingClientRect();
    const inner = active.getBoundingClientRect();
    if (inner.left < outer.left || inner.right > outer.right) box.scrollBy({ left: inner.left - outer.left - (outer.width - inner.width) / 2, behavior: 'smooth' });
    if (inner.top < outer.top || inner.bottom > outer.bottom) box.scrollBy({ top: inner.top - outer.top - (outer.height - inner.height) / 2, behavior: placed.current ? 'smooth' : 'auto' });
    placed.current = true;
  }, [car.slug, ready]);

  const overall = Math.round((car.stats.speed + car.stats.acceleration + car.stats.handling) / 3);
  const position = cars.findIndex(item => item.slug === car.slug) + 1;
  const number = String(position).padStart(2, '0');
  const paintName = color ? paintColors.find(paint => paint.value === color)?.name ?? 'Kustom' : 'Asli pabrik';
  const rows: { key: UpgradeStat; label: string; part: string }[] = [
    { key: 'speed', label: 'Kecepatan', part: 'Mesin' },
    { key: 'acceleration', label: 'Akselerasi', part: 'Turbo' },
    { key: 'handling', label: 'Handling', part: 'Suspensi' },
  ];
  const ring = 2 * Math.PI * 34;

  return (
    <main className="page hangar" data-mode={mode} data-list={panels.list ? 'open' : 'closed'} data-sheet={panels.sheet ? 'open' : 'closed'}>
      <section className="hangar-stage" aria-label="Tampilan 3D mobil" ref={stage}>
        <div className="hangar-tunnel" aria-hidden="true" />
        <span className="hangar-ghost" aria-hidden="true" key={number}>{number}</span>

        <header className="hangar-plate" key={car.slug}>
          <p className="hangar-brand"><i aria-hidden="true" />{car.brand}<span>{car.year}</span></p>
          <h1 className="hangar-name">{car.name}</h1>
          <p className="hangar-class">{car.category} <span>·</span> Mobil {number} dari {cars.length}</p>
        </header>

        <div className="hangar-modes" role="radiogroup" aria-label="Mode tampilan">
          {MODES.map((item, index) => (
            <button key={item.id} role="radio" aria-checked={mode === item.id} onClick={() => setMode(item.id)} title={item.note}>
              <small>0{index + 1}</small>
              {item.label}
            </button>
          ))}
        </div>

        {ready && (
          <CarViewer file={car.file} color={color} onPaintable={onPaintable} showDriver={showDriver} driver={driver} aero={mode === 'studio' ? null : mode} nearby={nearby} choices={choices} hovered={hovered} />
        )}

        <button className="hangar-edge left" onClick={() => togglePanel('list')} aria-expanded={panels.list} aria-label={panels.list ? 'Tutup daftar mobil' : 'Buka daftar mobil'} title={panels.list ? 'Tutup daftar mobil' : 'Buka daftar mobil'}><Chevron flip={!panels.list} /></button>
        <button className="hangar-edge right" onClick={() => togglePanel('sheet')} aria-expanded={panels.sheet} aria-label={panels.sheet ? 'Tutup lembar teknis' : 'Buka lembar teknis'} title={panels.sheet ? 'Tutup lembar teknis' : 'Buka lembar teknis'}><Chevron flip={panels.sheet} /></button>

        <div className="hangar-steps">
          <button {...press(() => step(-1))} aria-label="Mobil sebelumnya"><Chevron /></button>
          <span aria-hidden="true"><b>{number}</b> / {cars.length}</span>
          <button {...press(() => step(1))} aria-label="Mobil berikutnya"><Chevron flip /></button>
        </div>

        {mode === 'pressure' && (
          <div className="hangar-legend" role="note">
            <span>Tekanan &amp; kecepatan udara</span>
            <i className="hangar-scale" aria-hidden="true" />
            <p><em>Rendah</em><em>Tinggi</em></p>
          </div>
        )}
        {mode === 'smoke' && (
          <div className="hangar-legend smoke" role="note">
            <span>Terowongan angin</span>
            <p className="hangar-wind"><i aria-hidden="true" />Angin dari depan · asap rapat = udara cepat</p>
          </div>
        )}

        <footer className="hangar-dock">
          <div className="hangar-paint">
            {paintable ? (
              <>
                <span className="hangar-label">Cat <b>{paintName}</b></span>
                <div className="hangar-swatches" role="group" aria-label="Warna mobil">
                  <button className="original" aria-pressed={color === null} onClick={() => updateColor(null)} aria-label="Warna asli" title="Warna asli" />
                  {paintColors.map(paint => (
                    <button
                      key={paint.value}
                      aria-label={paint.name}
                      title={paint.name}
                      aria-pressed={color === paint.value}
                      style={{ '--swatch': paint.value } as React.CSSProperties}
                      onClick={() => updateColor(paint.value)}
                    />
                  ))}
                </div>
              </>
            ) : (
              <span className="hangar-label">Cat <b>Hanya warna asli</b></span>
            )}
          </div>
          <div className="hangar-tools">
            <button aria-pressed={showDriver} onClick={() => update({ showDriver: !showDriver })} title={`Driver: ${driver.name}`}>
              <i className="hangar-driver-dot" style={{ '--driver': driver.suit } as React.CSSProperties} aria-hidden="true" />
              {showDriver ? 'Driver tampil' : 'Driver'}
            </button>
            <Link href="/driver">Ganti driver</Link>
            <button onClick={toggleFullscreen} aria-label={fullscreen ? 'Tutup tampilan penuh' : 'Lihat mobil layar penuh'}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{fullscreen ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</svg>
              {fullscreen ? 'Tutup' : 'Layar penuh'}
            </button>
          </div>
        </footer>
      </section>

      <aside className="hangar-sheet" aria-label="Spesifikasi dan tuning">
        <div className="sheet-head">
          <span>Lembar teknis</span>
          <b>No. {number}</b>
        </div>

        <div className="sheet-rating">
          <svg viewBox="0 0 80 80" aria-hidden="true">
            <circle cx="40" cy="40" r="34" className="track" />
            <circle cx="40" cy="40" r="34" className="value" strokeDasharray={`${(overall / 100) * ring} ${ring}`} />
          </svg>
          <b>{overall}</b>
          <p>Rating<span>Rata-rata tiga atribut</span></p>
        </div>

        <section className="sheet-block" aria-label="Performa">
          <h2><small>01</small>Performa</h2>
          {rows.map(row => {
            const value = car.stats[row.key];
            const base = value - upgradeLevels[row.key] * 4;
            const lit = Math.round(value / (100 / SEGMENTS));
            const stock = Math.round(base / (100 / SEGMENTS));
            return (
              <div className="sheet-stat" key={row.key}>
                <span>{row.label}</span>
                <b>{value}</b>
                <div className="sheet-segments" aria-hidden="true">
                  {Array.from({ length: SEGMENTS }, (_, index) => (
                    <i key={index} className={index < stock ? 'on' : index < lit ? 'boost' : undefined} />
                  ))}
                </div>
              </div>
            );
          })}
        </section>

        <dl className="sheet-facts">
          <div><dt>Merek</dt><dd>{car.brand}</dd></div>
          <div><dt>Tahun</dt><dd>{car.year}</dd></div>
          <div><dt>Kelas</dt><dd>{car.category}</dd></div>
        </dl>

        <section className="sheet-block sheet-tune" aria-label="Tuning performa">
          <h2><small>02</small>Tuning<em>{upgradePoints} poin</em></h2>
          {rows.map(row => {
            const level = upgradeLevels[row.key];
            const canUpgrade = upgradePoints > 0 && level < 3 && car.stats[row.key] + 4 <= 100;
            return (
              <div className="tune-row" key={row.key}>
                <span>{row.part}<small>+4 {row.label.toLowerCase()} / level</small></span>
                <i className="tune-pips" aria-label={`Level ${level} dari 3`}>
                  {[0, 1, 2].map(index => <em key={index} className={index < level ? 'on' : undefined} />)}
                </i>
                <button disabled={!canUpgrade} onClick={() => upgrade(row.key)} aria-label={`Upgrade ${row.part}`}>+</button>
              </div>
            );
          })}
          <button className="tune-reset" disabled={upgradePoints === 6} onClick={resetUpgrades}>Reset tuning</button>
        </section>

        <div className="sheet-actions">
          <Link className="sheet-go" href="/sirkuit">Lanjut pilih sirkuit <span aria-hidden="true">→</span></Link>
          <Link className="sheet-back" href="/">Kembali ke menu</Link>
        </div>
      </aside>

      <nav className="hangar-strip" aria-label="Daftar mobil">
        <div className="strip-tools">
          <label className="strip-search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari mobil" aria-label="Cari mobil" />
          </label>
          <div className="strip-tabs" role="group" aria-label="Filter kelas">
            {categories.map(name => (
              <button key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name === 'SEMUA' ? 'Semua' : name.toLowerCase()}</button>
            ))}
          </div>
          <select value={brand} onChange={e => setBrand(e.target.value)} aria-label="Filter merek">
            {brands.map(name => <option key={name} value={name}>{name === 'SEMUA' ? 'Semua merek' : name}</option>)}
          </select>
          <span className="strip-count">{visible.length}/{cars.length}</span>
        </div>
        <div className="strip-list" ref={list}>
          {visible.map(item => {
            const index = cars.findIndex(entry => entry.slug === item.slug) + 1;
            return (
              <button key={item.slug} className="strip-card" aria-pressed={item.slug === car.slug} onPointerEnter={() => hover(item.file)} onPointerLeave={() => hover(null)} onPointerDown={event => (event.pointerType === 'mouse' && event.button === 0 ? update({ car: item.slug }) : hover(item.file, 0))} onFocus={() => hover(item.file)} onClick={() => update({ car: item.slug })}>
                <small>{String(index).padStart(2, '0')}</small>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.thumb} alt="" aria-hidden="true" loading="lazy" width="480" height="270" />
                <span>{item.brand}</span>
                <b>{item.name.replace(new RegExp(`^${item.brand}\\s+`, 'i'), '')}</b>
              </button>
            );
          })}
          {!visible.length && (
            <div className="strip-empty">
              Tidak ada mobil yang cocok.
              <button onClick={() => { setSearch(''); setCategory('SEMUA'); setBrand('SEMUA'); }}>Hapus filter</button>
            </div>
          )}
        </div>
      </nav>
    </main>
  );
}
