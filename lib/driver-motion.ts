/* Gerak hidup untuk model driver berdiri (menu Driver dan podium).
   Model berdiri tersusun dari potongan badan tanpa tulang (pose dipanggang di verteks): kepala, dada, lengan atas,
   lengan bawah, sarung tangan, paha, betis, kaki. Di sini tiap potongan digantung pada sendi (bahu, siku,
   pergelangan, leher, dada, pinggang, pinggul, lutut) yang letaknya dicari dari titik pertemuan dua potongan, lalu
   digerakkan oleh rekaman gerak manusia sungguhan (motion capture CMU, lihat scripts/build_driver_motion.py). */

/** grip = tengah lubang genggaman tangan pada pose asli (koordinat model). */
type Arm = { shoulder: any; elbow: any; wrist: any; grip: any };
type Leg = { hip: any; knee: any; ankle: any; length: number };

// Nama node model berdiri (scripts/build_standing_driver.py). Sisi P = lengan/kaki di +x model, N = di -x.
const PARTS = {
  head: ['Object_4', 'Object_6', 'Object_8', 'Object_10', 'Object_12'],
  hans: 'Object_28', chest: 'Object_26', torso: 'Object_30', pelvis: 'Object_44',
  armP: ['Object_18', 'Object_16', 'Object_14'], armN: ['Object_24', 'Object_22', 'Object_20'],
  legP: ['Object_36', 'Object_34', 'Object_32'], legN: ['Object_42', 'Object_40', 'Object_38'],
};

/** Rekaman gerak di public/models/driver-motion.bin (scripts/build_driver_motion.py). */
export type Clip = 'gagah' | 'percaya' | 'anggun' | 'tenang' | 'diam' | 'sabar' | 'pinggang' | 'lambai' | 'regang' | 'gembira' | 'tepuk';
export type MotionStyle = {
  /** Berdiri santai: diputar bergantian di antara aksi. */
  idle: Clip[];
  /** Aksi yang diputar bergiliran. */
  acts: Clip[];
  /** Cerminkan kiri-kanan (driver kidal). */
  mirror: boolean;
  /** Kecepatan gerak (1 = seperti rekaman). */
  tempo: number;
  /** Lama berdiri santai di antara aksi (detik). */
  rest: number;
};

// Gaya tiap driver: cara berdiri dan aksinya sendiri, jadi tiap driver terasa punya karakter.
const STYLES: Record<string, MotionStyle> = {
  rosso: { idle: ['gagah', 'percaya', 'diam'], acts: ['lambai', 'pinggang', 'gembira'], mirror: false, tempo: 1, rest: 6 },
  azzurro: { idle: ['anggun', 'tenang', 'sabar'], acts: ['lambai', 'regang', 'tepuk'], mirror: true, tempo: 0.97, rest: 6.5 },
  'merah-putih': { idle: ['tenang', 'gagah', 'sabar'], acts: ['gembira', 'lambai', 'tepuk'], mirror: false, tempo: 1.05, rest: 4.5 },
  magenta: { idle: ['anggun', 'diam', 'tenang'], acts: ['lambai', 'gembira', 'pinggang'], mirror: false, tempo: 1.03, rest: 5 },
  smeraldo: { idle: ['percaya', 'sabar', 'diam'], acts: ['pinggang', 'lambai', 'regang'], mirror: true, tempo: 0.94, rest: 7 },
};
export const motionStyleFor = (id: string): MotionStyle => STYLES[id] ?? STYLES.rosso;

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (6 * x - 15) + 10));

/* ---------- Rekaman gerak ---------- */
const STRIDE = 45;
type Clips = { frames: Int16Array; index: Record<Clip, [number, number, number]> };
let clipsPromise: Promise<Clips> | null = null;
/** Muat rekaman gerak (sekali; dipakai bersama menu Driver dan podium). */
export function loadMotion(): Promise<Clips> {
  clipsPromise ??= fetch('/models/driver-motion.bin?v=1').then(async response => {
    if (!response.ok) throw new Error(`Gerak driver gagal dimuat (${response.status})`);
    const data = await response.arrayBuffer();
    const length = new DataView(data).getUint32(0, true);
    const index = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
    return { index, frames: new Int16Array(data, 4 + length) };
  });
  clipsPromise.catch(() => { clipsPromise = null; });
  return clipsPromise;
}

/**
 * Perapat jala: tepi yang lebih panjang dari `limit` dibagi dua (tepi bersama selalu dibagi sama, jadi tidak ada
 * celah). Potongan badan aslinya hanya puluhan titik; dengan jala rapat siku, lutut, dan pinggang menekuk halus.
 */
