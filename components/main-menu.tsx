'use client';

import Link from 'next/link';
import { drivers } from '@/lib/drivers';
import { cars, tracks } from '@/lib/game-data';
import CarViewer from './car-viewer';
import { useGame } from './game-state';
import { TrackMap, TrackPhoto } from './track-art';

export default function MainMenu() {
  const { ready, car, color, track, driver, showDriver } = useGame();

  const menu = [
    { href: '/mobil', title: 'Pilih Mobil', detail: ready ? car.name : `${cars.length} mobil` },
    { href: '/driver', title: 'Pilih Driver', detail: ready ? `#${driver.number} ${driver.name}` : `${drivers.length} pembalap` },
    { href: '/sirkuit', title: 'Pilih Sirkuit', detail: ready ? track.name : `${tracks.length} sirkuit` },
    { href: '/balapan', title: 'Mulai Balapan', detail: 'Cek grid dan hitung mundur' },
  ];
  const stats = [
    ['Kecepatan', car.stats.speed],
    ['Akselerasi', car.stats.acceleration],
    ['Handling', car.stats.handling],
  ] as const;

  return (
    <main className="page home">
      <div className="home-backdrop"><TrackPhoto track={track} /></div>

      <section className="home-menu">
        <p className="eyebrow">Season 01 <span>·</span> 2025</p>
        <h1><span>The grid</span><em>is yours.</em></h1>
        <p className="lead">Pilih mesin. Kuasai lintasan. Tulis namamu di garis finis.</p>
        <nav className="menu-list" aria-label="Menu utama">
          {menu.map((item, i) => (
            <Link key={item.href} href={item.href} className="menu-item">
              <span className="menu-number">0{i + 1}</span>
              <span className="menu-text"><b>{item.title}</b><small>{item.detail}</small></span>
              <span className="menu-arrow" aria-hidden="true">→</span>
            </Link>
          ))}
        </nav>
        <dl className="home-count">
          <div><dt>Mobil</dt><dd>{cars.length}</dd></div>
          <div><dt>Driver</dt><dd>{drivers.length}</dd></div>
          <div><dt>Sirkuit</dt><dd>{tracks.length}</dd></div>
          <div><dt>Lawan</dt><dd>3</dd></div>
        </dl>
      </section>

      <section className="home-stage" aria-label="Pilihan saat ini" data-stage-frame>
        {ready && <CarViewer file={car.file} color={color} zoom={false} showDriver={showDriver} driver={driver} />}
        <div className="home-car">
          <small>{car.brand} · {car.year}</small>
          <b>{car.name}</b>
          <div className="home-car-stats">
            {stats.map(([label, value]) => (
              <span key={label}>{label}<b>{value}</b><i style={{ '--value': `${value}%` } as React.CSSProperties} /></span>
            ))}
          </div>
        </div>
        <Link href="/sirkuit" className="home-track">
          <TrackMap trackId={track.id} animate />
          <span><small>{track.country}</small><b>{track.name}</b></span>
        </Link>
      </section>
    </main>
  );
}
