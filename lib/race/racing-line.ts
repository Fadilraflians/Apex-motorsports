/* Jalur hijau: panah di aspal yang menunjukkan garis balap ideal.
 * Hijau = kecepatan pas, kuning = sedikit berlebih, merah = terlalu kencang, kurangi sampai hijau. */
import { clamp, type Course } from './course';

const SPACING = 4.5;        // jarak antar panah (m)
const HALF_WIDTH = 0.95;    // setengah lebar panah (m)
const LENGTH = 2.4;         // panjang panah (m): memanjang agar tetap terbaca dari kamera rendah
const THICKNESS = 0.42;     // tebal garis panah (m)
const LIFT = 0.08;          // tinggi panah di atas aspal (m)
const LOOK_AHEAD = 260;     // warna dihitung untuk panah sejauh ini di depan mobil (m)

// Garis balap: pusat mobil dijaga sejauh ini dari tepi aspal, dan aspal yang sangat lebar
// (pit, run-off, persimpangan tata letak lain) tidak dipakai melebihi batas wajar lintasan itu.
const MARGIN = 1.7;
const MAX_HALF = 8;
const TAPER = 0.07;         // batas lajur menyempit paling cepat sekian meter per meter (tepi yang mendadak maju tidak mematahkan garis)
const ERODE = 10;           // tepi aspal diambil yang tersempit dalam ±10 m (data tepi yang melonjak diabaikan)

/** Urutan gambar mobil: setelah lintasan (0) dan panah di aspal. */
export const CAR_ORDER = 2;

const GREEN = [0.1, 0.95, 0.35];
const YELLOW = [1.0, 0.8, 0.1];
const RED = [1.0, 0.15, 0.12];

const median = (values: Float64Array) => {
  const sorted = Float64Array.from(values).sort();
  return sorted[sorted.length >> 1];
};

/** Batas lajur yang boleh dipakai garis balap di tiap titik: [kiri (negatif), kanan (positif)]. */
function usableBounds(course: Course) {
  const { n, step } = course;
  const capLeft = Math.min(MAX_HALF, median(course.roadLeft) * 1.3);
  const capRight = Math.min(MAX_HALF, median(course.roadRight) * 1.3);
  const reach = Math.max(1, Math.round(ERODE / step));
  const low = new Float64Array(n);
  const high = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let left = Infinity;
    let right = Infinity;
    for (let k = -reach; k <= reach; k++) {
      const j = course.wrap(i + k);
      left = Math.min(left, course.roadLeft[j]);
      right = Math.min(right, course.roadRight[j]);
    }
    low[i] = -Math.max(0, Math.min(left, capLeft) - MARGIN);
    high[i] = Math.max(0, Math.min(right, capRight) - MARGIN);
  }
  const slope = TAPER * step;
  for (let round = 0; round < 2; round++) {
    for (let k = 1; k < n * 2; k++) {
      const i = k % n;
      const back = course.wrap(i - 1);
      low[i] = Math.max(low[i], Math.min(0, low[back] - slope));
      high[i] = Math.min(high[i], Math.max(0, high[back] + slope));
    }
    for (let k = n * 2 - 2; k >= 0; k--) {
      const i = k % n;
      const next = course.wrap(i + 1);
      low[i] = Math.max(low[i], Math.min(0, low[next] - slope));
      high[i] = Math.min(high[i], Math.max(0, high[next] + slope));
    }
  }
  return { low, high };
}

/**
 * Garis balap dengan kelengkungan sekecil mungkin (masuk dari luar, menyentuh apex, keluar melebar),
 * sebagai offset melintang dari garis tengah (positif = kanan) di setiap titik lintasan.
 * Dihitung bertingkat: kasar dulu (cepat menemukan bentuk umum), lalu makin rapat.
 */
