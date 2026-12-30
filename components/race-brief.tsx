'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { DIFFICULTIES, LAP_CHOICES, RACER_CHOICES, WEATHERS, weatherIcon } from '@/lib/game-data';
import { onSavingGpu } from '@/lib/weak-gpu';
import CarViewer from './car-viewer';
import Flag from './flag';
import { useGame } from './game-state';
import RaceArena from './race-arena';
import { TrackMap, TrackPhoto } from './track-art';

export default function RaceBrief() {
  const { ready, car, color, track, driver, laps, weather, customWeather, difficulty, graphics, racers, showDriver, update } = useGame();
  const [race, setRace] = useState(false);
  const [savingGpu, setSavingGpu] = useState(false);
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    setSavingGpu(onSavingGpu());
    setTouch(window.matchMedia('(pointer: coarse)').matches);
  }, []);
  const distance = (parseFloat(track.length) * laps).toFixed(2);
  const weatherName = (id: string) => WEATHERS.find(item => item.id === id)?.label ?? id.toLowerCase();
  const startRace = () => {
    // Dipanggil langsung dari klik agar browser mengizinkan Fullscreen API.
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
    setRace(true);
    // Renderer panggung mobil tidak dipakai selama balapan: memori GPU-nya diberikan ke arena.
    window.setTimeout(() => import('@/lib/car-stage').then(({ releaseCarStage }) => releaseCarStage()), 400);
  };

  return (
    <main className="page race">
      {/* Panggung: mobil pemain di atas foto sirkuit yang akan dibalap. */}
      <section className="race-stage" aria-label="Mobil kamu">
        <div className="race-backdrop" aria-hidden="true"><TrackPhoto track={track} /></div>
        {ready && !race && <CarViewer file={car.file} color={color} zoom={false} showDriver={showDriver} driver={driver} />}

        <header className="race-title">
          <p className="eyebrow">Race brief</p>
          <h1>Grid sudah <em>siap.</em></h1>
        </header>

        <div className="race-car">
          <div>
            <small>Mobil kamu · #{driver.number} <span data-no-translate>{driver.short}</span> <Flag code={driver.nation} size={1.2} /></small>
            <b>{car.name}</b>
          </div>
          <Link className="button ghost" href="/mobil">Ganti mobil</Link>
        </div>

        <div className="race-keys" aria-label="Kontrol">
          <span><kbd>W</kbd><kbd>S</kbd> Gas · Rem</span>
          <span><kbd>A</kbd><kbd>D</kbd> Kemudi</span>
          <span><kbd>C</kbd> Kamera</span>
          <span><kbd>Esc</kbd> Jeda</span>
        </div>
      </section>

      {/* Panel pengaturan: dibaca dari atas ke bawah, diakhiri tombol mulai. */}
      <aside className="race-panel" aria-label="Atur balapan">
        <div className="race-panel-body">
          {savingGpu && (
            <div className="gpu-notice" role="note">
              <b>Gambar belum setajam seharusnya</b>
              <p>Browser ini masih memakai grafis hemat daya. Bila laptopmu punya NVIDIA atau AMD:</p>
              <ol>
                <li>Setelan Windows, Sistem, Layar, Grafis: pilih browser ini, lalu Performa tinggi.</li>
                <li>Ketik chrome://restart di bilah alamat, lalu Enter.</li>
              </ol>
            </div>
          )}
        <div className="race-circuit">
          <div className="race-circuit-map"><TrackMap trackId={track.id} animate /></div>
          <div className="race-circuit-text">
            <small>{track.country} · {track.tag}</small>
            <b>{track.name}</b>
            <span>{track.length} · {track.turns} tikungan</span>
          </div>
          <Link className="race-circuit-change" href="/sirkuit" aria-label="Ganti sirkuit">Ganti</Link>
        </div>

        <div className="race-option">
          <div className="race-option-head">
            <span>Jumlah lap</span>
            <output>{laps} lap · {distance} km</output>
          </div>
          <div className="race-segments laps">
            {LAP_CHOICES.map(count => (
              <button key={count} aria-pressed={laps === count} onClick={() => update({ laps: count })}>{count}</button>
            ))}
          </div>
        </div>

        <div className="race-option">
          <div className="race-option-head">
            <span>Jumlah peserta</span>
            <output>{racers} mobil · {racers - 1} lawan</output>
          </div>
          <div className="race-segments racers">
            {RACER_CHOICES.map(count => (
              <button key={count} aria-pressed={racers === count} onClick={() => update({ racers: count })}>{count}</button>
            ))}
          </div>
        </div>

        <div className="race-option">
          <div className="race-option-head">
            <span>Tingkat kesulitan</span>
            <output>{difficulty.label}</output>
          </div>
          <div className="race-segments">
            {DIFFICULTIES.map((item, index) => (
              <button key={item.id} aria-pressed={difficulty.id === item.id} onClick={() => update({ difficulty: item.id })}>
                <i className="race-level" aria-hidden="true">
                  {DIFFICULTIES.map((_, bar) => <em key={bar} className={bar <= index ? 'on' : undefined} />)}
                </i>
                {item.label}
              </button>
            ))}
          </div>
          <p className="race-option-note">{difficulty.note}</p>
        </div>

        <div className="race-option">
          <div className="race-option-head">
            <span>Grafis</span>
            <output>{graphics === 'ULTRA' ? 'Ultra' : 'Standar'}</output>
          </div>
          <div className="race-segments">
            <button aria-pressed={graphics === 'STANDAR'} onClick={() => update({ graphics: 'STANDAR' })}>Standar</button>
            <button aria-pressed={graphics === 'ULTRA'} onClick={() => update({ graphics: 'ULTRA' })}>Ultra</button>
          </div>
          <p className="race-option-note">{graphics === 'ULTRA' ? (touch ? 'Rincian mendekati laptop RTX. Gambar tetap tajam: bila HP berat, efeknya yang dikurangi otomatis.' : 'Digambar sampai 8K lalu dirapatkan, dengan pantulan lebih tajam. Butuh GPU kuat.') : 'Ringan dan lancar di semua perangkat.'}</p>
        </div>

        <div className="race-option">
          <div className="race-option-head">
            <span>Cuaca</span>
            <output>{weatherIcon(weather)} {weatherName(weather)}</output>
          </div>
          <div className="race-weather">
            <button aria-pressed={!customWeather} onClick={() => update({ weather: null })}>
              <span aria-hidden="true">{weatherIcon(track.weather)}</span>
              Bawaan
            </button>
            {WEATHERS.map(item => (
              <button key={item.id} aria-pressed={customWeather && weather === item.id} onClick={() => update({ weather: item.id })}>
                <span aria-hidden="true">{weatherIcon(item.id)}</span>
                {item.label}
              </button>
            ))}
          </div>
        </div>

        </div>

        <div className="race-panel-foot">
        <dl className="race-summary">
          <div><dt>Grid</dt><dd>{racers}</dd></div>
          <div><dt>Lap</dt><dd>{laps}</dd></div>
          <div><dt>Jarak</dt><dd>{distance}<small>km</small></dd></div>
        </dl>

        <button className="button primary launch" onClick={startRace} disabled={!ready}>
          Mulai balapan <span aria-hidden="true">→</span>
        </button>
        </div>
      </aside>

      {race && <RaceArena onExit={() => setRace(false)} />}
    </main>
  );
}
