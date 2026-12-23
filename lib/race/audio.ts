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
      road(_: RoadState) {}, setView(_: boolean) {}, beep(_: number, __?: number) {}, setMuted(_: boolean) {}, resume() {}, close() {},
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
  const saturation = softClip(1.6);
  const synthSaturation = softClip(3);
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

  /** Satu letupan knalpot: ledakan pita derau + dentum rendah. */
  const pop = (target: AudioNode, at: number, strength: number) => {
    const source = noiseSource(false);
    const band = filter('bandpass', 500 + Math.random() * 2300, 0, 0.7 + Math.random() * 0.9);
    const envelope = gainNode(0);
    const decay = 0.025 + Math.random() * 0.06;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(strength, at + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.0008, at + decay);
    source.connect(band).connect(envelope).connect(target);
    source.start(at, Math.random() * 1.8, decay + 0.03);
    const thump = audio.createOscillator();
    thump.frequency.setValueAtTime(70 + Math.random() * 60, at);
    thump.frequency.exponentialRampToValueAtTime(40, at + 0.07);
    const body = gainNode(0);
    body.gain.setValueAtTime(0, at);
    body.gain.linearRampToValueAtTime(strength * 0.9, at + 0.003);
    body.gain.exponentialRampToValueAtTime(0.0008, at + 0.08);
    thump.connect(body).connect(target);
    thump.start(at);
    thump.stop(at + 0.1);
  };

  /** Desis katup buang turbo ("psshh"); flutter = rangkaian hembusan pendek khas turbo besar. */
  const blowOff = (target: AudioNode, at: number, strength: number, flutter: boolean) => {
    const source = noiseSource(false);
    const high = filter('highpass', 900);
    const band = filter('bandpass', 2600 + Math.random() * 900, 0, 0.6);
    const envelope = gainNode(0);
    if (flutter) {
      envelope.gain.setValueAtTime(0, at);
      for (let k = 0; k < 8; k++) {
        const t = at + k * 0.042;
        const peak = strength * Math.pow(0.78, k);
        envelope.gain.linearRampToValueAtTime(peak, t + 0.006);
        envelope.gain.linearRampToValueAtTime(peak * 0.15, t + 0.034);
      }
      envelope.gain.linearRampToValueAtTime(0, at + 0.42);
    } else {
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(strength, at + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.0008, at + 0.5);
    }
    source.connect(high).connect(band).connect(envelope).connect(target);
    source.start(at, Math.random(), 0.6);
  };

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
    const scrape = loop([filter('bandpass', 2600, 0, 1.4)], gainNode());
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
      const muffler = filter('lowpass', 900);
      const rasp = filter('highshelf', 2400, 0);
      const drive = audio.createWaveShaper();
      drive.curve = saturation;
      drive.oversample = detail ? '2x' : 'none';
      mainGain.connect(body);
      idleGain.connect(body);
      body
        .connect(muffler)
        .connect(filter('lowshelf', 170, sound.bass))
        .connect(filter('peaking', sound.tone, sound.bite, 0.9))
        .connect(rasp)
        .connect(drive)
        .connect(cut).connect(output).connect(panner).connect(mix);
      // Letupan dan turbo tidak ikut terputus saat pindah gigi.
      const extras = gainNode(1);
      extras.connect(panner);

      // Lapisan harmonik: dengung mekanis yang selalu tepat mengikuti rpm.
      let synth: null | { saw: OscillatorNode; sub: OscillatorNode; gain: GainNode; tone: BiquadFilterNode } = null;
      if (detail && sound.growl > 0) {
        const saw = audio.createOscillator();
        saw.type = 'sawtooth';
        const sub = audio.createOscillator();
        sub.type = 'square';
        const jitter = audio.createOscillator();
        jitter.frequency.value = 6.3;
        const jitterDepth = gainNode(7);
        jitter.connect(jitterDepth);
        jitterDepth.connect(saw.detune);
        jitterDepth.connect(sub.detune);
        const sawLevel = gainNode(0.5);
        const subLevel = gainNode(0.32);
        const shaper = audio.createWaveShaper();
        shaper.curve = synthSaturation;
        const tone = filter('lowpass', 1600, 0, 0.9);
        const gain = gainNode();
        saw.connect(sawLevel).connect(shaper);
        sub.connect(subLevel).connect(shaper);
        shaper.connect(tone).connect(gain).connect(body);
        saw.start();
        sub.start();
        jitter.start();
        synth = { saw, sub, gain, tone };
      }

      // Turbo: siulan yang naik bersama tekanan, ditambah desis udara.
      let turbo: null | { whistle: OscillatorNode; whistleGain: GainNode; hiss: GainNode; band: BiquadFilterNode } = null;
      if (detail && sound.turbo > 0) {
        const whistle = audio.createOscillator();
        whistle.frequency.value = 2400;
        const whistleGain = gainNode();
        whistle.connect(whistleGain).connect(extras);
        const source = noiseSource();
        const band = filter('bandpass', 3000, 0, 5);
        const hiss = gainNode();
        source.connect(band).connect(hiss).connect(extras);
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

      return {
        set(rpm, throttle, level = 1, pan = 0) {
          const now = audio.currentTime;
          const dt = Math.min(0.1, Math.max(0, now - lastTime));
          lastTime = now;
          const r = unit(rpm);
          const gas = unit(throttle);
          loudness = level;
          const presence = unit((r - 0.06) / 0.24);
          const blip = now < blipUntil ? 1 : 0;
          const load = Math.max(gas, blip * 0.8);
          const pitch = sound.low + (sound.high - sound.low) * r;
          main?.playbackRate.setTargetAtTime(pitch, now, 0.045);
          idle?.playbackRate.setTargetAtTime(sound.idlePitch * (0.9 + r * 1.3), now, 0.06);
          // Gas terbuka: keras dan penuh; gas tertutup di putaran tinggi: lebih pelan, teredam (overrun).
          mainGain.gain.setTargetAtTime(presence * (0.36 + r * 0.24 + load * 0.4), now, 0.06);
          idleGain.gain.setTargetAtTime((1 - presence) * (0.7 + gas * 0.3), now, 0.07);
          // Mobil jauh terdengar lebih redam, seperti aslinya.
          const distance = detail ? 1 : 0.35 + 0.65 * Math.sqrt(unit(level * 2));
          muffler.frequency.setTargetAtTime((650 + (sound.bright - 650) * (0.1 + r * 0.32 + load * 0.58)) * distance, now, 0.06);
          rasp.gain.setTargetAtTime(load * r * 5, now, 0.08);
          output.gain.setTargetAtTime(0.6 * sound.volume * level, now, 0.08);
          extras.gain.setTargetAtTime(sound.volume * level, now, 0.08);
          panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.08);

          if (synth) {
            const f = sound.hz * pitch;
            synth.saw.frequency.setTargetAtTime(f, now, 0.045);
            synth.sub.frequency.setTargetAtTime(f / 2, now, 0.045);
            synth.tone.frequency.setTargetAtTime(Math.min(9000, f * (2.5 + load * 4)), now, 0.06);
            synth.gain.gain.setTargetAtTime(sound.growl * 0.2 * presence * (0.3 + load * 0.7), now, 0.06);
          }

          // Pembatas putaran: tenaga terputus-sambung cepat di garis merah.
          if (now > shiftUntil) {
            const limiting = r > 0.985 && gas > 0.85;
            cut.gain.setTargetAtTime(limiting && Math.floor(now * 17) % 2 ? 0.3 : 1, now, limiting ? 0.004 : 0.03);
          }

          // Turbo: tekanan naik pelan saat gas, turun cepat saat dilepas.
          if (turbo) {
            const wanted = gas * unit((r - 0.2) / 0.6);
            boost += (wanted - boost) * Math.min(1, dt / (wanted > boost ? 0.45 : 0.07));
            turbo.whistle.frequency.setTargetAtTime(1900 + boost * 4600 + r * 900, now, 0.05);
            turbo.band.frequency.setTargetAtTime(2600 + boost * 3500, now, 0.05);
            turbo.whistleGain.gain.setTargetAtTime(sound.turbo * 0.022 * boost * boost, now, 0.05);
            turbo.hiss.gain.setTargetAtTime(sound.turbo * 0.06 * boost, now, 0.05);
          }

          // Gas dilepas di putaran tinggi: katup buang turbo, lalu letupan knalpot.
          if (lastGas > 0.6 && gas < 0.35 && lastRpm > 0.45) {
            if (turbo && boost > 0.3) blowOff(extras, now + 0.01, sound.turbo * 0.32 * boost, sound.turbo >= 0.85);
            if (sound.pops > 0) {
              crackleUntil = now + 0.45 + lastRpm * 0.8;
              crackle = sound.pops * lastRpm;
            }
          }
          if (now < crackleUntil && gas < 0.4 && (detail || level > 0.12)) {
            const left = (crackleUntil - now) / 1.2;
            if (Math.random() < dt * 22 * left) pop(extras, now + Math.random() * 0.02, crackle * (0.12 + Math.random() * 0.22));
          }
          lastGas = gas;
          lastRpm = r;
        },
        shift(up = true) {
          const now = audio.currentTime;
          cut.gain.cancelScheduledValues(now);
          if (up) {
            // Tenaga terputus sesaat, lalu "bark" dari knalpot.
            shiftUntil = now + 0.11;
            cut.gain.setTargetAtTime(0.18, now, 0.01);
            cut.gain.setTargetAtTime(1, now + 0.07, 0.025);
            if (sound.pops > 0.3 && lastRpm > 0.7 && (detail || loudness > 0.12)) pop(extras, now + 0.03, sound.pops * 0.32);
          } else {
            // Turun gigi: hentakan gas singkat (rev-match) dan satu-dua letupan.
            blipUntil = now + 0.14;
            if (sound.pops > 0 && (detail || loudness > 0.12)) {
              pop(extras, now + 0.12, sound.pops * 0.2);
              if (Math.random() < sound.pops) pop(extras, now + 0.2 + Math.random() * 0.06, sound.pops * 0.16);
            }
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
      roadNodes.scrape.gain.setTargetAtTime(0.3 * unit(state.scrape), now, 0.03);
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
