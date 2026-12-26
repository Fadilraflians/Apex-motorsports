/* Mesin pembakaran sintetis untuk game balap (AudioWorklet).
 *
 * Tiap silinder menghasilkan satu denyut tekanan buang setiap dua putaran poros engkol (mesin 4-tak), pada
 * sudut sesuai urutan pengapian. Denyut: lonjakan tekanan cepat lalu isapan balik negatif. Deretan denyut ini
 * kemudian diwarnai resonansi knalpot (filter di luar worklet). Karena fase poros engkol mengalir terus,
 * nada naik-turun mulus tanpa sambungan loop.
 *
 * Dihitung pada dua kali laju sampel lalu disaring turun: denyut tajam mesin V12/F1 di putaran tinggi tidak
 * menimbulkan nada sumbang. Waktu ledakan tiap silinder berbeda tetap dan hanya bergeser sangat pelan; goyangan
 * waktu yang cepat terdengar seperti pita kaset rusak saat gas ditahan lama.
 */
const SPAN = 20;
const STEPS = 4096;
/** Bentuk satu denyut terhadap a = waktu / lebar denyut: lonjakan, lalu isapan balik yang lebih lebar. */
const PULSE = new Float32Array(STEPS + 2);
for (let i = 0; i < STEPS + 2; i++) {
  const a = (i / STEPS) * SPAN;
  const b = Math.max(0, (a - 1.4) / 2.5);
  // Awal denyut landai (kuadrat), jadi nada di atas batas laju sampel meluruh cepat. Ekornya habis di SPAN.
  const fade = a > SPAN - 5 ? Math.max(0, (SPAN - a) / 5) : 1;
  PULSE[i] = (a * a * Math.exp(2 - 2 * a) - 0.55 * b * b * Math.exp(2 - 2 * b)) * fade;
}

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 1000, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    const o = options.processorOptions || {};
    const n = this.cylinders = o.cylinders || 8;
    // Kekasaran: selisih kekuatan antar-silinder. Makin besar makin "bergetar" dan sangar (gemuruh di bawah nada utama).
    this.rough = o.rough ?? 0.14;
    this.drive = o.drive ?? 1.25;
    this.edge = o.edge ?? 1;
    this.noise = o.noise ?? 0.18;
    this.seed = ((Math.random() * 2 ** 31) | 0) || 1;
    // Sifat tetap tiap silinder: kekuatan dan ketepatan waktu ledakannya (pecahan jarak antar-ledakan).
    this.gains = new Float64Array(n).map(() => 1 - this.rough + Math.random() * this.rough * 2);
    this.timing = new Float64Array(n).map(() => (Math.random() - 0.5) * 0.11 * this.rough);
    this.goalGain = Float64Array.from(this.gains);
    this.goalTiming = Float64Array.from(this.timing);
    /** Kekuatan ledakan yang sedang berlangsung: tiap siklus sedikit berbeda, seperti pembakaran sungguhan. */
    this.fire = new Float64Array(n).fill(1);
    this.crank = Math.random() * n; // satuan: jarak antar-ledakan
    this.last = Math.floor(this.crank);
    this.wander = 0;
    this.rpm = 900;
    this.throttle = 0;
    this.smooth = 0;
    this.hiss = 0;
    this.dc = 0;
    this.lastIn = 0;
    this.history = new Float64Array(7);
    // Mobil lawan di luar jangkauan dengar: tidak dihitung sama sekali (hemat CPU saat grid berisi banyak mobil).
    this.asleep = false;
    this.port.onmessage = event => { this.asleep = Boolean(event.data && event.data.sleep); };
  }

  random() {
    // xorshift: derau cepat tanpa Math.random tiap sampel.
    let x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x;
    return (x >>> 0) / 4294967296;
  }

  process(_inputs, outputs, parameters) {
    const out = outputs[0][0];
    if (!out || this.asleep) return true;
    const rate = sampleRate * 2;
    const targetRpm = parameters.rpm[0];
    const targetThrottle = parameters.throttle[0];
    const n = this.cylinders;
    const { gains, timing, goalGain, goalTiming, fire, history: h } = this;
    // Perubahan rpm/gas dihaluskan per sampel: tidak ada lompatan (zipper) saat nilai dikirim per bingkai.
    const rpmGlide = 1 - Math.exp(-1 / (rate * 0.035));
    const gasGlide = 1 - Math.exp(-1 / (rate * 0.06));
    // Penghalus dan penyaring derau: ~8 kHz dan ~4,5 kHz, sama di semua laju sampel.
    const soften = 1 - Math.exp((-2 * Math.PI * 8000) / rate);
    const hissTone = 1 - Math.exp((-2 * Math.PI * 4500) / rate);
    // Sesekali satu silinder mendapat sifat baru; nilainya menuju ke sana dalam beberapa detik.
    if (this.random() < out.length / sampleRate * 2) {
      const c = Math.floor(this.random() * n) % n;
      goalGain[c] = 1 - this.rough + this.random() * this.rough * 2;
      goalTiming[c] = (this.random() - 0.5) * 0.11 * this.rough;
    }
    const ease = out.length / sampleRate / 1.6;
    for (let c = 0; c < n; c++) {
      gains[c] += (goalGain[c] - gains[c]) * ease;
      timing[c] += (goalTiming[c] - timing[c]) * ease;
    }
    const drive = this.drive;
    const level = 0.8 / Math.tanh(drive);
    for (let i = 0; i < out.length; i++) {
      for (let half = 0; half < 2; half++) {
        this.rpm += (targetRpm - this.rpm) * rpmGlide;
        this.throttle += (targetThrottle - this.throttle) * gasGlide;
        const gas = this.throttle;
        // Satu siklus 4-tak = dua putaran poros engkol; fire rate = siklus x silinder.
        const fireHz = (this.rpm / 120) * n;
        let crank = this.crank + fireHz / rate;
        if (crank >= n) { crank -= n; this.last -= n; }
        this.crank = crank;
        const now = Math.floor(crank);
        if (now !== this.last) {
          this.last = now;
          // Ledakan berikutnya disiapkan satu langkah lebih awal, sebelum denyutnya mulai terdengar.
          fire[(now + 1) % n] = 0.96 + this.random() * 0.08;
        }
        // Lebar denyut relatif terhadap jarak antar-ledakan: gas penuh = ledakan tajam dan terang,
        // gas lepas = denyut lebih tumpul dan lemah (mesin "bergumam"). Tidak pernah lebih tajam dari ~3 sampel.
        const sharp = Math.max((0.082 + (1 - gas) * 0.09) / this.edge, (3 * fireHz) / rate);
        const reach = Math.min(n - 1, SPAN * sharp);
        let sum = 0;
        for (let k = now + 1; crank - k < reach + 1; k--) {
          const c = ((k % n) + n) % n;
          const u = crank - k - timing[c];
          if (u <= 0 || u >= reach) continue;
          const at = (u / sharp) * (STEPS / SPAN);
          const j = at | 0;
          if (j >= STEPS) continue;
          sum += (PULSE[j] + (PULSE[j + 1] - PULSE[j]) * (at - j)) * gains[c] * fire[c];
        }
        // Derau pembakaran mengikuti denyut: serak saat gas penuh. Di putaran tinggi denyutnya rapat, jadi deraunya
        // dikurangi supaya tidak menjadi desis yang menutupi nada mesin.
        this.hiss += ((this.random() * 2 - 1) - this.hiss) * hissTone;
        const rasp = this.hiss * Math.max(0, sum) * this.noise * (0.5 + gas * 0.9) * (1 - 0.55 * Math.min(1, fireHz / 900));
        const x0 = (sum * (0.32 + gas * 0.68) + rasp) * 0.44;
        this.smooth += (x0 - this.smooth) * soften;
        const x = this.smooth;
        // Buang komponen DC.
        const y = x - this.lastIn + 0.99925 * this.dc;
        this.lastIn = x;
        this.dc = y;
        // Saturasi lembut di sumber: puncak membulat, tidak pernah pecah.
        h[6] = h[5]; h[5] = h[4]; h[4] = h[3]; h[3] = h[2]; h[2] = h[1]; h[1] = h[0];
        h[0] = Math.tanh(y * drive) * level;
      }
      // Penyaring setengah-pita lalu ambil satu dari dua sampel.
      const v = 0.5 * h[3] + 0.28125 * (h[2] + h[4]) - 0.03125 * (h[0] + h[6]);
      // Penjaga: nilai tak valid tidak pernah sampai ke speaker (sekali NaN, filter di belakangnya bisu/rusak).
      if (v === v) out[i] = v; else { out[i] = 0; this.smooth = 0; this.hiss = 0; this.dc = 0; this.lastIn = 0; h.fill(0); this.crank = 0; this.last = 0; this.rpm = 900; this.throttle = 0; }
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}

registerProcessor('engine-synth', EngineProcessor);
