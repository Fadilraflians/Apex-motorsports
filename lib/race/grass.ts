/* Rumput sungguhan di tepi lintasan: helai tiga dimensi di sekitar pemain, tumbuh di segitiga model yang memang rumput.
 * Saat memuat hanya dicatat segitiga mana yang rumput (warna teksturnya hijau dan menghadap ke atas); helainya baru
 * disebar per petak saat mobil mendekat. Warnanya dihitung dengan rumus yang sama dengan tanahnya (surface.ts). */
import type { Course } from './course';
import type { Surface } from './surface';

const CELL = 12;
/** Jarak rumput dari tepi aspal yang ikut ditumbuhi (m). */
const BAND = 15;

const random = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

function tuft(THREE: any, blades: number) {
  const position: number[] = [];
  for (let i = 0; i < blades; i++) {
    const angle = (i / blades) * Math.PI * 2 + random(i, 1) * 1.4;
    const from = 0.05 + random(i, 2) * 0.19;
    const x = Math.cos(angle * 1.7 + i) * from, z = Math.sin(angle * 1.7 + i) * from;
    const wx = Math.cos(angle) * 0.5, wz = Math.sin(angle) * 0.5;
    const lean = 0.3 + random(i, 3) * 0.55, tall = 0.6 + random(i, 4) * 0.55;
    // y = tinggi 0..1; lebar helai diatur di shader (attribute side).
    position.push(x, 0, z, -wx, -wz, x, 0, z, wx, wz, x - wz * lean, tall, z + wx * lean, 0, 0);
  }
  const data = new THREE.InterleavedBuffer(new Float32Array(position), 5);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0));
  geometry.setAttribute('side', new THREE.InterleavedBufferAttribute(data, 2, 3));
  const normal = new Float32Array(blades * 9);
  for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  return geometry;
}