function refine(THREE: any, source: any, limit: number) {
  const flat = source.index ? source.toNonIndexed() : source;
  const names = ['position', 'normal', 'uv'].filter(name => flat.attributes[name]);
  const sizes = names.map(name => flat.attributes[name].itemSize as number);
  const stride = sizes.reduce((sum, size) => sum + size, 0);
  type Corner = number[];
  let corners: Corner[] = [];
  for (let i = 0; i < flat.attributes.position.count; i++) {
    corners.push(names.flatMap((name, k) => Array.from({ length: sizes[k] }, (_, c) => flat.attributes[name].getComponent(i, c))));
  }
  const far = (a: Corner, b: Corner) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > limit;
  const middle = (a: Corner, b: Corner) => a.map((value, k) => (value + b[k]) / 2);
  for (let pass = 0; pass < 5; pass++) {
    const next: Corner[] = [];
    let split = false;
    for (let i = 0; i < corners.length; i += 3) {
      let [a, b, c] = [corners[i], corners[i + 1], corners[i + 2]];
      const cuts = [far(a, b), far(b, c), far(c, a)];
      const count = cuts.filter(Boolean).length;
      if (!count) { next.push(a, b, c); continue; }
      split = true;
      if (count === 3) {
        const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
        next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
        continue;
      }
      // Putar supaya tepi yang dibagi berada di depan: satu tepi (ab), atau dua tepi (ab dan bc).
      while (count === 1 ? !far(a, b) : !(far(a, b) && far(b, c))) [a, b, c] = [b, c, a];
      const ab = middle(a, b);
      if (count === 1) next.push(a, ab, c, ab, b, c);
      else {
        const bc = middle(b, c);
        next.push(ab, b, bc, a, ab, bc, a, bc, c);
      }
    }
    corners = next;
    if (!split) break;
  }
  const geometry = new THREE.BufferGeometry();
  let from = 0;
  names.forEach((name, k) => {
    const values = new Float32Array(corners.length * sizes[k]);
    corners.forEach((corner, i) => { for (let c = 0; c < sizes[k]; c++) values[i * sizes[k] + c] = corner[from + c]; });
    geometry.setAttribute(name, new THREE.BufferAttribute(values, sizes[k]));
    from += sizes[k];
  });
  if (stride && geometry.attributes.normal) geometry.normalizeNormals();
  return geometry;
}

/* Kepala dan leher (koordinat model). Aslinya helm melayang di atas kerah tanpa leher sama sekali. */
// Helm diturunkan sampai bibir bawahnya menutup kerah.
const HEAD_DROP = 0.1;
// Poros kepala: tengah leher, di dalam kerah (bukan di belakang leher, supaya dagu tidak terangkat saat menoleh).
const NECK = { y: 1.5, z: 0.2 };
/* Bahu: lebar daerah lentur dan tinggi ketiak (koordinat model). */
const SHOULDER = 0.19;
const ARMPIT = 1.0;

