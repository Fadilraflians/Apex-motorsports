/* Setir mobil pemain yang ikut berputar. Model mobil tidak punya bagian setir tersendiri, jadi segitiga yang
   berada di cakram setir (data setir per mobil dari scripts/build_driver_seats.py) dipisahkan ke mesh baru
   yang berputar pada sumbu kolom setir. */
import { steeringAxis, type Wheel } from '@/lib/driver-model';

/** Cakram setir dalam ruang kursi: jari-jari dari tepi genggaman, tebal di sepanjang sumbu kolom. */
const RIM_MARGIN = 0.03;
const AXIAL_BACK = 0.06;   // ke arah driver (hub/airbag menonjol)
const AXIAL_FRONT = 0.07;  // ke arah dasbor (panel instrumen di baliknya tidak ikut)

/**
 * Pisahkan setir dari `car` (model mobil di dalam `group`) dan pasang pada poros yang bisa diputar.
 * unit = satuan grup per satuan kursi. Hasil: set(angle) dalam radian (positif = searah jarum jam dilihat driver),
 * atau null bila tidak ada segitiga setir yang ditemukan.
 */
export function detachSteeringWheel(THREE: any, group: any, car: any, wheel: Wheel, unit: number) {
  const centre = new THREE.Vector3(...wheel.c).multiplyScalar(unit);
  const axis = steeringAxis(THREE, wheel.tilt);
  const half = Math.abs(wheel.grip[1][0] - wheel.grip[0][0]) / 2 + 0.015;
  const radius = (half + RIM_MARGIN) * unit;
  const back = AXIAL_BACK * unit;
  const front = AXIAL_FRONT * unit;
  const region = new THREE.Box3(
    centre.clone().subScalar(radius + back + front),
    centre.clone().addScalar(radius + back + front),
  );

  group.updateMatrixWorld(true);
  const toGroup = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const pivot = new THREE.Group();
  pivot.position.copy(centre);
  const unpivot = new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z);
  const v = new THREE.Vector3();
  const box = new THREE.Box3();
  const meshes: any[] = [];
  car.traverse((mesh: any) => {
    if (mesh.isMesh && !mesh.isSkinnedMesh && !mesh.isInstancedMesh && mesh.geometry?.attributes?.position) meshes.push(mesh);
  });

  const inside = (point: any, grow = 1) => {
    v.copy(point).sub(centre);
    const along = v.dot(axis);
    if (along < -back * grow || along > front * grow) return false;
    return v.addScaledVector(axis, -along).length() <= radius * grow;
  };
  const p = new THREE.Vector3();

  let found = 0;
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    const matrix = new THREE.Matrix4().multiplyMatrices(toGroup, mesh.matrixWorld);
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!box.copy(geometry.boundingBox).applyMatrix4(matrix).intersectsBox(region)) continue;
    const position = geometry.attributes.position;
    const index = geometry.index;
    const count = index ? index.count : position.count;
    // Titik mana saja yang berada di cakram setir (ketat) dan di cakram yang diperlebar (diuji sekali per titik).
    const within = new Uint8Array(position.count);
    const near = new Uint8Array(position.count);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(matrix);
      within[i] = inside(p) ? 1 : 0;
      near[i] = inside(p, 1.45) ? 1 : 0;
    }
    // Bagian yang terhubung (komponen) diputar utuh bila sebagian besar berada di setir: tepi rim, tombol, dan
    // paddle tidak terpotong. Dulu hanya segitiga yang seluruhnya di dalam cakram yang ikut, sehingga tepi rim
    // tertinggal diam dan tampak setir ganda yang berkedip saat berputar.
    const parent = new Int32Array(position.count).map((_, i) => i);
    const root = (x: number): number => {
      while (parent[x] !== x) x = parent[x] = parent[parent[x]];
      return x;
    };
    for (let t = 0; t < count; t += 3) {
      const a = index ? index.getX(t) : t;
      const ra = root(a);
      parent[root(index ? index.getX(t + 1) : t + 1)] = ra;
      parent[root(index ? index.getX(t + 2) : t + 2)] = ra;
    }
    const total = new Map<number, number>();
    const close = new Map<number, number>();
    const touches = new Set<number>();
    for (let i = 0; i < position.count; i++) {
      const r = root(i);
      total.set(r, (total.get(r) ?? 0) + 1);
      if (near[i]) close.set(r, (close.get(r) ?? 0) + 1);
      if (within[i]) touches.add(r);
    }
    const whole = new Set<number>();
    touches.forEach(r => { if ((close.get(r) ?? 0) >= (total.get(r) ?? 1) * 0.85) whole.add(r); });
    const keep: number[] = [];
    const take: number[] = [];
    for (let t = 0; t < count; t += 3) {
      const a = index ? index.getX(t) : t;
      const b = index ? index.getX(t + 1) : t + 1;
      const c = index ? index.getX(t + 2) : t + 2;
      (whole.has(root(a)) || (within[a] && within[b] && within[c]) ? take : keep).push(a, b, c);
    }
    if (!take.length) continue;
    found += take.length / 3;
    // Geometri bisa dipakai bersama mobil lain bermodel sama: ubah salinannya saja.
    const own = geometry.clone();
    own.setIndex(keep);
    mesh.geometry = own;
    const part = new THREE.BufferGeometry();
    for (const name of Object.keys(own.attributes)) part.setAttribute(name, own.attributes[name]);
    part.setIndex(take);
    part.computeBoundingSphere();
    const spinning = new THREE.Mesh(part, mesh.material);
    spinning.matrixAutoUpdate = false;
    spinning.matrix.multiplyMatrices(unpivot, matrix);
    spinning.castShadow = mesh.castShadow;
    pivot.add(spinning);
    if (!keep.length) mesh.visible = false;
  }
  if (!found) return null;
  group.add(pivot);

  let turned = 0;
  return {
    set(angle: number) {
      if (Math.abs(angle - turned) < 0.002) return;
      turned = angle;
      pivot.quaternion.setFromAxisAngle(axis, angle);
    },
  };
}
