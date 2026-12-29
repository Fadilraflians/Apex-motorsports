/* Bayangan matahari mobil: bentuk mobil dari versi ringannya (satu geometri per mobil) digambar ke satu peta kedalaman
   yang mengikuti mobil pemain. Jauh lebih ringan daripada bayangan bawaan three.js yang menggambar model penuh.
   Di sampingnya disimpan tinggi bagian mobil yang menghalangi: bayangan ban tajam, bayangan atap dan sayap makin lembut
   (lihat surfCarGround di surface.ts). contactShade menghitung gelapnya aspal di kolong dan sekitar mobil. */
import { carUrl, createCar, liteUrl } from '@/lib/car-loader';

/** Setengah sisi kotak bayangan (m). */
const HALF = 26;
/** Tinggi mobil (m) yang setara nilai penuh di peta tinggi. */
const TALL = 2.5;
/** Lebar tepi lembut bayangan untuk tiap meter jarak dari benda ke aspal: matahari cerah, dan langit berawan tipis. */
const SOFT = 0.022, SOFT_CLOUDY = 0.16;

/**
 * Teduh di aspal karena bodi mobil menutupi langit: kolong gelap, telapak ban paling pekat, memudar ke luar bodi.
 * Dihitung dari bentuk mobil itu sendiri. geometry dalam ruang grup mobil (meter, aspal di y = 0).
 */
export function contactShade(THREE: any, geometry: any) {
  const STEP = 0.065, OUT = 1.1, BINS = 16, TURNS = 18;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const x0 = min.x - OUT, z0 = min.z - OUT;
  const nx = Math.ceil((max.x + OUT - x0) / STEP), nz = Math.ceil((max.z + OUT - z0) / STEP);
  const low = new Float32Array(nx * nz).fill(Infinity), high = new Float32Array(nx * nz);
  const at = geometry.attributes.position.array, list = geometry.index.array;
  const mark = (x: number, y: number, z: number) => {
    const i = Math.floor((z - z0) / STEP) * nx + Math.floor((x - x0) / STEP);
    const h = Math.max(0, y);
    if (h < low[i]) low[i] = h;
    if (h > high[i]) high[i] = h;
  };
  // Segitiga ditaburi titik serapat petak.
  for (let t = 0; t < list.length; t += 3) {
    const a = list[t] * 3, b = list[t + 1] * 3, c = list[t + 2] * 3;
    const size = Math.max(Math.hypot(at[a] - at[b], at[a + 2] - at[b + 2]), Math.hypot(at[b] - at[c], at[b + 2] - at[c + 2]), Math.hypot(at[c] - at[a], at[c + 2] - at[a + 2]));
    const n = Math.min(60, Math.ceil(size / (STEP * 0.7)));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = n ? i / n : 0, v = n ? j / n : 0, w = 1 - u - v;
      mark(at[a] * w + at[b] * u + at[c] * v, at[a + 1] * w + at[b + 1] * u + at[c + 1] * v, at[a + 2] * w + at[b + 2] * u + at[c + 2] * v);
    }
  }
  const reach = [0.03, 0.09, 0.16, 0.25, 0.36, 0.5, 0.68, 0.9, 1.2, 1.6, 2.1];
  const data = new Uint8Array(nx * nz * 4);
  for (let q = 0; q < nz; q++) for (let p = 0; p < nx; p++) {
    let shut = 0;
    for (let k = 0; k < TURNS; k++) {
      const turn = ((k + 0.5) / TURNS) * Math.PI * 2, dx = Math.cos(turn), dz = Math.sin(turn);
      let bins = 0;
      for (const d of reach) {
        const i = Math.floor(p + 0.5 + (dx * d) / STEP), j = Math.floor(q + 0.5 + (dz * d) / STEP);
        if (i < 0 || j < 0 || i >= nx || j >= nz) break;
        const cell = j * nx + i;
        if (high[cell] <= 0.02) continue;
        // Bagian langit yang tertutup, dibobot menurut sumbangannya ke terang aspal (sinus kuadrat ketinggian).
        const from = Math.floor((low[cell] ** 2 / (low[cell] ** 2 + d * d)) * BINS), to = Math.ceil((high[cell] ** 2 / (high[cell] ** 2 + d * d)) * BINS);
        if (to > from) bins |= ((1 << to) - 1) & ~((1 << from) - 1);
      }
      for (; bins; bins &= bins - 1) shut++;
    }
    const edge = Math.min(1, Math.min(p, q, nx - 1 - p, nz - 1 - q) / 5);
    data[(q * nx + p) * 4 + 3] = 255 * edge * Math.min(1, shut / (TURNS * BINS));
  }
  const texture = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  const width = nx * STEP, depth = nz * STEP;
  // Baris pertama data = z terkecil.
  const plane = new THREE.PlaneGeometry(width, depth).rotateX(Math.PI / 2).translate(x0 + width / 2, 0, z0 + depth / 2);
  return { texture, plane };
}

