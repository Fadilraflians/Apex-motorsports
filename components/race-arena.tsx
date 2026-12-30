'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { driverById } from '@/lib/drivers';
import { cars } from '@/lib/game-data';
import type { Control, Hud, Race } from '@/lib/race/game';
import { useGame } from './game-state';
import PodiumViewer from './podium-viewer';
import { GyroSteer, ScreenWheel } from './race-steer';
import SteerPicker from './steer-picker';
import { PadKeys, usePad, usePadMenu } from './pad-controls';

// Lawan diutamakan dari mobil berkas ringan (cepat dimuat); grid besar memakai mobil lain lalu mengulang.
const RIVAL_CARS = [
  '2014_ferrari_laferrari', '2019_mclaren_600lt', '2014_mclaren_p1_gtr_concept', '2012_koenigsegg_agera_r',
  '2020_ferrari_sf90_stradale', '2015_mclaren_650s_gt3', '2016_mclaren_mp4-x', '2019_ferrari_488_pista', '2025_bugatti_bolide',
];
// Mobil berkas besar (F1, AMG One, W1, Jesko Attack, prototipe Le Mans) tidak dijadikan lawan agar grid 20 mobil tetap ringan.
const HEAVY = /f1|amg_w14|mercedes-amg_one|mclaren_w1|jesko_attack|peugeot_9x8|mazda_lm|499p|alpine_a424|bmw_m_hybrid|cadillac|gt_vision/;
const shuffle = <T,>(list: T[]) => list.map(item => [Math.random(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
// Grid besar: driver yang sama tampil lagi dengan nama pembalap tamu agar papan posisi tidak kembar.
const GUESTS = ['L. Moreau', 'K. Tanaka', 'R. Silva', 'J. Becker', 'A. Novak', 'T. Lindqvist', 'F. Rossi', 'H. Park',
  'E. Costa', 'N. Kowalski', 'O. Haddad', 'P. Duval', 'S. Ivanova', 'C. Mendes', 'B. Fischer', 'Y. Sato'];
function rivalSlugs(count: number, player: string) {
  const preferred = shuffle(RIVAL_CARS.filter(slug => slug !== player));
  const others = shuffle(cars.map(item => item.slug).filter(slug => slug !== player && !RIVAL_CARS.includes(slug) && !HEAVY.test(slug)));
  const pool = [...preferred, ...others];
  return Array.from({ length: count }, (_, i) => pool[i % pool.length]);
}

// Takometer: busur 270 derajat dari kiri bawah, searah jarum jam.
const ARC = 'M44.95 175.05 A92 92 0 1 1 175.05 175.05';
const TICKS = Array.from({ length: 41 }, (_, i) => {
  const angle = ((135 + (270 * i) / 40) * Math.PI) / 180;
  const major = i % 5 === 0;
  const at = (radius: number) => ({ x: +(110 + Math.cos(angle) * radius).toFixed(2), y: +(110 + Math.sin(angle) * radius).toFixed(2) });
  return { from: at(major ? 76 : 79), to: at(84), zone: `${major ? 'major' : ''} ${i >= 35 ? 'high' : ''}` };
});
// Lampu pindah gigi: hijau, kuning, merah; semuanya berkedip di garis merah.
const SHIFT_LIGHTS = Array.from({ length: 12 }, (_, i) => ({ at: 0.55 + (i / 11) * 0.4, color: i < 4 ? 'g' : i < 8 ? 'y' : 'r' }));

// Selisih waktu seperti siaran F1: +1.234 (di bawah 1 menit) atau +1:02.3.
const gapText = (seconds: number | null) =>
  seconds === null ? '—' : seconds < 60 ? `+${seconds.toFixed(3)}` : `+${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;

// Warna penanda tiap pembalap di klasemen (tetap per nama).
const tagColor = (name: string) => {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return `hsl(${hash} 72% 58%)`;
};

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(3).padStart(6, '0')}`;

export default function RaceArena({ onExit }: { onExit: () => void }) {
  const { car, color, track, laps, weather, difficulty, graphics, racers, sound, racingLine, safetyCar, update, setRaceLoaded, driver, drivers, showDriver, autoGas, autoSteer, camera, steerMode, standingsOpen, language } = useGame();
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLCanvasElement>(null);
  const hudBox = useRef<HTMLDivElement>(null);
  const race = useRef<Race | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [loading, setLoading] = useState({ message: 'Menyiapkan sirkuit', percent: 0 });
  const [failed, setFailed] = useState('');
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  // Menu jeda: daftar utama atau halaman Pengaturan.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Pengaturan saat balapan dimulai; perubahan suara di tengah balapan tidak memuat ulang arena.
  const [setup] = useState(() => ({ car, color, track, laps, weather, difficulty, graphics, racers, muted: !sound, racingLine, safetyCar, driver, drivers, showDriver, autoGas, autoSteer, camera }));

  useEffect(() => setPortalTarget(document.body), []);

  // Controller: tulisan singkat saat tersambung, dan menu jeda serta hasil balapan bisa dijelajahi dengannya.
  const padConnected = usePad();
  const [padNote, setPadNote] = useState(false);
  useEffect(() => {
    setPadNote(padConnected);
    if (!padConnected) return;
    const timer = window.setTimeout(() => setPadNote(false), 4000);
    return () => window.clearTimeout(timer);
  }, [padConnected]);
  usePadMenu(frame, Boolean(hud?.paused || hud?.results), () => {
    if (settingsOpen) setSettingsOpen(false);
    else if (hud?.paused) race.current?.setPaused(false);
  });

  useEffect(() => {
    setRaceLoaded(false);
    return () => setRaceLoaded(false);
  }, [setRaceLoaded]);

  useEffect(() => {
    if (hud && !failed) setRaceLoaded(true);
  }, [hud, failed, setRaceLoaded]);

  useEffect(() => {
    if (!portalTarget) return;
    let dead = false;
    const controller = new AbortController();
    // Lawan: driver lain (acak) di mobil lain (acak).
    const rivalDrivers = setup.drivers.filter(item => item.id !== setup.driver.id).sort(() => Math.random() - 0.5);
    const rivals = rivalSlugs(setup.racers - 1, setup.car.slug)
      .map((slug, i) => {
        const rival = cars.find(item => item.slug === slug)!;
        const person = rivalDrivers[i % rivalDrivers.length];
        const name = i < rivalDrivers.length ? person.short : GUESTS[(i - rivalDrivers.length) % GUESTS.length];
        return { file: rival.file, car: rival.name, driver: name, driverId: person.id, color: null };
      });
    document.body.style.overflow = 'hidden';
    frame.current?.focus();
    let wasFullscreen = Boolean(document.fullscreenElement);
    const onFullscreenChange = () => {
      if (document.fullscreenElement) wasFullscreen = true;
      else if (wasFullscreen) race.current?.setPaused(true);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);

    import('@/lib/race/game')
      .then(({ createRace }) =>
        createRace(
          host.current!,
          map.current!,
          {
            trackId: setup.track.id,
            title: setup.track.name,
            laps: setup.laps,
            weather: setup.weather,
            graphics: setup.graphics,
            rivalPace: setup.difficulty.rival,
            muted: setup.muted,
            racingLine: setup.racingLine,
            safetyCar: setup.safetyCar,
            onRacingLine: on => !dead && update({ racingLine: on }),
            autoGas: setup.autoGas,
            autoSteer: setup.autoSteer,
            onAutopilot: state => !dead && update(state),
            camera: setup.camera,
            onCamera: index => !dead && update({ camera: index }),
            signal: controller.signal,
            player: { file: setup.car.file, car: setup.car.name, driver: setup.driver.short, driverId: setup.driver.id, color: setup.color, stats: setup.car.stats },
            showDrivers: setup.showDriver,
            rivals,
            onProgress: (message, percent) => !dead && setLoading({ message, percent }),
            onHud: next => !dead && setHud(next),
          },
          () => dead,
        ),
      )
      .then(created => {
        if (!created) return;
        if (dead) created.dispose();
        else race.current = created;
      })
      .catch(error => {
        // Dibatalkan (keluar arena / efek dijalankan ulang): bukan kesalahan.
        if (dead || error?.name === 'AbortError') return;
        console.error(error);
        setFailed('Arena gagal dimuat. Pastikan browser mendukung WebGL, lalu coba lagi.');
      });

    return () => {
      dead = true;
      controller.abort();
      race.current?.dispose();
      race.current = null;
      document.body.style.overflow = '';
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [setup, portalTarget]);

  /** Tombol layar melepas fokus agar spasi/enter tidak menekannya lagi. */
  const press = (action: () => void) => (event: React.MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.blur();
    action();
  };
  const hold = (control: Control) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      race.current?.setControl(control, true);
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* jari sudah terangkat */ }
    },
    onPointerUp: () => race.current?.setControl(control, false),
    onPointerCancel: () => race.current?.setControl(control, false),
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  });
  // Setir layar / gyro: nilai analog langsung ke mesin balap (fungsi tetap agar sensor tidak dipasang ulang).
  const steerTo = useCallback((value: number | null) => race.current?.setSteer(value), []);
  // Baris pemain di klasemen selalu terlihat (digulir otomatis saat posisinya berubah).
  const standingsList = useRef<HTMLOListElement>(null);
  useEffect(() => {
    standingsList.current?.querySelector('.you')?.scrollIntoView({ block: 'nearest' });
  }, [hud?.position, standingsOpen]);
  // HP diputar atau bilah alamat browser muncul: tinggi kotak berubah, baris pemain digulir kembali ke dalam kotak.
  const standingsShown = !!hud;
  useEffect(() => {
    const list = standingsList.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => list.querySelector('.you')?.scrollIntoView({ block: 'nearest' }));
    watch.observe(list);
    return () => watch.disconnect();
  }, [standingsShown]);
  const toggleAutopilot = () => {
    const on = race.current?.toggleAutopilot();
    if (on !== undefined) update({ autoGas: on, autoSteer: on });
  };
  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else frame.current?.requestFullscreen().catch(() => {});
  };

  // Nama kamera muncul sebentar hanya saat kamera diganti (bukan saat balapan dimulai).
  const [cameraName, setCameraName] = useState<string | null>(null);
  const lastCamera = useRef<string | undefined>(undefined);
  useEffect(() => {
    const name = hud?.camera;
    if (!name) return;
    const changed = lastCamera.current !== undefined && lastCamera.current !== name;
    lastCamera.current = name;
    if (!changed) return;
    setCameraName(name);
    const timer = window.setTimeout(() => setCameraName(null), 1800);
    return () => window.clearTimeout(timer);
  }, [hud?.camera]);

  // Saat lanjut balapan, menu jeda berikutnya kembali ke daftar utama.
  useEffect(() => {
    if (!hud?.paused) setSettingsOpen(false);
  }, [hud?.paused]);

  // iPhone membuang gambar lapisan yang tidak pernah berubah saat memori grafis penuh atau layar diputar: angka HUD
  // muncul lagi karena terus digambar, tombolnya tidak. Tombol digambar ulang tiap detik, dan lapisannya dibuat baru
  // saat balapan mulai, HP diputar, atau halaman dibuka lagi (ditunda selama jari masih menekan).
  const playing = hud && !failed;
  const live = Boolean(playing && !hud?.paused);
  useEffect(() => {
    const box = hudBox.current;
    if (!box || !live || !window.matchMedia('(any-pointer: coarse)').matches) return;
    let timer = 0, waiting = false, touching = false;
    const rebuild = () => {
      if (touching) { waiting = true; return; }
      waiting = false;
      const parts = Array.from(box.querySelectorAll<HTMLElement>('.hud-touch, .hud-tools, .hud-standings-tab'));
      for (const part of parts) part.style.display = 'none';
      void box.offsetHeight;
      for (const part of parts) part.style.display = '';
    };
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(rebuild, 350); };
    const shown = () => { if (!document.hidden) soon(); };
    const touch = (event: TouchEvent) => { touching = event.touches.length > 0; if (!touching && waiting) soon(); };
    const beat = window.setInterval(() => { box.dataset.beat = box.dataset.beat === '1' ? '0' : '1'; }, 1000);
    soon();
    const touches = ['touchstart', 'touchend', 'touchcancel'] as const;
    for (const name of touches) window.addEventListener(name, touch, { passive: true, capture: true });
    for (const name of ['resize', 'orientationchange', 'pageshow']) window.addEventListener(name, soon);
    document.addEventListener('visibilitychange', shown);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(beat);
      for (const name of touches) window.removeEventListener(name, touch, { capture: true });
      for (const name of ['resize', 'orientationchange', 'pageshow']) window.removeEventListener(name, soon);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [live]);

  // F = layar penuh (tombolnya kini hanya ada di menu jeda).
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.code !== 'KeyF' || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else frame.current?.requestFullscreen().catch(() => {});
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  // Klasemen digambar ulang hanya saat datanya berubah (~4x per detik), bukan tiap pembaruan HUD.
  const standings = hud?.standings;
  const standingsLap = hud?.lap;
  const standingsPosition = hud?.position;
  const standingsView = useMemo(() => {
    if (!hud) return null;
    return (
          <aside className={`hud-standings ${standingsOpen ? 'open' : ''}`} aria-label="Klasemen">
            <div className="hud-standings-panel" aria-hidden={!standingsOpen}>
              <header>
                <span className="live"><i aria-hidden="true" />Klasemen</span>
                <span>Lap {hud.lap}<small>/{setup.laps}</small></span>
              </header>
              <ol ref={standingsList}>
                {hud.standings.map((row, i) => (
                  <li key={`${row.driver}-${row.car}`} className={`${row.you ? 'you' : ''} ${i < 3 ? `p${i + 1}` : ''}`} style={{ '--tag': tagColor(row.driver) } as React.CSSProperties}>
                    <b>{i + 1}</b>
                    <i aria-hidden="true" />
                    <span><bdi data-no-translate>{row.driver}</bdi>{row.you && <em>Kamu</em>}<small>{row.car}</small></span>
                    <time>{i === 0 ? (row.finished ? 'Finis' : 'Leader') : gapText(row.gap)}</time>
                  </li>
                ))}
              </ol>
            </div>
            <button className="hud-standings-tab" aria-expanded={standingsOpen} aria-label={standingsOpen ? 'Tutup klasemen' : 'Buka klasemen'}
              onClick={press(() => update({ standingsOpen: !standingsOpen }))}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d={standingsOpen ? 'M10 3 L5 8 L10 13' : 'M6 3 L11 8 L6 13'} /></svg>
              <em>{standingsOpen ? 'Tutup' : `P${hud.position} · Klasemen`}</em>
            </button>
          </aside>);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standings, standingsLap, standingsPosition, standingsOpen, Boolean(hud)]);

  const rpm = hud?.rpm ?? 0;
  const redline = rpm > 0.95 && hud?.gear !== 'N';

  if (!portalTarget) return null;

  return createPortal((
    <div className="arena" ref={frame} tabIndex={-1} role="application" aria-label={`Balapan di ${setup.track.name}`}>
      {/* Ketuk layar saat tur pembuka: langsung ke grid. */}
      <div className="arena-view" ref={host} onPointerDown={() => hud?.touring && race.current?.skipIntro()} />

      <div className={`hud ${playing ? '' : 'hud-hidden'}`} ref={hudBox}>
        <div className={`hud-card hud-place ${hud?.position === 1 ? 'leader' : ''}`}>
          <div className="hud-pos">
            <span>Posisi</span>
            <b>{hud?.position ?? '-'}<small>/{hud?.total ?? '-'}</small></b>
          </div>
          <div className="hud-lap">
            <span>Lap</span>
            <b>{hud?.lap ?? '-'}<small>/{setup.laps}</small></b>
            <div className="hud-lap-bar" aria-hidden="true">
              {Array.from({ length: setup.laps }, (_, i) => {
                const lap = hud?.lap ?? 1;
                const fill = hud?.phase === 'finished' || i + 1 < lap ? 1 : i + 1 === lap ? hud?.lapProgress ?? 0 : 0;
                return <i key={i}><em style={{ transform: `scaleX(${fill})` }} /></i>;
              })}
            </div>
          </div>
        </div>

        {/* Selisih waktu ke mobil di depan dan di belakang. */}
        {hud && hud.phase !== 'countdown' && (
          <div className="hud-gaps" aria-label="Selisih waktu">
            <div className={`hud-gap ahead ${hud.position === 1 ? 'lead' : ''}`}>
              <em>{hud.position === 1 ? 'Memimpin' : <><i>Depan · </i>P{hud.position - 1}</>}</em>
              <span>{hud.position === 1 ? 'Kamu di depan' : hud.standings[hud.position - 2]?.driver}</span>
              <b>{hud.position === 1 ? 'P1' : gapText(hud.gapAhead)}</b>
            </div>
            {hud.position < hud.total && (
              <div className="hud-gap behind">
                <em><i>Belakang · </i>P{hud.position + 1}</em>
                <span>{hud.standings[hud.position]?.driver}</span>
                <b>{gapText(hud.gapBehind).replace('+', '−')}</b>
              </div>
            )}
          </div>
        )}

        {standingsView}

        <div className="hud-right">
          <dl className="hud-card hud-times">
            <div className="current"><dt>Lap ini</dt><dd>{clock(hud?.lapTime ?? 0)}</dd></div>
            <div className="best"><dt>Terbaik</dt><dd>{hud?.bestLap ? clock(hud.bestLap) : '–:––.–––'}</dd></div>
            <div><dt>Total</dt><dd>{clock(hud?.raceTime ?? 0)}</dd></div>
          </dl>
          <figure className="hud-card hud-minimap">
            <figcaption>{setup.track.name}</figcaption>
            <canvas className="hud-map" ref={map} aria-label="Peta sirkuit" />
          </figure>
        </div>

        <div className="hud-center" aria-live="polite">
          {hud?.touring && (
            <div className="hud-tour">
              <small>Tur sirkuit</small>
              <b>{setup.track.name}</b>
              <span>{setup.track.country} · {setup.track.length} · {setup.laps} lap</span>
              <p className="hud-hint">Ketuk layar atau tekan tombol apa saja untuk lewati</p>
            </div>
          )}
          {hud && !hud.touring && (hud.phase === 'countdown' || (hud.phase === 'racing' && hud.lightColor === 'green')) && (
            <div className="start-lights" aria-label={`Lampu start ${hud.lightColor}`}>
              {[1, 2, 3, 4, 5].map(n => (
                <i key={n} className={hud.lightColor === 'red' ? (n <= hud.lights ? 'on red' : '') : hud.lightColor === 'off' ? '' : `on ${hud.lightColor}`} />
              ))}
            </div>
          )}
          {hud?.phase === 'countdown' && !hud.touring && (
            <>
              <p className="hud-hint">{hud.lightColor === 'yellow' ? 'Siap…' : 'Mulai saat lampu hijau'}</p>
            </>
          )}
          {hud?.safety && hud.phase === 'racing' && (
            <div className={`hud-safety ${hud.safety}`} role="status">
              <i className="hud-flag" aria-hidden="true" />
              <span>
                <b data-no-translate={hud.safety !== 'green' || undefined}>{hud.safety === 'green' ? 'Bendera hijau' : 'Safety car'}</b>
                <small>{hud.safety === 'out' ? 'Dilarang menyalip' : hud.safety === 'in' ? 'Masuk putaran ini' : 'Balapan lanjut'}</small>
              </span>
            </div>
          )}
          {hud?.go && <strong className="hud-go">GO!</strong>}
          {hud?.wrongWay && <strong className="hud-warning">Arah terbalik</strong>}
          {hud?.brakeNow && !hud.wrongWay && <strong className="hud-brake">Rem!</strong>}
        </div>

        <div className={`hud-shift ${redline ? 'flash' : ''}`} aria-hidden="true">
          {SHIFT_LIGHTS.map((light, i) => <i key={i} className={`${light.color} ${rpm >= light.at ? 'on' : ''}`} />)}
        </div>

        <div className={`hud-speed ${redline ? 'redline' : ''}`}>
          <svg viewBox="0 0 220 220" aria-hidden="true">
            <defs>
              <linearGradient id="rpm-gold" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0" stopColor="#8f6d3a" />
                <stop offset=".55" stopColor="#d7b472" />
                <stop offset="1" stopColor="#f6e5bd" />
              </linearGradient>
            </defs>
            <circle className="dial" cx="110" cy="110" r="108" />
            <circle className="dial-inner" cx="110" cy="110" r="70" />
            <path className="arc-track" d={ARC} pathLength={100} />
            <path className="arc-red" d={ARC} pathLength={100} strokeDasharray="12 100" strokeDashoffset={-88} />
            <path className="arc-glow" d={ARC} pathLength={100} strokeDasharray={`${Math.max(0.5, rpm * 100)} 100`} />
            <path className="arc-value" d={ARC} pathLength={100} strokeDasharray={`${Math.max(0.5, rpm * 100)} 100`} />
            {TICKS.map((tick, i) => (
              <line key={i} x1={tick.from.x} y1={tick.from.y} x2={tick.to.x} y2={tick.to.y} className={tick.zone} />
            ))}
          </svg>
          <div className="hud-kmh"><b>{hud?.speed ?? 0}</b><span>km/jam</span></div>
          <div className="hud-gear"><span>Gigi</span><b>{hud?.gear ?? 'N'}</b></div>
        </div>

        {/* Tombol pengaturan disembunyikan saat balapan (ada di menu jeda / Esc). Hanya layar sentuh yang
            mendapat tombol jeda kecil karena tidak punya tombol Esc. */}
        <div className="hud-tools">
          <button className="hud-tool-touch" aria-label={`Kamera: ${hud?.camera ?? ''}`} onClick={press(() => race.current?.cycleCamera())}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
          </button>
          <button className={`hud-tool-touch auto ${hud?.autoGas || hud?.autoSteer ? 'on' : ''}`} aria-pressed={Boolean(hud?.autoGas && hud?.autoSteer)} aria-label="Autopilot" onClick={press(toggleAutopilot)}>AUTO</button>
          <button className="hud-tool-touch" aria-label="Jeda" onClick={press(() => race.current?.setPaused(true))}>❚❚</button>
        </div>

        {(hud?.autoGas || hud?.autoSteer) && hud.phase !== 'finished' && (
          <p className="hud-autopilot" aria-live="polite">
            <i aria-hidden="true" /> Autopilot <b>{hud.autoGas && hud.autoSteer ? 'gas + kemudi' : hud.autoGas ? 'gas' : 'kemudi'}</b>
          </p>
        )}
        {cameraName && <p className="hud-camera" key={cameraName}>{cameraName}</p>}
        {padNote && !cameraName && <p className="hud-camera pad-note">Controller tersambung</p>}

        <div className="hud-touch">
          {steerMode === 'setir' ? (
            <div className="steer-slot"><ScreenWheel onSteer={steerTo} /></div>
          ) : steerMode === 'gyro' ? (
            <div className="steer-slot"><GyroSteer onSteer={steerTo} active={Boolean(playing && !hud?.paused)} /></div>
          ) : (
            <div><button aria-label="Belok kiri" {...hold('left')}>◀</button><button aria-label="Belok kanan" {...hold('right')}>▶</button></div>
          )}
          <div><button className="brake" {...hold('brake')}>Rem</button><button className="gas" {...hold('gas')}>Gas</button></div>
        </div>
      </div>

      {(!playing || failed) && (
        <div className="arena-loading">
          <div>
            <p className="eyebrow">{setup.track.country} <span>/</span> {setup.track.length} <span>/</span> {setup.laps} lap <span>/</span> {setup.difficulty.label}</p>
            <h2>{setup.track.name}</h2>
            {failed ? (
              <p role="alert">{failed}</p>
            ) : (
              <>
                <div className="arena-progress"><i style={{ width: `${loading.percent}%` }} /></div>
                <p role="status">{loading.message}… {loading.percent}%</p>
                {padConnected ? <PadKeys className="loading-keys" /> : <div className="loading-keys" aria-label="Kontrol">
                  <span><kbd>W</kbd><kbd>↑</kbd> Gas</span>
                  <span><kbd>S</kbd><kbd>↓</kbd> Rem</span>
                  <span><kbd>A</kbd><kbd>D</kbd> Kemudi</span>
                  <span><kbd>C</kbd> Kamera / POV</span>
                  <span><kbd>O</kbd> Autopilot</span>
                  <span><kbd>R</kbd> Kembali ke lintasan</span>
                  <span><kbd>Esc</kbd> Jeda</span>
                </div>}
              </>
            )}
            <button className="button ghost" onClick={onExit}>Batal</button>
          </div>
        </div>
      )}

      {hud?.paused && (
        <div className="arena-panel" role="dialog" aria-label={settingsOpen ? 'Pengaturan' : 'Jeda'}>
          {settingsOpen ? (
            <div className="arena-sheet">
              <header className="arena-sheet-head">
                <div>
                  <p className="eyebrow">{setup.track.name} · Jeda</p>
                  <h2>Pengaturan</h2>
                </div>
                <button className="arena-sheet-close" onClick={press(() => setSettingsOpen(false))} aria-label="Tutup pengaturan">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </header>
              <div className="arena-sheet-body">
                <section className="arena-sheet-col">
                  <h3>Kamera</h3>
                  <button className="arena-camera" onClick={press(() => race.current?.cycleCamera())}>
                    <Icon d="M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
                    <span><b>{hud.camera}</b><small>Ganti sudut kamera</small></span>
                    <em>Ganti</em><kbd>C</kbd>
                  </button>
                  <p className="arena-tip">Klik-tahan lalu geser layar untuk melihat sekeliling mobil, sampai ke depan.</p>
                  <h3>Controller <small>{padConnected ? '(tersambung)' : '(PS4, PS5, Xbox)'}</small></h3>
                  {!padConnected && <p className="arena-tip">Sambungkan lewat kabel USB atau Bluetooth, lalu tekan tombol apa saja di controller.</p>}
                  <PadKeys className="arena-pad" />
                  <h3>Cara mengemudi <small>(layar sentuh)</small></h3>
                  <div className="arena-steer">
                    <SteerPicker value={steerMode} onChange={mode => update({ steerMode: mode })} compact />
                  </div>
                </section>
                <section className="arena-sheet-col">
                  <h3>Bantuan</h3>
                  <div className="arena-settings">
                    <Toggle on={hud.autoGas} icon="M5 18l7-12 7 12M8.5 12h7" title="Autopilot gas" hint="Gas dan rem otomatis"
                      onClick={press(() => { const on = race.current?.toggleAutoGas(); if (on !== undefined) update({ autoGas: on }); })} />
                    <Toggle on={hud.autoSteer} icon="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3.5 11h5.6M14.9 11h5.6M12 15v6" title="Autopilot kemudi" hint="Belok mengikuti jalur"
                      onClick={press(() => { const on = race.current?.toggleAutoSteer(); if (on !== undefined) update({ autoSteer: on }); })} />
                    <Toggle on={hud.assist} icon="M12 3l7 3v6c0 4.4-3 7.8-7 9-4-1.2-7-4.6-7-9V6zM9 12l2 2 4-4" title="Bantuan kemudi" hint="Menjaga mobil tetap stabil"
                      onClick={press(() => race.current?.toggleAssist())} />
                    <Toggle on={hud.racingLine} icon="M7 21l3-18M17 21l-3-18M12 17v-2M12 11V9M12 5V4" title="Jalur hijau" hint="Panah garis balap" keyName="G"
                      onClick={press(() => { const on = race.current?.toggleRacingLine(); if (on !== undefined) update({ racingLine: on }); })} />
                    <Toggle on={hud.safetyCar} icon="M4 16v-3l2-5h12l2 5v3zM4 16v2M20 16v2M9 8V5h6v3M7 13h.01M17 13h.01" title="Safety car" hint="Keluar saat tabrakan besar"
                      onClick={press(() => { const on = race.current?.toggleSafetyCar(); if (on !== undefined) update({ safetyCar: on }); })} />
                  </div>
                  <h3>Suara & layar</h3>
                  <div className="arena-settings">
                    <Toggle on={!hud.muted} icon="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" title="Suara mesin" hint="Raungan mobil" keyName="M"
                      onClick={press(() => { const muted = race.current?.toggleMuted(); if (muted !== undefined) update({ sound: !muted }); })} />
                    <button className="arena-toggle plain" onClick={press(() => update({ language: language === 'id' ? 'en' : 'id' }))}>
                      <Icon d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3.5 9h17M3.5 15h17M12 3c2.5 2.6 3.6 5.6 3.6 9s-1.1 6.4-3.6 9c-2.5-2.6-3.6-5.6-3.6-9s1.1-6.4 3.6-9z" />
                      <span><b>Bahasa</b><small data-no-translate>{language === 'id' ? 'Bahasa Indonesia' : 'English'}</small></span>
                      <em className="arena-lang" data-no-translate>{language.toUpperCase()}</em>
                    </button>
                    <button className="arena-toggle plain" onClick={press(fullscreen)}>
                      <Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                      <span><b>Layar penuh</b><small>Masuk atau keluar</small></span>
                      <kbd>F</kbd>
                    </button>
                  </div>
                </section>
              </div>
              <footer className="arena-sheet-foot">
                <p className="arena-note">Autopilot tetap bisa diambil alih: tekan Gas/Rem atau belok kapan saja. <kbd>O</kbd> menyalakan atau mematikan keduanya.</p>
                <button className="button primary" autoFocus onClick={press(() => setSettingsOpen(false))}>Kembali</button>
              </footer>
            </div>
          ) : (
            <div>
              <p className="eyebrow">{setup.track.name}</p>
              <h2>Jeda</h2>
              <button className="button primary" autoFocus onClick={press(() => race.current?.setPaused(false))}>Lanjutkan</button>
              <button className="button ghost" onClick={press(() => setSettingsOpen(true))}>Pengaturan</button>
              <button className="button ghost" onClick={press(() => race.current?.restart())}>Ulangi balapan</button>
              <button className="button ghost" onClick={onExit}>Keluar dari arena</button>
            </div>
          )}
        </div>
      )}

      {hud?.results && (
        <div className="arena-panel results" role="dialog" aria-label="Hasil balapan">
          <div>
            <PodiumViewer drivers={hud.results.slice(0, 3).map(result => driverById(result.driverId))} />
            <div className="results-info">
            <p className="eyebrow">Finis <span>/</span> {setup.track.name}</p>
            <h2>{hud.position === 1 ? 'Juara 1!' : `Posisi ${hud.position}`}</h2>
            <ol>
              {hud.results.map((result, i) => (
                <li key={`${result.driver}-${result.car}`} className={result.you ? 'you' : ''}>
                  <b>{i + 1}</b>
                  <span><i className="result-name"><bdi data-no-translate>{result.driver}</bdi>{result.you && ' · Kamu'}</i><small>{result.car}</small></span>
                  <time>{clock(result.time)}</time>
                </li>
              ))}
            </ol>
            {hud.bestLap && <p>Lap terbaikmu {clock(hud.bestLap)}</p>}
            <button className="button primary" onClick={press(() => race.current?.restart())}>Balapan lagi</button>
            <button className="button ghost" onClick={onExit}>Kembali ke grid</button>
            </div>
          </div>
        </div>
      )}
    </div>
  ), portalTarget);
}

function Icon({ d }: { d: string }) {
  return <i className="arena-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={d} /></svg></i>;
}

function Toggle({ on, icon, title, hint, keyName, onClick }: {
  on: boolean; icon: string; title: string; hint: string; keyName?: string;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button className="arena-toggle" aria-pressed={on} onClick={onClick}>
      <Icon d={icon} />
      <span><b>{title}</b><small>{hint}</small></span>
      {keyName && <kbd>{keyName}</kbd>}
      <em className="arena-switch" aria-hidden="true"><i /></em>
    </button>
  );
}