/** Rangka sederhana pada model berdiri; `model` = scene GLB berdiri (anak object dari createStandingDriver). */
export function rigStanding(THREE: any, model: any) {
  // Matriks dunia induk (posisi di podium) ikut diperbarui: attach() memakainya untuk memindah potongan.
  model.updateWorldMatrix(true, true);
  const toModel = model.matrixWorld.clone().invert();
  const points = new Map<string, any[]>();
  const pointsOf = (name: string) => {
    let list = points.get(name);
    if (!list) {
      const mesh = model.getObjectByName(name);
      list = [];
      if (mesh?.geometry?.attributes?.position) {
        const matrix = toModel.clone().multiply(mesh.matrixWorld);
        const position = mesh.geometry.attributes.position;
        for (let i = 0; i < position.count; i++) list.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix));
      }
      points.set(name, list);
    }
    return list;
  };
  /** Titik sendi: rata-rata titik kedua potongan di daerah tempat keduanya paling berdekatan. */
  const joint = (a: string, b: string) => {
    const A = pointsOf(a), B = pointsOf(b);
    if (!A.length || !B.length) return null;
    const nearest = (p: any, list: any[]) => list.reduce((best, q) => Math.min(best, p.distanceToSquared(q)), Infinity);
    const da = A.map(p => Math.sqrt(nearest(p, B)));
    const db = B.map(p => Math.sqrt(nearest(p, A)));
    const limit = Math.min(...da) + 0.08;
    const picked = [...A.filter((_, i) => da[i] <= limit), ...B.filter((_, i) => db[i] <= limit)];
    return picked.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / picked.length);
  };

  const nodes: Record<string, any> = {};
  const bones: any[] = [];
  /** Tulang baru di titik `at` (koordinat model) di bawah `parent`. */
  const pivot = (key: string, parent: any, at: any) => {
    const bone = new THREE.Bone();
    bone.name = `joint-${key}`;
    // Urutan YXZ: tekuk (x) dulu, baru putar ke samping (y), sehingga tepuk tangan dan menunjuk terlihat wajar.
    bone.rotation.order = 'YXZ';
    bone.position.copy(parent === model ? at : at.clone().sub(parent.userData.at));
    bone.userData.at = at.clone();
    parent.add(bone);
    bones.push(bone);
    nodes[key] = bone;
    return bone;
  };

  // Sambungan antar-potongan. planar: titik di sekitar bidang sendi (sepanjang arah u) dibagi dua tulang
  // secara halus; radial: titik badan di sekitar bahu/pinggul ikut sedikit ke lengan/paha. Hasilnya kulit
  // menyatu: siku, bahu, pinggang, dan lutut menekuk tanpa celah antar-potongan.
  type Planar = { a: any; b: any; at: any; u: any; w: number; childOnly?: boolean; parentOnly?: boolean; most?: number; floor?: number };
  type Radial = { owner: any; other: any; at: any; r: number };
  const planars: Planar[] = [];
  const radials: Radial[] = [];
  const owners: [string, any][] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const width = (length: number) => Math.min(0.26, Math.max(0.07, length * 0.24));

  const spineAt = joint(PARTS.torso, PARTS.pelvis);
  if (!spineAt || !pointsOf('Object_8').length) return null;
  const neckAt = new THREE.Vector3(0, NECK.y, NECK.z);
  const pelvisAt = spineAt.clone().setY(spineAt.y - 0.25);
  const pelvis = pivot('pelvis', model, pelvisAt);
  const spine = pivot('spine', pelvis, spineAt);
  // Punggung dua ruas: pinggang dan dada bergerak sendiri-sendiri, tidak seperti papan.
  const chestAt = new THREE.Vector3(spineAt.x, spineAt.y + 0.58, spineAt.z);
  const chest = pivot('chest', spine, chestAt);
  const neck = pivot('neck', chest, neckAt);
  owners.push([PARTS.pelvis, pelvis], [PARTS.torso, spine], [PARTS.chest, chest], [PARTS.hans, chest]);
  for (const name of PARTS.head) owners.push([name, neck]);
  planars.push({ a: pelvis, b: spine, at: spineAt, u: up, w: 0.24 });
  planars.push({ a: spine, b: chest, at: chestAt, u: up, w: 0.3 });
  // Leher: kerah dan sandaran HANS ikut melentur separuh ke kepala; helm tetap kaku utuh, tidak ikut melintir.
  planars.push({ a: chest, b: neck, at: neckAt, u: up, w: 0.12, parentOnly: true, most: 0.45 });

  const arm = (key: string, [upper, lower, hand]: string[]): Arm | null => {
    const s = joint(upper, PARTS.chest) ?? joint(upper, PARTS.torso);
    const e = joint(upper, lower);
    const w = joint(lower, hand);
    if (!s || !e || !w) return null;
    const shoulder = pivot(`${key}-shoulder`, chest, s);
    const elbow = pivot(`${key}-elbow`, shoulder, e);
    const wrist = pivot(`${key}-wrist`, elbow, w);
    owners.push([upper, shoulder], [lower, elbow], [hand, wrist]);
    const upperLength = s.distanceTo(e);
    const lowerLength = e.distanceTo(w);
    // Bahu: pangkal lengan berada di dalam bahu baju. Keduanya memakai pembagian yang sama persis menurut letak titik
    // (dari leher ke luar-bawah), jadi bergerak bersama seperti satu kain: lengan tidak pernah menembus bahu.
    const seam = new THREE.Vector3(Math.sign(s.x) * 0.78, -0.62, 0).normalize();
    planars.push({ a: chest, b: shoulder, at: s, u: seam, w: SHOULDER, floor: ARMPIT });
    planars.push({ a: shoulder, b: elbow, at: e, u: w.clone().sub(e).normalize(), w: width(upperLength) });
    planars.push({ a: elbow, b: wrist, at: w, u: w.clone().sub(e).normalize(), w: width(lowerLength) * 0.6 });
    // Tengah lubang genggaman (tangan model mengepal): dari kotak batas tangan, diukur dari sisi badan.
    const box = new THREE.Box3().setFromPoints(pointsOf(hand));
    const inner = s.x > 0 ? box.min.x : box.max.x, outer = s.x > 0 ? box.max.x : box.min.x;
    const grip = new THREE.Vector3(inner + (outer - inner) * 0.53, box.min.y + (box.max.y - box.min.y) * 0.18, (box.min.z + box.max.z) / 2);
    return { shoulder, elbow, wrist, grip };
  };
  const leg = (key: string, [thigh, shin, foot]: string[]): Leg | null => {
    const h = joint(thigh, PARTS.pelvis);
    const k = joint(thigh, shin);
    const a = joint(shin, foot);
    if (!h || !k || !a) return null;
    const hip = pivot(`${key}-hip`, pelvis, h);
    const knee = pivot(`${key}-knee`, hip, k);
    const ankle = pivot(`${key}-ankle`, knee, a);
    owners.push([thigh, hip], [shin, knee], [foot, ankle]);
    const thighLength = h.distanceTo(k);
    planars.push({ a: pelvis, b: hip, at: h, u: k.clone().sub(h).normalize(), w: width(thighLength) * 0.8, childOnly: true });
    radials.push({ owner: pelvis, other: hip, at: h, r: thighLength * 0.22 });
    planars.push({ a: hip, b: knee, at: k, u: a.clone().sub(k).normalize(), w: width(thighLength) });
    planars.push({ a: knee, b: ankle, at: a, u: a.clone().sub(k).normalize(), w: width(thighLength) * 0.5 });
    return { hip, knee, ankle, length: (h.distanceTo(k) + k.distanceTo(a)) / 2 };
  };
  const arms = { P: arm('P', PARTS.armP), N: arm('N', PARTS.armN) };
  const legs = { P: leg('P', PARTS.legP), N: leg('N', PARTS.legN) };

  // Ujung atas lengan aslinya menembus kain bahu di beberapa titik: dikecilkan ke arah sendi supaya selalu di dalam.
  const tuckArm = (geometry: any, center: any) => {
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const share = ease((position.getY(i) - (center.y - 0.06)) / 0.14);
      if (share <= 0) continue;
      const shrink = 1 - 0.3 * share;
      position.setXYZ(i, center.x + (position.getX(i) - center.x) * shrink, center.y + (position.getY(i) - center.y) * shrink, center.z + (position.getZ(i) - center.z) * shrink);
    }
  };
  // Pangkal paha aslinya terpotong datar dan lebih lebar dari pinggul (sudut kotak menonjol):
  // ujung atasnya dikecilkan ke sumbu paha dan dinaikkan sedikit, jadi terselip di dalam pinggul.
  const tuckThigh = (geometry: any) => {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    const band = (max.y - min.y) * 0.3;
    const cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const share = ease((position.getY(i) - (max.y - band)) / band);
      if (share <= 0) continue;
      const shrink = 1 - 0.2 * share;
      position.setXYZ(i, cx + (position.getX(i) - cx) * shrink, position.getY(i) + band * 0.22 * share, cz + (position.getZ(i) - cz) * shrink);
    }
  };

  // Potongan -> SkinnedMesh dengan bobot tulang per titik (geometri baru dalam koordinat model).
  model.updateWorldMatrix(true, true);
  const index = new Map(bones.map((bone, i) => [bone, i]));
  const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const skinned: any[] = [];
  for (const [name, owner] of owners) {
    const mesh = model.getObjectByName(name);
    if (!mesh?.geometry?.attributes?.position || mesh.isSkinnedMesh) continue;
    const rigid = owner === neck;
    const moved = mesh.geometry.clone().applyMatrix4(toModel.clone().multiply(mesh.matrixWorld));
    if (rigid) {
      // Dagu dan leher bawah wajah dipotong datar di balik bantalan helm.
      const face = moved.attributes.position;
      if (name === PARTS.head[0]) for (let i = 0; i < face.count; i++) face.setY(i, Math.max(face.getY(i), 1.63));
      moved.translate(0, -HEAD_DROP, 0);
    }
    const geometry = rigid ? moved : refine(THREE, moved, 0.13);
    const position = geometry.attributes.position;
    if (name === PARTS.legP[0] || name === PARTS.legN[0]) tuckThigh(geometry);
    if (name === PARTS.armP[0] || name === PARTS.armN[0]) tuckArm(geometry, owner.userData.at);
    const skinIndex = new Uint16Array(position.count * 4);
    const skinWeight = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const parts: [any, number][] = [];
      for (const j of planars) {
        const sign = j.a === owner && !j.childOnly ? 1 : j.b === owner && !j.parentOnly ? -1 : 0;
        if (!sign) continue;
        const t = (((x - j.at.x) * j.u.x + (y - j.at.y) * j.u.y + (z - j.at.z) * j.u.z) * sign) / j.w;
        let share = ease((t + 1) / 2) * (j.most ?? 1);
        // Sisi badan di bawah ketiak tidak ikut terangkat bersama lengan.
        if (j.floor !== undefined && sign > 0) share *= ease((y - j.floor) / 0.16);
        if (share > 0.001) parts.push([sign > 0 ? j.b : j.a, share]);
      }
      for (const j of radials) {
        if (j.owner !== owner) continue;
        const d = Math.hypot(x - j.at.x, y - j.at.y, z - j.at.z);
        const share = 0.35 * (1 - ease(d / j.r));
        if (share > 0.001) parts.push([j.other, share]);
      }
      let total = parts.reduce((sum, [, share]) => sum + share, 0);
      if (total > 0.95) {
        parts.forEach(part => (part[1] *= 0.95 / total));
        total = 0.95;
      }
      parts.push([owner, 1 - total]);
      parts.sort((p, q) => q[1] - p[1]);
      const kept = parts.slice(0, 4);
      const sum = kept.reduce((acc, [, share]) => acc + share, 0);
      kept.forEach(([bone, share], k) => {
        skinIndex[i * 4 + k] = index.get(bone)!;
        skinWeight[i * 4 + k] = share / sum;
      });
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    const body = new THREE.SkinnedMesh(geometry, mesh.material);
    body.name = mesh.name;
    body.castShadow = mesh.castShadow;
    body.receiveShadow = mesh.receiveShadow;
    body.frustumCulled = false;
    mesh.parent.remove(mesh);
    model.add(body);
    skinned.push(body);
  }
  // Leher: balaklava hitam dari dalam kerah sampai ke dalam helm, melentur bersama kepala; bantalan menutup dasar helm.
  const cloth = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.92, metalness: 0 });
  const RINGS = 9, SIDES = 28, LOW = 1.3, HIGH = 1.66;
  const tube: number[] = [], tubeIndex: number[] = [], tubeBones: number[] = [], tubeWeights: number[] = [];
  for (let ring = 0; ring <= RINGS; ring++) {
    const y = LOW + ((HIGH - LOW) * ring) / RINGS;
    const share = ease((y - 1.38) / 0.2);
    for (let side = 0; side <= SIDES; side++) {
      const angle = (side / SIDES) * Math.PI * 2;
      // Lebih ramping di dalam kerah supaya tidak menembus ritsletingnya.
      const wide = ease((y - 1.42) / 0.16);
      tube.push(Math.sin(angle) * (0.1 + 0.04 * wide), y, NECK.z - 0.035 * (1 - wide) + Math.cos(angle) * (0.095 + 0.055 * wide));
      tubeBones.push(index.get(chest)!, index.get(neck)!, 0, 0);
      tubeWeights.push(1 - share, share, 0, 0);
      if (ring < RINGS && side < SIDES) {
        const a = ring * (SIDES + 1) + side, b = a + SIDES + 1;
        tubeIndex.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const padAt = tube.length / 3, padY = 1.605 - HEAD_DROP;
  tube.push(0, padY + 0.02, 0.31);
  for (let side = 0; side <= SIDES; side++) {
    const angle = (side / SIDES) * Math.PI * 2;
    tube.push(Math.sin(angle) * 0.262, padY, 0.31 + Math.cos(angle) * 0.29);
    if (side < SIDES) tubeIndex.push(padAt, padAt + 2 + side, padAt + 1 + side);
  }
  for (let i = padAt; i < tube.length / 3; i++) {
    tubeBones.push(index.get(neck)!, 0, 0, 0);
    tubeWeights.push(1, 0, 0, 0);
  }
  const throat = new THREE.BufferGeometry();
  throat.setAttribute('position', new THREE.Float32BufferAttribute(tube, 3));
  throat.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(tubeBones, 4));
  throat.setAttribute('skinWeight', new THREE.Float32BufferAttribute(tubeWeights, 4));
  throat.setIndex(tubeIndex);
  throat.computeVertexNormals();
  const throatMesh = new THREE.SkinnedMesh(throat, cloth);
  throatMesh.name = 'neck';
  throatMesh.castShadow = throatMesh.receiveShadow = true;
  throatMesh.frustumCulled = false;
  model.add(throatMesh);
  skinned.push(throatMesh);

  model.updateWorldMatrix(true, true);
  const skeleton = new THREE.Skeleton(bones);
  for (const body of skinned) body.bind(skeleton, body.matrixWorld);
  const tail = model.getObjectByName('ponytail');
  if (tail) {
    neck.attach(tail);
    tail.position.y -= HEAD_DROP;
  }
  return { pelvis, spine, chest, neck, arms, legs, nodes };
}

/** Lepas sumber daya buatan rangka (geometri berbobot dan tekstur tulang). */
export function releaseRig(root: any) {
  root.traverse((part: any) => {
    if (!part.isSkinnedMesh) return;
    part.geometry.dispose();
    part.skeleton?.dispose();
    if (part.name === 'neck') part.material.dispose();
  });
}

export type StandingRig = NonNullable<ReturnType<typeof rigStanding>>;

/* ---------- Penggerak ---------- */
// Urutan rotasi dalam rekaman; sisi kiri rekaman = +x model (P).
const HIPS = 0, WAIST = 1, CHEST = 2, HEAD = 3, ARM_L = 4, ARM_R = 7, FOOT_L = 10, FOOT_R = 11;
const MIRROR = [HIPS, WAIST, CHEST, HEAD, 7, 8, 9, 4, 5, 6, FOOT_R, FOOT_L];

/**
 * Putar rekaman gerak di rangka ini: berdiri santai, diselingi aksi, dilebur tanpa sentakan. Panggil hasilnya tiap
 * bingkai dengan (detik, selang).
 */
export function createMotion(THREE: any, rig: StandingRig, clips: Clips, style: MotionStyle) {
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const Q = () => new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const ax = V(), ay = V(), az = V();
  /** Rotasi dengan sumbu y = a dan sumbu z sedekat mungkin ke b. */
  const basis = (a: any, b: any, out: any) => {
    ay.copy(a).normalize();
    az.copy(b).addScaledVector(ay, -b.dot(ay)).normalize();
    ax.crossVectors(ay, az);
    return out.setFromRotationMatrix(matrix.makeBasis(ax, ay, az));
  };
  const at = (bone: any) => bone.userData.at;

  /* Lengan: pose asli model menggantung, rekaman dihitung dari pose T. */
  const arms = ([[rig.arms.P, 1, ARM_L], [rig.arms.N, -1, ARM_R]] as const).flatMap(([arm, side, slot]) => {
    if (!arm) return [];
    const spread = V(side, -0.14, 0).normalize();
    const upper = at(arm.elbow).clone().sub(at(arm.shoulder)).normalize();
    const lower = at(arm.wrist).clone().sub(at(arm.elbow)).normalize();
    return [{
      arm, side, slot, upper,
      fromUpper: Q().setFromUnitVectors(upper, spread),
      fromLower: Q().setFromUnitVectors(lower, spread),
    }];
  });
  const legs = ([[rig.legs.P, FOOT_L, 1], [rig.legs.N, FOOT_R, 2]] as const).flatMap(([leg, slot, point]) => {
    if (!leg) return [];
    const forward = V(0, 0, 1);
    const thigh = at(leg.knee).clone().sub(at(leg.hip)), shin = at(leg.ankle).clone().sub(at(leg.knee));
    return [{
      leg, slot, point, thigh: thigh.length(), shin: shin.length(),
      thighRest: basis(thigh, forward, Q()).invert(), shinRest: basis(shin, forward, Q()).invert(),
    }];
  });
  const size = legs.length ? legs.reduce((sum, item) => sum + item.thigh + item.shin, 0) / legs.length : 2;
  const hipsAt = legs.length === 2 ? at(rig.legs.P!.hip).clone().add(at(rig.legs.N!.hip)).multiplyScalar(0.5) : at(rig.pelvis).clone();
  const ankleY = legs.length ? at(legs[0].leg.ankle).y : 0;

  /* Pose hasil peleburan dua rekaman. */
  type Pose = { turns: any[]; points: any[] };
  const pose = (): Pose => ({ turns: Array.from({ length: 12 }, Q), points: [V(), V(), V()] });
  const now = pose(), before = pose();
  const half = Q(), prior = Q(), after = Q();
  const read = (out: any, o: number, slot: number) => {
    const x = clips.frames[o + slot * 3] / 32767, y = clips.frames[o + slot * 3 + 1] / 32767, z = clips.frames[o + slot * 3 + 2] / 32767;
    return out.set(x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)));
  };
  type Playing = { clip: Clip; time: number; length: number; mirror: boolean };
  /**
   * Pose pada waktu ini: kurva halus (Catmull-Rom) melalui empat bingkai rekaman, bukan garis patah-patah antarbingkai,
   * jadi geraknya tetap mulus di layar 60, 120, maupun 144 Hz.
   */
  const sample = (item: Playing, out: Pose) => {
    const [first, count, fps] = clips.index[item.clip];
    const f = Math.min(count - 1.001, Math.max(0, item.time * fps));
    const low = Math.floor(f), u = f - low;
    const o = [low - 1, low, low + 1, low + 2].map(k => (first + Math.min(count - 1, Math.max(0, k))) * STRIDE);
    const w = [((-u + 2) * u - 1) * u / 2, ((3 * u - 5) * u * u + 2) / 2, ((-3 * u + 4) * u + 1) * u / 2, (u - 1) * u * u / 2];
    for (let slot = 0; slot < 12; slot++) {
      const q = out.turns[slot], from = item.mirror ? MIRROR[slot] : slot;
      read(q, o[1], from);
      const near = [read(prior, o[0], from), q, read(half, o[2], from), read(after, o[3], from)];
      const s = near.map((other, k) => (k !== 1 && q.dot(other) < 0 ? -w[k] : w[k]));
      const mix = (c: 'x' | 'y' | 'z' | 'w') => near[0][c] * s[0] + near[1][c] * s[1] + near[2][c] * s[2] + near[3][c] * s[3];
      const x = mix('x'), y = mix('y'), z = mix('z'), scalar = mix('w');
      if (item.mirror) q.set(x, -y, -z, scalar);
      else q.set(x, y, z, scalar);
      q.normalize();
    }
    for (let k = 0; k < 3; k++) {
      const from = 36 + (item.mirror && k ? 3 - k : k) * 3;
      const value = (c: number) => o.reduce((sum, at, n) => sum + clips.frames[at + from + c] * w[n], 0) / 10000;
      out.points[k].set(item.mirror ? -value(0) : value(0), value(1), value(2));
    }
  };

  /* Giliran: santai -> aksi -> santai ... Peleburan 0,9 detik selagi kedua rekaman tetap berjalan. */
  const FADE = 0.9;
  const start = (clip: Clip, time = 0): Playing => {
    const [, count, fps] = clips.index[clip];
    return { clip, time, length: (count - 1) / fps, mirror: style.mirror };
  };
  const idle = (): Playing => {
    const choices = style.idle.filter(clip => clip !== playing?.clip);
    const clip = (choices.length ? choices : style.idle)[Math.floor(Math.random() * (choices.length || style.idle.length))];
    const length = start(clip).length;
    return start(clip, Math.random() * Math.max(0, length - style.rest - 3));
  };
  let playing: Playing | null = null;
  let leaving: Playing | null = null;
  let fade = 1;
  let turn = Math.floor(Math.random() * style.acts.length);
  // Sapaan pertama datang cepat supaya driver langsung terasa hidup.
  let until = 1.6;
  let acting = false;
  playing = idle();
  const advance = (dt: number) => {
    const step = dt * style.tempo;
    until -= step;
    playing!.time += step;
    if (leaving) leaving.time += step;
    if (fade < 1) {
      fade = Math.min(1, fade + step / FADE);
      if (fade >= 1) leaving = null;
      return;
    }
    const ending = playing!.length - playing!.time < FADE;
    const eager = until <= 0 && style.acts.length > 0;
    if (!(acting ? ending : eager || ending)) return;
    leaving = playing;
    fade = 0;
    if (!acting && eager) {
      playing = start(style.acts[turn++ % style.acts.length]);
      acting = true;
    } else {
      playing = idle();
      if (acting) until = style.rest * (0.8 + Math.random() * 0.5);
      acting = false;
    }
  };

  /* Badan tegap: orang yang direkam sering membungkuk dan bertumpu miring di satu kaki. Arah hadap (putaran di sumbu
     tegak) dipakai penuh, kemiringannya hanya sebagian, dan pinggul ditahan lebih dekat ke tengah kedua kaki. */
  const twist = Q(), tilt = Q(), still = Q();
  const upright = (q: any, keep: number) => {
    twist.set(0, q.y, 0, q.w);
    if (twist.lengthSq() < 1e-8) twist.identity();
    twist.normalize();
    tilt.copy(q).multiply(half.copy(twist).invert());
    if (tilt.w < 0) tilt.set(-tilt.x, -tilt.y, -tilt.z, -tilt.w);
    q.copy(still.identity()).slerp(tilt, keep).multiply(twist);
  };

  /* Pemasangan ke rangka. Semua rotasi dalam koordinat model; tulang menyimpan selisihnya terhadap induk. */
  const world = new Map<any, any>();
  const inverse = Q();
  const apply = (bone: any, parent: any, turnTo: any) => {
    let own = world.get(bone);
    if (!own) world.set(bone, own = Q());
    own.copy(turnTo);
    bone.quaternion.copy(own);
    if (parent) bone.quaternion.premultiply(inverse.copy(world.get(parent)).invert());
  };
  const goal = Q(), out = Q(), offset = V(), hip = V(), foot = V(), dir = V(), pole = V(), knee = V(), forward = V();
  const outward = Q(), axisZ = V(0, 0, 1);
  const palms = arms.map(() => V()), elbows = arms.map(() => V()), across = V(), push = V(), nudge = Q();
  // Jarak dua kepalan tangan yang saling menempel (lebar sarung tangan).
  const APART = 0.33;

  /** Letak bahu sekarang (koordinat model), termasuk gerak pinggul dan punggung. */
  const shoulderAt = (arm: Arm) => {
    chestAt.copy(at(rig.spine)).sub(at(rig.pelvis)).applyQuaternion(world.get(rig.pelvis)).add(rig.pelvis.position);
    chestAt.add(offset.copy(at(rig.chest)).sub(at(rig.spine)).applyQuaternion(world.get(rig.spine)));
    return chestAt.add(offset.copy(arm.shoulder.position).applyQuaternion(world.get(rig.chest)));
  };
  const chestAt = V();

  return (_time: number, dt: number) => {
    advance(dt);
    sample(playing!, now);
    if (leaving) {
      sample(leaving, before);
      const share = smooth(fade);
      now.turns.forEach((q, i) => q.copy(half.copy(before.turns[i]).slerp(q, share)));
      now.points.forEach((p, i) => p.lerpVectors(before.points[i], p, share));
    }
    const { turns, points } = now;
    upright(turns[HIPS], 0.3);
    upright(turns[WAIST], 0.3);
    upright(turns[CHEST], 0.28);
    upright(turns[HEAD], 0.55);
    const middleX = (points[1].x + points[2].x) / 2, middleZ = (points[1].z + points[2].z) / 2;
    points[0].x = middleX + (points[0].x - middleX) * 0.25;
    points[0].z = middleZ + (points[0].z - middleZ) * 0.6;

    // Badan: pinggul, pinggang, dada, kepala (helm menoleh sedikit lebih kecil daripada rekaman, kerahnya tebal).
    apply(rig.pelvis, null, turns[HIPS]);
    offset.copy(hipsAt).sub(at(rig.pelvis)).applyQuaternion(turns[HIPS]);
    // Lutut hampir lurus: pinggul dinaikkan sampai kaki yang menapak terentang (orang yang direkam berdiri agak menekuk).
    let height = points[0].y;
    if (legs.length === 2) {
      const stretch = legs.map(({ leg, point, thigh, shin }) => {
        hip.copy(at(leg.hip)).sub(hipsAt).applyQuaternion(turns[HIPS]);
        const x = hip.x + (points[0].x - points[point].x) * size, z = hip.z + (points[0].z - points[point].z) * size;
        const full = (thigh + shin) * 0.998;
        return points[point].y + (Math.sqrt(Math.max(0, full * full - x * x - z * z)) - hip.y) / size;
      });
      // Batas bawah yang halus dari kedua kaki (tidak meloncat saat tumpuan berpindah).
      const [a, b] = stretch, gap = Math.abs(a - b), soft = 0.02;
      const reach = Math.min(a, b) - (gap < soft ? (soft - gap) ** 2 / (4 * soft) : 0);
      height += (reach - height) * 0.95;
    }
    rig.pelvis.position.set(hipsAt.x + points[0].x * size, ankleY + height * size, hipsAt.z + points[0].z * size).sub(offset);
    apply(rig.spine, rig.pelvis, turns[WAIST]);
    apply(rig.chest, rig.spine, turns[CHEST]);
    apply(rig.neck, rig.chest, goal.copy(turns[CHEST]).slerp(turns[HEAD], 0.88));

    for (const { arm, side, slot, upper, fromUpper, fromLower } of arms) {
      goal.copy(turns[slot]).multiply(fromUpper);
      dir.copy(upper).applyQuaternion(goal);
      // Baju balap lebih tebal daripada tubuh yang direkam: lengan yang turun dibuka sedikit agar tidak menembus badan.
      const low = smooth((-dir.y - 0.35) / 0.55);
      outward.setFromAxisAngle(axisZ, side * 0.15 * low);
      apply(arm.shoulder, rig.chest, goal.premultiply(outward));
      // Tulang belikat: bahu ikut naik ketika lengan terangkat.
      const lift = smooth((dir.y + 0.25) / 1.15) * 0.13;
      arm.shoulder.position.copy(at(arm.shoulder)).sub(at(rig.chest));
      arm.shoulder.position.y += lift;
      arm.shoulder.position.x -= side * lift * 0.5;
      apply(arm.elbow, arm.shoulder, goal.copy(turns[slot + 1]).multiply(fromLower).premultiply(outward));
      apply(arm.wrist, arm.elbow, out.copy(turns[slot + 2]).multiply(fromLower).premultiply(outward).slerp(goal, 0.35));
    }

    // Dua tangan yang bertemu (bertepuk, bersedekap) berhenti saat bersentuhan: lengan bawah dibuka secukupnya.
    if (arms.length === 2) {
      arms.forEach(({ arm }, i) => {
        elbows[i].copy(at(arm.elbow)).sub(at(arm.shoulder)).applyQuaternion(world.get(arm.shoulder)).add(shoulderAt(arm));
        palms[i].copy(arm.grip).sub(at(arm.elbow)).applyQuaternion(world.get(arm.elbow)).add(elbows[i]);
      });
      across.set(1, 0, 0).applyQuaternion(turns[CHEST]);
      push.copy(palms[0]).sub(palms[1]);
      const side = push.dot(across);
      const off = Math.hypot(push.x - across.x * side, push.y - across.y * side, push.z - across.z * side);
      // Hanya bila keduanya sejajar (tidak satu di atas yang lain); batasnya dihaluskan supaya tidak tersentak.
      const gap = (APART - side) * (1 - smooth((off - 0.22) / 0.4));
      const open = gap > 0 ? gap / 2 : 0;
      if (open > 1e-4) {
        arms.forEach(({ arm, side: s }, i) => {
          dir.copy(palms[i]).sub(elbows[i]);
          const length = dir.length();
          push.copy(dir).addScaledVector(across, s * open).setLength(length);
          nudge.setFromUnitVectors(dir.divideScalar(length), push.divideScalar(length));
          goal.copy(nudge).multiply(world.get(arm.elbow));
          out.copy(nudge).multiply(world.get(arm.wrist));
          apply(arm.elbow, arm.shoulder, goal);
          apply(arm.wrist, arm.elbow, out);
        });
      }
    }

    for (const { leg, slot, point, thigh, shin, thighRest, shinRest } of legs) {
      // Kaki: mata kaki ditaruh tepat di tempatnya, lutut mengikuti (menekuk searah ujung kaki).
      hip.copy(at(leg.hip)).sub(at(rig.pelvis)).applyQuaternion(turns[HIPS]).add(rig.pelvis.position);
      foot.set(hipsAt.x + points[point].x * size, ankleY + points[point].y * size, hipsAt.z + points[point].z * size);
      dir.copy(foot).sub(hip);
      const d = Math.min(Math.max(dir.length(), Math.abs(thigh - shin) + 1e-3), (thigh + shin) * 0.9995);
      dir.normalize();
      forward.set(0, 0, 1).applyQuaternion(turns[slot]).setY(0).normalize();
      pole.copy(forward).addScaledVector(dir, -forward.dot(dir)).normalize();
      const along = (thigh * thigh - shin * shin + d * d) / (2 * d);
      knee.copy(hip).addScaledVector(dir, along).addScaledVector(pole, Math.sqrt(Math.max(0, thigh * thigh - along * along)));
      apply(leg.hip, rig.pelvis, basis(offset.copy(knee).sub(hip), forward, goal).multiply(thighRest));
      apply(leg.knee, leg.hip, basis(offset.copy(hip).addScaledVector(dir, d).sub(knee), forward, goal).multiply(shinRest));
      apply(leg.ankle, leg.knee, turns[slot]);
    }
  };
}
