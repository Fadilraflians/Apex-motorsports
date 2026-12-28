/* Versi garasi tiap mobil -> public/cars/lite/*.glb dan *.tex, satu-satunya yang ditampilkan garasi (lib/car-stage.ts).

   Pakai : node scripts/build_lite_cars.mjs [nama-file.glb ...]
   Urutan: paling akhir, setelah compress_cars.mjs, build_wheels.mjs, dan level_cars.mjs.

   Semuanya dimuat di awal, sehingga mobil yang diklik langsung meluncur masuk tanpa menunggu model penuhnya (2-7 MB).
   Mobil ini tidak pernah ditukar dengan model penuh selama terlihat (dulu begitu, dan tampak seperti dua tampilan),
   jadi bahannya dibuat sama: kilap, relief, dan lapisan beningnya ikut. Letak, nama material, dan batas ukuran
   (min/max POSITION) juga sama persis dengan model penuh. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import picturer from 'sharp';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const CARS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'cars');
const OUT = path.join(CARS, 'lite');
const TRIANGLES = Number(process.env.LITE_TRIANGLES) || 64000;                  // jatah segitiga per mobil
const RICH = 105000, COARSE = 0.0016; // mobil rumit yang bentuknya masih meleset segini jauh mendapat jatah lebih
const SHADING = Number(process.env.LITE_SHADING) || 0.03; // bobot arah pantulan terhadap bentuk: 0 = bodi mengilap jadi belang
const COLOR = 128, LIVERY = 512, OTHER = 64; // sisi terpanjang tekstur yang selalu dimuat
/* Dengan tekstur sekecil itu saja mobil tampak buram selama meluncur. Gambar tajamnya disimpan terpisah (.tex) dan baru
   diurai saat mobilnya akan tampil: 47 mobil bertekstur besar sekaligus memakan sekitar 1 GB memori.
   Makin luas bagian mobil yang memakainya, makin besar gambarnya. */
const SHARP = [[0.04, 1024], [0.006, 512]], SHARPEST = 2048;
// Peta relief dan peta kasar/logam dipertahankan pada bagian yang luasnya paling sedikit segini; sisanya dirata-ratakan.
const DETAIL = 0.012;
const TYPED = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures = true; // untuk 'Prune'

/** Buang peta yang tidak terlihat bedanya. Pada bagian kecil, relief dibuang dan peta kasar/logam diganti nilai rata-ratanya. */
async function trim(material, picture, detailed) {
  delete material.occlusionTexture;
  if (!detailed) delete material.normalTexture;
  const base = material.pbrMetallicRoughness;
  if (base?.metallicRoughnessTexture && !detailed) {
    const { channels } = await picturer(picture(base.metallicRoughnessTexture), { limitInputPixels: false }).removeAlpha().toColourspace('srgb').stats();
    base.roughnessFactor = (base.roughnessFactor ?? 1) * (channels[1] ?? channels[0]).mean / 255;
    base.metallicFactor = (base.metallicFactor ?? 1) * (channels[2] ?? channels[0]).mean / 255;
    delete base.metallicRoughnessTexture;
  }
  for (const extension of Object.values(material.extensions ?? {})) {
    for (const key of Object.keys(extension)) if (/Texture$/.test(key) && key !== 'diffuseTexture') delete extension[key];
  }
}

function textureInfos(value) {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => (/Texture$/.test(key) && child && 'index' in child ? [[key, child]] : textureInfos(child)));
}

/**
 * Pisahkan segitiga yang terlihat dari luar: `outer` langsung terlihat, `inner` hanya lewat kaca. Sisanya (mesin,
 * rangka, balik bodi) dibuang. Mobil digambar ke peta kedalaman dari sekeliling, setinggi jangkauan kamera garasi.
 */
