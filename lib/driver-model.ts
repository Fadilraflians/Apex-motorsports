/* Model 3D driver yang duduk di mobil, dipakai showroom (car-stage) dan balapan (race/game).
   Pose duduk dipanggang oleh scripts/build_seated_driver.py, posisi kursi per mobil oleh
   scripts/build_driver_seats.py, dan livery tiap driver oleh scripts/build_driver_variants.py. */
import type { Driver } from './drivers';

/** Setir mobil (ruang kursi): pusat, titik genggam kiri (x kecil) dan kanan (x besar), kemiringan (derajat). */
export type Wheel = { c: number[]; grip: number[][]; tilt: number; /** Model mobil tanpa setir: dibuatkan. */ virtual?: boolean;
  /** Kabin tanpa dasbor: dibuatkan juga, supaya setir tidak melayang. Ruang kursi: tepi depan-atas (y, z), setengah lebar. */ dash?: { y: number; z: number; half: number } };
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
    fetch('/models/driver-seats.json?v=8').then(r => r.json()),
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

/** Setir GT (satuan: setengah lebar genggam = 1) untuk mobil yang modelnya tidak punya setir; muka ke -z.
 * Rangka karbon dengan lubang jari, dua gagang yang menyambung ke rangka, tombol, dan layar. */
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
  const outline = (points: number[][], round: number, path: any) => {
    const at = (i: number) => new THREE.Vector2(...points[(i + points.length) % points.length]);
    points.forEach((_, i) => {
      const p = at(i), before = at(i - 1).sub(p), after = at(i + 1).sub(p);
      const r = Math.min(round, before.length() / 2, after.length() / 2);
      const from = p.clone().add(before.setLength(r)), to = p.clone().add(after.setLength(r));
      if (i) path.lineTo(from.x, from.y); else path.moveTo(from.x, from.y);
      path.quadraticCurveTo(p.x, p.y, to.x, to.y);
    });
    path.closePath();
    return path;
  };
  // Rangka: atas dan bawah rata, sisi melebar di gagang; lubang jari di kiri-kanan.
  const frame = outline([[-0.72, 0.56], [0.72, 0.56], [1.1, 0.44], [1.14, -0.36], [0.92, -0.6], [-0.92, -0.6], [-1.14, -0.36], [-1.1, 0.44]], 0.2, new THREE.Shape());
  for (const side of [-1, 1]) {
    frame.holes.push(outline([[0.68, 0.3], [0.86, 0.26], [0.88, -0.28], [0.7, -0.36]].map(([x, y]) => [side * x, y]), 0.07, new THREE.Path()));
  }
  add(new THREE.ExtrudeGeometry(frame, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2, curveSegments: 4 }), 0x17181c, 0, 0, -0.04);
  add(new RoundedBoxGeometry(1.16, 0.62, 0.1, 2, 0.04), 0x0c0d10, 0, 0.13, -0.09);
  for (const side of [-1, 1]) {
    // Gagang karet membungkus sisi rangka dari atas sampai bawah.
    add(new THREE.CapsuleGeometry(0.125, 0.62, 5, 14), 0x08080a, side * 1.0, 0, 0, side * 0.03);
    [0xd21f2b, 0x2f7de0, 0xe8b423].forEach((color, i) => add(new THREE.SphereGeometry(0.045, 10, 8), color, side * 0.52, 0.34 - i * 0.2, -0.14));
    add(new THREE.CylinderGeometry(0.075, 0.085, 0.07, 18).rotateX(Math.PI / 2), 0x8b9099, side * 0.34, -0.4, -0.1);
    add(new THREE.BoxGeometry(0.02, 0.07, 0.02), 0xf2f3f5, side * 0.34, -0.375, -0.14);
    // Tuas gigi di balik rangka.
    add(new RoundedBoxGeometry(0.34, 0.2, 0.03, 2, 0.014), 0x2a2c32, side * 0.86, 0.12, 0.13);
  }
  add(new THREE.CylinderGeometry(0.06, 0.07, 0.07, 18).rotateX(Math.PI / 2), 0xd7a23a, 0, -0.42, -0.1);
  for (let i = 0; i < 11; i++) add(new THREE.SphereGeometry(0.02, 8, 6), i < 4 ? 0x33d06a : i < 8 ? 0xe03030 : 0x3a6cff, (i - 5) * 0.075, 0.405, -0.14);
  add(new THREE.CylinderGeometry(0.16, 0.2, 0.34, 18).rotateX(Math.PI / 2), 0x101114, 0, 0, 0.2);
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  const wheel = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.2 }));

  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#04080c'; ctx.fillRect(0, 0, 256, 128);
  const bar = ctx.createLinearGradient(12, 0, 244, 0);
  bar.addColorStop(0, '#2fd37a'); bar.addColorStop(0.6, '#f0c33c'); bar.addColorStop(1, '#ea3b3b');
  ctx.fillStyle = bar; ctx.fillRect(12, 10, 232, 12);
  ctx.textAlign = 'center';
  const cell = (label: string, value: string, x: number, y: number, color: string) => {
    ctx.strokeStyle = '#1f3440'; ctx.strokeRect(x - 36, y - 22, 72, 42);
    ctx.fillStyle = '#7f97a5'; ctx.font = '600 11px sans-serif'; ctx.fillText(label, x, y - 9);
    ctx.fillStyle = color; ctx.font = '700 20px sans-serif'; ctx.fillText(value, x, y + 13);
  };
  cell('TC', '3', 48, 54, '#5ec8ff'); cell('ABS', '2', 48, 102, '#ffd257');
  cell('BB', '56.4', 208, 54, '#ffffff'); cell('MAP', '1', 208, 102, '#6be39a');
  ctx.fillStyle = '#f0560a'; ctx.font = 'italic 800 26px sans-serif'; ctx.fillText('RACE', 128, 72);
  ctx.fillStyle = '#dfe8ee'; ctx.font = '600 13px sans-serif'; ctx.fillText('APEX', 128, 94);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.42).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map }));
  screen.position.set(0, 0.14, -0.1425);
  wheel.add(screen);
  return wheel;
}

