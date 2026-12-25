/* Mesin pembakaran sintetis untuk game balap (AudioWorklet).
 *
 * Tiap silinder menghasilkan satu denyut tekanan buang setiap dua putaran poros engkol (mesin 4-tak), pada
 * sudut sesuai urutan pengapian. Denyut: lonjakan tekanan cepat lalu isapan balik negatif. Deretan denyut ini
 * kemudian diwarnai resonansi knalpot (filter di luar worklet). Karena fase poros engkol mengalir terus,
 * nada naik-turun mulus tanpa sambungan loop, tanpa pemutus putaran, tanpa bunyi tambahan.
 *
 * Variasi kecil per silinder (kekuatan dan waktu ledakan yang sedikit berbeda dan berubah pelan) membuat
 * suaranya hidup seperti mesin asli, bukan dengung elektronik.
 */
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
    this.cylinders = o.cylinders || 8;
    // Sudut pengapian tiap silinder sebagai pecahan satu siklus (720 derajat).
    const offsets = o.offsets || Array.from({ length: this.cylinders }, (_, i) => i / this.cylinders);
    this.offsets = Float64Array.from(offsets);
    // Kekasaran: selisih kekuatan antar-silinder. Makin besar makin "bergetar" dan sangar (gemuruh di bawah nada utama).
    this.rough = o.rough ?? 0.14;
    this.drive = o.drive ?? 1.25;
    this.edge = o.edge ?? 1;
    this.gains = new Float64Array(this.cylinders).map(() => 1 - this.rough + Math.random() * this.rough * 2);
    this.drift = new Float64Array(this.cylinders);
    this.phase = Math.random();
    this.rpm = 900;
    this.throttle = 0;
    this.noise = o.noise ?? 0.18;
    this.seed = (Math.random() * 2 ** 31) | 0;
    this.smooth = 0;
    this.dc = 0;
    this.lastIn = 0;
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
    const rate = sampleRate;
    const targetRpm = parameters.rpm[0];
    const targetThrottle = parameters.throttle[0];
    const n = this.cylinders;
    // Perubahan rpm/gas dihaluskan per sampel: tidak ada lompatan (zipper) saat nilai dikirim per bingkai.
    const rpmGlide = 1 - Math.exp(-1 / (rate * 0.035));
    const gasGlide = 1 - Math.exp(-1 / (rate * 0.06));
    // Variasi per silinder berubah pelan sekali per blok.
    for (let c = 0; c < n; c++) {
      this.drift[c] += (this.random() - 0.5) * 0.0009;
      this.drift[c] *= 0.995;
      this.gains[c] += (1 - this.rough + this.random() * this.rough * 2 - this.gains[c]) * 0.002;
    }
    for (let i = 0; i < out.length; i++) {
      this.rpm += (targetRpm - this.rpm) * rpmGlide;
      this.throttle += (targetThrottle - this.throttle) * gasGlide;
      const gas = this.throttle;
      // Satu siklus 4-tak = dua putaran poros engkol.
      const cycleHz = this.rpm / 120;
      this.phase += cycleHz / rate;
      if (this.phase >= 1) this.phase -= 1;
      // Lebar denyut relatif terhadap jarak antar-ledakan: gas penuh = ledakan tajam dan terang,
      // gas lepas = denyut lebih tumpul dan lemah (mesin "bergumam").
      // Batas bawah lebar denyut ~2,5 sampel: di rpm tinggi denyut tidak pernah lebih tajam dari yang bisa
      // diwakili laju sampel (tanpa aliasing yang terdengar kasar/pecah saat gas ditahan di garis merah).
      const sharp = Math.max((0.075 + (1 - gas) * 0.09) / this.edge, (2.5 * cycleHz * n) / rate);
      const strength = 0.32 + gas * 0.68;
      let sum = 0;
      let envelope = 0;
      for (let c = 0; c < n; c++) {
        let u = this.phase - this.offsets[c] - this.drift[c];
        u -= Math.floor(u);
        u *= n; // dalam satuan jarak antar-ledakan
        if (u > 3) continue;
        const a = u / sharp;
        // Lonjakan tekanan (fungsi alfa) lalu isapan balik negatif yang lebih lebar.
        const blast = a * Math.exp(1 - a);
        const b = (u - sharp * 1.6) / (sharp * 2.6);
        const pull = b > 0 ? 0.55 * b * Math.exp(1 - b) : 0;
        const pulse = (blast - pull) * this.gains[c];
        sum += pulse;
        envelope += blast;
      }
      // Derau pembakaran mengikuti denyut: memberi serak/rasp, makin terasa saat gas penuh.
      const hiss = (this.random() * 2 - 1) * envelope * this.noise * (0.35 + gas * 0.65);
      let x = (sum * strength + hiss) * 0.42;
      // Penghalus satu kutub (anti-aliasing ringan untuk denyut yang sangat tajam di rpm tinggi).
      this.smooth += (x - this.smooth) * 0.62;
      x = this.smooth;
      // Buang komponen DC.
      const y = x - this.lastIn + 0.9985 * this.dc;
      this.lastIn = x;
      this.dc = y;
      // Saturasi lembut di sumber: puncak membulat, tidak pernah pecah.
      const v = Math.tanh(y * this.drive) * (0.8 / Math.tanh(this.drive));
      // Penjaga: nilai tak valid tidak pernah sampai ke speaker (sekali NaN, filter di belakangnya bisu/rusak).
      if (v === v) out[i] = v; else { out[i] = 0; this.smooth = 0; this.dc = 0; this.lastIn = 0; }
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}

registerProcessor('engine-synth', EngineProcessor);
