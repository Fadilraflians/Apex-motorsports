'use client';

import Link from 'next/link';
import { useState } from 'react';
import { DIFFICULTIES, LAP_CHOICES, WEATHERS, weatherIcon } from '@/lib/game-data';
import CarViewer from './car-viewer';
import { useGame } from './game-state';
import RaceArena from './race-arena';
import { TrackMap, TrackPhoto } from './track-art';

export default function RaceBrief() {
  const { ready, car, color, track, laps, weather, customWeather, difficulty, update } = useGame();
  const [race, setRace] = useState(false);
  const distance = (parseFloat(track.length) * laps).toFixed(2);
  const weatherName = (id: string) => WEATHERS.find(item => item.id === id)?.label ?? id.toLowerCase();
  const startRace = () => {
    // Dipanggil langsung dari klik agar browser mengizinkan Fullscreen API.
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
    setRace(true);
  };

  return (
    <main className="page race">
      <header className="race-head">
        <div>
          <p className="eyebrow">Race brief</p>
          <h1>Grid sudah <em>siap.</em></h1>
        </div>
        <div className="race-keys" aria-label="Kontrol">
          <span><kbd>W</kbd><kbd>S</kbd> Gas · Rem</span>
          <span><kbd>A</kbd><kbd>D</kbd> Kemudi</span>
          <span><kbd>C</kbd> Kamera</span>
          <span><kbd>Esc</kbd> Jeda</span>
        </div>
      </header>

      <div className="race-cards">
        <article className="race-card">
          <div className="race-card-art car">{ready && !race && <CarViewer file={car.file} color={color} zoom={false} />}</div>
          <div className="race-card-text">
            <span><small>Mobil kamu</small><b>{car.name}</b></span>
            <Link className="button ghost" href="/mobil">Ganti mobil</Link>
          </div>
        </article>
        <article className="race-card">
          <div className="race-card-art">
            <TrackPhoto track={track} />
            <div className="race-card-map"><TrackMap trackId={track.id} animate /></div>
          </div>
          <div className="race-card-text">
            <span><small>{track.country} · {weatherIcon(weather)} {weather}</small><b>{track.name}</b></span>
            <Link className="button ghost" href="/sirkuit">Ganti sirkuit</Link>
          </div>
        </article>
      </div>

      <section className="race-setup" aria-label="Atur balapan">
        <div className="race-setup-group">
          <span className="race-setup-label">Jumlah lap</span>
          <div className="race-setup-options">
            {LAP_CHOICES.map(count => (
              <button key={count} aria-pressed={laps === count} onClick={() => update({ laps: count })}>{count}</button>
            ))}
          </div>
        </div>
        <div className="race-setup-group">
          <span className="race-setup-label">Tingkat kesulitan</span>
          <div className="race-setup-options">
            {DIFFICULTIES.map(item => (
              <button key={item.id} aria-pressed={difficulty.id === item.id} onClick={() => update({ difficulty: item.id })}>{item.label}</button>
            ))}
          </div>
          <p className="race-setup-note">{difficulty.note}</p>
        </div>
        <div className="race-setup-group">
          <span className="race-setup-label">Cuaca</span>
          <div className="race-setup-options">
            <button aria-pressed={!customWeather} onClick={() => update({ weather: null })}>
              Bawaan <small>{weatherIcon(track.weather)} {weatherName(track.weather)}</small>
            </button>
            {WEATHERS.map(item => (
              <button key={item.id} aria-pressed={customWeather && weather === item.id} onClick={() => update({ weather: item.id })}>
                <span aria-hidden="true">{weatherIcon(item.id)}</span> {item.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="race-bar">
        <dl className="facts">
          <div><dt>Grid start</dt><dd>4 pembalap</dd></div>
          <div><dt>Format</dt><dd>{laps} lap</dd></div>
          <div><dt>Jarak total</dt><dd>{distance} km</dd></div>
          <div><dt>Kesulitan</dt><dd>{difficulty.label}</dd></div>
        </dl>
        <button className="button primary launch" onClick={startRace} disabled={!ready}>Mulai balapan <span aria-hidden="true">→</span></button>
      </div>

      {race && <RaceArena onExit={() => setRace(false)} />}
    </main>
  );
}
