/* Mencari keempat roda di tiap model mobil (tiap model adalah satu mesh gabungan).

   Pakai : node scripts/build_wheels.mjs [nama-file.glb ...]     (tanpa nama = semua mobil)
   Hasil : public/models/wheels.json, dipakai lib/race/wheels.ts.
           Jalankan SETELAH compress_cars.mjs: hasilnya menunjuk nomor segitiga, dan urutannya berubah saat dipadatkan.

   Per roda: pusat (c), jari-jari (r), sisi dalam-luar ban sepanjang poros (x), arah poros [camber, toe] (a, radian),
   segitiga yang berputar (spin), dan segitiga yang hanya ikut membelok, misalnya kaliper rem (hub, roda depan saja).
   Segitiga ditulis per primitif sebagai deret [lompat, banyak, lompat, banyak, ...].

   Cara kerja: model diurai menjadi potongan yang tersambung. Ban = potongan bulat penuh paling besar di tiap sudut mobil;
   poros sebenarnya diukur dari bidang ban itu, sebab banyak model punya camber atau roda depan yang sedang membelok.
   Potongan lain di dalam ban ikut berputar bila mengelilingi poros (pelek, cakram) atau punya kembaran yang tersebar
   seimbang (jari-jari, baut). Yang hanya di satu sisi (kaliper) tidak berputar. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const BINS = 48;
const TYRE_NAME = /tyre|tire/i;
const STILL_NAME = /call?ip|brake_?pad|badge/i;
const SPIN_NAME = /wheel(?!_png)|rim/i;
await MeshoptDecoder.ready;

function readModel(file) {
  const data = fs.readFileSync(file);
  const length = data.readUInt32LE(12);
  const gltf = JSON.parse(data.subarray(20, 20 + length).toString());
  const bin = data.subarray(28 + length);
  const views = new Map();
  const viewData = index => {
    if (views.has(index)) return views.get(index);
    const view = gltf.bufferViews[index];
    const packed = view.extensions?.EXT_meshopt_compression;
    let bytes;
    if (packed) {
      bytes = new Uint8Array(packed.count * packed.byteStride);
      MeshoptDecoder.decodeGltfBuffer(bytes, packed.count, packed.byteStride,
        new Uint8Array(bin.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength)), packed.mode, packed.filter);
    } else bytes = new Uint8Array(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
    views.set(index, bytes);
    return bytes;
  };
  const accessor = index => {
    const a = gltf.accessors[index];
    const Type = TYPES[a.componentType];
    const width = SIZES[a.type];
    const bytes = viewData(a.bufferView);
    const stride = gltf.bufferViews[a.bufferView].byteStride ?? Type.BYTES_PER_ELEMENT * width;
    const source = new Type(bytes.buffer, bytes.byteOffset, bytes.byteLength / Type.BYTES_PER_ELEMENT | 0);
    const step = stride / Type.BYTES_PER_ELEMENT;
    const first = (a.byteOffset ?? 0) / Type.BYTES_PER_ELEMENT;
    const out = new (Type === Float32Array || a.normalized ? Float64Array : Uint32Array)(a.count * width);
    const divide = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 1;
    for (let i = 0; i < a.count; i++) for (let k = 0; k < width; k++) out[i * width + k] = source[first + i * step + k] / divide;
    return out;
  };
  const node = gltf.nodes.find(n => 'mesh' in n);
  const s = node.scale ?? [1, 1, 1];
  const t = node.translation ?? [0, 0, 0];
  const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
  if (node.matrix) throw new Error(`${file}: simpul mesh memakai matriks`);
  const turn = [
    [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
    [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
    [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
  ];
  return gltf.meshes[0].primitives.map(primitive => {
    const v = accessor(primitive.attributes.POSITION);
    for (let i = 0; i < v.length; i += 3) {
      const [x, y, z] = [v[i] * s[0], v[i + 1] * s[1], v[i + 2] * s[2]];
      for (let k = 0; k < 3; k++) v[i + k] = turn[k][0] * x + turn[k][1] * y + turn[k][2] * z + t[k];
    }
    return { name: gltf.materials?.[primitive.material]?.name ?? '', v, tri: accessor(primitive.indices) };
  });
}

/** Nomor potongan tersambung tiap segitiga (titik berhimpit dianggap satu). */
function pieces({ v, tri }, unit) {
  const count = v.length / 3;
  const parent = new Int32Array(count).map((_, i) => i);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const seen = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(v[i * 3] / unit * 4000)},${Math.round(v[i * 3 + 1] / unit * 4000)},${Math.round(v[i * 3 + 2] / unit * 4000)}`;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i); else parent[i] = first;
  }
  for (let i = 0; i < tri.length; i += 3) {
    const a = find(tri[i]);
    parent[find(tri[i + 1])] = a;
    parent[find(tri[i + 2])] = a;
  }
  const groups = new Map();
  for (let i = 0; i < tri.length; i += 3) {
    const root = find(tri[i]);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(i / 3);
  }
  return [...groups.values()];
}

/** Rotasi kerangka roda: sumbu X roda -> poros sebenarnya. Mengembalikan fungsi dunia -> kerangka roda. */
function toWheel(c, [camber, toe]) {
  const [cc, sc, ct, st] = [Math.cos(camber), Math.sin(camber), Math.cos(toe), Math.sin(toe)];
  return (x, y, z) => {
    x -= c[0]; y -= c[1]; z -= c[2];
    const x1 = x * ct - z * st, z1 = x * st + z * ct;      // balik Ry(toe)
    return [x1 * cc + y * sc, -x1 * sc + y * cc, z1];       // balik Rz(camber)
  };
}

const wave = (values) => {
  let a = 0, b = 0, m = 0, n = 0;
  values.forEach((v, k) => { if (Number.isFinite(v)) { const t = (k + 0.5) / BINS * 2 * Math.PI; a += v * Math.cos(t); b += v * Math.sin(t); m += v; n++; } });
  return { cos: 2 * a / n, sin: 2 * b / n, mean: m / n, n };
};
const binOf = (y, z) => Math.floor((Math.atan2(z, y) / (2 * Math.PI) + 1) * BINS) % BINS;

function wheelsOf(name) {
  const parts = readModel(path.join(ROOT, 'cars', name));
  const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9];
  for (const { v } of parts) for (let i = 0; i < v.length; i++) { low[i % 3] = Math.min(low[i % 3], v[i]); high[i % 3] = Math.max(high[i % 3], v[i]); }
  const unit = Math.max(high[0] - low[0], high[2] - low[2]) / 4;   // sisi terpanjang mobil = 4 satuan
  const middle = [(low[0] + high[0]) / 2, 0, (low[2] + high[2]) / 2];

  const all = [];
  parts.forEach((part, index) => {
    for (const list of pieces(part, unit)) {
      const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9];
      for (const t of list) for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) {
        const value = part.v[part.tri[t * 3 + k] * 3 + j];
        a[j] = Math.min(a[j], value); b[j] = Math.max(b[j], value);
      }
      all.push({ part: index, name: part.name, list, a, b });
    }
  });

  /** Contoh titik di permukaan potongan: sudut, tengah sisi, dan pusat tiap segitiga. */
  const each = (piece, visit) => {
    const { v, tri } = parts[piece.part];
    for (const t of piece.list) {
      const [i, j, k] = [tri[t * 3] * 3, tri[t * 3 + 1] * 3, tri[t * 3 + 2] * 3];
      for (const [p, q, r] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [.5, .5, 0], [0, .5, .5], [.5, 0, .5], [1 / 3, 1 / 3, 1 / 3]])
        visit(v[i] * p + v[j] * q + v[k] * r, v[i + 1] * p + v[j + 1] * q + v[k + 1] * r, v[i + 2] * p + v[j + 2] * q + v[k + 2] * r);
    }
  };

  const wheels = [];
  for (const front of [1, -1]) for (const side of [1, -1]) {
    const corner = all.filter(({ a, b }) => {
      const x = ((a[0] + b[0]) / 2 - middle[0]) / unit * side, z = ((a[2] + b[2]) / 2 - middle[2]) / unit * front;
      return x > 0.3 && z > 0.6 && (a[1] - low[1]) / unit < 0.72 && b[0] - a[0] < 0.6 * unit && b[1] - a[1] < 0.8 * unit && b[2] - a[2] < 0.8 * unit;
    });
    // ---- ban: potongan bulat penuh terbesar ----
    let best = null;
    for (const piece of corner) {
      const ry = (piece.b[1] - piece.a[1]) / 2, rz = (piece.b[2] - piece.a[2]) / 2;
      if (ry < 0.2 * unit || ry > 0.36 * unit || Math.abs(rz / ry - 1) > 0.09) continue;
      const c = piece.a.map((n, k) => (n + piece.b[k]) / 2);
      const far = new Float64Array(BINS);
      each(piece, (x, y, z) => { const k = binOf(y - c[1], z - c[2]); far[k] = Math.max(far[k], Math.hypot(y - c[1], z - c[2])); });
      if (far.some(r => r < ry * 0.86)) continue;
      if (!best || ry > best.ry * 1.004) best = { piece, ry, c };
    }
    if (!best) throw new Error(`${name}: ban tidak ketemu (depan=${front} sisi=${side})`);
    const tyre = corner.filter(piece => {
      const d = piece.a.map((n, k) => (n + piece.b[k]) / 2 - best.c[k]);
      const ry = (piece.b[1] - piece.a[1]) / 2;
      return ry > best.ry * 0.9 && ry < best.ry * 1.004 && Math.hypot(d[1], d[2]) < 0.03 * unit && Math.abs(d[0]) < 0.3 * unit;
    });
    // ---- poros: bidang ban dicocokkan berulang ----
    let c = [...best.c];
    let axis = [0, 0];
    for (let round = 0; round < 25; round++) {
      const local = toWheel(c, axis);
      const far = new Float64Array(BINS);
      const pts = [];
      each(best.piece, (x, y, z) => { const p = local(x, y, z); const r = Math.hypot(p[1], p[2]); const k = binOf(p[1], p[2]); far[k] = Math.max(far[k], r); pts.push([p[0], r, k]); });
      const inner = new Float64Array(BINS).fill(Infinity), outer = new Float64Array(BINS).fill(-Infinity);
      for (const [x, r, k] of pts) if (r > far[k] * 0.9) { inner[k] = Math.min(inner[k], x); outer[k] = Math.max(outer[k], x); }
      const plane = wave([...inner].map((v, k) => (v + outer[k]) / 2));
      const round2 = wave([...far]);
      const R = round2.mean;
      // x = tilt·(y, z): miringkan poros supaya bidang ban tegak lurus padanya
      axis = [axis[0] - Math.atan(plane.cos / R), axis[1] + Math.atan(plane.sin / R)];
      const [cc, sc, ct, st] = [Math.cos(axis[0]), Math.sin(axis[0]), Math.cos(axis[1]), Math.sin(axis[1])];
      const d = [plane.mean, round2.cos, round2.sin];
      const x1 = d[0] * cc - d[1] * sc, y1 = d[0] * sc + d[1] * cc;
      c = [c[0] + x1 * ct + d[2] * st, c[1] + y1, c[2] - x1 * st + d[2] * ct];
      if (Math.abs(plane.cos) + Math.abs(plane.sin) + Math.abs(round2.cos) + Math.abs(round2.sin) < 1e-5 * unit) break;
    }
    const local = toWheel(c, axis);
    let radius = 0, x0 = Infinity, x1 = -Infinity;
    for (const piece of tyre) each(piece, (x, y, z) => { const p = local(x, y, z); radius = Math.max(radius, Math.hypot(p[1], p[2])); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); });

    // ---- potongan di dalam ban ----
    const inside = [];
    for (const piece of all) {
      const reach = radius * 1.35;
      if (piece.a[1] > c[1] + reach || piece.b[1] < c[1] - reach || piece.a[2] > c[2] + reach || piece.b[2] < c[2] - reach || piece.a[0] > c[0] + reach || piece.b[0] < c[0] - reach) continue;
      const facts = { piece, rMin: Infinity, rMax: 0, x0: Infinity, x1: -Infinity, bins: new Uint8Array(BINS), y: 0, z: 0, n: 0 };
      each(piece, (x, y, z) => {
        const p = local(x, y, z), r = Math.hypot(p[1], p[2]);
        facts.rMin = Math.min(facts.rMin, r); facts.rMax = Math.max(facts.rMax, r);
        facts.x0 = Math.min(facts.x0, p[0]); facts.x1 = Math.max(facts.x1, p[0]);
        facts.bins[binOf(p[1], p[2])] = 1; facts.y += p[1]; facts.z += p[2]; facts.n++;
      });
      const inner = side > 0 ? x0 - 0.1 * unit : x0 - 0.05 * unit, outer = side > 0 ? x1 + 0.05 * unit : x1 + 0.1 * unit;
      if (facts.rMax > radius * 1.012 || facts.x0 < inner || facts.x1 > outer) continue;
      facts.cover = facts.bins.reduce((sum, v) => sum + v, 0) / BINS;
      facts.y /= facts.n; facts.z /= facts.n; facts.r = Math.hypot(facts.y, facts.z); facts.x = (facts.x0 + facts.x1) / 2;
      inside.push(facts);
    }
    const spin = [], hub = [], rest = [];
    for (const facts of inside) {
      if (facts.rMax < 0.3 * radius) spin.push(facts);           // tutup dan logo di tengah pelek
      else if (STILL_NAME.test(facts.piece.name) && facts.cover < 0.8) hub.push(facts);
      else if (facts.cover >= 0.8 || TYRE_NAME.test(facts.piece.name)) spin.push(facts);
      else rest.push(facts);
    }
    // kembaran yang tersebar seimbang mengelilingi poros
    const used = new Set();
    for (const facts of rest) {
      if (used.has(facts)) continue;
      const twins = rest.filter(o => !used.has(o) && o.piece.part === facts.piece.part && Math.abs(o.piece.list.length / facts.piece.list.length - 1) < 0.12
        && Math.abs(o.r - facts.r) < 0.03 * radius && Math.abs(o.x - facts.x) < 0.03 * unit && Math.abs(o.rMax - facts.rMax) < 0.03 * radius);
      let y = 0, z = 0;
      for (const o of twins) { y += o.y / (o.r || 1); z += o.z / (o.r || 1); }
      const balanced = facts.r < 0.05 * radius || (twins.length > 1 && Math.hypot(y, z) / twins.length < 0.4);
      for (const o of twins) { used.add(o); if (balanced) spin.push(o); else o.alone = true; }
    }
    // tulisan dan stiker: menempel pada permukaan terluar roda yang berputar (dinding ban, muka pelek, penutup roda)
    const RINGS = 24;
    const face = new Float64Array(RINGS).fill(-Infinity);
    const ring = r => Math.min(RINGS - 1, Math.floor(r / radius * RINGS));
    for (const o of spin) if (o.cover >= 0.8) each(o.piece, (x, y, z) => { const p = local(x, y, z), k = ring(Math.hypot(p[1], p[2])); face[k] = Math.max(face[k], p[0] * side); });
    for (const facts of rest) {
      if (!facts.alone) continue;
      let deep = 0, n = 0;
      each(facts.piece, (x, y, z) => { const p = local(x, y, z); n++; if (p[0] * side < face[ring(Math.hypot(p[1], p[2]))] - 0.012 * unit) deep++; });
      // pentil dan baut tunggal di separuh luar pelek juga ikut berputar
      const outer = facts.x * side > 0.04 * unit && facts.r > 0.45 * radius && (SPIN_NAME.test(facts.piece.name) || facts.cover < 0.05);
      if (deep / n < 0.15 || outer) spin.push(facts); else hub.push(facts);
    }
    if (process.env.WHEELS_DEBUG) {
      for (const o of hub) console.log(`   ${front > 0 ? 'depan' : 'belakang'} ${side > 0 ? 'kiri' : 'kanan'} diam: ${o.piece.name} ${o.piece.list.length} segitiga, r ${(o.rMin / radius).toFixed(2)}-${(o.rMax / radius).toFixed(2)}, x ${(o.x0 / unit).toFixed(3)}..${(o.x1 / unit).toFixed(3)}, cakupan ${o.cover.toFixed(2)}`);
      for (const piece of tyre) {
        const inner = new Float64Array(BINS).fill(Infinity), outer = new Float64Array(BINS).fill(-Infinity), far = new Float64Array(BINS);
        const pts = [];
        each(piece, (x, y, z) => { const p = local(x, y, z), r = Math.hypot(p[1], p[2]), k = binOf(p[1], p[2]); far[k] = Math.max(far[k], r); pts.push([p[0], r, k]); });
        for (const [x, r, k] of pts) if (r > far[k] * 0.9) { inner[k] = Math.min(inner[k], x); outer[k] = Math.max(outer[k], x); }
        const w = wave([...inner].map((v, k) => (v + outer[k]) / 2)), q = wave([...far]);
        console.log(`   ban ${piece.name} ${piece.list.length}: oleng ${(Math.atan(Math.hypot(w.cos, w.sin) / q.mean) * 57.3).toFixed(2)}° geser ${(Math.hypot(q.cos, q.sin) / unit * 1175).toFixed(1)} mm`);
      }
    }
    const runs = list => {
      const byPart = {};
      for (const { piece } of list) (byPart[piece.part] ??= []).push(...piece.list);
      for (const key in byPart) {
        const sorted = byPart[key].sort((p, q) => p - q);
        const out = [];
        let end = 0;
        for (let i = 0; i < sorted.length;) {
          let j = i + 1;
          while (j < sorted.length && sorted[j] === sorted[j - 1] + 1) j++;
          out.push(sorted[i] - end, j - i);
          end = sorted[j - 1] + 1;
          i = j;
        }
        byPart[key] = out;
      }
      return byPart;
    };
    const fixed = (n, d = 8) => Number(n.toFixed(d));
    wheels.push({ c: c.map(n => fixed(n)), r: fixed(radius), x: [fixed(x0), fixed(x1)], a: axis.map(n => fixed(n, 5)), spin: runs(spin), ...(front > 0 && hub.length ? { hub: runs(hub) } : {}),
      note: `r=${Math.round(radius / unit * 1175)}mm camber=${(axis[0] * 57.3).toFixed(1)} toe=${(axis[1] * 57.3).toFixed(1)} tapak=${Math.round((c[1] - radius - low[1]) / unit * 1175)} putar=${spin.length} diam=${hub.length}` });
  }
  return wheels;
}

const target = path.join(ROOT, 'models', 'wheels.json');
const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : fs.readdirSync(path.join(ROOT, 'cars')).filter(name => name.endsWith('.glb')).sort();
const result = {};
for (const name of names) {
  try {
    const wheels = wheelsOf(name);
    console.log(name.slice(0, 34).padEnd(34), wheels.map(w => w.note).join(' | '), `${Math.round(JSON.stringify(wheels).length / 1024)} KB`);
    wheels.forEach(w => delete w.note);
    result[name] = wheels;
  } catch (error) { console.log('GAGAL', name, error.message); process.exitCode = 1; }
}
const out = process.env.WHEELS_OUT ?? target;
const old = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
fs.writeFileSync(out, JSON.stringify(wanted.length ? { ...old, ...result } : result));
