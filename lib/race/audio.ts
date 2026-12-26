/* Suara balapan: mesin tiap mobil, disintesis dari denyut pembakaran tiap silinder (engine-worklet.js)
   lalu diwarnai resonansi knalpot, dan letupan knalpot saat mengerem. Mulus di semua rpm: tanpa loop rekaman.
   Suara tambahan (ban, angin, kerikil, gesekan, benturan, turbo, gema, bunyi lampu start, hujan)
   sengaja tidak ada: yang terdengar saat balapan murni suara mesin dan knalpot mobil balap. */
import type { EngineSound } from './engine-sounds';

export type Voice = {
  /** rpm dan gas 0..1; level = kekerasan karena jarak 0..1; pan -1 (kiri)..1 (kanan). */
  set(rpm: number, throttle: number, level?: number, pan?: number): void;
  /** Pindah gigi: naik = tenaga terputus sesaat; turun gigi dibiarkan halus. */
  shift(up?: boolean): void;
  /** Letupan knalpot saat mengerem: kekuatan 0..1, level dan pan seperti `set`. */
  pop(strength: number, level?: number, pan?: number): void;
};

/** Keadaan mobil pemain untuk suara jalan: kecepatan 0..1, selip ban 0..1, di luar aspal, gesekan dinding 0..1. */
export type RoadState = { speed: number; slip: number; offroad: boolean; scrape: number };

/** Jenis benturan: dinding beton/pembatas atau bodi mobil lain. */
export type ImpactKind = 'wall' | 'car';

const silent: Voice = { set() {}, shift() {}, pop() {} };
const unit = (value: number) => Math.max(0, Math.min(1, value));

/** Jenis mesin: jumlah silinder, rpm langsam dan garis merah, resonansi bodi dan serak knalpot. */
const ENGINES: Record<string, { cylinders: number; idle: number; redline: number; body: number; rasp: number; noise: number; volume: number }> = {
  'classic-v12': { cylinders: 12, idle: 900, redline: 7800, body: 210, rasp: 2300, noise: 0.24, volume: 0.95 },
  v12: { cylinders: 12, idle: 1000, redline: 9300, body: 240, rasp: 2700, noise: 0.18, volume: 0.95 },
  'flatplane-v8': { cylinders: 8, idle: 1000, redline: 9000, body: 200, rasp: 2500, noise: 0.2, volume: 1 },
  'twin-turbo-v8': { cylinders: 8, idle: 950, redline: 8300, body: 170, rasp: 2100, noise: 0.13, volume: 1 },
  'koenigsegg-v8': { cylinders: 8, idle: 900, redline: 8500, body: 150, rasp: 1900, noise: 0.15, volume: 1.05 },
  w16: { cylinders: 16, idle: 800, redline: 6900, body: 120, rasp: 1500, noise: 0.1, volume: 1.1 },
  f1: { cylinders: 6, idle: 3000, redline: 12500, body: 320, rasp: 3200, noise: 0.16, volume: 0.9 },
};

