/* Memadatkan public/cars/*.glb agar cepat diunduh dan hemat memori GPU .

   Pakai : node scripts/compress_cars.mjs [nama-file.glb ...]
   Urutan: optimize_cars.py -> build_driver_seats.py -> compress_cars.mjs -> build_wheels.mjs -> level_cars.mjs
           (skrip Python membaca model yang BELUM dipadatkan; jalankan optimize_cars.py lagi bila perlu).

   * Tekstur diperkecil sesuai ukuran bagian yang ditutupinya (maks 2048, lihat DENSITY), lalu disimpan WebP.
     Tekstur 4096 pada tombol setir hanya membebani memori: satu mobil pernah memakai 500 MB lebih.
   * Geometri dipadatkan dengan EXT_meshopt_compression (dibuka MeshoptDecoder di lib/car-loader.ts).
   Model yang sudah dipadatkan dilewati. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { MeshoptEncoder } from 'meshoptimizer';

const CARS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'cars');
const DENSITY = 1500;      // piksel tekstur per satuan mobil (panjang mobil = 4): cukup tajam dari kamera kokpit
const LARGEST = 2048;      // livery bodi
const DETAIL = 1024;       // tekstur bagian lain dan peta normal/kasar
const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

await MeshoptEncoder.ready;

function read(file) {
  const data = fs.readFileSync(file);
  const length = data.readUInt32LE(12);
  return { json: JSON.parse(data.subarray(20, 20 + length).toString()), bin: data.subarray(28 + length) };
}

/** Isi accessor sebagai Float32Array (posisi dan UV saja). */
function values({ json, bin }, index) {
  const accessor = json.accessors[index];
  const view = json.bufferViews[accessor.bufferView];
  const width = WIDTH[accessor.type];
  const stride = view.byteStride ?? BYTES[accessor.componentType] * width;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const out = new Float32Array(accessor.count * width);
  for (let i = 0; i < accessor.count; i++) {
    for (let k = 0; k < width; k++) {
      const at = start + i * stride + k * BYTES[accessor.componentType];
      out[i * width + k] = accessor.componentType === 5126 ? bin.readFloatLE(at) : accessor.componentType === 5122 ? bin.readInt16LE(at) / 32767 : NaN;
    }
  }
  return out;
}

function indicesOf({ json, bin }, index) {
  const accessor = json.accessors[index];
  const start = (json.bufferViews[accessor.bufferView].byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const out = new Uint32Array(accessor.count);
  for (let i = 0; i < accessor.count; i++) out[i] = accessor.componentType === 5125 ? bin.readUInt32LE(start + i * 4) : bin.readUInt16LE(start + i * 2);
  return out;
}

/** Semua referensi tekstur di dalam material: [jalur, info]. */
function textureRefs(value, trail = '') {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) =>
    /Texture$/.test(key) && child && 'index' in child ? [[key, child], ...textureRefs(child, key)] : textureRefs(child, key));
}

const sourceOf = texture => texture.extensions?.EXT_texture_webp?.source ?? texture.source;