/**
 * Dasbor untuk kabin yang modelnya kosong: bilah karbon dari dinding ke dinding dan rumah kolom setir yang
 * menghubungkannya ke setir. Koordinat ruang kursi (titik asal = pusat setir), jadi setir tidak melayang.
 */
function cabinDash(THREE: any, wheel: Wheel) {
  const { y, z, half } = wheel.dash!;
  const [cx, cy, cz] = wheel.c;
  const group = new THREE.Group();
  const carbon = new THREE.MeshStandardMaterial({ color: 0x101116, roughness: 0.5, metalness: 0.25 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2b2d34, roughness: 0.35, metalness: 0.6 });
  // Penampang samping (arah maju, tinggi): bibir membulat di sisi driver, landai ke depan.
  const profile = new THREE.Shape();
  profile.moveTo(0, -0.012);
  profile.quadraticCurveTo(0.002, 0, 0.022, 0.001);
  profile.lineTo(0.15, -0.012);
  profile.quadraticCurveTo(0.175, -0.018, 0.17, -0.04);
  profile.lineTo(0.06, -0.085);
  profile.quadraticCurveTo(0.03, -0.09, 0.022, -0.07);
  profile.closePath();
  const beam = new THREE.ExtrudeGeometry(profile, { depth: half * 2, bevelEnabled: false, steps: 12, curveSegments: 6 });
  // Bidang gambar (x, y) = (maju, naik), kedalaman = lebar kabin.
  beam.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)));
  beam.translate(half - cx, y - cy, z - cz);
  // Tengahnya sedikit naik (tudung panel), ujungnya melengkung turun mengikuti dinding kabin.
  const p = beam.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const across = Math.abs(p.getX(i) + cx) / half;
    p.setY(i, p.getY(i) + 0.012 * (1 - Math.min(1, across / 0.4) ** 2) - 0.02 * Math.max(0, across - 0.4) ** 2);
    p.setZ(i, p.getZ(i) - 0.05 * across * across);
  }
  beam.computeVertexNormals();
  group.add(new THREE.Mesh(beam, carbon));
  // Rumah kolom: kerucut dari dasbor ke belakang setir, searah poros setir.
  const axis = steeringAxis(THREE, wheel.tilt);
  const length = (z + 0.05 - cz) / axis.z;
  const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.034, length, 20), carbon);
  shroud.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), axis);
  shroud.position.copy(axis).multiplyScalar(length / 2 + 0.02);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.004, 8, 24), trim);
  collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  collar.position.copy(axis).multiplyScalar(0.034);
  group.add(shroud, collar);
  return group;
}

/** Salinan model driver dengan livery, kuncir, dan postur driver itu. */
export async function createDriverModel(THREE: any, driver: Driver) {
  const { scene, hip, arms, seats } = await loadDriverKit();
  // Setir buatan untuk mobil yang modelnya tidak punya setir; dipasang di seat() bila diperlukan.
  const wheelMesh = await raceWheel(THREE);
  let mount: any = null;
  let dash: any = null;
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
