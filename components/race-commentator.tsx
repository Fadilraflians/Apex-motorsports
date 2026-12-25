'use client';

/* Komentator balapan (hanya suara, tanpa teks di layar): membaca keadaan HUD dan mengomentari momen penting
   (start, menyalip, disalip, memimpin, lap baru, lap terakhir, lap tercepat, finis) dalam bahasa pilihan.

   Suara: rekaman komentator pria (public/audio/commentary/{bahasa}/{kunci}.mp3, dibuat dengan
   scripts/generate_commentary.mjs) bila tersedia; jika tidak, suara pria dari browser (Web Speech API). */
import { useEffect, useRef } from 'react';
import type { Hud } from '@/lib/race/game';
import type { Language } from '@/lib/i18n';
import LINES from '@/lib/commentary-lines.json';

type Key = keyof typeof LINES.id;
const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];

/** Klip rekaman yang tersedia per bahasa (manifest.json), dimuat sekali. */
const manifests = new Map<Language, Promise<Set<string>>>();
const manifest = (language: Language) => {
  let found = manifests.get(language);
  if (!found) {
    found = fetch(`/audio/commentary/${language}/manifest.json`)
      .then(response => (response.ok ? response.json() : { keys: [] }))
      .then((data: { keys?: string[] }) => new Set(data.keys ?? []))
      .catch(() => new Set<string>());
    manifests.set(language, found);
  }
  return found;
};

/** Suara pria dari browser untuk bahasa itu (cadangan bila rekaman belum ada). */
function maleVoice(synth: SpeechSynthesis, language: Language) {
  const voices = synth.getVoices().filter(v => v.lang.toLowerCase().startsWith(language));
  const male = /ardi|andika|guy|ryan|thomas|george|daniel|david|mark|james|brian|christopher|eric|roger|male|pria/i;
  const voice = voices.find(v => male.test(v.name) && /natural|online|neural/i.test(v.name))
    ?? voices.find(v => male.test(v.name))
    ?? (language === 'en' ? synth.getVoices().find(v => /en-GB/i.test(v.lang) && male.test(v.name)) : undefined);
  return voice ? { voice, male: true } : { voice: voices[0] ?? null, male: false };
}