function visibility(parts, scale) {
  const SIDE = 640, NEAR = 0.0025;
  const depth = [new Float32Array(SIDE * SIDE), new Float32Array(SIDE * SIDE)]; // 0 = semua bagian menutupi, 1 = kaca tembus
  const seen = parts.map(part => new Uint8Array(part.indices.length / 3));
  const points = parts.map(part => new Float32Array(part.position.length));
  const half = Math.max(...scale.half) * 1.08;
  for (const lift of [3, 24, 50]) for (let turn = 0; turn < 10; turn++) {
    const a = ((turn + lift / 60) / 10) * Math.PI * 2, e = (lift * Math.PI) / 180;
    const right = [Math.cos(a), 0, -Math.sin(a)], way = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    const up = [way[1] * right[2] - way[2] * right[1], way[2] * right[0] - way[0] * right[2], way[0] * right[1] - way[1] * right[0]];
    depth[0].fill(-9); depth[1].fill(-9);
    parts.forEach(({ position, indices, glass }, at) => {
      const out = points[at];
      for (let i = 0; i < position.length; i += 3) {
        const x = position[i] - scale.centre[0], y = position[i + 1] - scale.centre[1], z = position[i + 2] - scale.centre[2];
        out[i] = ((x * right[0] + y * right[1] + z * right[2]) / half / 2.3 + 0.5) * SIDE;
        out[i + 1] = ((x * up[0] + y * up[1] + z * up[2]) / half / 2.3 + 0.5) * SIDE;
        out[i + 2] = x * way[0] + y * way[1] + z * way[2];
      }
      for (let t = 0; t < indices.length; t += 3) {
        const A = indices[t] * 3, B = indices[t + 1] * 3, C = indices[t + 2] * 3;
        const ax = out[A], ay = out[A + 1], bx = out[B], by = out[B + 1], cx = out[C], cy = out[C + 1];
        const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (Math.abs(area) < 1e-6) continue;
        const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(SIDE - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
        const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(SIDE - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5;
          const u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area, v = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const d = out[A + 2] * u + out[B + 2] * v + out[C + 2] * (1 - u - v), k = y * SIDE + x;
          if (d > depth[0][k]) depth[0][k] = d;
          if (!glass && d > depth[1][k]) depth[1][k] = d;
        }
      }
    });
    parts.forEach(({ indices }, at) => {
      const out = points[at], mark = seen[at];
      const shown = (x, y, d) => {
        const k = Math.min(SIDE - 1, Math.max(0, Math.floor(y))) * SIDE + Math.min(SIDE - 1, Math.max(0, Math.floor(x)));
        return d > depth[0][k] - NEAR ? 2 : d > depth[1][k] - NEAR ? 1 : 0;
      };
      for (let t = 0; t < indices.length; t += 3) {
        const m = t / 3;
        if (mark[m] === 2) continue;
        const A = indices[t] * 3, B = indices[t + 1] * 3, C = indices[t + 2] * 3;
        mark[m] = Math.max(mark[m], shown((out[A] + out[B] + out[C]) / 3, (out[A + 1] + out[B + 1] + out[C + 1]) / 3, (out[A + 2] + out[B + 2] + out[C + 2]) / 3),
          shown(out[A], out[A + 1], out[A + 2]), shown(out[B], out[B + 1], out[B + 2]), shown(out[C], out[C + 1], out[C + 2]));
      }
    });
  }
  parts.forEach((part, at) => {
    const pick = kind => part.indices.filter((_, i) => seen[at][(i / 3) | 0] === kind);
    part.outer = pick(2);
    part.inner = pick(1);
  });
}

function areaOf(position, indices) {
  let total = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const e = [0, 1, 2].map(k => position[b + k] - position[a + k]), f = [0, 1, 2].map(k => position[c + k] - position[a + k]);
    total += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
  }
  return total;
}

/**
 * Buang segitiga yang tembus: bagian dalam yang di model penuh tertutup, tetapi muncul setelah permukaan di atasnya
 * disederhanakan. Kedua model digambar dari sekeliling, lalu bahan yang terlihat di tiap titik dibandingkan.
 */
