'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { drivers } from '@/lib/drivers';
import DriverViewer from './driver-viewer';
import { useGame } from './game-state';

export default function DriverSelect() {
  const { ready, car, driver, showDriver, update } = useGame();
  const index = drivers.indexOf(driver);
  // Baju putih tidak terbaca sebagai warna aksen di latar gelap: pakai warna aksennya.
  const tone = driver.suit.toLowerCase() === '#f1f1f3' ? driver.accent : driver.suit;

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
    <main className="page driver-page" style={{ '--suit': driver.suit, '--accent': driver.accent, '--tone': tone } as React.CSSProperties}>
      {/* Panggung: driver berdiri di bawah lampu studio berwarna livery driver (tanpa mobil). */}
      <section className="driver-stage" aria-label="Driver">
        <span className="driver-stage-number" aria-hidden="true">{driver.number}</span>
        {ready && <DriverViewer driver={driver} />}

        <header className="driver-stage-title">
          <p className="eyebrow">Driver {String(index + 1).padStart(2, '0')} / {String(drivers.length).padStart(2, '0')}</p>
          <h1>{driver.name}</h1>
          <small>{driver.nation} <span>///</span> {driver.livery}</small>
        </header>

        <button className="driver-arrow prev" onClick={() => step(-1)} aria-label="Driver sebelumnya">←</button>
        <button className="driver-arrow next" onClick={() => step(1)} aria-label="Driver berikutnya">→</button>
        <p className="driver-stage-hint">Seret untuk memutar driver</p>
      </section>

      {/* Daftar driver: satu baris kartu, pilih dengan sekali klik. */}
      <nav className="driver-roster" aria-label="Daftar driver">
        {drivers.map(item => (
          <button
            key={item.id}
            className="driver-pick"
            aria-pressed={item.id === driver.id}
            onClick={() => update({ driver: item.id })}
            style={{ '--suit': item.suit, '--accent': item.accent } as React.CSSProperties}
          >
            <b aria-hidden="true">{item.number}</b>
            <span>
              <small>{item.nation} · {item.gender === 'putri' ? 'Putri' : 'Putra'}</small>
              <strong>{item.name}</strong>
              <em>{item.livery}</em>
            </span>
            <i className="driver-pick-stripe" aria-hidden="true" />
          </button>
        ))}
      </nav>

      {/* Profil driver terpilih, tombol lanjut selalu terlihat di bawah. */}
      <aside className="driver-panel" aria-label="Profil driver">
        <div className="driver-panel-body">
          <div className="driver-card-hero">
            <b>{driver.number}</b>
            <span>
              <small>{driver.nation} · Pembalap {driver.gender}</small>
              <strong>{driver.name}</strong>
            </span>
          </div>
          <p className="driver-bio">{driver.bio}</p>

          <dl className="driver-facts">
            <div><dt>Gaya balap</dt><dd>{driver.style}</dd></div>
            <div><dt>Livery</dt><dd>{driver.livery}</dd></div>
            <div><dt>Mobil</dt><dd>{car.name}</dd></div>
          </dl>

          <div className="driver-swatches" aria-label="Warna livery">
            {[['Baju', driver.suit], ['Aksen', driver.accent], ['Sarung tangan', driver.glove]].map(([label, value]) => (
              <span key={label}><i style={{ background: value }} />{label}</span>
            ))}
          </div>

          <button className="driver-show" aria-pressed={showDriver} onClick={() => update({ showDriver: !showDriver })}>
            <span aria-hidden="true" />
            {showDriver ? 'Driver tampil di garasi & balapan' : 'Driver disembunyikan di garasi & balapan'}
          </button>
        </div>
        <div className="driver-panel-foot">
          <Link className="button primary" href="/mobil">Lanjut pilih mobil <span aria-hidden="true">→</span></Link>
          <Link className="button ghost" href="/sirkuit">Pilih sirkuit</Link>
        </div>
      </aside>
    </main>
  );
}
