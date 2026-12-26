/* Model 3D driver yang duduk di mobil, dipakai showroom (car-stage) dan balapan (race/game).
   Pose duduk dipanggang oleh scripts/build_seated_driver.py, posisi kursi per mobil oleh
   scripts/build_driver_seats.py, dan livery tiap driver oleh scripts/build_driver_variants.py. */
import type { Driver } from './drivers';

/** Setir mobil (ruang kursi): pusat, titik genggam kiri (x kecil) dan kanan (x besar), kemiringan (derajat). */
export type Wheel = { c: number[]; grip: number[][]; tilt: number; /** Model mobil tanpa setir: dibuatkan. */ virtual?: boolean };
/** Kursi per mobil dalam ruang mobil yang dipusatkan: roda di y=0, sisi terpanjang 4, depan +z. */
export type Seat = { x: number; y: number; z: number; s: number; wheel?: Wheel; /** Titik mata kamera POV: jalan di depan terlihat, tidak tertutup atap atau dasbor. */ eye?: [number, number, number] };
type Joints = { shoulder: number[]; elbow: number[]; wrist?: number[]; grip: number[] };
type Kit = { scene: any; hip: number[]; arms: Record<'left' | 'right', Joints>; seats: Record<string, Seat> };

/** Sumbu putar setir (ruang kursi, menunjuk ke depan menjauhi driver); tilt = puncak setir condong ke depan (derajat). */
export function steeringAxis(THREE: any, tilt: number) {
  const t = (tilt * Math.PI) / 180;
  return new THREE.Vector3(0, -Math.sin(t), Math.cos(t));
}

// Mobil tanpa data kursi: perkiraan umum kabin mobil sport (kursi kiri, sedikit di belakang tengah).
const FALLBACK_SEAT: Seat = { x: 0.32, y: 0.225, z: 0.1, s: 0.32 };

let kit: Promise<Kit> | null = null;
export function loadDriverKit(): Promise<Kit> {
  kit ??= Promise.all([
    import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync('/models/race-driver-seated.glb?v=1')),
    fetch('/models/race-driver-seated.json?v=3').then(r => r.json()),
    fetch('/models/driver-seats.json?v=7').then(r => r.json()),
  ]).then(([gltf, meta, seats]) => ({ scene: gltf.scene, hip: meta.hip as number[], arms: meta.arms, seats: seats as Record<string, Seat> }));
  kit.catch(() => { kit = null; });
  return kit;
}

const SLOTS: Record<string, string> = { RT_DriverSuit: 'suit', RT_Helemt: 'helmet', RT_Helemt_trasparent: 'helmet', RT_Gloves: 'gloves' };
const textures = new Map<string, Promise<any>>();
// Per model dasar (duduk/berdiri) dan per livery: kunci swap adalah material asli model dasar itu.
const dressed = new Map<string, Promise<Map<any, any>>>();

function loadTexture(THREE: any, url: string) {
  let texture = textures.get(url);
  if (!texture) {
    texture = new THREE.TextureLoader().loadAsync(url).then((map: any) => {
      // Sama seperti tekstur glTF: tidak dibalik, ulang di tepi, ruang warna sRGB.
      map.flipY = false;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.colorSpace = THREE.SRGBColorSpace;
      return map;
    });
    texture!.catch(() => textures.delete(url));
    textures.set(url, texture!);
  }
  return texture!;
}

/** Material pengganti (asli -> livery driver), dibuat sekali per driver. */
function liveryMaterials(THREE: any, base: any, driver: Driver) {
  const name = driver.textures!;
  const cacheKey = `${base.uuid}:${name}`;
  let result = dressed.get(cacheKey);
  if (!result) {
    result = (async () => {
      const originals = new Set<any>();
      base.traverse((part: any) => part.isMesh && originals.add(part.material));
      const swap = new Map<any, any>();
      await Promise.all([...originals].map(async material => {
        const slot = SLOTS[material.name];
        if (!slot) return;
        const copy = material.clone();
        copy.map = await loadTexture(THREE, `/models/drivers/${name}-${slot}.webp?v=1`);
        swap.set(material, copy);
      }));
      return swap;
    })();
    result.catch(() => dressed.delete(cacheKey));
    dressed.set(cacheKey, result);
  }
  return result;
}

