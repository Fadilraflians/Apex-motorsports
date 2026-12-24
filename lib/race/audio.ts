/* Suara balapan: hanya mesin tiap mobil (rekaman + lapisan harmonik) yang mengikuti rpm dan gas.
   Suara tambahan (ban, angin, kerikil, gesekan, benturan, turbo, gema, bunyi lampu start, hujan)
   sengaja tidak ada: yang terdengar saat balapan murni suara mesin mobil balap. */
import type { EngineSound } from './engine-sounds';

export type Voice = {
  /** rpm dan gas 0..1; level = kekerasan karena jarak 0..1; pan -1 (kiri)..1 (kanan). */
  set(rpm: number, throttle: number, level?: number, pan?: number): void;
  /** Pindah gigi: naik = tenaga terputus sesaat; turun gigi dibiarkan halus. */
  shift(up?: boolean): void;
};

/** Keadaan mobil pemain untuk suara jalan: kecepatan 0..1, selip ban 0..1, di luar aspal, gesekan dinding 0..1. */
export type RoadState = { speed: number; slip: number; offroad: boolean; scrape: number };

/** Jenis benturan: dinding beton/pembatas atau bodi mobil lain. */
export type ImpactKind = 'wall' | 'car';

const silent: Voice = { set() {}, shift() {} };
const unit = (value: number) => Math.max(0, Math.min(1, value));

/** Kurva saturasi lembut (tanh) untuk WaveShaper. */
const softClip = (drive: number) => {
  const curve = new Float32Array(2048);
  const norm = Math.tanh(drive);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
};