async function compress(name) {
  const file = path.join(CARS, name);
  const model = read(file);
  const { json, bin } = model;
  if (json.extensionsRequired?.includes('EXT_meshopt_compression')) return console.log(`${name}: sudah padat`);
  const primitives = json.meshes[0].primitives;

  // ---- ukuran tekstur yang dibutuhkan ----
  const need = new Map();      // gambar -> { density, area, color, alpha }
  for (const primitive of primitives) {
    const material = json.materials?.[primitive.material];
    if (!material) continue;
    const refs = textureRefs(material);
    if (!refs.length) continue;
    const position = values(model, primitive.attributes.POSITION);
    const triangles = indicesOf(model, primitive.indices);
    const uvs = {};
    for (const [slot, info] of refs) {
      const attribute = primitive.attributes[`TEXCOORD_${info.texCoord ?? 0}`];
      if (attribute === undefined) continue;
      const uv = (uvs[attribute] ??= values(model, attribute));
      const repeat = info.extensions?.KHR_texture_transform?.scale ?? [1, 1];
      let surface = 0;
      const samples = [];
      const step = Math.max(1, Math.floor(triangles.length / 3 / 6000)) * 3;
      for (let t = 0; t < triangles.length; t += step) {
        const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
        const e = [0, 1, 2].map(k => position[b * 3 + k] - position[a * 3 + k]);
        const f = [0, 1, 2].map(k => position[c * 3 + k] - position[a * 3 + k]);
        const area = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
        const flat = Math.abs((uv[b * 2] - uv[a * 2]) * (uv[c * 2 + 1] - uv[a * 2 + 1]) - (uv[c * 2] - uv[a * 2]) * (uv[b * 2 + 1] - uv[a * 2 + 1])) / 2 * Math.abs(repeat[0] * repeat[1]);
        if (area > 0) { surface += area * (step / 3); samples.push([Math.sqrt(flat / area), area]); }
      }
      // kerapatan UV yang mewakili (median berbobot luas): bagian gambar per satuan model (sisi terpanjang = 2)
      samples.sort((x, y) => x[0] - y[0]);
      let half = samples.reduce((sum, s) => sum + s[1], 0) / 2;
      const middle = samples.find(s => (half -= s[1]) <= 0)?.[0] ?? 0;
      const image = sourceOf(json.textures[info.index]);
      const entry = need.get(image) ?? { size: 0, surface: 0, color: false, alpha: false };
      entry.size = Math.max(entry.size, middle > 0 ? (DENSITY * 2) / middle : Infinity);
      entry.surface = Math.max(entry.surface, surface);
      entry.color ||= /^(baseColor|emissive|diffuse|specularColor)Texture$/.test(slot);
      entry.alpha ||= slot === 'baseColorTexture' && material.alphaMode && material.alphaMode !== 'OPAQUE' || !/^(baseColor|emissive|normal|metallicRoughness|occlusion)Texture$/.test(slot);
      need.set(image, entry);
    }
  }
  const body = [...need.values()].filter(entry => entry.color).sort((a, b) => b.surface - a.surface)[0];

  const chunks = [];
  let size = 0;
  const push = data => {
    while (size % 8) { chunks.push(Buffer.alloc(1)); size++; }
    const at = size;
    chunks.push(Buffer.from(data));
    size += data.length;
    return at;
  };
  const views = [];
  let raw = 0;                 // ukuran buffer tiruan untuk geometri yang belum dipadatkan
  let pixels = 0;

  // ---- geometri ----
  const view = (data, stride, count, target, mode) => {
    const packed = mode === 'ATTRIBUTES' ? MeshoptEncoder.encodeVertexBuffer(data, count, stride) : MeshoptEncoder.encodeIndexBuffer(data, count, stride);
    while (raw % 4) raw++;
    views.push({
      buffer: 1, byteOffset: raw, byteLength: data.length, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: push(packed), byteLength: packed.length, byteStride: stride, count, mode } },
    });
    raw += data.length;
    return views.length - 1;
  };
  const accessors = [];
  for (const primitive of primitives) {
    const triangles = indicesOf(model, primitive.indices);
    // Urutkan ulang segitiga dan titik: lebih padat dan ramah cache GPU. Titik yang tidak dipakai ikut terbuang.
    const [remap, unique] = MeshoptEncoder.reorderMesh(triangles, true, true);
    for (const key of Object.keys(primitive.attributes)) {
      const accessor = json.accessors[primitive.attributes[key]];
      const from = json.bufferViews[accessor.bufferView];
      const stride = from.byteStride ?? BYTES[accessor.componentType] * WIDTH[accessor.type];
      const start = (from.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      const data = new Uint8Array(unique * stride);
      for (let i = 0; i < accessor.count; i++) {
        if (remap[i] !== 0xffffffff) data.set(bin.subarray(start + i * stride, start + (i + 1) * stride), remap[i] * stride);
      }
      if (accessor.componentType === 5126) {
        // UV: sisa bit pecahan yang tidak terlihat dibuang agar pemadatannya baik (~1/8000 lebar tekstur).
        const numbers = new Float32Array(data.buffer);
        for (let i = 0; i < numbers.length; i++) numbers[i] = Math.round(numbers[i] * 16384) / 16384;
      }
      const { byteOffset, ...rest } = accessor;
      accessors.push({ ...rest, bufferView: view(data, stride, unique, 34962, 'ATTRIBUTES'), count: unique });
      primitive.attributes[key] = accessors.length - 1;
    }
    const short = unique <= 65535;
    const packed = short ? Uint16Array.from(triangles) : triangles;
    accessors.push({ bufferView: view(new Uint8Array(packed.buffer, packed.byteOffset, packed.byteLength), short ? 2 : 4, triangles.length, 34963, 'TRIANGLES'), componentType: short ? 5123 : 5125, count: triangles.length, type: 'SCALAR' });
    primitive.indices = accessors.length - 1;
  }

  // ---- tekstur ----
  const images = [];
  for (const [index, image] of (json.images ?? []).entries()) {
    const from = json.bufferViews[image.bufferView];
    const data = bin.subarray(from.byteOffset ?? 0, (from.byteOffset ?? 0) + from.byteLength);
    const entry = need.get(index);
    const picture = sharp(data, { limitInputPixels: false });
    const { width, height, hasAlpha } = await picture.metadata();
    let limit = 4;             // tidak dipakai material mana pun
    if (entry) {
      const cap = entry === body || (entry.color && entry.surface > (body?.surface ?? 0) * 0.35) ? LARGEST : DETAIL;
      // naik ke pangkat dua terdekat supaya mipmap rapi; tidak pernah diperbesar
      limit = Math.min(cap, 2 ** Math.ceil(Math.log2(Math.max(64, Math.min(entry.size, 8192)))));
    }
    let next = picture.resize({ width: Math.min(limit, width), height: Math.min(limit, height), fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' });
    if (hasAlpha && !entry?.alpha) next = next.removeAlpha();
    const webp = await next.webp({ quality: entry?.color ? 88 : 92, smartSubsample: true, effort: 4 }).toBuffer({ resolveWithObject: true });
    pixels += webp.info.width * webp.info.height;
    views.push({ buffer: 0, byteOffset: push(webp.data), byteLength: webp.data.length });
    images.push({ ...(image.name && { name: image.name }), mimeType: 'image/webp', bufferView: views.length - 1 });
  }
  for (const texture of json.textures ?? []) {
    texture.extensions = { ...texture.extensions, EXT_texture_webp: { source: sourceOf(texture) } };
    delete texture.source;
  }

  const added = ['EXT_meshopt_compression', ...(images.length ? ['EXT_texture_webp'] : [])];
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), ...added])].sort();
  json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), ...added])].sort();
  Object.assign(json, { accessors, bufferViews: views });
  if (images.length) json.images = images;
  while (size % 4) { chunks.push(Buffer.alloc(1)); size++; }
  json.buffers = [{ byteLength: size }, { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } }];

  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(20);
  header.write('glTF', 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + text.length + size, 8);
  header.writeUInt32LE(text.length, 12); header.write('JSON', 16);
  const tail = Buffer.alloc(8);
  tail.writeUInt32LE(size, 0); tail.write('BIN\0', 4);
  const before = fs.statSync(file).size;
  fs.writeFileSync(file, Buffer.concat([header, text, tail, ...chunks]));
  console.log(`${name.slice(0, 44).padEnd(44)} ${(before / 1e6).toFixed(1).padStart(5)} -> ${((28 + text.length + size) / 1e6).toFixed(1).padStart(5)} MB   tekstur GPU ~${Math.round(pixels * 5.33 / 1e6)} MB`);
}

const wanted = process.argv.slice(2);
const files = (wanted.length ? wanted : fs.readdirSync(CARS)).filter(name => name.endsWith('.glb'));
for (const name of files) await compress(name);