/** Kuncir rambut dari bawah belakang helm, turun melewati kerah HANS (satuan model duduk). */
function ponytail(THREE: any, driver: Driver) {
  const group = new THREE.Group();
  group.name = 'ponytail';
  const hair = new THREE.MeshStandardMaterial({ color: driver.hair, roughness: 0.55, metalness: 0.05 });
  const tie = new THREE.MeshStandardMaterial({ color: driver.suit, roughness: 0.4 });
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.47, -0.7),
    new THREE.Vector3(0, 1.41, -0.83),
    new THREE.Vector3(0.012, 1.28, -0.93),
    new THREE.Vector3(0.02, 1.12, -0.97),
    new THREE.Vector3(0.01, 0.98, -0.96),
  ]);
  const sphere = new THREE.SphereGeometry(1, 14, 10);
  const count = 9;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const radius = 0.075 * (1 - t * 0.62);
    const bead = new THREE.Mesh(sphere, hair);
    bead.position.copy(path.getPointAt(t));
    // Tiap ruas kepang sedikit lonjong searah kuncir dan bergeser kiri-kanan.
    bead.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), path.getTangentAt(t));
    bead.scale.set(radius, radius * 1.55, radius * 0.92);
    bead.position.x += (i % 2 ? 1 : -1) * radius * 0.22;
    group.add(bead);
  }
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.016, 8, 20), tie);
  band.position.copy(path.getPointAt(0.1));
  band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), path.getTangentAt(0.1));
  group.add(band);
  return group;
}

// Kepala, helm, visor, dan kerah HANS: disembunyikan di kamera POV (kamera ada di dalam helm).
const HEAD_PARTS = ['Object_4', 'Object_6', 'Object_8', 'Object_10', 'Object_12', 'Object_28'];
/** Titik mata di balik visor (koordinat model duduk). */
const EYE = [0, 1.78, -0.15];

// Bagian lengan pada model duduk (nama node mesh glTF): lengan atas, lengan bawah, sarung tangan.
const ARM_PARTS = {
  right: { upper: 'Object_18', lower: ['Object_16', 'Object_14'] },
  left: { upper: 'Object_24', lower: ['Object_22', 'Object_20'] },
} as const;

// Posisi telapak di antara pergelangan (0) dan ujung genggaman (1).
const PALM = 0.7;