export function createGrass(THREE: any, scene: any, track: any, course: Course, surface: Surface, options: { most: number; reach: number; blades: number; /** Jarak antar rumpun (m). */ gap: number }) {
  const GAP = options.gap;
  const keyOf = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
  /* Petak yang dekat lintasan beserta titik lintasan di sekitarnya. */
  const nearby = new Map<number, number[]>();
  const stride = Math.max(1, Math.round(4 / course.step));
  for (let i = 0; i < course.n; i += stride) {
    const seen = new Set<number>();
    for (const side of [-1, 1]) {
      const road = side < 0 ? course.roadLeft[i] : course.roadRight[i];
      for (let off = 0; off <= BAND; off += 5) {
        const lane = side * (road + off);
        const x = course.x[i] - course.tz[i] * lane, z = course.z[i] + course.tx[i] * lane;
        seen.add(keyOf(Math.floor(x / CELL), Math.floor(z / CELL)));
      }
    }
    seen.forEach(key => { const list = nearby.get(key); if (list) list.push(i); else nearby.set(key, [i]); });
  }

  /* Segitiga rumput per petak: 3 titik (x, y, z) dan terang teksturnya di tiap titik. */
  const cells = new Map<number, number[]>();
  /* Segitiga tanah berpasir/kerikil per petak (x, z tiga titik), untuk debu yang terlempar ban. */
  const loose = new Map<number, number[]>();
  const probe = document.createElement('canvas');
  probe.width = probe.height = 48;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  const linear = Float32Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const pictures = new Map<any, Uint8ClampedArray | null>();
  const picture = (image: any) => {
    if (!pictures.has(image)) {
      let data: Uint8ClampedArray | null = null;
      try {
        ctx!.clearRect(0, 0, 48, 48);
        ctx!.drawImage(image, 0, 0, 48, 48);
        data = ctx!.getImageData(0, 0, 48, 48).data;
      } catch { /* gambar tidak bisa dibaca: tanpa rumput di bahan itu */ }
      pictures.set(image, data);
    }
    return pictures.get(image)!;
  };
  /** Terang (linear) bila warnanya hijau rumput, kalau tidak 0. */
  const greenAt = (pixels: Uint8ClampedArray, u: number, v: number, tint: any) => {
    const px = Math.min(47, Math.floor((u - Math.floor(u)) * 48)), py = Math.min(47, Math.floor((v - Math.floor(v)) * 48));
    const o = (py * 48 + px) * 4;
    if (pixels[o + 3] < 200) return 0;
    const r = linear[pixels[o]] * tint.r, g = linear[pixels[o + 1]] * tint.g, b = linear[pixels[o + 2]] * tint.b;
    const most = Math.max(r, g, b);
    if (b > g || (g - Math.max(r * 0.93, b)) / (most + 0.03) < 0.085) return 0;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  /** Warna pasir, kerikil, atau tanah. */
  const sandAt = (pixels: Uint8ClampedArray, u: number, v: number, tint: any) => {
    const px = Math.min(47, Math.floor((u - Math.floor(u)) * 48)), py = Math.min(47, Math.floor((v - Math.floor(v)) * 48));
    const o = (py * 48 + px) * 4;
    const r = linear[pixels[o]] * tint.r, g = linear[pixels[o + 1]] * tint.g, b = linear[pixels[o + 2]] * tint.b;
    return pixels[o + 3] > 200 && r >= g && g > b && (r - b) / r > 0.22 && (r - b) / r < 0.75 && r > 0.06;
  };
  const inside = (x: number, z: number, list: number[], t: number, ys: number) => {
    const ax = list[t], az = list[t + ys], bx = list[t + 1 + ys], bz = list[t + 1 + ys * 2], qx = list[t + 2 + ys * 2], qz = list[t + 2 + ys * 3];
    const det = (bz - qz) * (ax - qx) + (qx - bx) * (az - qz);
    if (Math.abs(det) < 1e-6) return false;
    const u = ((bz - qz) * (x - qx) + (qx - bx) * (z - qz)) / det, v = ((qz - az) * (x - qx) + (ax - qx) * (z - qz)) / det;
    return u >= 0 && v >= 0 && u + v <= 1;
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  track.traverse((mesh: any) => {
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const { material, geometry } = mesh;
    const image = material.map?.image;
    if (!image || !ctx || material.transparent || material.alphaTest > 0 || material.userData?.overlay) return;
    const uv = geometry.attributes.uv, at = geometry.attributes.position, index = geometry.index;
    if (!uv || !at || !index) return;
    const pixels = picture(image);
    if (!pixels) return;
    const { y: tone, z: usual } = surface.toneOf(material);
    const turf = surface.isTurf(material), gravel = surface.isGravel(material);
    const matrix = mesh.matrixWorld;
    const turn = material.map.matrix;
    material.map.updateMatrix?.();
    const e = turn.elements;
    const list = index.array;
    for (let t = 0; t < list.length; t += 3) {
      const i = list[t], j = list[t + 1], k = list[t + 2];
      const u0 = (uv.getX(i) + uv.getX(j) + uv.getX(k)) / 3, v0 = (uv.getY(i) + uv.getY(j) + uv.getY(k)) / 3;
      const pu = e[0] * u0 + e[3] * v0 + e[6], pv = e[1] * u0 + e[4] * v0 + e[7];
      const lum = turf ? usual : gravel ? 0 : greenAt(pixels, pu, pv, material.color);
      const sand = !lum && (gravel || sandAt(pixels, pu, pv, material.color));
      if (!lum && !sand) continue;
      a.fromBufferAttribute(at, i).applyMatrix4(matrix);
      b.fromBufferAttribute(at, j).applyMatrix4(matrix);
      c.fromBufferAttribute(at, k).applyMatrix4(matrix);
      const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
      const ny = uz * vx - ux * vz, nx = uy * vz - uz * vy, nz = ux * vy - uy * vx;
      if (Math.abs(ny) < 0.8 * Math.hypot(nx, ny, nz)) continue;
      const x0 = Math.floor(Math.min(a.x, b.x, c.x) / CELL), x1 = Math.floor(Math.max(a.x, b.x, c.x) / CELL);
      const z0 = Math.floor(Math.min(a.z, b.z, c.z) / CELL), z1 = Math.floor(Math.max(a.z, b.z, c.z) / CELL);
      if ((x1 - x0) * (z1 - z0) > 900) continue;
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const key = keyOf(cx, cz);
        if (!nearby.has(key)) continue;
        if (sand) {
          let patch = loose.get(key);
          if (!patch) loose.set(key, (patch = []));
          patch.push(a.x, a.z, b.x, b.z, c.x, c.z);
          continue;
        }
        let cell = cells.get(key);
        if (!cell) cells.set(key, (cell = []));
        cell.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, lum * tone);
      }
    }
  });
  pictures.clear();
  if (!cells.size) return null;

  /* Helai per petak, dibuat saat pertama kali dibutuhkan. Tiap rumpun: x, y, z, terang, tinggi. */
  const grown = new Map<number, Float32Array>();
  const grow = (key: number, cx: number, cz: number) => {
    const known = grown.get(key);
    if (known) return known;
    const triangles = cells.get(key)!, close = nearby.get(key)!;
    const best = new Map<number, number[]>();
    const steps = Math.round(CELL / GAP);
    for (let t = 0; t < triangles.length; t += 10) {
      const [ax, ay, az, bx, by, bz, qx, qy, qz, tone] = triangles.slice(t, t + 10);
      const det = (bz - qz) * (ax - qx) + (qx - bx) * (az - qz);
      if (Math.abs(det) < 1e-6) continue;
      const x0 = cx * CELL, z0 = cz * CELL;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx, qx) - x0) / GAP) - 1), i1 = Math.min(steps - 1, Math.ceil((Math.max(ax, bx, qx) - x0) / GAP));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz, qz) - z0) / GAP) - 1), j1 = Math.min(steps - 1, Math.ceil((Math.max(az, bz, qz) - z0) / GAP));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const x = x0 + (i + random(cx * steps + i, cz * steps + j)) * GAP, z = z0 + (j + random(cz * steps + j, cx * steps + i + 0.5)) * GAP;
        const u = ((bz - qz) * (x - qx) + (qx - bx) * (z - qz)) / det, v = ((qz - az) * (x - qx) + (ax - qx) * (z - qz)) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const y = u * ay + v * by + (1 - u - v) * qy;
        const spot = i * steps + j, had = best.get(spot);
        // Permukaan teratas yang menang (tanah di bawahnya tidak ikut ditumbuhi).
        if (!had || had[1] < y) best.set(spot, [x, y, z, tone]);
      }
    }
    const out: number[] = [];
    best.forEach(([x, y, z, tone]) => {
      let away = Infinity;
      for (const i of close) {
        const dx = x - course.x[i], dz = z - course.z[i];
        const along = dx * course.tx[i] + dz * course.tz[i];
        if (Math.abs(along) > 5) continue;
        const lane = -dx * course.tz[i] + dz * course.tx[i];
        away = Math.min(away, lane < 0 ? -lane - course.roadLeft[i] : lane - course.roadRight[i]);
      }
      if (away < 0.35 || away > BAND + 4) return;
      // Dipangkas pendek di tepi lintasan, makin tinggi dan tidak rata di kejauhan.
      const tall = 0.055 + 0.05 * random(x, z) + 0.1 * Math.min(1, Math.max(0, (away - 2.5) / 7)) * (0.4 + random(z, x));
      out.push(x, y, z, tone, tall);
    });
    const packed = Float32Array.from(out);
    grown.set(key, packed);
    if (grown.size > 260) grown.delete(grown.keys().next().value!);
    return packed;
  };

  const geometry = tuft(THREE, options.blades);
  const spots = new THREE.InstancedInterleavedBuffer(new Float32Array(options.most * 5), 5);
  spots.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('spot', new THREE.InterleavedBufferAttribute(spots, 4, 0));
  geometry.setAttribute('tall', new THREE.InterleavedBufferAttribute(spots, 1, 4));
  geometry.instanceCount = 0;
  const focus = { value: new THREE.Vector3() }, wind = { value: 0 }, grassReach = { value: options.reach };
  const material = surface.patchGrass(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { grassFocus: focus, grassTime: wind, grassReach });
  material.userData.reach = grassReach;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 0.6;
  scene.add(mesh);

  let atX = Infinity, atZ = Infinity;
  let { most, reach } = options;
  const ring: { key: number; cx: number; cz: number; d: number }[] = [];
  return {
    mesh,
    /** Bagian rumput yang digambar (0..1), untuk GPU yang kewalahan. */
    thin(part: number) {
      most = Math.floor(options.most * part);
      reach = options.reach * Math.sqrt(part);
      material.userData.reach.value = reach;
      atX = Infinity;
    },
    /** Tanah di titik ini: rumput, kerikil/pasir, atau null (aspal, beton). */
    kindAt(x: number, z: number): 'rumput' | 'kerikil' | null {
      const made = surface.vergeAt(x, z);
      if (made) return made;
      const key = keyOf(Math.floor(x / CELL), Math.floor(z / CELL));
      const sand = loose.get(key);
      if (sand) for (let t = 0; t < sand.length; t += 6) if (inside(x, z, sand, t, 1)) return 'kerikil';
      const lawn = cells.get(key);
      if (lawn) for (let t = 0; t < lawn.length; t += 10) if (inside(x, z, lawn, t, 2)) return 'rumput';
      return null;
    },
    /** x, z = pusat rumput yang digambar (sedikit di depan mobil). */
    update(dt: number, x: number, y: number, z: number) {
      if (!mesh.visible) return;
      wind.value += dt;
      focus.value.set(x, y, z);
      if (Math.hypot(x - atX, z - atZ) < 4) return;
      atX = x;
      atZ = z;
      ring.length = 0;
      const span = Math.ceil((reach + 4) / CELL);
      const mx = Math.floor(x / CELL), mz = Math.floor(z / CELL);
      for (let cx = mx - span; cx <= mx + span; cx++) for (let cz = mz - span; cz <= mz + span; cz++) {
        const key = keyOf(cx, cz);
        if (!cells.has(key)) continue;
        const d = Math.hypot((cx + 0.5) * CELL - x, (cz + 0.5) * CELL - z);
        if (d < reach + CELL * 0.9) ring.push({ key, cx, cz, d });
      }
      ring.sort((p, q) => p.d - q.d);
      let used = 0;
      for (const { key, cx, cz } of ring) {
        const part = grow(key, cx, cz);
        const room = Math.min(part.length, most * 5 - used);
        spots.array.set(room === part.length ? part : part.subarray(0, room - (room % 5)), used);
        used += room - (room % 5);
        if (used >= most * 5) break;
      }
      geometry.instanceCount = used / 5;
      spots.clearUpdateRanges();
      spots.addUpdateRange(0, used);
      spots.needsUpdate = true;
    },
  };
}
