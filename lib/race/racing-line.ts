/* Jalur hijau: panah di aspal yang menunjukkan garis balap ideal.
 * Hijau = kecepatan pas, kuning = sedikit berlebih, merah = terlalu kencang, kurangi sampai hijau. */
import { clamp, type Course } from './course';

const SPACING = 4.5;        // jarak antar panah (m)
const HALF_WIDTH = 0.95;    // setengah lebar panah (m)
const LENGTH = 2.4;         // panjang panah (m): memanjang agar tetap terbaca dari kamera rendah
const THICKNESS = 0.42;     // tebal garis panah (m)
const LOOK_AHEAD = 260;     // warna dihitung untuk panah sejauh ini di depan mobil (m)

const GREEN = [0.1, 0.95, 0.35];
const YELLOW = [1.0, 0.8, 0.1];
const RED = [1.0, 0.15, 0.12];

/** Offset melintang garis balap (sama dengan cara AI memilih jalur), dihaluskan. */
export function racingLane(course: Course, profile: Float64Array) {
  const { n, step } = course;
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const ahead = course.at(course.s[i] + 18 + profile[i] * 0.5);
    raw[i] = clamp(-ahead.curve * 240, -(course.roadLeft[i] - 2), course.roadRight[i] - 2);
  }
  // rata-rata bergeser ±12 m agar panah mengalir mulus
  const reach = Math.max(1, Math.round(12 / step));
  const lane = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += raw[course.wrap(i + k)];
    lane[i] = clamp(sum / (2 * reach + 1), -(course.roadLeft[i] - 1.5), course.roadRight[i] - 1.5);
  }
  return lane;
}

export function createRacingLine(THREE: any, scene: any, course: Course, profile: Float64Array, visible: boolean) {
  const lane = racingLane(course, profile);
  const count = Math.floor(course.length / SPACING);
  const laneAt = (distance: number) => {
    const { i, u } = course.indexAt(distance);
    return lane[i] + (lane[course.wrap(i + 1)] - lane[i]) * u;
  };
  // 2 lengan per panah, 2 segitiga per lengan = 12 titik
  const positions = new Float32Array(count * 12 * 3);
  const colors = new Float32Array(count * 12 * 3);
  const index = new Int32Array(count);
  const point = (distance: number, side: number, forward: number) => {
    const base = course.at(distance, laneAt(distance));
    const fx = Math.sin(base.heading), fz = Math.cos(base.heading);
    // kanan = lane positif = (-fz, fx)
    const x = base.x - fz * side + fx * forward;
    const z = base.z + fx * side + fz * forward;
    const y = course.at(distance + forward, laneAt(distance) + side).y + 0.07;
    return [x, y, z];
  };
  let v = 0;
  const push = (p: number[]) => { positions.set(p, v * 3); v++; };
  for (let k = 0; k < count; k++) {
    const s = k * SPACING;
    index[k] = course.indexAt(s).i;
    for (const side of [-1, 1]) {
      // lengan dari ujung depan ke sudut belakang
      const tipOuter = point(s, 0, LENGTH / 2);
      const tipInner = point(s, 0, LENGTH / 2 - THICKNESS);
      const backOuter = point(s, side * HALF_WIDTH, -LENGTH / 2);
      const backInner = point(s, side * (HALF_WIDTH - THICKNESS), -LENGTH / 2);
      push(tipOuter); push(backOuter); push(backInner);
      push(tipOuter); push(backInner); push(tipInner);
    }
  }
  for (let i = 0; i < colors.length; i += 3) colors.set(GREEN, i);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const colorAttribute = new THREE.BufferAttribute(colors, 3);
  geometry.setAttribute('color', colorAttribute);
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 2;
  mesh.visible = visible;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);

  const painted = new Int8Array(count); // 0 hijau, 1 kuning, 2 merah
  const paint = (k: number, tone: number) => {
    if (painted[k] === tone) return false;
    painted[k] = tone;
    const rgb = tone === 2 ? RED : tone === 1 ? YELLOW : GREEN;
    for (let j = 0; j < 12; j++) colors.set(rgb, (k * 12 + j) * 3);
    return true;
  };

  return {
    setVisible(value: boolean) {
      mesh.visible = value;
    },
    /** Warnai panah di depan mobil sesuai apakah kecepatannya perlu dikurangi. */
    update(distance: number, speed: number) {
      if (!mesh.visible) return;
      let changed = false;
      const first = Math.ceil(distance / SPACING);
      for (let j = 0; j < count; j++) {
        const k = ((first + j) % count + count) % count;
        const ahead = j * SPACING;
        let tone = 0;
        if (ahead < LOOK_AHEAD) {
          // Kecepatan aman di panah ini (sudah termasuk jarak rem ke tikungan berikutnya).
          // Hijau = kecepatan sekarang pas, kuning = sedikit berlebih, merah = terlalu kencang:
          // panah tetap merah sampai mobil diperlambat ke kecepatan yang pas.
          const safe = profile[index[k]];
          if (speed > safe * 1.12 + 1) tone = 2;
          else if (speed > safe * 1.03 + 0.5) tone = 1;
        }
        changed = paint(k, tone) || changed;
      }
      if (changed) colorAttribute.needsUpdate = true;
    },
  };
}