/** Lengan yang bisa diarahkan: pivot di bahu (lengan atas) dan siku (lengan bawah + tangan). */
function rigArm(THREE: any, object: any, joints: Joints, parts: { upper: string; lower: readonly string[] }, side: number) {
  const S = new THREE.Vector3(...joints.shoulder);
  const E = new THREE.Vector3(...joints.elbow);
  // Titik yang diarahkan ke setir = telapak tangan (bukan ujung jari): jari melingkari setir, sarung tangan
  // tidak lagi menggantung di depan setir.
  const G = new THREE.Vector3(...joints.grip);
  if (joints.wrist) G.lerp(new THREE.Vector3(...joints.wrist), 1 - PALM);
  const shoulder = new THREE.Group();
  const elbow = new THREE.Group();
  shoulder.position.copy(S);
  elbow.position.copy(E).sub(S);
  shoulder.add(elbow);
  object.add(shoulder);
  const attach = (name: string, pivot: any, origin: any) => {
    const mesh = object.getObjectByName(name);
    if (!mesh) return false;
    mesh.parent.remove(mesh);
    mesh.position.sub(origin);          // node mesh berbentuk identitas (pose dipanggang di verteks)
    pivot.add(mesh);
    return true;
  };
  const ok = attach(parts.upper, shoulder, S) && parts.lower.every(name => attach(name, elbow, E));
  if (!ok) return null;

  const l1 = E.distanceTo(S);
  const l2 = G.distanceTo(E);
  const upperRest = E.clone().sub(S).normalize();
  const lowerRest = G.clone().sub(E).normalize();
  const pole = new THREE.Vector3(side, -1.2, 0);
  const d = new THREE.Vector3(), elbowNew = new THREE.Vector3(), bend = new THREE.Vector3(), lowerNow = new THREE.Vector3();
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), inv = new THREE.Quaternion();
  /** Arahkan titik genggam ke `target` (koordinat model); null = pose asli. */
  return (target: any | null) => {
    if (!target) {
      shoulder.quaternion.identity();
      elbow.quaternion.identity();
      shoulder.scale.setScalar(1);
      return;
    }
    d.copy(target).sub(S);
    // Setir sedikit di luar jangkauan (kabin sempit, kursi tak bisa maju): lengan direntang seragam (maks 20%)
    // agar telapak tetap menggenggam setir, tidak berhenti di depannya.
    const k = Math.min(Math.max(d.length() / ((l1 + l2) * 0.97), 1), 1.2);
    shoulder.scale.setScalar(k);
    const L1 = l1 * k, L2 = l2 * k;
    const dist = Math.min(Math.max(d.length(), Math.abs(L1 - L2) + 1e-3), L1 + L2 - 1e-3);
    d.normalize();
    const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
    bend.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    elbowNew.copy(S).addScaledVector(d, a).addScaledVector(bend, h);
    q1.setFromUnitVectors(upperRest, elbowNew.clone().sub(S).normalize());
    lowerNow.copy(lowerRest).applyQuaternion(q1);
    const gripNew = S.clone().addScaledVector(d, dist);
    q2.setFromUnitVectors(lowerNow, gripNew.sub(elbowNew).normalize());
    shoulder.quaternion.copy(q1);
    // pivot siku anak dari pivot bahu: rotasi dunia q2·q1 -> lokal q1⁻¹·q2·q1
    elbow.quaternion.copy(inv.copy(q1).invert().multiply(q2).multiply(q1));
  };
}

/** Setir balap persegi (satuan: setengah lebar genggam = 1) untuk mobil yang modelnya tidak punya setir; muka ke -z. */
async function raceWheel(THREE: any) {
  const [{ mergeGeometries }, { RoundedBoxGeometry }] = await Promise.all([
    import('three/addons/utils/BufferGeometryUtils.js'),
    import('three/addons/geometries/RoundedBoxGeometry.js'),
  ]);
  const parts: any[] = [];
  const add = (geometry: any, color: number, x: number, y: number, z: number, turn = 0) => {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    if (turn) part.rotateZ(turn);
    part.translate(x, y, z);
    const tint = new THREE.Color(color).toArray();
    const colors = new Float32Array(part.attributes.position.count * 3).map((_, i) => tint[i % 3]);
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(part);
  };
  add(new RoundedBoxGeometry(1.7, 1.02, 0.16, 3, 0.07), 0x15161a, 0, 0, 0);
  for (const side of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.15, 0.78, 5, 12), 0x0b0b0d, side * 0.98, 0, -0.02, side * 0.1);
    [0xd21f2b, 0x2f7de0, 0xe8b423].forEach((color, i) => add(new THREE.SphereGeometry(0.055, 10, 8), color, side * 0.62, 0.3 - i * 0.24, -0.09));
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 14).rotateX(Math.PI / 2), 0x9aa0a8, side * 0.3, -0.34, -0.09);
  }
  add(new THREE.BoxGeometry(0.86, 0.46, 0.02), 0x0e3a4a, 0, 0.12, -0.085);
  add(new THREE.BoxGeometry(0.3, 0.2, 0.02), 0xbfeaf5, 0, 0.14, -0.097);
  for (let i = 0; i < 9; i++) add(new THREE.SphereGeometry(0.026, 8, 6), i < 4 ? 0x33d06a : i < 7 ? 0xe03030 : 0x3a6cff, (i - 4) * 0.1, 0.42, -0.085);
  add(new THREE.CylinderGeometry(0.13, 0.13, 1.1, 14).rotateX(Math.PI / 2), 0x101114, 0, 0, 0.6);
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }));
}

