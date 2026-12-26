'use client';

import { useEffect, useRef } from 'react';
import { useGame } from './game-state';

const MUSIC_START_SECONDS = 37;
const VOLUME = 0.28;

/** Layar pembuka masih membunyikan raungan mesin (components/app-splash.tsx): musik menunggu. */
const engineHolds = () => document.documentElement.dataset.engine !== undefined;

export default function MenuMusic() {
  const { music: enabled, raceLoaded } = useGame();
  const player = useRef<HTMLAudioElement | null>(null);
  const musicEnabled = useRef(enabled);
  const raceIsLoaded = useRef(raceLoaded);

  useEffect(() => {
    musicEnabled.current = enabled;
    raceIsLoaded.current = raceLoaded;
  }, [enabled, raceLoaded]);

  useEffect(() => {
    const music = new Audio('/audio/danza-kuduro.mp3');
    music.loop = false;
    music.volume = VOLUME;
    music.preload = 'auto';
    player.current = music;

    const seekToMusicStart = () => {
      if (music.duration > MUSIC_START_SECONDS) music.currentTime = MUSIC_START_SECONDS;
    };
    const replayFromMusicStart = () => {
      seekToMusicStart();
      if (musicEnabled.current && !raceIsLoaded.current) void music.play().catch(() => {});
    };
    music.addEventListener('loadedmetadata', seekToMusicStart, { once: true });
    music.addEventListener('ended', replayFromMusicStart);

    // Izin memutar hanya didapat dari sentuhan (di HP: saat jari diangkat). Selama mesin pembuka meraung
    // musik diputar bisu dulu, lalu dibunyikan perlahan dari awal lagunya.
    const unlockPlayback = () => {
      if (!musicEnabled.current || raceIsLoaded.current || !music.paused) return;
      music.muted = engineHolds();
      void music.play().catch(() => {});
    };
    const gestures = ['pointerdown', 'pointerup', 'click', 'keydown'] as const;
    for (const type of gestures) document.addEventListener(type, unlockPlayback);

    let fade = 0;
    const engineDone = () => {
      if (!musicEnabled.current || raceIsLoaded.current) return;
      seekToMusicStart();
      music.muted = false;
      const started = performance.now();
      const rise = () => {
        const t = Math.min(1, (performance.now() - started) / 1600);
        music.volume = VOLUME * t * t;
        fade = t < 1 ? requestAnimationFrame(rise) : 0;
      };
      rise();
      if (music.paused) void music.play().catch(() => {});
    };
    window.addEventListener('apex-engine-done', engineDone);

    return () => {
      for (const type of gestures) document.removeEventListener(type, unlockPlayback);
      window.removeEventListener('apex-engine-done', engineDone);
      cancelAnimationFrame(fade);
      music.removeEventListener('loadedmetadata', seekToMusicStart);
      music.removeEventListener('ended', replayFromMusicStart);
      music.pause();
      music.src = '';
      player.current = null;
    };
    // This audio instance is created once; current settings are read from refs.
  }, []);

  useEffect(() => {
    const music = player.current;
    if (!music) return;
    if (enabled && !raceLoaded) {
      music.muted = engineHolds();
      void music.play().catch(() => {});
    } else music.pause();
  }, [enabled, raceLoaded]);

  return null;
}
