'use client';

import { useEffect, useRef } from 'react';
import { useGame } from './game-state';

const MUSIC_START_SECONDS = 37;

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
    music.volume = 0.28;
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

    const unlockPlayback = (event: PointerEvent | KeyboardEvent) => {
      if (musicEnabled.current && !raceIsLoaded.current) void music.play().catch(() => {});
    };
    document.addEventListener('pointerdown', unlockPlayback);
    document.addEventListener('keydown', unlockPlayback);

    return () => {
      document.removeEventListener('pointerdown', unlockPlayback);
      document.removeEventListener('keydown', unlockPlayback);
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
    if (enabled && !raceLoaded) void music.play().catch(() => {});
    else music.pause();
  }, [enabled, raceLoaded]);

  return null;
}
