/* Suara balapan: mesin berlapis tiap mobil (rekaman + harmonik + turbo + letupan knalpot),
   ban, angin, kerikil, gesekan dinding, gema ruang, lampu start, dan hujan. */
import type { EngineSound } from './engine-sounds';

export type Voice = {
  /** rpm dan gas 0..1; level = kekerasan karena jarak 0..1; pan -1 (kiri)..1 (kanan). */
  set(rpm: number, throttle: number, level?: number, pan?: number): void;
  /** Pindah gigi: naik = tenaga terputus sesaat, turun = hentakan gas (blip). */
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

export function createAudio(rain: boolean) {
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
  const rate = audio.sampleRate;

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

  // Gema ruang pendek (tribun, dinding pembatas): respons impuls dibuat sekali.
  const reverb = audio.createConvolver();
  const impulse = audio.createBuffer(2, Math.floor(rate * 1.5), rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      const early = t < 0.09 && Math.random() < 0.004 ? 2.5 : 1;
      data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 4.2) * early * 0.5;
    }
  }
  reverb.buffer = impulse;
  const reverbSend = gainNode(0.16);
  reverbSend.connect(filter('lowpass', 4200)).connect(reverb).connect(master);

  // Semua suara mobil lewat filter "sudut pandang": kamera kokpit meredam nada tinggi dan menebalkan bass.
  const view = filter('lowpass', 20000, 0, 0.5);
  const viewBass = filter('lowshelf', 160, 0);
  const mix = gainNode(1);
  mix.connect(view).connect(viewBass);
  viewBass.connect(master);
  viewBass.connect(reverbSend);

  /* ---------- Bahan bersama ---------- */
  const noise = audio.createBuffer(1, rate * 2, rate);
  {
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  // Saturasi tipis: cukup menghangatkan, tidak sampai pecah/kasar.
  const saturation = softClip(1.12);
  const noiseSource = (loop = true) => {
    const source = audio.createBufferSource();
    source.buffer = noise;
    source.loop = loop;
    return source;
  };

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

  if (rain) {
    const source = noiseSource();
    const high = filter('highpass', 2500);
    const gain = gainNode(0.03);
    source.connect(high).connect(gain).connect(master);
    source.start();
  }

  /** Satu letupan knalpot: dentum rendah yang bulat + sedikit derau teredam (bukan "tek" yang tajam). */
  const pop = (target: AudioNode, at: number, strength: number) => {
    const source = noiseSource(false);
    const band = filter('bandpass', 380 + Math.random() * 900, 0, 0.6 + Math.random() * 0.4);
    const soften = filter('lowpass', 2200, 0, 0.5);
    const envelope = gainNode(0);
    const decay = 0.04 + Math.random() * 0.05;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(strength * 0.75, at + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.0008, at + decay);
    source.connect(band).connect(soften).connect(envelope).connect(target);
    source.start(at, Math.random() * 1.8, decay + 0.03);
    const thump = audio.createOscillator();
    thump.frequency.setValueAtTime(75 + Math.random() * 45, at);
    thump.frequency.exponentialRampToValueAtTime(42, at + 0.08);
    const body = gainNode(0);
    body.gain.setValueAtTime(0, at);
    body.gain.linearRampToValueAtTime(strength, at + 0.005);
    body.gain.exponentialRampToValueAtTime(0.0008, at + 0.1);
    thump.connect(body).connect(target);
    thump.start(at);
    thump.stop(at + 0.12);
  };

  /** Desis katup buang turbo ("pssh") yang lembut; flutter = beberapa hembusan pendek khas turbo besar. */
  const blowOff = (target: AudioNode, at: number, strength: number, flutter: boolean) => {
    const source = noiseSource(false);
    const high = filter('highpass', 700);
    const band = filter('bandpass', 1700 + Math.random() * 600, 0, 0.5);
    const soften = filter('lowpass', 4200, 0, 0.5);
    const envelope = gainNode(0);
    envelope.gain.setValueAtTime(0, at);
    if (flutter) {
      for (let k = 0; k < 6; k++) {
        const t = at + k * 0.05;
        const peak = strength * Math.pow(0.72, k);
        envelope.gain.linearRampToValueAtTime(peak, t + 0.012);
        envelope.gain.linearRampToValueAtTime(peak * 0.3, t + 0.042);
      }
      envelope.gain.linearRampToValueAtTime(0, at + 0.4);
    } else {
      envelope.gain.linearRampToValueAtTime(strength, at + 0.025);
      envelope.gain.exponentialRampToValueAtTime(0.0008, at + 0.42);
    }
    source.connect(high).connect(band).connect(soften).connect(envelope).connect(target);
    source.start(at, Math.random(), 0.5);
  };

  /** Benturan: dentum bodi, remuk logam/serat karbon, dan dentingan pecahan. strength 0..1. */
  const crash = (target: AudioNode, at: number, strength: number, kind: ImpactKind) => {
    const s = unit(strength);
    // dentum rendah: massa mobil menghantam
    const thump = audio.createOscillator();
    thump.frequency.setValueAtTime(kind === 'wall' ? 95 : 120, at);
    thump.frequency.exponentialRampToValueAtTime(38, at + 0.22);
    const thumpGain = gainNode(0);
    thumpGain.gain.setValueAtTime(0, at);
    thumpGain.gain.linearRampToValueAtTime(0.55 * s, at + 0.006);
    thumpGain.gain.exponentialRampToValueAtTime(0.0008, at + 0.3);
    thump.connect(thumpGain).connect(target);
    thump.start(at);
    thump.stop(at + 0.32);
    // remuk: derau lebar yang cepat hilang
    const crunch = noiseSource(false);
    const crunchBand = filter('bandpass', kind === 'wall' ? 900 : 1300, 0, 0.7);
    const crunchSoft = filter('lowpass', 5200, 0, 0.5);
    const crunchGain = gainNode(0);
    const length = 0.12 + s * 0.22;
    crunchGain.gain.setValueAtTime(0, at);
    crunchGain.gain.linearRampToValueAtTime(0.42 * s, at + 0.004);
    crunchGain.gain.exponentialRampToValueAtTime(0.0008, at + length);
    crunch.connect(crunchBand).connect(crunchSoft).connect(crunchGain).connect(target);
    crunch.start(at, Math.random() * 1.6, length + 0.05);
    // dentingan logam: dua nada pendek yang tidak harmonis
    for (const [frequency, level] of [[480 + Math.random() * 160, 0.08], [1130 + Math.random() * 260, 0.05]] as const) {
      const ring = audio.createOscillator();
      ring.type = 'triangle';
      ring.frequency.value = frequency;
      const ringGain = gainNode(0);
      ringGain.gain.setValueAtTime(0, at);
      ringGain.gain.linearRampToValueAtTime(level * s, at + 0.003);
      ringGain.gain.exponentialRampToValueAtTime(0.0006, at + 0.18 + s * 0.2);
      ring.connect(ringGain).connect(target);
      ring.start(at);
      ring.stop(at + 0.42);
    }
    // pecahan kecil berjatuhan sesudahnya (hanya benturan keras)
    if (s > 0.45) {
      for (let k = 0; k < 4; k++) {
        const t = at + 0.07 + Math.random() * 0.35;
        const bit = noiseSource(false);
        const bitBand = filter('bandpass', 2600 + Math.random() * 2200, 0, 4);
        const bitGain = gainNode(0);
        bitGain.gain.setValueAtTime(0, t);
        bitGain.gain.linearRampToValueAtTime(0.06 * s, t + 0.002);
        bitGain.gain.exponentialRampToValueAtTime(0.0006, t + 0.05);
        bit.connect(bitBand).connect(bitGain).connect(target);
        bit.start(t, Math.random() * 1.8, 0.08);
      }
    }
  };
  // Benturan melewati panner sendiri supaya terdengar dari sisi yang tertabrak.
  const impactPan = audio.createStereoPanner();
  const impactBus = gainNode(1);
  impactBus.connect(impactPan).connect(mix);
  let lastImpact = 0;

  /* ---------- Suara jalan (mobil pemain) ---------- */
  let roadNodes: null | {
    wind: GainNode; windBand: BiquadFilterNode; rumble: GainNode; gravel: GainNode;
    squeal: GainNode; squealTone: OscillatorNode; scrape: GainNode;
  } = null;
  const makeRoad = () => {
    const loop = (chain: AudioNode[], gain: GainNode) => {
      const source = noiseSource();
      let node: AudioNode = source;
      for (const next of chain) node = node.connect(next);
      node.connect(gain).connect(mix);
      source.start(0, Math.random() * 1.8);
      return gain;
    };
    const windBand = filter('bandpass', 700, 0, 0.5);
    const wind = loop([windBand], gainNode());
    const rumble = loop([filter('lowpass', 130, 0, 1.2)], gainNode());
    const gravel = loop([filter('bandpass', 1300, 0, 0.6), filter('highshelf', 3000, -6)], gainNode());
    // Decit ban: nada bergetar + pita derau sempit.
    const squeal = gainNode();
    const squealTone = audio.createOscillator();
    squealTone.type = 'triangle';
    squealTone.frequency.value = 860;
    const wobble = audio.createOscillator();
    wobble.frequency.value = 9;
    const wobbleDepth = gainNode(45);
    wobble.connect(wobbleDepth).connect(squealTone.frequency);
    const toneGain = gainNode(0.35);
    squealTone.connect(filter('bandpass', 900, 0, 2)).connect(toneGain).connect(squeal);
    loop([filter('bandpass', 1150, 0, 7), filter('peaking', 2100, 8, 4)], squeal);
    squeal.connect(mix);
    squealTone.start();
    wobble.start();
    // Gesekan bodi ke dinding: gerusan berat, bukan desis tinggi.
    const scrape = loop([filter('bandpass', 1500, 0, 0.9), filter('peaking', 420, 5, 1), filter('lowpass', 4200, 0, 0.5)], gainNode());
    return { wind, windBand, rumble, gravel, squeal, squealTone, scrape };
  };

  let inside = false;

  return {
    /** Satu mesin. detail = mobil pemain: lapisan harmonik, turbo, dan letupan lengkap. */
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
      // Letupan dan turbo tidak ikut terputus saat pindah gigi.
      const extras = gainNode(1);
      extras.connect(panner);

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

      // Turbo: siulan halus yang naik bersama tekanan, ditambah desis udara yang lebar dan teredam.
      let turbo: null | { whistle: OscillatorNode; whistleGain: GainNode; hiss: GainNode; band: BiquadFilterNode } = null;
      if (detail && sound.turbo > 0) {
        const whistle = audio.createOscillator();
        whistle.frequency.value = 1400;
        const whistleGain = gainNode();
        whistle.connect(whistleGain).connect(extras);
        const source = noiseSource();
        const band = filter('bandpass', 2000, 0, 1.1);
        const hiss = gainNode();
        source.connect(band).connect(filter('lowpass', 5000, 0, 0.5)).connect(hiss).connect(extras);
        whistle.start();
        source.start(0, Math.random() * 1.8);
        turbo = { whistle, whistleGain, hiss, band };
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
      let lastGas = 0;
      let lastRpm = 0;
      let loudness = 1;
      let boost = 0;
      let crackleUntil = 0;
      let crackle = 0;
      let shiftUntil = 0;
      let blipUntil = 0;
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
          const blip = now < blipUntil ? 1 : 0;
          const load = Math.max(gas, blip * 0.8);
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
          glide(extras.gain, sound.volume * level, now, 0.08, 0.002);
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

          // Turbo: tekanan naik pelan saat gas, turun cepat saat dilepas.
          if (turbo) {
            const wanted = gas * unit((r - 0.2) / 0.6);
            boost += (wanted - boost) * Math.min(1, dt / (wanted > boost ? 0.5 : 0.09));
            glide(turbo.whistle.frequency, 1100 + boost * 1900 + r * 500, now, 0.08, 8);
            glide(turbo.band.frequency, 1600 + boost * 1800, now, 0.08, 12);
            glide(turbo.whistleGain.gain, sound.turbo * 0.0075 * boost * boost, now, 0.08, 0.0003);
            glide(turbo.hiss.gain, sound.turbo * 0.03 * boost, now, 0.08, 0.0008);
          }

          // Gas dilepas di putaran tinggi: katup buang turbo, lalu letupan knalpot.
          if (lastGas > 0.7 && gas < 0.3 && lastRpm > 0.5) {
            if (turbo && boost > 0.35) blowOff(extras, now + 0.01, sound.turbo * 0.14 * boost, sound.turbo >= 0.85);
            if (sound.pops > 0 && detail) {
              crackleUntil = now + 0.35 + lastRpm * 0.5;
              crackle = sound.pops * lastRpm;
            }
          }
          if (now < crackleUntil && gas < 0.3) {
            const left = (crackleUntil - now) / 0.85;
            if (Math.random() < dt * 9 * left) pop(extras, now + Math.random() * 0.02, crackle * (0.06 + Math.random() * 0.1));
          }
          lastGas = gas;
          lastRpm = r;
        },
        shift(up = true) {
          const now = audio.currentTime;
          cut.gain.cancelScheduledValues(now);
          sent.delete(cut.gain);
          const near = detail || loudness > 0.18;
          if (up) {
            // Tenaga terputus sesaat, lalu satu letupan kecil dari knalpot.
            shiftUntil = now + 0.11;
            cut.gain.setTargetAtTime(0.35, now, 0.015);
            cut.gain.setTargetAtTime(1, now + 0.07, 0.03);
            if (sound.pops > 0.3 && lastRpm > 0.75 && near) pop(extras, now + 0.04, sound.pops * 0.16);
          } else {
            // Turun gigi: hentakan gas singkat (rev-match) dan satu letupan.
            blipUntil = now + 0.14;
            if (sound.pops > 0 && near) pop(extras, now + 0.12, sound.pops * 0.12);
          }
        },
      };
    },
    /** Ban, angin, gemuruh jalan, kerikil, dan gesekan dinding untuk mobil pemain. */
    road(state: RoadState) {
      if (closed) return;
      roadNodes ??= makeRoad();
      const now = audio.currentTime;
      const speed = unit(state.speed);
      roadNodes.wind.gain.setTargetAtTime(0.1 * Math.pow(speed, 2.2), now, 0.1);
      roadNodes.windBand.frequency.setTargetAtTime(450 + speed * 1100, now, 0.1);
      roadNodes.rumble.gain.setTargetAtTime((state.offroad ? 0.22 : 0.07) * Math.pow(speed, 0.7), now, 0.08);
      roadNodes.gravel.gain.setTargetAtTime(state.offroad ? 0.2 * unit(speed * 4) : 0, now, 0.05);
      const slip = unit(state.slip) * (state.offroad ? 0.2 : 1);
      roadNodes.squeal.gain.setTargetAtTime(0.22 * Math.pow(slip, 1.4), now, 0.05);
      roadNodes.squealTone.frequency.setTargetAtTime(780 + speed * 220 + slip * 120, now, 0.1);
      roadNodes.scrape.gain.setTargetAtTime(0.26 * unit(state.scrape), now, 0.03);
    },
    /** Suara benturan: strength 0..1, pan -1 (kiri)..1 (kanan). Benturan beruntun digabung. */
    impact(strength: number, kind: ImpactKind, pan = 0) {
      if (closed || strength < 0.04) return;
      const now = audio.currentTime;
      if (now - lastImpact < 0.09) return;
      lastImpact = now;
      impactPan.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      crash(impactBus, now + 0.005, strength, kind);
    },
    /** Kamera di dalam kabin: suara luar teredam, bass mesin terasa. */
    setView(cabin: boolean) {
      if (cabin === inside) return;
      inside = cabin;
      const now = audio.currentTime;
      view.frequency.setTargetAtTime(cabin ? 3800 : 20000, now, 0.12);
      viewBass.gain.setTargetAtTime(cabin ? 5 : 0, now, 0.12);
    },
    beep(frequency: number, duration = 0.18) {
      const now = audio.currentTime;
      const gain = gainNode(0);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      gain.connect(master);
      for (const [type, multiple, level] of [['sine', 1, 1], ['triangle', 2, 0.25]] as const) {
        const oscillator = audio.createOscillator();
        oscillator.type = type;
        oscillator.frequency.value = frequency * multiple;
        const part = gainNode(level);
        oscillator.connect(part).connect(gain);
        oscillator.start(now);
        oscillator.stop(now + duration + 0.02);
      }
    },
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