/** Salinan model driver dengan livery, kuncir, dan postur driver itu. */
export async function createDriverModel(THREE: any, driver: Driver) {
  const { scene, hip, arms, seats } = await loadDriverKit();
  // Setir buatan untuk mobil yang modelnya tidak punya setir; dipasang di seat() bila diperlukan.
  const wheelMesh = await raceWheel(THREE);
  let mount: any = null;
  const swap = driver.textures ? await liveryMaterials(THREE, scene, driver) : null;
  const object = scene.clone(true);
  object.name = `driver-${driver.id}`;
  if (swap) object.traverse((part: any) => { if (part.isMesh && swap.has(part.material)) part.material = swap.get(part.material); });
  if (driver.hair) object.add(ponytail(THREE, driver));
  object.traverse((part: any) => { if (part.isMesh) part.castShadow = true; });
  const reach = arms ? {
    right: rigArm(THREE, object, arms.right, ARM_PARTS.right, 1),
    left: rigArm(THREE, object, arms.left, ARM_PARTS.left, -1),
  } : null;

  // Setir mobil tempat driver duduk (ruang kursi), untuk memutar tangan bersama setir.
  let wheel: { c: any; grips: any[]; axis: any; toModel: (p: number[]) => any } | null = null;
  let turned = 0;
  let sight: number[] | null = null;
  const spun = new THREE.Vector3();

  /** Taruh di kursi mobil `file`; unit = satuan induk per satuan kursi (sisi terpanjang mobil = 4). */
  const seat = (file: string, unit: number) => {
    const place = seats[file] ?? FALLBACK_SEAT;
    const sx = place.s * driver.build.width * unit;
    const sy = place.s * driver.build.height * unit;
    object.scale.set(sx, sy, sy);
    object.position.set(place.x * unit - hip[0] * sx, place.y * unit - hip[1] * sy, place.z * unit - hip[2] * sy);
    // tangan ke setir mobil ini: titik genggam (ruang kursi) -> koordinat model driver
    const toModel = (p: number[]) => new THREE.Vector3(
      (p[0] * unit - object.position.x) / sx,
      (p[1] * unit - object.position.y) / sy,
      (p[2] * unit - object.position.z) / sy,
    );
    const grip = place.wheel?.grip;
    reach?.left?.(grip ? toModel(grip[0]) : null);
    reach?.right?.(grip ? toModel(grip[1]) : null);
    wheel = place.wheel ? {
      c: new THREE.Vector3(...place.wheel.c),
      grips: place.wheel.grip.map(g => new THREE.Vector3(...g)),
      axis: steeringAxis(THREE, place.wheel.tilt),
      toModel,
    } : null;
    turned = 0;
    sight = place.eye?.map(n => n * unit) ?? null;
    if (mount) object.remove(mount);
    mount = null;
    if (place.wheel?.virtual) {
      const half = ((place.wheel.grip[1][0] - place.wheel.grip[0][0]) / 2) * unit;
      mount = new THREE.Group();
      mount.position.copy(toModel(place.wheel.c));
      mount.scale.set(half / sx, half / sy, half / sy);
      mount.rotation.x = (place.wheel.tilt * Math.PI) / 180;
      wheelMesh.rotation.z = 0;
      mount.add(wheelMesh);
      object.add(mount);
    }
    return place;
  };
  /** Putar setir `angle` radian (positif = searah jarum jam dilihat driver): kedua tangan ikut berputar. */
  const steer = (angle: number) => {
    if (!wheel || !reach || Math.abs(angle - turned) < 0.004) return;
    turned = angle;
    wheelMesh.rotation.z = angle;
    const sides = [reach.left, reach.right];
    wheel.grips.forEach((g: any, i: number) => {
      spun.copy(g).sub(wheel!.c).applyAxisAngle(wheel!.axis, angle).add(wheel!.c);
      sides[i]?.(wheel!.toModel(spun.toArray()));
    });
  };
  const head = [...HEAD_PARTS.map(name => object.getObjectByName(name)), object.getObjectByName('ponytail')].filter(Boolean);
  /** Kamera POV: kepala tidak digambar, badan dan tangan di setir tetap terlihat. */
  const setPov = (on: boolean) => head.forEach((part: any) => { part.visible = !on; });
  /** Titik mata dalam koordinat induk model (mis. grup mobil), setelah seat(). */
  const eye = (target: any) => {
    if (sight) return target.set(sight[0], sight[1], sight[2]);
    object.updateMatrix();
    return target.set(EYE[0], EYE[1], EYE[2]).applyMatrix4(object.matrix);
  };
  return { object, seat, setPov, eye, steer };
}

