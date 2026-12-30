/* Model 3D driver yang duduk di mobil, dipakai showroom (car-stage) dan balapan (race/game).
   Pose duduk dipanggang oleh scripts/build_seated_driver.py, posisi kursi per mobil oleh
   scripts/build_driver_seats.py, dan livery tiap driver oleh scripts/build_driver_variants.py. */
import { cabinDash, loadWheelShapes, virtualWheel } from './cabin-parts';
import { createArm, type ArmJoints } from './driver-arms';
import type { Driver } from './drivers';

/** Setir mobil (ruang kursi): pusat, titik genggam kiri (x kecil) dan kanan (x besar), kemiringan (derajat). */
export type Wheel = { c: number[]; grip: number[][]; tilt: number;
  /** Ukuran setir pada bidangnya, dari pusat putar: setengah lebar, tepi atas, tepi bawah (negatif), dan batas ke arah dasbor. */
  half?: number; top?: number; bottom?: number; front?: number; /** Setir menyatu dengan kolomnya di model. */ cut?: boolean;
  /** Kokpit sempit (Formula): seberapa jauh siku membuka ke samping, 1 = biasa. */ tuck?: number;
  /** Setir buatan: model mobilnya tanpa setir ('gt'), atau setirnya hanya piringan polos ('road'). */ virtual?: 'gt' | 'road';
  /** Setir bawaan model yang disembunyikan karena diganti setir buatan. */ own?: { c: number[]; tilt: number; half: number; top: number; bottom: number; front?: number };
  /** Kabin tanpa dasbor: dibuatkan juga, supaya setir tidak melayang. Ruang kursi: tepi depan-atas (y, z), setengah lebar. */ dash?: { y: number; z: number; half: number } };
/** Kursi per mobil dalam ruang mobil yang dipusatkan: roda di y=0, sisi terpanjang 4, depan +z. */
export type Seat = { x: number; y: number; z: number; s: number; wheel?: Wheel; /** Titik mata kamera POV: jalan di depan terlihat, tidak tertutup atap atau dasbor. */ eye?: [number, number, number]; /** false = kaki tidak digambar: di F1 kakinya tersembunyi di dalam hidung mobil. */ legs?: boolean; /** Kokpit lebih sempit dari lengan driver. */ snug?: boolean };
type Kit = { scene: any; hip: number[]; arms: Record<'left' | 'right', ArmJoints>; seats: Record<string, Seat> };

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
    fetch('/models/driver-seats.json?v=14').then(r => r.json()),
  ]).then(([gltf, meta, seats]) => {
    // Kain baju balap dan sarung tangan tidak mengilap seperti plastik.
    gltf.scene.traverse((part: any) => {
      if (part.material?.name === 'RT_DriverSuit') part.material.roughness = 0.88;
      if (part.material?.name === 'RT_Gloves') part.material.roughness = 0.8;
    });
    return { scene: gltf.scene, hip: meta.hip as number[], arms: meta.arms, seats: seats as Record<string, Seat> };
  });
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
        copy.map = await loadTexture(THREE, `/models/drivers/${name}-${slot}.webp?v=2`);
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
const LEG_PARTS = ['Object_32', 'Object_34', 'Object_36', 'Object_38', 'Object_40', 'Object_42', 'Object_44'];
/** Titik mata di balik visor (koordinat model duduk). */
const EYE = [0, 1.78, -0.15];