export function racingLane(course: Course) {
  const { n, length } = course;
  const { low, high } = usableBounds(course);
  const boundAt = (bounds: Float64Array, distance: number) => {
    const { i, u } = course.indexAt(distance);
    return bounds[i] + (bounds[course.wrap(i + 1)] - bounds[i]) * u;
  };

  let previous: { count: number; w: Float64Array } | null = null;
  for (const [spacing, sweeps] of [[24, 500], [12, 500], [6, 700]] as const) {
    const count = Math.max(16, Math.round(length / spacing));
    const each = length / count;
    const cx = new Float64Array(count);
    const cz = new Float64Array(count);
    const nx = new Float64Array(count);
    const nz = new Float64Array(count);
    const lo = new Float64Array(count);
    const hi = new Float64Array(count);
    const w = new Float64Array(count);
    for (let k = 0; k < count; k++) {
      const distance = k * each;
      const centre = course.at(distance, 0);
      const right = course.at(distance, 1);
      cx[k] = centre.x;
      cz[k] = centre.z;
      nx[k] = right.x - centre.x;
      nz[k] = right.z - centre.z;
      lo[k] = boundAt(low, distance);
      hi[k] = boundAt(high, distance);
      if (previous) {
        // mulai dari hasil tingkat sebelumnya
        const f = (k / count) * previous.count;
        const a = Math.floor(f) % previous.count;
        const b = (a + 1) % previous.count;
        w[k] = previous.w[a] + (previous.w[b] - previous.w[a]) * (f - Math.floor(f));
      }
      w[k] = clamp(w[k], lo[k], hi[k]);
    }
    const px = new Float64Array(count);
    const pz = new Float64Array(count);
    for (let k = 0; k < count; k++) {
      px[k] = cx[k] + nx[k] * w[k];
      pz[k] = cz[k] + nz[k] * w[k];
    }
    const at = (k: number) => (k + count) % count;
    // Gauss-Seidel: tiap titik dipindah ke posisi yang meminimalkan selisih kedua (lengkungan)
    // di sekitarnya, P* = (4(P[k-1] + P[k+1]) - P[k-2] - P[k+2]) / 6, lalu dibatasi lebar aspal.
    for (let sweep = 0; sweep < sweeps; sweep++) {
      for (let k = 0; k < count; k++) {
        const a = at(k - 2), b = at(k - 1), c = at(k + 1), d = at(k + 2);
        const tx = (4 * (px[b] + px[c]) - px[a] - px[d]) / 6;
        const tz = (4 * (pz[b] + pz[c]) - pz[a] - pz[d]) / 6;
        const value = clamp((tx - cx[k]) * nx[k] + (tz - cz[k]) * nz[k], lo[k], hi[k]);
        w[k] = value;
        px[k] = cx[k] + nx[k] * value;
        pz[k] = cz[k] + nz[k] * value;
      }
    }
    previous = { count, w };
  }

  // Ke resolusi lintasan, lalu dihaluskan (tiga kali ±4 m) agar panah mengalir tanpa patahan.
  const coarse = previous!;
  const fine = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const f = (course.s[i] / length) * coarse.count;
    const a = Math.floor(f) % coarse.count;
    const b = (a + 1) % coarse.count;
    fine[i] = coarse.w[a] + (coarse.w[b] - coarse.w[a]) * (f - Math.floor(f));
  }
  const reach = Math.max(1, Math.round(4 / course.step));
  let lane = fine;
  for (let pass = 0; pass < 3; pass++) {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += lane[course.wrap(i + k)];
      out[i] = pass < 2 ? clamp(sum / (2 * reach + 1), low[i], high[i]) : sum / (2 * reach + 1);
    }
    lane = out;
  }
  return lane;
}

