/* Raungan mesin di layar pembuka: satu tarikan gas pendek dari rekaman mobil GT3
   (public/audio/gt3-race-engine-v2.mp3), diberi sedikit gema garasi lalu memudar saat gas dilepas.

   Browser melarang suara sebelum layar disentuh. `ready()` menjadi true begitu suara diizinkan: langsung di
   aplikasi terpasang, atau setelah sentuhan pertama (`unlock()` harus dipanggil dari sentuhan itu). */

const FILE = '/audio/gt3-race-engine-v2.mp3';
/** Bagian rekaman yang dipakai (detik): gas mulai naik, gas dilepas, selesai. */
const START = 0.18;
const LIFT = 2.66;
const END = 3.7;

export type EngineIntro = {
  ready(): boolean;
  unlock(): void;
  /** Memainkan tarikan gas; mengembalikan lama gas ditekan (detik). */
  play(): number;
  close(): void;
};

/** null: browser tidak punya Web Audio. */
export function createEngineIntro(): EngineIntro | null {
  const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  let audio: AudioContext;
  try {
    audio = new Context({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
  let clip: AudioBuffer | null = null;
  let closed = false;
  fetch(FILE)
    .then(response => response.arrayBuffer())
    .then(data => audio.decodeAudioData(data))
    .then(buffer => { clip = buffer; })
    .catch(() => {});

  /** Gema ruang garasi: derau yang meluruh cepat. */
  const room = () => {
    const length = Math.floor(audio.sampleRate * 0.9);
    const buffer = audio.createBuffer(2, length, audio.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let soft = 0;
      for (let i = 0; i < length; i++) {
        soft += ((Math.random() * 2 - 1) - soft) * 0.45;
        data[i] = soft * (1 - i / length) ** 3.2;
      }
    }
    const node = audio.createConvolver();
    node.buffer = buffer;
    return node;
  };

  return {
    ready: () => audio.state === 'running' && clip !== null,
    unlock() {
      if (!closed && audio.state !== 'running') audio.resume().catch(() => {});
    },
    play() {
      if (!clip || closed || audio.state !== 'running') return 0;
      const now = audio.currentTime + 0.02;
      const source = audio.createBufferSource();
      source.buffer = clip;
      const low = audio.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 130;
      low.gain.value = 3;
      // Mulai agak teredam lalu terbuka saat gas penuh, seperti katup gas yang membuka.
      const tone = audio.createBiquadFilter();
      tone.type = 'lowpass';
      tone.Q.value = 0.5;
      tone.frequency.setValueAtTime(1800, now);
      tone.frequency.exponentialRampToValueAtTime(8500, now + 0.9);
      const level = audio.createGain();
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(0.5, now + 0.06);
      level.gain.setValueAtTime(0.5, now + LIFT - START);
      level.gain.linearRampToValueAtTime(0, now + END - START);
      const echo = room();
      const wet = audio.createGain();
      wet.gain.value = 0.22;
      source.connect(low).connect(tone).connect(level);
      level.connect(audio.destination);
      level.connect(echo).connect(wet).connect(audio.destination);
      source.start(now, START, END - START);
      return LIFT - START;
    },
    close() {
      if (closed) return;
      closed = true;
      audio.close().catch(() => {});
    },
  };
}
