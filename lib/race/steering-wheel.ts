/* Setir mobil pemain yang ikut berputar. Model mobil tidak punya bagian setir tersendiri, jadi potongan yang
   seluruhnya berada di dalam kotak setir (pusat, kemiringan, dan ukuran tiap mobil di public/models/driver-seats.json,
   diukur dari garis luar setir aslinya) dipindahkan ke poros yang berputar pada sumbu kolom setir. */
import { steeringAxis, type Wheel } from '@/lib/driver-model';

/** Kelonggaran kotak setir (ruang kursi): ke samping, ke arah driver (airbag menonjol), dan ke arah dasbor. */
const EDGE = 0.012;
const BACK = 0.07;
const FRONT = 0.075;
/** Potongan ikut berputar bila hampir seluruh titiknya di dalam kotak: dasbor dan dinding kabin tidak pernah terpotong. */
const WHOLE = 0.93;
/** Bagian kecil yang seluruhnya jauh di balik setir (tuas lampu, tombol dasbor) tetap diam. */
const NEAR = 0.045;

type Pick = { mesh: any; geometry: any; matrix: any; keep: number[]; take: number[] };

/** Cari potongan setir di dalam `car`; unit = satuan grup per satuan kursi. */
function findWheel(THREE: any, group: any, car: any, wheel: Wheel, unit: number): Pick[] {
  const axis = steeringAxis(THREE, wheel.tilt);
  const up = new THREE.Vector3(0, axis.z, -axis.y);
  const half = wheel.half ?? Math.abs(wheel.grip[1][0] - wheel.grip[0][0]) / 2 + 0.015;
  const top = (wheel.top ?? half) + EDGE;
  const bottom = (wheel.bottom ?? -half) - EDGE;
  const front = wheel.front ?? FRONT;
  const near = Math.max(NEAR, front * 0.6);
  const [cx, cy, cz] = wheel.c;
  const reach = Math.max(half, top, -bottom) + front;
  const centre = new THREE.Vector3(cx, cy, cz);
  const region = new THREE.Box3(centre.clone().subScalar(reach), centre.clone().addScalar(reach));

  group.updateMatrixWorld(true);
  // Titik model -> ruang kursi.
  const toSeat = new THREE.Matrix4().makeScale(1 / unit, 1 / unit, 1 / unit).multiply(new THREE.Matrix4().copy(group.matrixWorld).invert());
  const meshes: any[] = [];
  car.traverse((mesh: any) => {
    if (mesh.isMesh && mesh.visible && !mesh.isSkinnedMesh && !mesh.isInstancedMesh && mesh.geometry?.attributes?.position) meshes.push(mesh);
  });

  const found: Pick[] = [];
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    const matrix = new THREE.Matrix4().multiplyMatrices(toSeat, mesh.matrixWorld);
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!box.copy(geometry.boundingBox).applyMatrix4(matrix).intersectsBox(region)) continue;
    const position = geometry.attributes.position;
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const corner = index ? (i: number) => index.getX(i) : (i: number) => i;

    // Titik yang berimpit (jahitan tekstur, sisi tajam) disatukan, supaya satu benda tidak terhitung beberapa potong.
    const parent = new Int32Array(position.count);
    const inside = new Uint8Array(position.count), close = new Uint8Array(position.count);
    const seen = new Map<number, number>();
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(matrix);
      const key = Math.round((p.x + 4) * 5000) + (Math.round((p.y + 4) * 5000) + Math.round((p.z + 4) * 5000) * 65536) * 65536;
      const first = seen.get(key);
      parent[i] = first ?? i;
      if (first === undefined) seen.set(key, i);
      const u = p.x - cx, y = p.y - cy, z = p.z - cz;
      const v = y * up.y + z * up.z, along = y * axis.y + z * axis.z;
      // Setir yang dipotong dari kolomnya: di sekitar lingkarnya hanya lingkar itu sendiri, bukan tuas di belakangnya.
      const lever = wheel.cut && along > 0.035 && Math.abs(u) > half * 0.8;
      inside[i] = !lever && Math.abs(u) <= half + EDGE && v <= top && v >= bottom && along >= -BACK && along <= front ? 1 : 0;
      close[i] = along < near ? 1 : 0;
    }
    const root = (x: number): number => {
      while (parent[x] !== x) x = parent[x] = parent[parent[x]];
      return x;
    };
    for (let t = 0; t < count; t += 3) {
      const a = root(corner(t));
      parent[root(corner(t + 1))] = a;
      parent[root(corner(t + 2))] = a;
    }
    const total = new Int32Array(position.count), within = new Int32Array(position.count), touching = new Uint8Array(position.count);
    for (let i = 0; i < position.count; i++) {
      const r = root(i);
      total[r]++;
      within[r] += inside[i];
      touching[r] |= close[i];
    }
    const keep: number[] = [], take: number[] = [];
    for (let t = 0; t < count; t += 3) {
      const a = corner(t), b = corner(t + 1), c = corner(t + 2), r = root(a);
      const whole = touching[r] === 1 && within[r] >= total[r] * WHOLE;
      // Setir yang menyatu dengan kolomnya: dipotong tepat di batas kotak (hanya mobil bertanda `cut`).
      const part = wheel.cut && within[r] >= total[r] * 0.4 && inside[a] && inside[b] && inside[c];
      (whole || part ? take : keep).push(a, b, c);
    }
    if (take.length) found.push({ mesh, geometry, matrix, keep, take });
  }
  return found;
}

