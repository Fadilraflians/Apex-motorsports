/* Suara mesin balap, bunyi lampu start, dan hujan. */

function makeExtendedEngineLoop(audio: AudioContext, source: AudioBuffer) {
  const sampleRate = source.sampleRate;
  const segmentLength = Math.min(Math.floor(1.2 * sampleRate), Math.floor(source.length * 0.55));
  const fade = Math.min(Math.floor(0.16 * sampleRate), Math.floor(segmentLength / 5));
  const window = Math.max(1, Math.floor(0.1 * sampleRate));
  const stride = Math.max(1, Math.floor(0.05 * sampleRate));
  const minStart = Math.min(Math.floor(0.2 * sampleRate), source.length - segmentLength);
  let bestStart = minStart;
  let bestScore = -1;

  // Temukan bagian yang tetap bertenaga tanpa fade in atau fade out dari efek launch.
  for (let start = minStart; start + segmentLength <= source.length; start += stride) {
    let totalEnergy = 0;
    let windows = 0;
    let quietestWindow = Number.POSITIVE_INFINITY;
    for (let offset = 0; offset < segmentLength; offset += window) {
      const end = Math.min(start + offset + window, start + segmentLength);
      let energy = 0;
      let count = 0;
      for (let channel = 0; channel < source.numberOfChannels; channel++) {
        const samples = source.getChannelData(channel);
        for (let i = start + offset; i < end; i += 4) {
          energy += samples[i] * samples[i];
          count++;
        }
      }
      const rms = Math.sqrt(energy / Math.max(1, count));
      totalEnergy += rms;
      quietestWindow = Math.min(quietestWindow, rms);
      windows++;
    }
    const average = totalEnergy / Math.max(1, windows);
    const score = average * (0.55 + 0.45 * quietestWindow / Math.max(0.00001, average));
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }

  const cycleLength = segmentLength - fade;
  const cycle = audio.createBuffer(source.numberOfChannels, cycleLength, sampleRate);
  for (let channel = 0; channel < source.numberOfChannels; channel++) {
    const input = source.getChannelData(channel);
    const output = cycle.getChannelData(channel);
    output.set(input.subarray(bestStart + fade, bestStart + segmentLength - fade));
    const middleLength = segmentLength - fade * 2;
    for (let i = 0; i < fade; i++) {
      const progress = i / Math.max(1, fade - 1);
      output[middleLength + i] =
        input[bestStart + segmentLength - fade + i] * Math.cos(progress * Math.PI * 0.5) +
        input[bestStart + i] * Math.sin(progress * Math.PI * 0.5);
    }
  }

  // Cache a long continuous section so the short launch recording never has to restart mid-race.
  const repetitions = Math.ceil(18 * sampleRate / cycleLength);
  const extended = audio.createBuffer(source.numberOfChannels, repetitions * cycleLength, sampleRate);
  for (let channel = 0; channel < source.numberOfChannels; channel++) {
    const output = extended.getChannelData(channel);
    const loopData = cycle.getChannelData(channel);
    for (let offset = 0; offset < output.length; offset += cycleLength) output.set(loopData, offset);
  }
  return extended;
}

export function createAudio(rain: boolean) {
  let context: AudioContext | null = null;
  try {
    context = new AudioContext();
  } catch {
    return { engine() {}, beep() {}, setMuted() {}, resume() {}, close() {} };
  }
  const audio = context;
  const master = audio.createGain();
  master.gain.value = 0;
  master.connect(audio.destination);

  const sampleGain = audio.createGain();
  sampleGain.gain.value = 0;
  const sampleFilter = audio.createBiquadFilter();
  sampleFilter.type = 'lowpass';
  sampleFilter.frequency.value = 1200;
  sampleFilter.connect(sampleGain).connect(master);
  let engineSample: AudioBufferSourceNode | null = null;
  let closed = false;

  // Sampel GT3 baru menjadi satu-satunya suara mesin mobil.
  fetch('/audio/gt3-race-engine-v2.mp3')
    .then(response => {
      if (!response.ok) throw new Error('Sampel mesin tidak tersedia');
      return response.arrayBuffer();
    })
    .then(data => audio.decodeAudioData(data))
    .then(decoded => {
      if (closed) return;
      const source = audio.createBufferSource();
      source.buffer = makeExtendedEngineLoop(audio, decoded);
      source.loop = true;
      source.playbackRate.value = 0.88;
      source.connect(sampleFilter);
      source.start();
      engineSample = source;
    })
    .catch(() => {});

  if (rain) {
    const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const high = audio.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 2500;
    const gain = audio.createGain();
    gain.gain.value = 0.025;
    source.connect(high).connect(gain).connect(master);
    source.start();
  }

  return {
    /** rpm dan gas bernilai 0..1. */
    engine(rpm: number, throttle: number, brake = 0) {
      const normalizedRpm = Math.max(0, Math.min(1, rpm));
      const gas = Math.max(0, Math.min(1, throttle));
      const braking = Math.max(0, Math.min(1, brake));
      if (engineSample) {
        // RPM dan gas menaikkan nada; pengereman melepas tenaga dan sedikit menurunkan nada.
        engineSample.playbackRate.setTargetAtTime(0.94 + normalizedRpm * 0.58 + gas * 0.2 - braking * 0.16, audio.currentTime, 0.22);
        sampleFilter.frequency.setTargetAtTime(1800 + normalizedRpm * 2400 + gas * 1600 - braking * 450, audio.currentTime, 0.2);
        sampleGain.gain.setTargetAtTime(0.06 + normalizedRpm * 0.08 + gas * 0.2 - braking * 0.025, audio.currentTime, 0.2);
      }
    },
    beep(frequency: number, duration = 0.18) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.25, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
      oscillator.connect(gain).connect(master);
      oscillator.start();
      oscillator.stop(audio.currentTime + duration);
    },
    setMuted(muted: boolean) {
      master.gain.setTargetAtTime(muted ? 0 : 1, audio.currentTime, 0.05);
    },
    resume() {
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    },
    close() {
      closed = true;
      try { engineSample?.stop(); } catch {}
      audio.close().catch(() => {});
    },
  };
}
