'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { drivers } from '@/lib/drivers';
import CarViewer from './car-viewer';
import { useGame } from './game-state';

export default function DriverSelect() {
  const { ready, car, color, driver, showDriver, update } = useGame();
  const [cockpit, setCockpit] = useState(true);
  const index = drivers.indexOf(driver);

  const step = (direction: 1 | -1) => update({ driver: drivers[(index + direction + drivers.length) % drivers.length].id });

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') step(1);
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') step(-1);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  return (
    <main className="page garage driver-page">
      <aside className="panel car-browser" aria-label="Daftar driver">
        <div className="panel-head">
          <h1>Driver</h1>
          <span>{drivers.length} pembalap</span>
        </div>
        <p className="driver-intro">Pilih pembalapmu. Driver ini duduk di mobilmu di garasi dan saat balapan.</p>
        <div className="car-list driver-list">
          {drivers.map(item => (
            <button
              key={item.id}
              className="driver-card"
              aria-pressed={item.id === driver.id}
              onClick={() => update({ driver: item.id })}
              style={{ '--suit': item.suit, '--accent': item.accent } as React.CSSProperties}
            >
              <span className="driver-number" aria-hidden="true">{item.number}</span>
              <span className="driver-card-text">
                <small>{item.nation} · {item.gender === 'putri' ? 'Putri' : 'Putra'}</small>
                <b>{item.name}</b>
                <em>{item.livery}</em>
              </span>
              <span className="driver-livery" aria-hidden="true"><i /><i /></span>
            </button>
          ))}
        </div>
      </aside>

      <section className="showroom driver-stage" aria-label="Driver di dalam mobil" data-model-number={String(driver.number).padStart(2, '0')}>
        <div className="showroom-title">
          <small>{driver.livery} <span>///</span> {car.name}</small>
          <h2>{driver.name}</h2>
        </div>
        <div className="showroom-controls">
          <button className="driver-toggle" aria-pressed={cockpit} onClick={() => setCockpit(value => !value)}>
            {cockpit ? 'Lihat seluruh mobil' : 'Lihat kokpit'}
          </button>
        </div>
        {ready && <CarViewer file={car.file} color={color} showDriver driver={driver} focusDriver={cockpit} />}
        <p className="showroom-hint">Seret untuk memutar · gulir untuk zoom</p>
        <div className="showroom-bar">
          <button className="arrow-button" onClick={() => step(-1)} aria-label="Driver sebelumnya">←</button>
          <span className="driver-bar-name">
            <small>{String(index + 1).padStart(2, '0')} / {String(drivers.length).padStart(2, '0')}</small>
            {driver.short} <b style={{ color: driver.suit === '#f1f1f3' ? driver.accent : driver.suit }}>#{driver.number}</b>
          </span>
          <button className="arrow-button" onClick={() => step(1)} aria-label="Driver berikutnya">→</button>
        </div>
      </section>

      <aside className="panel spec-panel driver-profile" aria-label="Profil driver" style={{ '--suit': driver.suit, '--accent': driver.accent } as React.CSSProperties}>
        <div className="driver-hero">
          <b>{driver.number}</b>
          <span>
            <small>{driver.nation} · Pembalap {driver.gender}</small>
            {driver.name}
          </span>
        </div>
        <p className="driver-bio">{driver.bio}</p>
        <dl className="facts">
          <div><dt>Gaya</dt><dd>{driver.style}</dd></div>
          <div><dt>Livery</dt><dd>{driver.livery}</dd></div>
          <div><dt>Mobil</dt><dd>{car.name}</dd></div>
        </dl>
        <div className="driver-colors" aria-label="Warna livery">
          {[['Baju', driver.suit], ['Aksen', driver.accent], ['Sarung tangan', driver.glove]].map(([label, value]) => (
            <span key={label}><i style={{ background: value }} />{label}</span>
          ))}
        </div>
        <button className="driver-show" aria-pressed={showDriver} onClick={() => update({ showDriver: !showDriver })}>
          <span aria-hidden="true" />
          {showDriver ? 'Driver tampil di garasi & balapan' : 'Driver disembunyikan di garasi & balapan'}
        </button>
        <div className="actions">
          <Link className="button primary" href="/mobil">Lanjut pilih mobil <span aria-hidden="true">→</span></Link>
          <Link className="button ghost" href="/sirkuit">Pilih sirkuit</Link>
        </div>
      </aside>
    </main>
  );
}
