'use client';

/* Komentator balapan: membaca keadaan HUD dan mengomentari momen penting (start, menyalip, disalip, memimpin,
   lap baru, lap terakhir, lap tercepat, finis). Suara memakai Web Speech API (bahasa Indonesia bila tersedia),
   teksnya juga tampil sebagai teks berjalan di layar, jadi tetap terbaca bila perangkat tidak punya suara. */
import { useEffect, useRef, useState } from 'react';
import type { Hud } from '@/lib/race/game';

type Line = { id: number; text: string; tone: 'info' | 'good' | 'bad' | 'hot' };

const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];
const ordinal = (n: number) => `P${n}`;
const lapTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m ? `${m} menit ${s.toFixed(1).replace('.', ',')} detik` : `${s.toFixed(1).replace('.', ',')} detik`;
};

function voiceFor(synth: SpeechSynthesis) {
  const voices = synth.getVoices();
  return voices.find(v => /^id(-|_|$)/i.test(v.lang)) ?? voices.find(v => /indonesia/i.test(v.name)) ?? null;
}

export function useCommentator(hud: Hud | null, enabled: boolean, info: { track: string; laps: number }) {
  const [line, setLine] = useState<Line | null>(null);
  const memory = useRef({
    welcomed: false, lights: false, started: false, position: 0, stable: 0, said: 0, lap: 0, best: null as number | null,
    finished: false, wrong: 0, pressure: 0, chase: 0, lead: false, candidate: 0, since: 0, count: 0,
  });
  const queue = useRef<{ text: string; tone: Line['tone']; urgent: boolean }[]>([]);
  const speaking = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

  const next = () => {
    if (speaking.current || !enabledRef.current) return;
    const item = queue.current.shift();
    if (!item) return;
    speaking.current = true;
    const id = ++memory.current.count;
    setLine({ id, text: item.text, tone: item.tone });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      speaking.current = false;
      if (timer.current) clearTimeout(timer.current);
      // Teks tetap tampil sebentar setelah selesai diucapkan.
      timer.current = setTimeout(() => {
        setLine(current => (current?.id === id ? null : current));
        next();
      }, 900);
    };
    // Cadangan bila suara tidak tersedia/tidak berbunyi: teks tampil sesuai panjangnya.
    const fallback = setTimeout(finish, 1400 + item.text.length * 60);
    if (synth) {
      try {
        const utter = new SpeechSynthesisUtterance(item.text);
        const voice = voiceFor(synth);
        if (voice) utter.voice = voice;
        utter.lang = voice?.lang ?? 'id-ID';
        utter.rate = item.urgent ? 1.18 : 1.08;
        utter.pitch = 1.05;
        utter.volume = 1;
        utter.onend = () => { clearTimeout(fallback); finish(); };
        utter.onerror = () => { clearTimeout(fallback); finish(); };
        synth.speak(utter);
      } catch {
        /* teks saja */
      }
    }
  };

  const say = (text: string, tone: Line['tone'] = 'info', urgent = false) => {
    if (!enabledRef.current) return;
    if (urgent) {
      // Momen penting menggantikan antrean komentar biasa yang belum terucap.
      queue.current = queue.current.filter(item => item.urgent).slice(-1);
    } else if (queue.current.length >= 2) return;
    queue.current.push({ text, tone, urgent });
    next();
  };

  // Matikan suara saat komentator dimatikan, saat jeda, dan saat keluar dari arena.
  const paused = hud?.paused ?? false;
  useEffect(() => {
    if (enabled && !paused) {
      synth?.resume();
      return;
    }
    queue.current = [];
    synth?.cancel();
    speaking.current = false;
    setLine(null);
  }, [enabled, paused, synth]);
  useEffect(() => () => {
    synth?.cancel();
    if (timer.current) clearTimeout(timer.current);
  }, [synth]);
  // Daftar suara di Chrome dimuat belakangan.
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
    const total = hud.total;

    if (!m.welcomed && hud.phase === 'countdown') {
      m.welcomed = true;
      say(pick([
        `Selamat datang di ${info.track}! ${total} pembalap siap bertarung dalam ${info.laps} lap.`,
        `Halo pemirsa, kita berada di ${info.track}. ${total} mobil sudah di grid, ${info.laps} lap menanti!`,
      ]), 'info');
    }
    if (!m.lights && hud.phase === 'countdown' && !hud.touring && hud.lights >= 1) {
      m.lights = true;
      say(pick(['Lampu mulai menyala... bersiap!', 'Semua mata tertuju ke lampu start...']), 'info', true);
    }
    if (!m.started && hud.phase === 'racing' && hud.lightColor === 'green') {
      m.started = true;
      m.position = hud.position;
      m.candidate = hud.position;
      m.lap = hud.lap;
      m.since = now;
      say(pick(['Dan balapan dimulai!', 'Lampu padam, ayo pergi!', 'Start! Semua mobil melesat!']), 'hot', true);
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
        if (gained && m.position === 1) {
          m.lead = true;
          say(pick(['Luar biasa! Kamu sekarang memimpin balapan!', 'Menyalip untuk memimpin! Kamu di posisi pertama!']), 'hot', true);
        } else if (gained) {
          say(pick([
            `Menyalip! Naik ke ${ordinal(m.position)}.`,
            `Manuver bersih, sekarang ${ordinal(m.position)}!`,
            `${from - m.position > 1 ? `Melewati ${from - m.position} mobil sekaligus` : 'Satu lawan terlewati'}, kamu ${ordinal(m.position)}.`,
          ]), 'good');
        } else {
          if (from === 1) m.lead = false;
          say(pick([
            from === 1 ? 'Kehilangan pimpinan! Kamu turun ke posisi dua.' : `Disalip! Turun ke ${ordinal(m.position)}.`,
            `Lawan lewat, kamu sekarang ${ordinal(m.position)}. Balas!`,
          ]), 'bad');
        }
      }
      if (hud.lap !== m.lap && hud.lap > m.lap) {
        m.lap = hud.lap;
        if (hud.lap === info.laps && info.laps > 1) {
          say(pick([`Lap terakhir! Kamu di ${ordinal(hud.position)}, habiskan semuanya!`, 'Bendera putih, ini lap terakhir!']), 'hot', true);
        } else if (hud.lap > 1) {
          say(`Lap ${hud.lap} dari ${info.laps}. Posisi ${ordinal(hud.position)}.`, 'info');
        }
      }
      if (hud.bestLap !== null && (m.best === null || hud.bestLap < m.best - 0.01)) {
        const first = m.best === null;
        m.best = hud.bestLap;
        if (!first) say(`Lap tercepat pribadi! ${lapTime(hud.bestLap)}.`, 'good');
      }
      if (hud.wrongWay && now - m.wrong > 6) {
        m.wrong = now;
        say('Arah salah! Putar balik!', 'bad', true);
      }
      if (hud.gapBehind !== null && hud.gapBehind < 0.45 && now - m.pressure > 25 && now - m.since > 8) {
        m.pressure = now;
        say(pick(['Lawan menempel ketat di belakang!', 'Awas, ada yang mengintai di spionmu!']), 'info');
      }
      if (hud.gapAhead !== null && hud.gapAhead < 0.5 && now - m.chase > 25 && now - m.since > 8) {
        m.chase = now;
        say(pick(['Sudah dekat sekali, cari celah untuk menyalip!', 'Tinggal sedikit lagi, tekan terus!']), 'info');
      }
    }
    if (!m.finished && hud.phase === 'finished') {
      m.finished = true;
      const p = hud.position;
      say(p === 1
        ? pick(['Bendera kotak-kotak! Juara! Kemenangan yang luar biasa!', 'Dan pemenangnya adalah kamu! Juara di ' + info.track + '!'])
        : p <= 3
          ? `Garis finis! Podium, posisi ${p}! Balapan yang hebat.`
          : `Garis finis! Kamu finis di posisi ${p} dari ${total}.`, p <= 3 ? 'hot' : 'info', true);
    }
  });

  // Balapan diulang: mulai lagi dari awal.
  useEffect(() => {
    if (hud?.phase === 'countdown' && memory.current.finished) {
      memory.current = { ...memory.current, welcomed: true, lights: false, started: false, finished: false, lap: 0, best: null, lead: false };
    }
  }, [hud?.phase]);

  return line;
}

export function CommentaryCaption({ line }: { line: Line | null }) {
  if (!line) return null;
  return (
    <div className={`hud-commentary ${line.tone}`} key={line.id} role="status" aria-live="polite">
      <i aria-hidden="true">
        <svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></svg>
      </i>
      <span><small>Komentator</small>{line.text}</span>
    </div>
  );
}