export function createAudio(_rain: boolean) {
  let context: AudioContext | null = null;
  try {
    context = new AudioContext({ latencyHint: 'interactive' });
  } catch {
    return {
      voice: (_: EngineSound, __?: boolean): Voice => silent,
      road(_: RoadState) {}, impact(_: number, __: ImpactKind, ___?: number) {}, setView(_: boolean) {},
      beep(_: number, __?: number) {}, setMuted(_: boolean) {}, resume() {}, close() {},
    };
  }
  const audio = context;

  const gainNode = (value = 0) => {
    const node = audio.createGain();
    node.gain.value = value;
    return node;
  };
  const filter = (type: BiquadFilterType, frequency: number, gain = 0, q = 0.7) => {
    const node = audio.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.gain.value = gain;
    node.Q.value = q;
    return node;
  };

  /* ---------- Bus utama ---------- */
  const master = gainNode(0);
  // Perekat campuran lalu pembatas puncak: banyak mesin berbunyi bersamaan tanpa pecah.
  const glue = audio.createDynamicsCompressor();
  glue.threshold.value = -18;
  glue.knee.value = 12;
  glue.ratio.value = 3;
  glue.attack.value = 0.01;
  glue.release.value = 0.2;
  const limiter = audio.createDynamicsCompressor();
  limiter.threshold.value = -4;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  master.connect(glue).connect(limiter).connect(audio.destination);

  // Semua suara mobil lewat filter "sudut pandang": kamera kokpit meredam nada tinggi dan menebalkan bass.
  const view = filter('lowpass', 20000, 0, 0.5);
  const viewBass = filter('lowshelf', 160, 0);
  const mix = gainNode(1);
  mix.connect(view).connect(viewBass);
  viewBass.connect(master);

  // Saturasi tipis: cukup menghangatkan, tidak sampai pecah/kasar.
  const saturation = softClip(1.12);

  let closed = false;
  const buffers = new Map<string, Promise<AudioBuffer>>();
  const loadLoop = (name: string) => {
    let buffer = buffers.get(name);
    if (!buffer) {
      buffer = fetch(`/audio/engines/${name}.wav`)
        .then(response => {
          if (!response.ok) throw new Error(`Suara mesin ${name} tidak tersedia`);
          return response.arrayBuffer();
        })
        .then(data => audio.decodeAudioData(data));
      buffers.set(name, buffer);
    }
    return buffer;
  };

  let inside = false;

  return {
    /** Satu mesin. detail = mobil pemain: dengan lapisan harmonik. */
    voice(sound: EngineSound, detail = false): Voice {
      const mainGain = gainNode();
      const idleGain = gainNode();
      const body = gainNode(1);
      const cut = gainNode(1);
      const output = gainNode();
      const panner = audio.createStereoPanner();
      const muffler = filter('lowpass', 900, 0, 0.5);
      const rasp = filter('highshelf', 3000, 0);
      const drive = audio.createWaveShaper();
      drive.curve = saturation;
      // Oversampling mencegah aliasing (desis "kresek" di nada tinggi) dari saturasi.
      drive.oversample = detail ? '4x' : '2x';
      mainGain.connect(body);
      idleGain.connect(body);
      body
        .connect(muffler)
        .connect(filter('lowshelf', 170, sound.bass))
        // Serak cukup ditonjolkan tipis: lebih dari ini terdengar sengau dan kasar.
        .connect(filter('peaking', sound.tone, Math.min(3.5, sound.bite * 0.6), 0.8))
        .connect(rasp)
        .connect(drive)
        .connect(filter('lowpass', detail ? 9500 : 7000, 0, 0.5))
        .connect(cut).connect(output).connect(panner).connect(mix);
      // Lapisan harmonik: dengung lembut yang selalu tepat mengikuti rpm (gelombang bulat, tanpa distorsi).
      let synth: null | { fundamental: OscillatorNode; sub: OscillatorNode; gain: GainNode; tone: BiquadFilterNode } = null;
      if (detail && sound.growl > 0) {
        const fundamental = audio.createOscillator();
        fundamental.type = 'triangle';
        const sub = audio.createOscillator();
        sub.type = 'sine';
        const jitter = audio.createOscillator();
        jitter.frequency.value = 5.1;
        const jitterDepth = gainNode(3);
        jitter.connect(jitterDepth);
        jitterDepth.connect(fundamental.detune);
        jitterDepth.connect(sub.detune);
        const tone = filter('lowpass', 900, 0, 0.5);
        const gain = gainNode();
        fundamental.connect(gainNode(0.6)).connect(tone);
        sub.connect(gainNode(0.55)).connect(tone);
        tone.connect(gain).connect(body);
        fundamental.start();
        sub.start();
        jitter.start();
        synth = { fundamental, sub, gain, tone };
      }

      let main: AudioBufferSourceNode | null = null;
      let idle: AudioBufferSourceNode | null = null;
      const start = async (name: string, target: AudioNode) => {
        const buffer = await loadLoop(name);
        if (closed) return null;
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(target);
        // Mulai di titik acak agar dua mobil bermesin sama tidak berbunyi serempak.
        source.start(0, Math.random() * buffer.duration);
        return source;
      };
      start(sound.loop, mainGain).then(source => { main = source; }).catch(() => {});
      start(sound.idle, idleGain).then(source => { idle = source; }).catch(() => {});

      let lastTime = audio.currentTime;
      let loudness = 1;
      let shiftUntil = 0;
      let limitedSince = 0;
      // Nilai terakhir tiap parameter: perubahan yang tidak terdengar tidak dikirim ke mesin audio.
      const sent = new Map<AudioParam, number>();
      const glide = (param: AudioParam, value: number, now: number, time: number, step: number) => {
        const last = sent.get(param);
        if (last !== undefined && Math.abs(value - last) < step) return;
        sent.set(param, value);
        param.setTargetAtTime(value, now, time);
      };

      return {
        set(rpm, throttle, level = 1, pan = 0) {
          const now = audio.currentTime;
          // Mesin lawan cukup diperbarui ~30 kali per detik (lebih ringan, tidak terdengar bedanya).
          if (!detail && now - lastTime < 0.03) return;
          const dt = Math.min(0.1, Math.max(0, now - lastTime));
          lastTime = now;
          const r = unit(rpm);
          const gas = unit(throttle);
          loudness = level;
          const presence = unit((r - 0.06) / 0.24);
          const load = gas;
          const pitch = sound.low + (sound.high - sound.low) * r;
          if (main) glide(main.playbackRate, pitch, now, 0.05, 0.0015);
          if (idle) glide(idle.playbackRate, sound.idlePitch * (0.9 + r * 1.3), now, 0.07, 0.002);
          // Gas terbuka: keras dan penuh; gas tertutup di putaran tinggi: lebih pelan, teredam (overrun).
          glide(mainGain.gain, presence * (0.38 + r * 0.24 + load * 0.34), now, 0.07, 0.004);
          glide(idleGain.gain, (1 - presence) * (0.7 + gas * 0.3), now, 0.08, 0.004);
          // Mobil jauh terdengar lebih redam, seperti aslinya. Knalpot tidak dibuka sampai melengking tajam.
          const distance = detail ? 1 : 0.35 + 0.65 * Math.sqrt(unit(level * 2));
          const bright = Math.min(8200, sound.bright * 0.82);
          glide(muffler.frequency, (650 + (bright - 650) * (0.12 + r * 0.33 + load * 0.55)) * distance, now, 0.08, 15);
          glide(rasp.gain, load * r * 2, now, 0.1, 0.05);
          glide(output.gain, 0.6 * sound.volume * level, now, 0.08, 0.002);
          glide(panner.pan, Math.max(-1, Math.min(1, pan)), now, 0.1, 0.01);

          if (synth) {
            const f = sound.hz * pitch;
            glide(synth.fundamental.frequency, f, now, 0.05, 0.3);
            glide(synth.sub.frequency, f / 2, now, 0.05, 0.15);
            glide(synth.tone.frequency, Math.min(2600, f * (1.4 + load * 1.6)), now, 0.08, 10);
            glide(synth.gain.gain, sound.growl * 0.11 * presence * (0.35 + load * 0.65), now, 0.08, 0.002);
          }

          // Pembatas putaran: hanya bila mesin benar-benar tertahan di garis merah (bukan sekejap
          // sebelum pindah gigi), dan denyutnya lembut, tidak memotong suara sampai "kresek".
          const atLimit = r > 0.992 && gas > 0.85;
          limitedSince = atLimit ? limitedSince + dt : 0;
          if (now > shiftUntil) {
            const limiting = limitedSince > 0.12;
            glide(cut.gain, limiting && Math.floor(now * 13) % 2 ? 0.62 : 1, now, limiting ? 0.012 : 0.03, 0.01);
          }
        },
        shift(up = true) {
          const now = audio.currentTime;
          cut.gain.cancelScheduledValues(now);
          sent.delete(cut.gain);
          const near = detail || loudness > 0.18;
          // Naik gigi: tenaga terputus sesaat. Turun gigi (saat mobil melambat) dibiarkan halus: hentakan gas
          // dan letupan di setiap gigi turun terdengar sebagai bunyi ganda yang berulang saat gas dilepas.
          if (up && near) {
            shiftUntil = now + 0.11;
            cut.gain.setTargetAtTime(0.55, now, 0.015);
            cut.gain.setTargetAtTime(1, now + 0.07, 0.03);
          }
        },
      };
    },
    /** Ban, angin, kerikil, gesekan dinding: sengaja tanpa suara (hanya mesin yang terdengar). */
    road(_: RoadState) {},
    /** Benturan: sengaja tanpa suara. */
    impact(_: number, __: ImpactKind, ___?: number) {},
    /** Kamera di dalam kabin: suara luar teredam, bass mesin terasa. */
    setView(cabin: boolean) {
      if (cabin === inside) return;
      inside = cabin;
      const now = audio.currentTime;
      view.frequency.setTargetAtTime(cabin ? 3800 : 20000, now, 0.12);
      viewBass.gain.setTargetAtTime(cabin ? 5 : 0, now, 0.12);
    },
    /** Bunyi lampu start: sengaja tanpa suara. */
    beep(_: number, __?: number) {},
    setMuted(muted: boolean) {
      master.gain.setTargetAtTime(muted ? 0 : 1, audio.currentTime, 0.05);
    },
    resume() {
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    },
    close() {
      closed = true;
      // Menutup konteks juga menghentikan semua sumber suara.
      audio.close().catch(() => {});
    },
  };
}