function tidy(parts, scale, before, best) {
  const SIDE = 900, half = Math.max(...scale.half) * 1.08;
  const depth = [new Float32Array(SIDE * SIDE), new Float32Array(SIDE * SIDE)];
  const front = [new Int32Array(SIDE * SIDE), new Int32Array(SIDE * SIDE)];
  const starts = [];
  let total = 0;
  best.forEach(indices => { starts.push(total); total += indices.length / 3; });
  const owner = new Int32Array(total);
  best.forEach((indices, at) => owner.fill(at, starts[at], starts[at] + indices.length / 3));
  const good = new Uint32Array(total), bad = new Uint32Array(total);
  let wrong = 0, all = 0;
  const points = parts.map(part => new Float32Array(part.position.length));
  const draw = (lists, deep, first, name) => {
    deep.fill(-9); first.fill(-1);
    lists.forEach((indices, at) => {
      if (parts[at].glass) return;
      const out = points[at];
      for (let t = 0; t < indices.length; t += 3) {
        const A = indices[t] * 3, B = indices[t + 1] * 3, C = indices[t + 2] * 3;
        const ax = out[A], ay = out[A + 1], bx = out[B], by = out[B + 1], cx = out[C], cy = out[C + 1];
        const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (Math.abs(area) < 1e-6) continue;
        const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(SIDE - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
        const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(SIDE - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5;
          const u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area, v = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const d = out[A + 2] * u + out[B + 2] * v + out[C + 2] * (1 - u - v), k = y * SIDE + x;
          if (d > deep[k]) { deep[k] = d; first[k] = name(at, t / 3); }
        }
      }
    });
  };
  for (const lift of [4, 26, 48]) for (let turn = 0; turn < 10; turn++) {
    const a = ((turn + lift / 60) / 10) * Math.PI * 2, e = (lift * Math.PI) / 180;
    const right = [Math.cos(a), 0, -Math.sin(a)], way = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    const up = [way[1] * right[2] - way[2] * right[1], way[2] * right[0] - way[0] * right[2], way[0] * right[1] - way[1] * right[0]];
    parts.forEach(({ position }, at) => {
      const out = points[at];
      for (let i = 0; i < position.length; i += 3) {
        const x = position[i] - scale.centre[0], y = position[i + 1] - scale.centre[1], z = position[i + 2] - scale.centre[2];
        out[i] = ((x * right[0] + y * right[1] + z * right[2]) / half / 2.3 + 0.5) * SIDE;
        out[i + 1] = ((x * up[0] + y * up[1] + z * up[2]) / half / 2.3 + 0.5) * SIDE;
        out[i + 2] = x * way[0] + y * way[1] + z * way[2];
      }
    });
    draw(before, depth[0], front[0], at => at);
    draw(best, depth[1], front[1], (at, t) => starts[at] + t);
    for (let k = 0; k < front[0].length; k++) {
      const mine = front[1][k];
      if (mine < 0) continue;
      all++;
      // Bahan yang sama satu titik di sampingnya bukan tembus, hanya tepi yang bergeser sedikit.
      const at = owner[mine], same = o => front[0][o] === at;
      if (same(k) || same(k - 1) || same(k + 1) || same(k - SIDE) || same(k + SIDE)) good[mine]++;
      else { bad[mine]++; wrong++; }
    }
  }
  let removed = 0;
  const kept = best.map((indices, at) => indices.filter((_, i) => {
    const m = starts[at] + ((i / 3) | 0), drop = bad[m] >= 4 && bad[m] > good[m] * 2;
    if (drop && i % 3 === 0) removed++;
    return !drop;
  }));
  return { kept, removed, wrong: wrong / all };
}

async function build(name) {
  const data = fs.readFileSync(path.join(CARS, name));
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + length).toString());
  const bin = data.subarray(28 + length);
  const primitives = json.meshes[0].primitives;

  const read = index => {
    const accessor = json.accessors[index];
    const view = json.bufferViews[accessor.bufferView];
    const packed = view.extensions.EXT_meshopt_compression;
    const bytes = new Uint8Array(packed.count * packed.byteStride);
    MeshoptDecoder.decodeGltfBuffer(bytes, packed.count, packed.byteStride, bin.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength), packed.mode, packed.filter);
    return { accessor, bytes, stride: packed.byteStride };
  };
  const floats = ({ accessor, bytes, stride }) => {
    const Type = TYPED[accessor.componentType], width = WIDTH[accessor.type];
    const all = new Type(bytes.buffer, 0, bytes.byteLength / Type.BYTES_PER_ELEMENT);
    const step = stride / Type.BYTES_PER_ELEMENT;
    const scale = accessor.normalized ? { 5120: 127, 5122: 32767, 5121: 255, 5123: 65535 }[accessor.componentType] : 1;
    const out = new Float32Array(accessor.count * width);
    for (let i = 0; i < accessor.count; i++) for (let k = 0; k < width; k++) out[i * width + k] = all[i * step + k] / scale;
    return out;
  };

  const picture = info => {
    const texture = json.textures[info.index];
    const from = json.bufferViews[json.images[texture.extensions?.EXT_texture_webp?.source ?? texture.source].bufferView];
    return bin.subarray(from.byteOffset ?? 0, (from.byteOffset ?? 0) + from.byteLength);
  };
  // Luas tiap bahan pada model penuh menentukan mana yang petanya dipertahankan.
  const spread = new Map();
  let whole = 0;
  for (const primitive of primitives) {
    const at = floats(read(primitive.attributes.POSITION)), index = read(primitive.indices);
    const list = new TYPED[index.accessor.componentType](index.bytes.buffer, 0, index.accessor.count);
    const size = areaOf(at, list);
    spread.set(primitive.material, (spread.get(primitive.material) ?? 0) + size);
    whole += size;
  }
  for (const [at, material] of (json.materials ?? []).entries()) await trim(material, picture, (spread.get(at) ?? 0) > DETAIL * whole);
  const parts = primitives.map(primitive => {
    const used = new Set(textureInfos(json.materials?.[primitive.material]).map(([, info]) => `TEXCOORD_${info.texCoord ?? 0}`));
    const attributes = {};
    for (const [key, index] of Object.entries(primitive.attributes)) if (!/^TEXCOORD/.test(key) || used.has(key)) attributes[key] = read(index);
    const index = read(primitive.indices);
    const raw = new TYPED[index.accessor.componentType](index.bytes.buffer, 0, index.accessor.count);
    return { primitive, attributes, indices: Uint32Array.from(raw), position: floats(attributes.POSITION), normal: attributes.NORMAL && floats(attributes.NORMAL) };
  });

  /* Titik yang letak dan UV-nya sama disatukan (normalnya boleh berbeda): tanpa ini, model yang tiap sisinya
     terpisah tidak bisa disederhanakan. Normal aslinya dipasang kembali lewat `corners`. */
  for (const part of parts) {
    const { position, normal, attributes } = part;
    const uvs = Object.entries(attributes).filter(([key]) => /^TEXCOORD/.test(key)).map(([, value]) => floats(value));
    const groups = new Map();
    part.uvs = uvs;
    part.group = new Array(position.length / 3);
    const first = new Uint32Array(position.length / 3);
    for (let i = 0; i < first.length; i++) {
      let key = `${Math.round(position[i * 3] * 32767)},${Math.round(position[i * 3 + 1] * 32767)},${Math.round(position[i * 3 + 2] * 32767)}`;
      for (const uv of uvs) key += `,${Math.round(uv[i * 2] * 2048)},${Math.round(uv[i * 2 + 1] * 2048)}`;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = []));
      group.push(i);
      part.group[i] = group;
      first[i] = group[0];
    }
    part.indices = part.indices.map(i => first[i]);
    // Arah pantulan rata-rata tiap titik gabungan, supaya lekuk bodi ikut dijaga saat disederhanakan.
    if (normal) {
      part.shading = new Float32Array(normal.length);
      for (const group of groups.values()) {
        const sum = [0, 1, 2].map(k => group.reduce((total, i) => total + normal[i * 3 + k], 0));
        const size = Math.hypot(...sum) || 1;
        for (const i of group) for (let k = 0; k < 3; k++) part.shading[i * 3 + k] = sum[k] / size;
      }
    }
    part.corners = indices => {
      if (!normal) return indices;
      const out = new Uint32Array(indices.length), n = [0, 0, 0];
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
        const e = [0, 1, 2].map(k => position[b + k] - position[a + k]), f = [0, 1, 2].map(k => position[c + k] - position[a + k]);
        n[0] = e[1] * f[2] - e[2] * f[1]; n[1] = e[2] * f[0] - e[0] * f[2]; n[2] = e[0] * f[1] - e[1] * f[0];
        for (let q = 0; q < 3; q++) {
          let best = -Infinity;
          for (const v of part.group[indices[t + q]]) {
            const dot = normal[v * 3] * n[0] + normal[v * 3 + 1] * n[1] + normal[v * 3 + 2] * n[2];
            if (dot > best) { best = dot; out[t + q] = v; }
          }
        }
      }
      return out;
    };
  }

  // Satu batas selisih bentuk untuk seluruh mobil: bagian yang polos disederhanakan lebih banyak daripada yang rumit.
  const simplify = (part, error, indices = part.indices) => {
    if (indices.length < 90) return indices;
    const smooth = part.shading
      ? MeshoptSimplifier.simplifyWithAttributes(indices, part.position, 3, part.shading, 3, [SHADING, SHADING, SHADING], null, 0, error, ['ErrorAbsolute', 'Prune'])[0]
      : MeshoptSimplifier.simplify(indices, part.position, 3, 0, error, ['ErrorAbsolute', 'Prune'])[0];
    if (error < 0.002 || smooth.length < 1500) return smooth;
    // Tapak ban dan velg yang sisi-sisinya saling lepas tidak bisa disederhanakan: titik yang berdekatan digabung.
    const joined = cluster(part, indices, error * 2);
    return joined.length < smooth.length * 0.6 ? joined : smooth;
  };
  const cluster = ({ position, uvs }, indices, cell) => {
    const cells = new Map(), at = new Map(), out = [], done = new Set();
    for (const i of indices) {
      if (at.has(i)) continue;
      let key = `${Math.round(position[i * 3] / cell)},${Math.round(position[i * 3 + 1] / cell)},${Math.round(position[i * 3 + 2] / cell)}`;
      for (const uv of uvs) key += `,${Math.round(uv[i * 2] * 24)},${Math.round(uv[i * 2 + 1] * 24)}`;
      if (!cells.has(key)) cells.set(key, i);
      at.set(i, cells.get(key));
    }
    for (let t = 0; t < indices.length; t += 3) {
      const face = [at.get(indices[t]), at.get(indices[t + 1]), at.get(indices[t + 2])];
      if (face[0] === face[1] || face[1] === face[2] || face[0] === face[2]) continue;
      const key = [...face].sort((a, b) => a - b).join();
      if (done.has(key)) continue;
      done.add(key);
      out.push(...face);
    }
    return Uint32Array.from(out);
  };
  // Penyederhanaan halus sekali di depan: pencarian batas di bawahnya jadi jauh lebih cepat.
  for (const part of parts) {
    part.indices = simplify(part, 0.0007);
    const material = json.materials?.[part.primitive.material];
    part.glass = material?.alphaMode === 'BLEND' || Boolean(material?.extensions?.KHR_materials_transmission);
  }
  const min = [0, 1, 2].map(k => Math.min(...parts.map(part => part.attributes.POSITION.accessor.min[k] / 32767)));
  const max = [0, 1, 2].map(k => Math.max(...parts.map(part => part.attributes.POSITION.accessor.max[k] / 32767)));
  const scale = { centre: min.map((v, k) => (v + max[k]) / 2), half: min.map((v, k) => (max[k] - v) / 2) };
  const before = parts.map(part => part.indices);
  visibility(parts, scale);
  let low = 0.0007, high = 0.05, best = null, used = 0, budget = TRIANGLES;
  for (let round = 0; round < 8; round++) {
    const error = round ? (low + high) / 2 : 0.004;
    const tried = parts.map(part => {
      const outer = simplify(part, error, part.outer), inner = simplify(part, error * 3, part.inner);
      const both = new Uint32Array(outer.length + inner.length);
      both.set(outer); both.set(inner, outer.length);
      return both;
    });
    const total = tried.reduce((sum, indices) => sum + indices.length / 3, 0);
    if (total <= budget) {
      best = tried; used = error; high = error;
      if (total <= budget * 0.9) continue;
      if (budget === RICH || error <= COARSE) break;
      budget = RICH; low = 0.0007; round = 0;
    } else {
      low = error;
      // Model yang tidak bisa sampai ke jatahnya: pakai hasil paling ringan.
      if (round === 7 && !best) { best = tried; used = error; }
    }
  }
  const first = tidy(parts, scale, before, best);
  const second = tidy(parts, scale, before, first.kept);
  best = second.kept;

  const chunks = [];
  let size = 0, raw = 0;
  const push = bytes => {
    while (size % 8) { chunks.push(Buffer.alloc(1)); size++; }
    const at = size;
    chunks.push(Buffer.from(bytes));
    size += bytes.length;
    return at;
  };
  const views = [], accessors = [], kept = [];
  const view = (bytes, stride, count, target, mode) => {
    const packed = mode === 'ATTRIBUTES' ? MeshoptEncoder.encodeVertexBuffer(bytes, count, stride) : MeshoptEncoder.encodeIndexBuffer(bytes, count, stride);
    while (raw % 4) raw++;
    views.push({
      buffer: 1, byteOffset: raw, byteLength: bytes.length, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: push(packed), byteLength: packed.length, byteStride: stride, count, mode } },
    });
    raw += bytes.length;
    return views.length - 1;
  };
  let triangles = 0, surface = 0;
  const extent = new Map();
  const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  parts.forEach((part, at) => {
    const { min, max } = part.attributes.POSITION.accessor;
    for (let k = 0; k < 3; k++) { box.min[k] = Math.min(box.min[k], min[k]); box.max[k] = Math.max(box.max[k], max[k]); }
    const indices = Uint32Array.from(part.corners(best[at]));
    if (!indices.length) return;
    triangles += indices.length / 3;
    const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, true);
    const attributes = {};
    for (const [key, { accessor, bytes, stride }] of Object.entries(part.attributes)) {
      const next = new Uint8Array(unique * stride);
      for (let i = 0; i < accessor.count; i++) if (remap[i] !== 0xffffffff) next.set(bytes.subarray(i * stride, (i + 1) * stride), remap[i] * stride);
      if (accessor.componentType === 5126) {
        const numbers = new Float32Array(next.buffer);
        for (let i = 0; i < numbers.length; i++) numbers[i] = Math.round(numbers[i] * 1024) / 1024;
      }
      const { byteOffset, ...rest } = accessor;
      accessors.push({ ...rest, bufferView: view(next, stride, unique, 34962, 'ATTRIBUTES'), count: unique });
      attributes[key] = accessors.length - 1;
    }
    const short = unique <= 65535;
    const list = short ? Uint16Array.from(indices) : indices;
    accessors.push({ bufferView: view(new Uint8Array(list.buffer), short ? 2 : 4, list.length, 34963, 'TRIANGLES'), componentType: short ? 5123 : 5125, count: list.length, type: 'SCALAR' });
    kept.push({ ...part.primitive, attributes, indices: accessors.length - 1 });
    // Luas permukaannya, untuk memilih ukuran teksturnya.
    const extents = areaOf(part.position, best[at]);
    extent.set(kept[kept.length - 1], extents);
    surface += extents;
  });
  // Batas ukuran seluruh mobil dititipkan ke bagian pertama: skala dan letaknya di panggung sama persis dengan model penuh.
  const bounds = accessors[kept[0].attributes.POSITION];
  bounds.min = box.min;
  bounds.max = box.max;
  json.meshes = [{ ...json.meshes[0], primitives: kept }];

  // Tekstur kecil; hanya yang masih dipakai.
  const kinds = new Map();
  const area = new Map();
  kept.forEach(primitive => textureInfos(json.materials?.[primitive.material]).forEach(([slot, info]) => {
    const source = json.textures[info.index].extensions?.EXT_texture_webp?.source ?? json.textures[info.index].source;
    const color = /^(baseColor|emissive|diffuse)Texture$/.test(slot);
    kinds.set(source, kinds.get(source) || color);
    area.set(source, (area.get(source) ?? 0) + extent.get(primitive));
  }));
  const livery = [...area].filter(([source]) => kinds.get(source)).sort((a, b) => b[1] - a[1])[0]?.[0];
  const sharp = {}, sharpParts = [];
  let sharpSize = 0;
  const images = [], imageAt = new Map();
  for (const [source, color] of kinds) {
    const from = json.bufferViews[json.images[source].bufferView];
    const side = source === livery ? LIVERY : color ? COLOR : OTHER;
    const webp = await picturer(bin.subarray(from.byteOffset ?? 0, (from.byteOffset ?? 0) + from.byteLength), { limitInputPixels: false })
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true }).webp({ quality: color ? 72 : 60, effort: 6 }).toBuffer();
    views.push({ buffer: 0, byteOffset: push(webp), byteLength: webp.length });
    imageAt.set(source, images.length);
    const id = `t${images.length}`;
    images.push({ name: id, mimeType: 'image/webp', bufferView: views.length - 1 });
    const large = source === livery ? SHARPEST : SHARP.find(([share]) => (area.get(source) ?? 0) > share * surface)?.[1] ?? 0;
    const original = bin.subarray(from.byteOffset ?? 0, (from.byteOffset ?? 0) + from.byteLength);
    const { width, height } = await picturer(original, { limitInputPixels: false }).metadata();
    if (large > side && Math.max(width, height) > side) {
      const fine = await picturer(original, { limitInputPixels: false }).resize({ width: large, height: large, fit: 'inside', withoutEnlargement: true }).webp({ quality: color ? 84 : 88, effort: 6 }).toBuffer();
      sharp[id] = [sharpSize, fine.length];
      sharpParts.push(fine);
      sharpSize += fine.length;
    }
  }
  json.textures = json.textures?.map(texture => {
    const source = imageAt.get(texture.extensions?.EXT_texture_webp?.source ?? texture.source);
    return { ...(texture.sampler !== undefined && { sampler: texture.sampler }), extensions: { EXT_texture_webp: { source: source ?? 0 } } };
  });
  if (!images.length) { delete json.images; delete json.textures; } else json.images = images;
  Object.assign(json, { accessors, bufferViews: views });
  while (size % 4) { chunks.push(Buffer.alloc(1)); size++; }
  json.buffers = [{ byteLength: size }, { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } }];

  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(20);
  header.write('glTF', 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + text.length + size, 8);
  header.writeUInt32LE(text.length, 12); header.write('JSON', 16);
  const tail = Buffer.alloc(8);
  tail.writeUInt32LE(size, 0); tail.write('BIN\0', 4);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), Buffer.concat([header, text, tail, ...chunks]));
  // Berkas .tex: panjang daftar (u32), daftar JSON { nama gambar: [letak, panjang] }, lalu gambar WebP berurutan.
  const list = Buffer.from(JSON.stringify(sharp)), size32 = Buffer.alloc(4);
  size32.writeUInt32LE(list.length);
  fs.writeFileSync(path.join(OUT, name.replace(/\.glb$/, '.tex')), Buffer.concat([size32, list, ...sharpParts]));
  console.log(`${name.slice(0, 44).padEnd(44)} ${String(Math.round(triangles)).padStart(6)} segitiga  selisih ${(used * 100).toFixed(2)}%  tembus ${(first.wrong * 100).toFixed(2)}% -> ${(second.wrong * 100).toFixed(2)}% (${first.removed + second.removed} dibuang)  ${images.length} gambar  ${Math.round((28 + text.length + size) / 1024)} KB + tajam ${Object.keys(sharp).length} gambar ${Math.round(sharpSize / 1024)} KB`);
}

const wanted = process.argv.slice(2);
for (const name of (wanted.length ? wanted : fs.readdirSync(CARS)).filter(file => file.endsWith('.glb'))) await build(name);