export function useCommentator(hud: Hud | null, enabled: boolean, info: { trackId: number; laps: number; language: Language }) {
  const memory = useRef({
    welcomed: false, lights: false, started: false, position: 0, stable: 0, said: 0, lap: 0, best: null as number | null,
    finished: false, wrong: 0, pressure: 0, chase: 0, candidate: 0, since: 0,
  });
  const queue = useRef<{ key: Key; urgent: boolean }[]>([]);
  const speaking = useRef(false);
  const current = useRef<HTMLAudioElement | null>(null);
  const live = useRef({ enabled, language: info.language });
  live.current = { enabled, language: info.language };
  const clips = useRef<Set<string>>(new Set());

  useEffect(() => {
    let dead = false;
    manifest(info.language).then(keys => { if (!dead) clips.current = keys; });
    return () => { dead = true; };
  }, [info.language]);

  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

  const stop = () => {
    queue.current = [];
    synth?.cancel();
    current.current?.pause();
    current.current = null;
    speaking.current = false;
  };

  const next = () => {
    if (speaking.current || !live.current.enabled) return;
    const item = queue.current.shift();
    if (!item) return;
    speaking.current = true;
    const language = live.current.language;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(fallback);
      speaking.current = false;
      current.current = null;
      setTimeout(next, 350);
    };
    const text = (LINES[language] as Record<string, string>)[item.key] ?? '';
    const fallback = setTimeout(finish, 2500 + text.length * 90);
    if (clips.current.has(item.key)) {
      const audio = new Audio(`/audio/commentary/${language}/${item.key}.mp3`);
      audio.volume = 1;
      audio.onended = finish;
      audio.onerror = finish;
      current.current = audio;
      audio.play().catch(finish);
      return;
    }
    if (!synth) return finish();
    try {
      const utter = new SpeechSynthesisUtterance(text);
      const { voice, male } = maleVoice(synth, language);
      if (voice) utter.voice = voice;
      utter.lang = voice?.lang ?? (language === 'en' ? 'en-GB' : 'id-ID');
      // Gaya komentator balap: cepat dan bersemangat; suara wanita diturunkan nadanya bila tak ada suara pria.
      utter.rate = item.urgent ? 1.2 : 1.1;
      utter.pitch = male ? 0.9 : 0.6;
      utter.volume = 1;
      utter.onend = finish;
      utter.onerror = finish;
      synth.speak(utter);
    } catch {
      finish();
    }
  };

  const say = (key: Key, urgent = false) => {
    if (!live.current.enabled) return;
    if (urgent) queue.current = queue.current.filter(item => item.urgent).slice(-1);
    else if (queue.current.length >= 2) return;
    queue.current.push({ key, urgent });
    next();
  };

  // Diam saat komentator dimatikan, saat jeda, dan saat keluar dari arena.
  const paused = hud?.paused ?? false;
  useEffect(() => {
    if (!enabled || paused) stop();
  }, [enabled, paused]);
  useEffect(() => stop, []);
  // Daftar suara browser dimuat belakangan.
  useEffect(() => {
    if (!synth) return;
    synth.getVoices();
    const load = () => synth.getVoices();
    synth.addEventListener?.('voiceschanged', load);
    return () => synth.removeEventListener?.('voiceschanged', load);
  }, [synth]);

  useEffect(() => {
    if (!hud || !enabled || hud.paused) return;
    const m = memory.current;
    const now = performance.now() / 1000;

    if (!m.welcomed && hud.phase === 'countdown') {
      m.welcomed = true;
      say(`welcome-${info.trackId}` as Key);
    }
    if (!m.lights && hud.phase === 'countdown' && !hud.touring && hud.lights >= 1) {
      m.lights = true;
      say(pick(['lights-1', 'lights-2'] as Key[]), true);
    }
    if (!m.started && hud.phase === 'racing' && hud.lightColor === 'green') {
      m.started = true;
      m.position = hud.position;
      m.candidate = hud.position;
      m.lap = hud.lap;
      m.since = now;
      say(pick(['start-1', 'start-2', 'start-3'] as Key[]), true);
      return;
    }
    if (hud.phase === 'racing') {
      // Posisi: tunggu stabil sebentar agar saling salip bolak-balik tidak dikomentari berkali-kali.
      if (hud.position !== m.candidate) {
        m.candidate = hud.position;
        m.stable = now;
      }
      if (m.candidate !== m.position && now - m.stable > 1.1 && now - m.said > 3.5) {
        const gained = m.candidate < m.position;
        const from = m.position;
        m.position = m.candidate;
        m.said = now;
        if (gained && m.position === 1) say(pick(['lead-1', 'lead-2'] as Key[]), true);
        else if (gained) say(Math.random() < 0.25 ? pick(['gain-a', 'gain-b'] as Key[]) : (`gain-${m.position}` as Key));
        else if (from === 1) say('lostlead', true);
        else say(`lose-${Math.min(20, m.position)}` as Key);
      }
      if (hud.lap > m.lap) {
        m.lap = hud.lap;
        if (hud.lap === info.laps && info.laps > 1) say(pick(['final-1', 'final-2'] as Key[]), true);
        else if (hud.lap > 1 && hud.lap <= 10) say(`lap-${hud.lap}` as Key);
      }
      if (hud.bestLap !== null && (m.best === null || hud.bestLap < m.best - 0.01)) {
        const first = m.best === null;
        m.best = hud.bestLap;
        if (!first) say('best');
      }
      if (hud.wrongWay && now - m.wrong > 6) {
        m.wrong = now;
        say('wrong', true);
      }
      if (hud.gapBehind !== null && hud.gapBehind < 0.45 && now - m.pressure > 25 && now - m.since > 8) {
        m.pressure = now;
        say(pick(['pressure-1', 'pressure-2'] as Key[]));
      }
      if (hud.gapAhead !== null && hud.gapAhead < 0.5 && now - m.chase > 25 && now - m.since > 8) {
        m.chase = now;
        say(pick(['chase-1', 'chase-2'] as Key[]));
      }
    }
    if (!m.finished && hud.phase === 'finished') {
      m.finished = true;
      const p = hud.position;
      say(p === 1 ? pick(['win-1', 'win-2'] as Key[]) : p <= 3 ? (`podium-${p}` as Key) : (`finish-${Math.min(20, p)}` as Key), true);
    }
  });

  // Balapan diulang: komentar start dan finis berlaku lagi.
  useEffect(() => {
    if (hud?.phase === 'countdown' && memory.current.finished) {
      memory.current = { ...memory.current, lights: false, started: false, finished: false, lap: 0, best: null };
    }
  }, [hud?.phase]);
}
