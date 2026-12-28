'use client';

import type { Language } from '@/lib/i18n';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { applyDriverEdit, cleanDriverEdit, driverById, drivers, type DriverEdit } from '@/lib/drivers';
import { cars, difficultyById, LAP_CHOICES, RACER_CHOICES, paintColors, tracks, WEATHERS, type Difficulty } from '@/lib/game-data';

export type UpgradeStat = 'speed' | 'acceleration' | 'handling';
export type UpgradeLevels = Record<UpgradeStat, number>;

type Selection = {
  car: string;
  /** Cat disimpan per mobil agar pilihan satu mobil tidak mengubah mobil lain. */
  colors: Record<string, string>;
  track: number;
  sound: boolean;
  music: boolean;
  /** Jalur hijau: panah garis balap di aspal. */
  racingLine: boolean;
  /** Safety car keluar saat ada tabrakan besar. */
  safetyCar: boolean;
  upgrades: Record<string, UpgradeLevels>;
  /** Driver pilihan (lib/drivers.ts). */
  driver: string;
  /** Nama dan negara driver yang diganti pemain, per driver. */
  driverEdits: Record<string, DriverEdit>;
  /** Driver terlihat duduk di dalam mobil (garasi, menu, dan balapan). */
  showDriver: boolean;
  /** Autopilot: gas/rem otomatis mengikuti kecepatan garis balap (tombol gas/rem tetap mengambil alih). */
  autoGas: boolean;
  /** Autopilot: kemudi otomatis mengikuti garis balap (tombol belok tetap mengambil alih). */
  autoSteer: boolean;
  /** Sudut kamera balapan terakhir (indeks di lib/race/game.ts). */
  camera: number;
  /** Jumlah lap pilihan pemain; null = bawaan sirkuit. */
  laps: number | null;
  /** Cuaca pilihan pemain; null = bawaan sirkuit. */
  weather: string | null;
  /** Tingkat kesulitan lawan. */
  difficulty: Difficulty;
  /** Kualitas grafis balapan. */
  graphics: 'STANDAR' | 'ULTRA';
  /** Jumlah peserta balapan termasuk pemain (2-20). */
  racers: number;
  /** Cara mengemudi di layar sentuh: tombol kiri/kanan, setir di layar, atau memiringkan HP (gyro). */
  steerMode: SteerMode;
  /** Panel klasemen saat balapan terbuka. */
  standingsOpen: boolean;
  /** Bahasa menu dan teks. */
  language: Language;
};

export type SteerMode = 'tombol' | 'setir' | 'gyro';
const STEER_MODES: SteerMode[] = ['tombol', 'setir', 'gyro'];

const STORAGE_KEY = 'apex-selection-v1';
const MAX_UPGRADE_POINTS = 6;
const MAX_UPGRADE_LEVEL = 3;
const UPGRADE_AMOUNT = 4;
const STAT_KEYS: UpgradeStat[] = ['speed', 'acceleration', 'handling'];
const emptyUpgrades = (): UpgradeLevels => ({ speed: 0, acceleration: 0, handling: 0 });
const defaults: Selection = { car: cars[14].slug, colors: {}, track: tracks[0].id, sound: true, music: true, racingLine: true, safetyCar: true, upgrades: {}, driver: drivers[0].id, driverEdits: {}, showDriver: true, autoGas: false, autoSteer: false, camera: 0, laps: null, weather: null, difficulty: 'NORMAL', graphics: 'STANDAR', racers: 4, steerMode: 'tombol', standingsOpen: true, language: 'id' };

function readUpgrades(value: unknown): Record<string, UpgradeLevels> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, UpgradeLevels> = {};
  for (const car of cars) {
    const saved = (value as Record<string, unknown>)[car.slug];
    if (!saved || typeof saved !== 'object') continue;
    const levels = emptyUpgrades();
    let points = 0;
    for (const key of STAT_KEYS) {
      const raw = (saved as Record<string, unknown>)[key];
      const wanted = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(MAX_UPGRADE_LEVEL, Math.floor(raw))) : 0;
      const useful = Math.min(wanted, Math.floor((100 - car.stats[key]) / UPGRADE_AMOUNT));
      levels[key] = Math.min(useful, MAX_UPGRADE_POINTS - points);
      points += levels[key];
    }
    if (points) result[car.slug] = levels;
  }
  return result;
}

