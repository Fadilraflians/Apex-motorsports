/* Meratakan mobil yang modelnya miring, supaya keempat bannya menapak di tanah.

   Pakai : node scripts/level_cars.mjs [nama-file.glb ...]
   Urutan: compress_cars.mjs -> build_wheels.mjs -> level_cars.mjs   (jalankan build_wheels.mjs lagi untuk mobil yang diratakan)

   Bidang tanah diambil dari tapak keempat ban (public/models/wheels.json). Mobil yang tapaknya berselisih lebih dari 12 mm
   diputar sampai rata dan lurus; titik dan normalnya ditulis ulang, dan posisi driver serta setir di driver-seats.json ikut diputar. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TOLERANCE = 12;        // mm
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

const wheels = JSON.parse(fs.readFileSync(path.join(ROOT, 'models', 'wheels.json'), 'utf8'));
const seatsFile = path.join(ROOT, 'models', 'driver-seats.json');
const seats = JSON.parse(fs.readFileSync(seatsFile, 'utf8'));
const list = seats.seats ?? seats;

const sub = (a, b) => a.map((n, k) => n - b[k]);
const dot = (a, b) => a.reduce((sum, n, k) => sum + n * b[k], 0);
const unitOf = a => a.map(n => n / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mean = (...v) => v[0].map((_, k) => v.reduce((sum, p) => sum + p[k], 0) / v.length);

function level(name) {
  const file = path.join(ROOT, 'cars', name);
  const data = fs.readFileSync(file);
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + length).toString());
  const bin = data.subarray(28 + length);
  const node = json.nodes.find(n => 'mesh' in n);
  const scale = node.scale?.[0] ?? 1;
  const move = node.translation ?? [0, 0, 0];
  const primitives = json.meshes[0].primitives;

  const bounds = () => {
    const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9];
    for (const p of primitives) {
      const a = json.accessors[p.attributes.POSITION];
      for (let k = 0; k < 3; k++) { low[k] = Math.min(low[k], a.min[k] / 32767 * scale + move[k]); high[k] = Math.max(high[k], a.max[k] / 32767 * scale + move[k]); }
    }
    return [low, high];
  };
  const [low, high] = bounds();
  const longest = Math.max(...sub(high, low));
  const [fl, fr, rl, rr] = wheels[name].map(w => [w.c[0], w.c[1] - w.r, w.c[2]]);
  const heights = [fl, fr, rl, rr].map(p => p[1]);
  const gap = (Math.max(...heights) - Math.min(...heights)) / longest * 4700;
  if (gap < TOLERANCE) return false;
  if (!json.extensionsRequired?.includes('EXT_meshopt_compression')) throw new Error(`${name}: padatkan dulu (compress_cars.mjs)`);

  // kerangka mobil: maju mengikuti kemiringan tapak, arahnya mengikuti roda belakang (bodi bisa tidak simetris); kiri = +x
  const yaw = (wheels[name][2].a[1] + wheels[name][3].a[1]) / 2;
  const axle = sub(mean(fl, fr), mean(rl, rr));
  const reach = Math.hypot(axle[0], axle[2]);
  const forward = unitOf([Math.sin(yaw) * reach, axle[1], Math.cos(yaw) * reach]);
  const across = sub(mean(fl, rl), mean(fr, rr));
  const up = unitOf(cross(forward, across));
  const left = cross(up, forward);
  const R = [left, up, forward];                      // baris = sumbu baru
  const pivot = mean(fl, fr, rl, rr);
  const turn = p => { const d = sub(p, pivot); return R.map((row, k) => dot(row, d) + pivot[k]); };

  // ---- titik dan normal ----
  const decoded = new Map();
  const read = index => {
    if (decoded.has(index)) return decoded.get(index);
    const packed = json.bufferViews[index].extensions.EXT_meshopt_compression;
    const out = new Uint8Array(packed.count * packed.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, packed.count, packed.byteStride, new Uint8Array(bin.subarray(packed.byteOffset, packed.byteOffset + packed.byteLength)), packed.mode, packed.filter);
    decoded.set(index, out);
    return out;
  };
  const world = primitives.map(p => {
    const a = json.accessors[p.attributes.POSITION];
    const q = new Int16Array(read(a.bufferView).buffer);
    const step = json.bufferViews[a.bufferView].byteStride / 2;
    const out = new Float64Array(a.count * 3);
    for (let i = 0; i < a.count; i++) out.set(turn([0, 1, 2].map(k => q[i * step + k] / 32767 * scale + move[k])), i * 3);
    return out;
  });
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const v of world) for (let i = 0; i < v.length; i++) { lo[i % 3] = Math.min(lo[i % 3], v[i]); hi[i % 3] = Math.max(hi[i % 3], v[i]); }
  const size = Math.max(...sub(hi, lo)) / 2;
  const centre = mean(lo, hi);
  const changed = new Map();
  primitives.forEach((p, index) => {
    const a = json.accessors[p.attributes.POSITION];
    const bytes = read(a.bufferView);
    const q = new Int16Array(bytes.buffer);
    const step = json.bufferViews[a.bufferView].byteStride / 2;
    a.min = [32767, 32767, 32767]; a.max = [-32767, -32767, -32767];
    for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) {
      const n = Math.round((world[index][i * 3 + k] - centre[k]) / size * 32767);
      q[i * step + k] = n; a.min[k] = Math.min(a.min[k], n); a.max[k] = Math.max(a.max[k], n);
    }
    changed.set(a.bufferView, bytes);
    for (const key of ['NORMAL', 'TANGENT']) {
      if (p.attributes[key] === undefined) continue;
      const b = json.accessors[p.attributes[key]];
      const raw = read(b.bufferView);
      if (changed.has(b.bufferView)) continue;
      const kind = { 5120: Int8Array, 5122: Int16Array, 5126: Float32Array }[b.componentType];
      const top = { 5120: 127, 5122: 32767, 5126: 1 }[b.componentType];
      const n = new kind(raw.buffer);
      const jump = json.bufferViews[b.bufferView].byteStride / kind.BYTES_PER_ELEMENT;
      for (let i = 0; i < b.count; i++) {
        const v = [0, 1, 2].map(k => n[i * jump + k] / top);
        const w = R.map(row => dot(row, v));
        for (let k = 0; k < 3; k++) n[i * jump + k] = b.componentType === 5126 ? w[k] : Math.max(-top, Math.min(top, Math.round(w[k] * top)));
      }
      changed.set(b.bufferView, raw);
    }
  });
  node.scale = [size, size, size];
  node.translation = centre;

  // ---- tulis ulang: tampilan lain disalin apa adanya ----
  const chunks = [];
  let at = 0;
  const push = bytes => { while (at % 8) { chunks.push(Buffer.alloc(1)); at++; } const start = at; chunks.push(Buffer.from(bytes)); at += bytes.length; return start; };
  json.bufferViews.forEach((view, index) => {
    const packed = view.extensions?.EXT_meshopt_compression;
    if (!packed) { view.byteOffset = push(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)); return; }
    const bytes = changed.has(index) ? MeshoptEncoder.encodeVertexBuffer(changed.get(index), packed.count, packed.byteStride) : bin.subarray(packed.byteOffset, packed.byteOffset + packed.byteLength);
    packed.byteOffset = push(bytes);
    packed.byteLength = bytes.length;
  });
  while (at % 4) { chunks.push(Buffer.alloc(1)); at++; }
  json.buffers[0].byteLength = at;
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(20);
  header.write('glTF', 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + text.length + at, 8);
  header.writeUInt32LE(text.length, 12); header.write('JSON', 16);
  const tail = Buffer.alloc(8);
  tail.writeUInt32LE(at, 0); tail.write('BIN\0', 4);
  fs.writeFileSync(file, Buffer.concat([header, text, tail, ...chunks]));

  // ---- driver dan setir (ruang kursi: pusat x/z, tanah y = 0, sisi terpanjang 4) ----
  const before = { shift: [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2], k: 4 / longest };
  const after = { shift: [centre[0], lo[1], centre[2]], k: 4 / (size * 2) };
  const carry = p => sub(turn(p.map((n, k) => n / before.k + before.shift[k])), after.shift).map(n => Number((n * after.k).toFixed(3)));
  const seat = list[name];
  if (seat) {
    [seat.x, seat.y, seat.z] = carry([seat.x, seat.y, seat.z]);
    if (seat.wheel) { seat.wheel.c = carry(seat.wheel.c); seat.wheel.grip = seat.wheel.grip.map(carry); }
  }
  console.log(`${name.slice(0, 40).padEnd(40)} selisih tapak ${gap.toFixed(0)} mm -> rata; angguk ${(Math.asin(forward[1]) * 57.3).toFixed(2)}° guling ${(Math.asin(left[1]) * 57.3).toFixed(2)}° belok ${(Math.asin(forward[0]) * 57.3).toFixed(2)}°`);
  return true;
}

const wanted = process.argv.slice(2);
const done = (wanted.length ? wanted : Object.keys(wheels)).filter(level);
fs.writeFileSync(seatsFile, JSON.stringify(seats, null, 1));
console.log(done.length ? `Jalankan: node scripts/build_wheels.mjs ${done.join(' ')}` : 'Semua mobil sudah rata.');