/** Salinan model driver dengan livery, kuncir, dan postur driver itu. */
export async function createDriverModel(THREE: any, driver: Driver) {
  const { scene, hip, arms, seats } = await loadDriverKit();
  const [shapes, { mergeVertices }] = await Promise.all([loadWheelShapes(), import('three/addons/utils/BufferGeometryUtils.js')]);
  // Setir buatan untuk mobil yang modelnya tidak punya setir; dipasang di seat() bila diperlukan.
  let mount: any = null;
  let dash: any = null;
  const made: Partial<Record<'gt' | 'road', any>> = {};
  const swap = driver.textures ? await liveryMaterials(THREE, scene, driver) : null;
  const object = scene.clone(true);
  object.name = `driver-${driver.id}`;
  if (swap) object.traverse((part: any) => { if (part.isMesh && swap.has(part.material)) part.material = swap.get(part.material); });
  if (driver.hair) object.add(ponytail(THREE, driver));
  object.traverse((part: any) => { if (part.isMesh) part.castShadow = true; });
  const grips = [createArm(THREE, object, arms.left, 'left', mergeVertices), createArm(THREE, object, arms.right, 'right', mergeVertices)];

  // Setir mobil tempat driver duduk (ruang kursi), untuk memutar tangan bersama setir.
  let wheel: Wheel | null = null;
  let turned = 0;
  let sight: number[] | null = null;
  let snug = false;
  const placement = { scale: new THREE.Vector3(1, 1, 1), offset: new THREE.Vector3() };
  const hold = () => grips.forEach(arm => arm?.(wheel ? placement : null, wheel ?? undefined, turned));

  const legs = LEG_PARTS.map(name => object.getObjectByName(name)).filter(Boolean);
  /** Taruh di kursi mobil `file`; unit = satuan induk per satuan kursi (sisi terpanjang mobil = 4). */
  const seat = (file: string, unit: number) => {
    const place = seats[file] ?? FALLBACK_SEAT;
    const sx = place.s * driver.build.width * unit;
    const sy = place.s * driver.build.height * unit;
    object.scale.set(sx, sy, sy);
    object.position.set(place.x * unit - hip[0] * sx, place.y * unit - hip[1] * sy, place.z * unit - hip[2] * sy);
    // Titik ruang kursi -> koordinat model driver.
    const toModel = (p: number[]) => new THREE.Vector3(
      (p[0] * unit - object.position.x) / sx,
      (p[1] * unit - object.position.y) / sy,
      (p[2] * unit - object.position.z) / sy,
    );
    placement.scale.set(sx, sy, sy).divideScalar(unit);
    placement.offset.copy(object.position).divideScalar(unit);
    wheel = place.wheel ?? null;
    turned = 0;
    hold();
    sight = place.eye?.map(n => n * unit) ?? null;
    snug = place.snug === true;
    legs.forEach((part: any) => { part.visible = place.legs !== false; });
    if (mount) object.remove(mount);
    mount = null;
    if (place.wheel?.virtual) {
      const half = ((place.wheel.grip[1][0] - place.wheel.grip[0][0]) / 2) * unit;
      mount = new THREE.Group();
      mount.position.copy(toModel(place.wheel.c));
      mount.scale.set(half / sx, half / sy, half / sy);
      mount.rotation.x = (place.wheel.tilt * Math.PI) / 180;
      const rim = (made[place.wheel.virtual] ??= virtualWheel(THREE, shapes, place.wheel.virtual));
      rim.rotation.z = 0;
      mount.add(rim);
      object.add(mount);
    }
    if (dash) {
      object.remove(dash);
      dash.traverse((part: any) => { if (part.isMesh) { part.geometry.dispose(); part.material.dispose(); } });
      dash = null;
    }
    if (place.wheel?.dash) {
      dash = cabinDash(THREE, place.wheel);
      dash.position.copy(toModel(place.wheel.c));
      dash.scale.set(unit / sx, unit / sy, unit / sy);
      object.add(dash);
    }
    return place;
  };
  /** Putar setir `angle` radian (positif = searah jarum jam dilihat driver): kedua tangan ikut berputar. */
  const steer = (angle: number) => {
    if (!wheel || Math.abs(angle - turned) < 0.004) return;
    turned = angle;
    if (wheel.virtual) made[wheel.virtual]!.rotation.z = angle;
    hold();
  };
  const head = [...HEAD_PARTS.map(name => object.getObjectByName(name)), object.getObjectByName('ponytail')].filter(Boolean);
  /** Kamera POV: kepala tidak digambar, badan dan tangan di setir tetap terlihat. */
  const setPov = (on: boolean) => {
    head.forEach((part: any) => { part.visible = !on; });
    // Kokpit sempit: lengan atas menembus dindingnya dan tampak terpotong di siku. Dilihat dari kursi, baju digambar di atas
    // dinding itu. Dipasang per mesh, karena bahannya bisa dipakai driver mobil lain juga.
    if (!snug) return;
    object.traverse((part: any) => {
      if (!part.isMesh || Array.isArray(part.material) || !/DriverSuit/.test(part.material.name)) return;
      part.onBeforeRender = on ? (_: any, __: any, ___: any, ____: any, material: any) => {
        material.polygonOffset = true;
        material.polygonOffsetFactor = 0;
        material.polygonOffsetUnits = -1.5e6;
      } : () => {};
      part.onAfterRender = on ? (_: any, __: any, ___: any, ____: any, material: any) => { material.polygonOffset = false; } : () => {};
    });
  };
  /** Titik mata dalam koordinat induk model (mis. grup mobil), setelah seat(). */
  const eye = (target: any) => {
    if (sight) return target.set(sight[0], sight[1], sight[2]);
    object.updateMatrix();
    return target.set(EYE[0], EYE[1], EYE[2]).applyMatrix4(object.matrix);
  };
  /** Setir dan dasbor buatan (mobil yang modelnya tidak punya), setelah seat(). */
  const cabin = () => ({ rim: wheel?.virtual ? made[wheel.virtual] : null, dash });
  return { object, seat, setPov, eye, steer, cabin };
}

type StandingKit = { scene: any; floor: number; height: number; seatedToStanding: number[] };
let standingKit: Promise<StandingKit> | null = null;
/** Model driver berdiri santai (scripts/build_standing_driver.py). */
function loadStandingKit(): Promise<StandingKit> {
  if (!standingKit) {
    standingKit = Promise.all([
      import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync('/models/race-driver-standing.glb?v=1')),
      fetch('/models/race-driver-standing.json?v=1').then(r => r.json()),
    ]).then(([gltf, meta]) => ({ scene: gltf.scene, ...meta }));
    standingKit.catch(() => { standingKit = null; });
  }
  return standingKit;
}

/** Driver berdiri dengan livery, kuncir, dan postur driver itu: telapak kaki di y=0, tinggi `height` satuan. */
export async function createStandingDriver(THREE: any, driver: Driver, height = 1.8) {
  const { scene, floor, height: modelHeight, seatedToStanding } = await loadStandingKit();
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
  return object;
}