/** Bagian dari geometri: titiknya dipakai bersama, hanya daftar segitiganya yang lain. */
function subset(THREE: any, geometry: any, index: number[]) {
  const part = new THREE.BufferGeometry();
  for (const name of Object.keys(geometry.attributes)) part.setAttribute(name, geometry.attributes[name]);
  part.setIndex(index);
  return part;
}

/** Bahan interior sering bertanda tembus pandang walau padat. Urutan gambarnya lalu bergantung pada letak benda dan
 *  berubah saat setir berputar (dasbor menimpa setir), jadi bagian setir yang padat digambar sebagai benda padat. */
function solid(material: any): any {
  if (Array.isArray(material)) return material.map(solid);
  if (!material?.transparent || material.opacity < 0.97 || material.transmission > 0) return material;
  const copy = material.clone();
  copy.transparent = false;
  copy.depthWrite = true;
  copy.alphaTest = Math.max(material.alphaTest, 0.5);
  return copy;
}

/** Geometri bisa dipakai bersama mobil lain bermodel sama: yang asli tidak diubah. */
function cutOut(THREE: any, { mesh, geometry, keep }: Pick) {
  const own = subset(THREE, geometry, keep);
  own.boundingBox = geometry.boundingBox;
  own.boundingSphere = geometry.boundingSphere;
  mesh.geometry = own;
  if (!keep.length) mesh.visible = false;
}

/** Mobil dengan setir buatan (`virtual`): setir bawaan modelnya, bila ada, disembunyikan supaya tidak dobel.
 *  Hasil: show(on) untuk menampilkannya lagi saat drivernya (dan setir buatannya) tidak tampil. */
export function hideSteeringWheel(THREE: any, group: any, car: any, wheel: Wheel | undefined, unit: number) {
  if (!wheel?.virtual || !wheel.own) return null;
  const picks = findWheel(THREE, group, car, { ...wheel, ...wheel.own }, unit);
  picks.forEach(pick => cutOut(THREE, pick));
  const cut = picks.map(({ mesh, geometry }) => ({ mesh, whole: geometry, rest: mesh.geometry, visible: mesh.visible }));
  return (on: boolean) => cut.forEach(({ mesh, whole, rest, visible }) => {
    mesh.geometry = on ? whole : rest;
    mesh.visible = on || visible;
  });
}

/**
 * Pisahkan setir dari `car` (model mobil di dalam `group`) dan pasang pada poros yang bisa diputar.
 * unit = satuan grup per satuan kursi. Hasil: set(angle) dalam radian (positif = searah jarum jam dilihat driver),
 * atau null bila mobilnya memakai setir buatan (lihat hideSteeringWheel) atau tidak ada potongan setir yang ditemukan.
 */
export function detachSteeringWheel(THREE: any, group: any, car: any, wheel: Wheel, unit: number) {
  if (wheel.virtual) {
    return null;
  }
  const picks = findWheel(THREE, group, car, wheel, unit);
  if (!picks.length) return null;
  const axis = steeringAxis(THREE, wheel.tilt);
  const pivot = new THREE.Group();
  pivot.name = 'steering-wheel';
  pivot.position.set(...wheel.c).multiplyScalar(unit);
  // Ruang kursi -> ruang poros.
  const place = new THREE.Matrix4().makeScale(unit, unit, unit).multiply(new THREE.Matrix4().makeTranslation(-wheel.c[0], -wheel.c[1], -wheel.c[2]));
  for (const pick of picks) {
    const { mesh, matrix, take } = pick;
    cutOut(THREE, pick);
    const part = subset(THREE, pick.geometry, take);
    part.computeBoundingSphere();
    const spinning = new THREE.Mesh(part, solid(mesh.material));
    spinning.matrixAutoUpdate = false;
    spinning.matrix.multiplyMatrices(place, matrix);
    spinning.castShadow = mesh.castShadow;
    pivot.add(spinning);
  }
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