export function createAudio(_rain: boolean) {
  let context: AudioContext | null = null;
  try {
    // 'balanced': buffer sedikit lebih besar dari 'interactive', jadi suara tidak putus-putus/pecah saat laptop
    // sedang sibuk menggambar balapan (gas ditahan lama = mesin meraung terus tanpa jeda).
    context = new AudioContext({ latencyHint: 'balanced' });
  } catch {
    return {
      voice: (_: EngineSound, __?: boolean): Voice => silent,
      road(_: RoadState) {}, impact(_: number, __: ImpactKind, ___?: number) {}, setView(_: boolean) {},
      beep(_: number, __?: number) {}, setMuted(_: boolean) {}, resume() {}, close() {},
    };
  }
  const audio = context;
  // Langsung coba berjalan: pemain sudah menekan tombol mulai balapan, jadi browser biasanya mengizinkan.
  audio.resume().catch(() => {});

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
  // Ruang kepala: mesin masuk ke kompresor jauh di bawah batasnya. Dulu raungan gas penuh di rpm tinggi
  // terus-menerus menekan pembatas sampai gelombang bass ikut terpotong (terdengar pecah/rusak bila gas ditahan lama).
  const trim = gainNode(0.55);
  // Perekat campuran lalu pembatas puncak yang lambat dan lembut: banyak mesin berbunyi bersamaan tanpa pecah.
  const glue = audio.createDynamicsCompressor();
  glue.threshold.value = -16;
  glue.knee.value = 14;
  glue.ratio.value = 2.5;
  glue.attack.value = 0.02;
  glue.release.value = 0.35;
  const limiter = audio.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 4;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.005;
  limiter.release.value = 0.3;
  const makeup = gainNode(1.35);
  master.connect(trim).connect(glue).connect(limiter).connect(makeup).connect(audio.destination);

  // Semua suara mobil lewat filter "sudut pandang": kamera kokpit meredam nada tinggi dan menebalkan bass.
  const view = filter('lowpass', 20000, 0, 0.5);
  const viewBass = filter('lowshelf', 160, 0);
  const mix = gainNode(1);
  mix.connect(view).connect(viewBass);
  viewBass.connect(master);

  let closed = false;
  // Mesin sintetis (public/audio/engine-worklet.js): dimuat sekali, semua mobil memakainya.
  const engineReady: Promise<boolean> = audio.audioWorklet
    ? audio.audioWorklet.addModule('/audio/engine-worklet.js?v=2').then(() => true, () => false)
    : Promise.resolve(false);

  /* ---------- Letupan knalpot ---------- */
  // Dibuat sekali saat memuat. Tiap letupan = beberapa ledakan kecil dalam ~15 ms yang menggetarkan pipa knalpot
  // (empat resonansi), semburan gas, lalu gema pendek dari sekitar: tanpa nada sinus, supaya tidak terdengar buatan.
  const POPS = 12;
  const popBuffers = Array.from({ length: POPS }, (_, kind) => {
    const rate = audio.sampleRate;
    const big = kind / (POPS - 1); // 0 = retakan kecil, 1 = ledakan besar
    const size = Math.ceil(rate * (0.2 + 0.16 * big));
    const buffer = audio.createBuffer(1, size, rate);
    const data = buffer.getChannelData(0);
    const spread = 0.94 + Math.random() * 0.12;
    const pipes = [[150 - 40 * big, 26, 1.5 + big], [340 - 60 * big, 48, 1.1], [820, 130, 0.6], [1900, 380, 0.34 - 0.12 * big]].map(([hz, width, gain]) => {
      const decay = Math.exp((-Math.PI * width) / rate);
      return { a: 2 * decay * Math.cos((2 * Math.PI * hz * spread) / rate), b: decay * decay, gain: gain * (1 - decay), y1: 0, y2: 0 };
    });
    const blasts = Array.from({ length: 2 + Math.floor(Math.random() * 3) }, (_, k) => ({ at: k ? Math.random() * 0.016 : 0, power: k ? 0.3 + Math.random() * 0.5 : 1, wide: 0.0011 + 0.0016 * big }));
    let gas = 0, room = 0, floor = 0, peak = 0;
    for (let i = 0; i < size; i++) {
      const t = i / rate;
      const white = Math.random() * 2 - 1;
      let push = 0;
      for (const { at, power, wide } of blasts) if (t >= at) push += power * Math.exp((at - t) / wide) * (0.62 + 0.38 * white);
      let value = 0;
      for (const pipe of pipes) {
        const y = push + pipe.a * pipe.y1 - pipe.b * pipe.y2;
        pipe.y2 = pipe.y1;
        pipe.y1 = y;
        value += y * pipe.gain;
      }
      gas += (white - gas) * 0.3;
      room += (white - room) * 0.075;
      value += push * 0.3 + gas * 0.5 * Math.exp(-t / (0.011 + 0.012 * big)) + room * 0.85 * (1 - Math.exp(-t / 0.006)) * Math.exp(-t / (0.045 + 0.04 * big));
      // Buang tekanan statis, lalu jenuhkan lembut seperti knalpot sungguhan.
      floor += (value - floor) * 0.006;
      value = Math.tanh((value - floor) * 1.25) * Math.min(1, t / 0.0004) * Math.min(1, (size - i) / (rate * 0.05));
      data[i] = value;
      peak = Math.max(peak, Math.abs(value));
    }
    for (let i = 0; i < size; i++) data[i] *= 0.9 / peak;
    return buffer;
  });
  let popping = 0;

  let inside = false;

  return {
    /** Satu mesin. detail = mobil pemain: rantai resonansi knalpot lengkap. */
    voice(sound: EngineSound, detail = false): Voice {
      const spec = ENGINES[sound.loop] ?? ENGINES['twin-turbo-v8'];
      const output = gainNode();
      const panner = audio.createStereoPanner();
      // Resonansi knalpot dan bodi: frekuensinya tetap (panjang pipa), jadi warna suara berubah alami
      // saat nada mesin naik melewatinya, seperti mobil sungguhan.
      const bass = filter('lowshelf', 140, 2 + sound.bass);
      // Bodi lebih tebal: dentuman rendah yang terasa di dada.
      const body = filter('peaking', spec.body, 6.5, 0.9);
      const throat = filter('peaking', sound.tone, Math.min(7, 2 + sound.bite), 1.1);
      const rasp = filter('peaking', spec.rasp, 0, 1.3);
      const muffler = filter('lowpass', 1500, 0, 0.6);
      const floor = filter('highpass', 32, 0, 0.7);
      const chain: AudioNode[] = detail ? [bass, body, throat, rasp, muffler, floor] : [bass, throat, muffler, floor];
      chain.reduce((from, to) => from.connect(to));
      chain[chain.length - 1].connect(output).connect(panner).connect(mix);

      let node: AudioWorkletNode | null = null;
      let rpmParam: AudioParam | null = null;
      let gasParam: AudioParam | null = null;
      engineReady.then(ok => {
        if (!ok || closed) return;
        node = new AudioWorkletNode(audio, 'engine-synth', {
          numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
          processorOptions: {
            cylinders: spec.cylinders,
            // Lebih sangar: derau pembakaran (serak) sedikit lebih tebal, ledakan lebih tajam, knalpot lebih jenuh.
            noise: spec.noise * 1.35 * (detail ? 1 : 0.7),
            rough: sound.rough ?? 0.22,
            edge: sound.edge ?? 1,
            drive: sound.drive ?? 1.8,
          },
        });
        rpmParam = node.parameters.get('rpm') ?? null;
        gasParam = node.parameters.get('throttle') ?? null;
        node.connect(chain[0]);
      });

      let lastTime = audio.currentTime;
      let asleep = false;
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
          lastTime = now;
          // Lawan yang tak terdengar: mesin sintesisnya ditidurkan (banyak mobil di grid tetap ringan).
          const quiet = !detail && level < 0.002;
          if (node && quiet !== asleep) {
            asleep = quiet;
            node.port.postMessage({ sleep: quiet });
          }
          if (quiet) return;
          const r = unit((rpm - 0.08) / 0.92);
          const gas = unit(throttle);
          const idleRpm = sound.idleRpm ?? spec.idle;
          const engineRpm = idleRpm + ((sound.redline ?? spec.redline) - idleRpm) * r;
          // Worklet sendiri menghaluskan rpm dan gas per sampel; di sini cukup dikirim apa adanya.
          if (rpmParam) glide(rpmParam, engineRpm, now, 0.012, 4);
          if (gasParam) glide(gasParam, gas, now, 0.02, 0.01);
          // Mobil jauh terdengar lebih redam, seperti aslinya.
          const distance = detail ? 1 : 0.35 + 0.65 * Math.sqrt(unit(level * 2));
          const open = Math.min(9000, sound.bright);
          glide(muffler.frequency, (900 + (open - 900) * (0.3 + r * 0.35 + gas * 0.35)) * distance, now, 0.06, 12);
          if (detail) glide(rasp.gain, gas * (1.5 + r * 4), now, 0.08, 0.05);
          // Gas penuh lebih keras dan penuh; gas lepas lebih pelan tapi tetap terdengar (tanpa letupan).
          glide(output.gain, 0.75 * spec.volume * sound.volume * level * (0.52 + gas * 0.3 + r * 0.18), now, 0.06, 0.002);
          glide(panner.pan, Math.max(-1, Math.min(1, pan)), now, 0.1, 0.01);
        },
        // Pindah gigi terdengar dari turunnya rpm saja: tidak ada potongan suara atau letupan tambahan.
        shift() {},
        pop(strength, level = 1, pan = 0) {
          if (closed || audio.state !== 'running' || popping > 14 || level < 0.01) return;
          const force = unit(strength);
          const source = audio.createBufferSource();
          source.buffer = popBuffers[Math.min(POPS - 1, Math.floor((force * 0.75 + Math.random() * 0.25) * POPS))];
          source.playbackRate.value = 0.86 + Math.random() * 0.34;
          const tone = filter('lowpass', (1500 + 4200 * force) * (detail ? 1 : 0.4 + 0.6 * Math.sqrt(unit(level * 2))));
          const gain = gainNode((detail ? 0.54 : 0.7) * level * (0.3 + 0.7 * force));
          const side = audio.createStereoPanner();
          side.pan.value = Math.max(-1, Math.min(1, pan + (Math.random() - 0.5) * 0.12));
          source.connect(tone).connect(gain).connect(side).connect(mix);
          popping++;
          source.onended = () => { popping--; side.disconnect(); };
          source.start();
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
      viewBass.gain.setTargetAtTime(cabin ? 3.5 : 0, now, 0.12);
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