export function createRacingLine(THREE: any, scene: any, course: Course, lane: Float64Array, profile: Float64Array, visible: boolean) {
  const count = Math.floor(course.length / SPACING);
  const laneAt = (distance: number) => {
    const { i, u } = course.indexAt(distance);
    return lane[i] + (lane[course.wrap(i + 1)] - lane[i]) * u;
  };
  // 2 lengan per panah, 2 segitiga per lengan = 12 titik
  const positions = new Float32Array(count * 12 * 3);
  const colors = new Float32Array(count * 12 * 3);
  const index = new Int32Array(count);
  let v = 0;
  const push = (x: number, y: number, z: number) => {
    positions[v * 3] = x;
    positions[v * 3 + 1] = y;
    positions[v * 3 + 2] = z;
    v++;
  };
  for (let k = 0; k < count; k++) {
    const s = k * SPACING;
    index[k] = course.indexAt(s).i;
    // Arah panah = arah garis balap itu sendiri (bukan arah garis tengah), supaya panah
    // menunjuk ke mana mobil harus bergerak saat garis menyeberang dari sisi ke sisi.
    const centre = course.at(s, laneAt(s));
    const ahead = course.at(s + 1.5, laneAt(s + 1.5));
    const behind = course.at(s - 1.5, laneAt(s - 1.5));
    const length = Math.hypot(ahead.x - behind.x, ahead.z - behind.z) || 1;
    const fx = (ahead.x - behind.x) / length;
    const fz = (ahead.z - behind.z) / length;
    // titik panah: maju `forward` sepanjang garis, geser `side` ke kanan (kanan = (-fz, fx))
    const vertex = (side: number, forward: number) => {
      const x = centre.x - fz * side + fx * forward;
      const z = centre.z + fx * side + fz * forward;
      // tinggi aspal tepat di titik itu: cari posisinya di lintasan dari titik terdekat
      const found = course.locate(x, z, centre.i);
      push(x, course.at(found.s, found.lateral).y + LIFT, z);
    };
    for (const side of [-1, 1]) {
      // lengan dari ujung depan ke sudut belakang
      vertex(0, LENGTH / 2); vertex(side * HALF_WIDTH, -LENGTH / 2); vertex(side * (HALF_WIDTH - THICKNESS), -LENGTH / 2);
      vertex(0, LENGTH / 2); vertex(side * (HALF_WIDTH - THICKNESS), -LENGTH / 2); vertex(0, LENGTH / 2 - THICKNESS);
    }
  }
  for (let i = 0; i < colors.length; i += 3) colors.set(GREEN, i);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const colorAttribute = new THREE.BufferAttribute(colors, 3);
  colorAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('color', colorAttribute);
  geometry.computeBoundingSphere();
  // Digambar bersama benda padat, setelah lintasan dan sebelum mobil (CAR_ORDER): bodi mobil selalu menutupi panah,
  // jadi panah tidak pernah tampak menempel di bemper.
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, blending: THREE.CustomBlending, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = CAR_ORDER - 1;
  mesh.visible = visible;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);

  const painted = new Int8Array(count); // 0 hijau, 1 kuning, 2 merah
  // Rentang panah yang warnanya berubah bingkai ini (bisa terbelah dua di garis start).
  const ranges: number[] = [];
  const paint = (k: number, tone: number) => {
    if (painted[k] === tone) return;
    painted[k] = tone;
    const rgb = tone === 2 ? RED : tone === 1 ? YELLOW : GREEN;
    for (let j = 0; j < 12; j++) colors.set(rgb, (k * 12 + j) * 3);
    const last = ranges.length - 1;
    if (last > 0 && ranges[last] === k - 1) ranges[last] = k;
    else ranges.push(k, k);
  };
  const flush = () => {
    if (!ranges.length) return;
    // Kirim ke GPU hanya panah yang berubah, bukan seluruh lintasan.
    colorAttribute.clearUpdateRanges();
    for (let r = 0; r < ranges.length; r += 2) colorAttribute.addUpdateRange(ranges[r] * 36, (ranges[r + 1] - ranges[r] + 1) * 36);
    colorAttribute.needsUpdate = true;
    ranges.length = 0;
  };
  const span = Math.ceil(LOOK_AHEAD / SPACING);
  const wrapK = (k: number) => ((k % count) + count) % count;
  let lastFirst = -1;

  return {
    setVisible(value: boolean) {
      mesh.visible = value;
    },
    /** Warnai panah di depan mobil sesuai apakah kecepatannya perlu dikurangi. */
    update(distance: number, speed: number) {
      if (!mesh.visible) return;
      const first = Math.ceil(distance / SPACING);
      const moved = Math.abs(first - lastFirst);
      if (lastFirst < 0 || (moved > 6 && moved < count - 6)) {
        // pindah tempat (mulai ulang / kembali ke lintasan): semua panah kembali hijau
        for (let k = 0; k < count; k++) paint(k, 0);
        flush();
      }
      lastFirst = first;
      // Panah yang baru terlewati kembali hijau; hanya panah di depan mobil yang dihitung.
      for (let j = -8; j < 0; j++) paint(wrapK(first + j), 0);
      for (let j = 0; j < span; j++) {
        const k = wrapK(first + j);
        // Kecepatan aman di panah ini (sudah termasuk jarak rem ke tikungan berikutnya).
        // Hijau = kecepatan sekarang pas, kuning = sedikit berlebih, merah = terlalu kencang:
        // panah tetap merah sampai mobil diperlambat ke kecepatan yang pas.
        const safe = profile[index[k]];
        paint(k, speed > safe * 1.12 + 1 ? 2 : speed > safe * 1.03 + 0.5 ? 1 : 0);
      }
      flush();
    },
  };
}