type StandingKit = { scene: any; floor: number; height: number; seatedToStanding: number[]; grip?: number[]; gripUp?: number[] };
type StandingPose = 'standing' | 'champion';
const standingKits = new Map<StandingPose, Promise<StandingKit>>();
/** Model driver berdiri (scripts/build_standing_driver.py): santai, atau juara dengan lengan kanan terangkat. */
function loadStandingKit(pose: StandingPose = 'standing'): Promise<StandingKit> {
  let kit = standingKits.get(pose);
  if (!kit) {
    const file = pose === 'champion' ? 'race-driver-champion' : 'race-driver-standing';
    kit = Promise.all([
      import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync(`/models/${file}.glb?v=1`)),
      fetch(`/models/${file}.json?v=1`).then(r => r.json()),
    ]).then(([gltf, meta]) => ({ scene: gltf.scene, ...meta }));
    kit.catch(() => standingKits.delete(pose));
    standingKits.set(pose, kit);
  }
  return kit;
}

/** Driver berdiri dengan livery, kuncir, dan postur driver itu: telapak kaki di y=0, tinggi `height` satuan.
 * pose 'champion': lengan kanan terangkat; titik genggamnya ada di object.userData.grip (koordinat grup). */
export async function createStandingDriver(THREE: any, driver: Driver, height = 1.8, pose: StandingPose = 'standing') {
  // Ukuran badan selalu dari model santai, agar lengan yang terangkat tidak membuat juara tampak lebih kecil.
  const [kit, body] = await Promise.all([loadStandingKit(pose), loadStandingKit('standing')]);
  const { scene, floor, seatedToStanding } = kit;
  const modelHeight = body.height;
  const swap = driver.textures ? await liveryMaterials(THREE, scene, driver) : null;
  const model = scene.clone(true);
  if (swap) model.traverse((part: any) => { if (part.isMesh && swap.has(part.material)) part.material = swap.get(part.material); });
  if (driver.hair) {
    // Kuncir dibuat untuk kepala model duduk: pindahkan ke kepala yang tegak.
    const tail = ponytail(THREE, driver);
    tail.applyMatrix4(new THREE.Matrix4().fromArray(seatedToStanding));
    model.add(tail);
  }
  model.traverse((part: any) => { if (part.isMesh) part.castShadow = true; });
  const unit = height / modelHeight;
  model.scale.set(unit * driver.build.width, unit * driver.build.height, unit * driver.build.height);
  model.position.y = -floor * unit * driver.build.height;
  const object = new THREE.Group();
  object.name = `driver-standing-${driver.id}`;
  object.add(model);
  if (kit.grip) {
    model.updateMatrix();
    object.userData.grip = new THREE.Vector3().fromArray(kit.grip).applyMatrix4(model.matrix);
  }
  return object;
}