function readDriverEdits(value: unknown): Record<string, DriverEdit> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, DriverEdit> = {};
  for (const { id } of drivers) {
    const edit = cleanDriverEdit(id, (value as Record<string, unknown>)[id]);
    if (edit) result[id] = edit;
  }
  return result;
}

type GameState = ReturnType<typeof useSelection>;

function useSelection() {
  const [selection, setSelection] = useState<Selection>(defaults);
  // false sampai pilihan tersimpan terbaca, supaya model default tidak ikut dimuat percuma.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse((window.localStorage.getItem(STORAGE_KEY) ?? 'null').replace(/__www\.\w+\.com/g, ''));
      if (saved) {
        const colors: Record<string, string> = {};
        if (saved.colors && typeof saved.colors === 'object') {
          for (const item of cars) {
            const value = (saved.colors as Record<string, unknown>)[item.slug];
            if (paintColors.some(paint => paint.value === value)) colors[item.slug] = value as string;
          }
        } else if (paintColors.some(paint => paint.value === saved.color) && cars.some(c => c.slug === saved.car)) {
          // Migrasi pilihan warna lama: pertahankan warna pada mobil yang sedang dipilih.
          colors[saved.car] = saved.color;
        }
        setSelection({
          car: cars.some(c => c.slug === saved.car) ? saved.car : defaults.car,
          colors,
          track: tracks.some(t => t.id === saved.track) ? saved.track : defaults.track,
          sound: saved.sound !== false,
          music: saved.music !== false,
          racingLine: saved.racingLine !== false,
          safetyCar: saved.safetyCar !== false,
          upgrades: readUpgrades(saved.upgrades),
          driver: driverById(saved.driver).id,
          driverEdits: readDriverEdits(saved.driverEdits),
          showDriver: saved.showDriver !== false,
          autoGas: saved.autoGas === true,
          autoSteer: saved.autoSteer === true,
          camera: Number.isInteger(saved.camera) && saved.camera >= 0 && saved.camera < 8 ? saved.camera : 0,
          laps: (LAP_CHOICES as readonly number[]).includes(saved.laps) ? saved.laps : null,
          weather: WEATHERS.some(item => item.id === saved.weather) ? saved.weather : null,
          difficulty: difficultyById(saved.difficulty).id,
          graphics: saved.graphics === 'ULTRA' ? 'ULTRA' : 'STANDAR',
          racers: (RACER_CHOICES as readonly number[]).includes(saved.racers) ? saved.racers : defaults.racers,
          steerMode: STEER_MODES.includes(saved.steerMode) ? saved.steerMode : defaults.steerMode,
          standingsOpen: saved.standingsOpen !== false,
          language: saved.language === 'en' ? 'en' : 'id',
        });
      }
    } catch {
      // Penyimpanan diblokir atau datanya rusak: pakai pilihan default.
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
    } catch {
      // Pilihan tetap berlaku selama halaman terbuka.
    }
  }, [ready, selection]);

  // Mobil pilihan (dan driver) diolah di latar belakang sejak aplikasi dibuka: menu Mobil dan Balapan
  // menampilkannya seketika, seperti menu Driver.
  const warmFile = cars.find(c => c.slug === selection.car)?.file;
  useEffect(() => {
    if (!ready || !warmFile) return;
    const idle = (window as any).requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 300));
    const cancelIdle = (window as any).cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(() => {
      import('@/lib/car-stage').then(({ warmCarStage }) => warmCarStage(warmFile)).catch(() => {});
      if (selection.showDriver) import('@/lib/driver-model').then(({ loadDriverKit }) => loadDriverKit()).catch(() => {});
    }, { timeout: 1500 });
    return () => cancelIdle(handle);
  }, [ready, warmFile, selection.showDriver]);

  const update = useCallback((patch: Partial<Selection>) => setSelection(previous => ({ ...previous, ...patch })), []);
  const updateMusic = useCallback((music: boolean) => setSelection(previous => ({ ...previous, music })), []);
  const [raceLoaded, setRaceLoaded] = useState(false);
  const setRaceIsLoaded = useCallback((loaded: boolean) => setRaceLoaded(loaded), []);
  const updateColor = useCallback((color: string | null) => setSelection(previous => {
    const colors = { ...previous.colors };
    if (paintColors.some(paint => paint.value === color)) colors[previous.car] = color!;
    else delete colors[previous.car];
    return { ...previous, colors };
  }), []);
  const upgrade = useCallback((stat: UpgradeStat) => setSelection(previous => {
    const baseCar = cars.find(item => item.slug === previous.car)!;
    const levels = previous.upgrades[previous.car] ?? emptyUpgrades();
    const pointsUsed = STAT_KEYS.reduce((sum, key) => sum + levels[key], 0);
    if (pointsUsed >= MAX_UPGRADE_POINTS || levels[stat] >= MAX_UPGRADE_LEVEL || baseCar.stats[stat] + (levels[stat] + 1) * UPGRADE_AMOUNT > 100) return previous;
    return { ...previous, upgrades: { ...previous.upgrades, [previous.car]: { ...levels, [stat]: levels[stat] + 1 } } };
  }), []);
  const resetUpgrades = useCallback(() => setSelection(previous => {
    if (!previous.upgrades[previous.car]) return previous;
    const upgrades = { ...previous.upgrades };
    delete upgrades[previous.car];
    return { ...previous, upgrades };
  }), []);

  const renameDriver = useCallback((id: string, edit: DriverEdit) => setSelection(previous => {
    const driverEdits = { ...previous.driverEdits };
    const clean = cleanDriverEdit(id, edit);
    if (clean) driverEdits[id] = clean;
    else delete driverEdits[id];
    return { ...previous, driverEdits };
  }), []);
  // Semua driver dengan nama dan negara buatan pemain; objeknya tetap sama selama isinya tidak berubah.
  const driverList = useMemo(() => drivers.map(item => applyDriverEdit(item, selection.driverEdits[item.id])), [selection.driverEdits]);
  const driver = driverList.find(item => item.id === selection.driver) ?? driverList[0];

  const baseCar = cars.find(c => c.slug === selection.car)!;
  const upgradeLevels = selection.upgrades[selection.car] ?? emptyUpgrades();
  const car = {
    ...baseCar,
    stats: Object.fromEntries(STAT_KEYS.map(key => [key, Math.min(100, baseCar.stats[key] + upgradeLevels[key] * UPGRADE_AMOUNT)])) as typeof baseCar.stats,
  };
  const track = tracks.find(t => t.id === selection.track)!;
  const upgradePoints = MAX_UPGRADE_POINTS - STAT_KEYS.reduce((sum, key) => sum + upgradeLevels[key], 0);

  return useMemo(
    () => ({
      ready,
      car,
      color: selection.colors[selection.car] ?? null,
      track,
      /** Pengaturan balapan yang berlaku (pilihan pemain, atau bawaan sirkuit). */
      laps: selection.laps ?? track.laps,
      weather: selection.weather ?? track.weather,
      customLaps: selection.laps !== null,
      customWeather: selection.weather !== null,
      difficulty: difficultyById(selection.difficulty),
      graphics: selection.graphics,
      racers: selection.racers,
      steerMode: selection.steerMode,
      standingsOpen: selection.standingsOpen,
      language: selection.language,
      sound: selection.sound,
      music: selection.music,
      raceLoaded,
      racingLine: selection.racingLine,
      safetyCar: selection.safetyCar,
      driver,
      drivers: driverList,
      renameDriver,
      showDriver: selection.showDriver,
      autoGas: selection.autoGas,
      autoSteer: selection.autoSteer,
      camera: selection.camera,
      upgradeLevels,
      upgradePoints,
      upgrade,
      resetUpgrades,
      update,
      updateColor,
      updateMusic,
      setRaceLoaded: setRaceIsLoaded,
    }),
    [ready, selection, track, car, driver, driverList, renameDriver, upgradeLevels, upgradePoints, upgrade, resetUpgrades, update, updateColor, updateMusic, raceLoaded, setRaceIsLoaded],
  );
}

const Context = createContext<GameState | null>(null);

export function GameProvider({ children }: { children: React.ReactNode }) {
  return <Context.Provider value={useSelection()}>{children}</Context.Provider>;
}

export function useGame() {
  const state = useContext(Context);
  if (!state) throw new Error('useGame harus dipakai di dalam GameProvider');
  return state;
}