/** Titik-titik mobil versi ringan dalam satuan model; null bila tidak bisa dimuat. */
export async function loadSilhouette(THREE: any, file: string) {
  const car = await createCar(liteUrl(carUrl(file))).catch(() => null);
  if (!car) return null;
  car.object.updateMatrixWorld(true);
  const points: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  car.object.traverse((mesh: any) => {
    if (!mesh.isMesh || mesh.material.transparent) return;
    const { position } = mesh.geometry.attributes;
    const base = points.length / 3;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      points.push(p.x, p.y, p.z);
    }
    const list = mesh.geometry.index;
    const count = list ? list.count : position.count;
    for (let i = 0; i < count; i++) index.push(base + (list ? list.getX(i) : i));
  });
  car.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(index);
  return geometry;
}

export function createCarShadows(THREE: any, renderer: any, sunDir: any, uniforms: Record<string, { value: any }>, strength: number, options: { /** Sisi peta (piksel). */ size: number; cloudy: boolean }) {
  const SIZE = options.size;
  const depth = new THREE.DepthTexture(SIZE, SIZE, THREE.UnsignedIntType);
  depth.format = THREE.DepthFormat;
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthTexture: depth, format: THREE.RedFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  renderer.initRenderTarget(target);
  // Warna = tinggi bagian mobil di atas aspal; tingkat mip kasarnya dipakai untuk tahu cepat ada mobil di dekat titik itu.
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, toneMapped: false,
    vertexShader: `varying float vTall; void main() { vTall = position.y / ${TALL.toFixed(1)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: 'varying float vTall; void main() { gl_FragColor = vec4(clamp(vTall, 0.012, 1.0), 0.0, 0.0, 1.0); }',
  });
  const slant = Math.max(0.2, sunDir.y);
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const light = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 260);
  const right = new THREE.Vector3(), lift = new THREE.Vector3(), centre = new THREE.Vector3();
  const casters: { mesh: any; group: any }[] = [];
  uniforms.surfCarSun.value = depth;
  uniforms.surfCarHigh.value = target.texture;
  // x: tepi lembut per nilai peta tinggi, y: jari-jari pencarian, z: tepi terkecil, w: satu piksel (semua dalam uv peta).
  uniforms.surfCarSoft.value.set(((TALL / slant) * (options.cloudy ? SOFT_CLOUDY : SOFT)) / (HALF * 2), Math.min(0.38, (1.3 / slant) * (options.cloudy ? SOFT_CLOUDY : SOFT) + 0.05) / (HALF * 2), 0.9 / SIZE, 1 / SIZE);

  return {
    /** group = induk mobil; geometry sudah dalam ruang group. */
    add(group: any, geometry: any) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      casters.push({ mesh, group });
    },
    /** at, heading: mobil pemain. */
    update(at: any, heading: number) {
      if (!casters.length) return;
      centre.set(at.x + Math.sin(heading) * 14, at.y, at.z + Math.cos(heading) * 14);
      light.position.copy(centre).addScaledVector(sunDir, 120);
      light.lookAt(centre);
      light.updateMatrix();
      const texel = (HALF * 2) / SIZE;
      right.setFromMatrixColumn(light.matrix, 0);
      lift.setFromMatrixColumn(light.matrix, 1);
      const a = light.position.dot(right), b = light.position.dot(lift);
      light.position.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(lift, Math.round(b / texel) * texel - b);
      light.updateMatrix();
      light.matrixWorld.copy(light.matrix);
      light.matrixWorldInverse.copy(light.matrixWorld).invert();
      for (const { mesh, group } of casters) {
        mesh.visible = group.visible && group.position.distanceTo(centre) < HALF * 1.5;
        if (!mesh.visible) continue;
        group.updateWorldMatrix(false, false);
        mesh.matrixWorld.copy(group.matrixWorld);
      }
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.clear(true, true, false);
      renderer.render(scene, light);
      renderer.setRenderTarget(before);
      uniforms.surfCarMatrix.value.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse);
      uniforms.surfCarShade.value = strength;
    },
    dispose() {
      casters.forEach(({ mesh }) => mesh.geometry.dispose());
      material.dispose();
      target.dispose();
      depth.dispose();
    },
  };
}
export type CarShadows = ReturnType<typeof createCarShadows>;
