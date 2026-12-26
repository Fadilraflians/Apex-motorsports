/* Gerak hidup untuk model driver berdiri (menu Driver dan podium).
   Model berdiri tersusun dari potongan badan tanpa tulang (pose dipanggang di verteks): kepala, dada, lengan atas,
   lengan bawah, sarung tangan, paha, betis, kaki. Di sini tiap potongan digantung pada sendi (bahu, siku,
   pergelangan, leher, pinggang, pinggul, lutut) yang letaknya dicari dari titik pertemuan dua potongan, lalu
   digerakkan secara prosedural: napas, berat badan berpindah, menoleh, dan aksi khas tiap driver. */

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

export type Action = 'wave' | 'pump' | 'stretch' | 'clap' | 'akimbo' | 'point' | 'thumbs' | 'look' | 'bounce' | 'cheer';
export type MotionStyle = {
  /** Aksi yang diputar bergiliran (diselingi jeda santai). */
  actions: Action[];
  /** Lengan utama: 1 = sisi +x, -1 = sisi -x. */
  hand: 1 | -1;
  /** Kecepatan gerak (1 = normal). */
  tempo: number;
  /** Jeda santai di antara aksi (detik). */
  rest: number;
  /** Ayunan badan/bergoyang ringan terus-menerus (0..1). */
  groove: number;
};

// Gaya tiap driver: aksinya sendiri, jadi tiap driver terasa punya karakter.
const STYLES: Record<string, MotionStyle> = {
  rosso: { actions: ['wave', 'akimbo', 'pump'], hand: 1, tempo: 1, rest: 1.6, groove: 0.3 },
  azzurro: { actions: ['stretch', 'wave', 'look'], hand: -1, tempo: 0.9, rest: 1.8, groove: 0.2 },
  'merah-putih': { actions: ['pump', 'clap', 'thumbs'], hand: 1, tempo: 1.15, rest: 1.2, groove: 0.6 },
  magenta: { actions: ['wave', 'point', 'bounce'], hand: -1, tempo: 1.1, rest: 1.3, groove: 0.5 },
  smeraldo: { actions: ['akimbo', 'look', 'thumbs', 'stretch'], hand: 1, tempo: 0.85, rest: 2, groove: 0.25 },
};
const DEFAULT_STYLE: MotionStyle = { actions: ['wave', 'look', 'thumbs'], hand: 1, tempo: 1, rest: 1.6, groove: 0.3 };
export const motionStyleFor = (id: string): MotionStyle => STYLES[id] ?? DEFAULT_STYLE;

const DURATION: Record<Action, number> = { wave: 3.6, pump: 2.6, stretch: 3.2, clap: 2.6, akimbo: 4, point: 2.6, thumbs: 2.8, look: 3.6, bounce: 2.8, cheer: 3 };

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// Masuk-tahan-keluar: 0 -> 1 -> 0 selama aksi.
const envelope = (t: number, d: number, edge = 0.85) => smooth(t / edge) * smooth((d - t) / edge);
// Derau halus (jumlah sinus) untuk gerak santai yang tidak terasa berulang.
const drift = (t: number, seed: number) => Math.sin(t * 0.53 + seed) * 0.6 + Math.sin(t * 1.27 + seed * 2.1) * 0.3 + Math.sin(t * 2.31 + seed * 3.7) * 0.1;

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
  type Planar = { a: any; b: any; at: any; u: any; w: number; childOnly?: boolean; parentOnly?: boolean };
  type Radial = { owner: any; other: any; at: any; r: number };
  const planars: Planar[] = [];
  const radials: Radial[] = [];
  const owners: [string, any][] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const width = (length: number) => Math.min(0.26, Math.max(0.07, length * 0.24));

  const spineAt = joint(PARTS.torso, PARTS.pelvis);
  const neckAt = joint('Object_8', PARTS.hans);
  if (!spineAt || !neckAt) return null;
  const pelvisAt = spineAt.clone().setY(spineAt.y - 0.25);
  const pelvis = pivot('pelvis', model, pelvisAt);
  const spine = pivot('spine', pelvis, spineAt);
  const neck = pivot('neck', spine, neckAt);
  owners.push([PARTS.pelvis, pelvis], [PARTS.torso, spine], [PARTS.chest, spine], [PARTS.hans, spine]);
  for (const name of PARTS.head) owners.push([name, neck]);
  planars.push({ a: pelvis, b: spine, at: spineAt, u: up, w: 0.2 });
  // Leher: hanya kerah (badan) yang melentur ke kepala; helm tetap kaku utuh, tidak ikut melintir.
  planars.push({ a: spine, b: neck, at: neckAt, u: up, w: 0.12, parentOnly: true });

  const arm = (key: string, [upper, lower, hand]: string[]): Arm | null => {
    const s = joint(upper, PARTS.chest) ?? joint(upper, PARTS.torso);
    const e = joint(upper, lower);
    const w = joint(lower, hand);
    if (!s || !e || !w) return null;
    const shoulder = pivot(`${key}-shoulder`, spine, s);
    const elbow = pivot(`${key}-elbow`, shoulder, e);
    const wrist = pivot(`${key}-wrist`, elbow, w);
    owners.push([upper, shoulder], [lower, elbow], [hand, wrist]);
    const upperLength = s.distanceTo(e);
    const lowerLength = e.distanceTo(w);
    // Bahu: hanya lengan yang dibagi ke badan; badan cukup ikut sedikit di sekitar sendi (radial).
    planars.push({ a: spine, b: shoulder, at: s, u: e.clone().sub(s).normalize(), w: width(upperLength), childOnly: true });
    radials.push({ owner: spine, other: shoulder, at: s, r: upperLength * 0.22 });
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
    const geometry = mesh.geometry.clone().applyMatrix4(toModel.clone().multiply(mesh.matrixWorld));
    const position = geometry.attributes.position;
    if (name === PARTS.legP[0] || name === PARTS.legN[0]) tuckThigh(geometry);
    const skinIndex = new Uint16Array(position.count * 4);
    const skinWeight = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const parts: [any, number][] = [];
      for (const j of planars) {
        const sign = j.a === owner && !j.childOnly ? 1 : j.b === owner && !j.parentOnly ? -1 : 0;
        if (!sign) continue;
        const t = (((x - j.at.x) * j.u.x + (y - j.at.y) * j.u.y + (z - j.at.z) * j.u.z) * sign) / j.w;
        const share = ease((t + 1) / 2);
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
  model.updateWorldMatrix(true, true);
  const skeleton = new THREE.Skeleton(bones);
  for (const body of skinned) body.bind(skeleton, body.matrixWorld);
  const tail = model.getObjectByName('ponytail');
  if (tail) neck.attach(tail);
  return { pelvis, spine, neck, arms, legs, nodes };
}

/** Lepas sumber daya buatan rangka (geometri berbobot dan tekstur tulang). */
export function releaseRig(root: any) {
  root.traverse((part: any) => {
    if (!part.isSkinnedMesh) return;
    part.geometry.dispose();
    part.skeleton?.dispose();
  });
}

export type StandingRig = NonNullable<ReturnType<typeof rigStanding>>;

/**
 * Penggerak: panggil update(detik) tiap bingkai.
 */
export function createMotion(rig: StandingRig, style: MotionStyle, options: { seed?: number } = {}) {
  const seed = options.seed ?? Math.random() * 10;
  const sides = [1, -1] as const;
  const armOf = (side: 1 | -1) => (side === 1 ? rig.arms.P : rig.arms.N);
  // Aksi bergiliran: mulai dari aksi acak agar dua driver yang sama tidak serempak.
  let index = Math.floor(Math.random() * style.actions.length);
  let clock = -style.rest * Math.random();

  const reset = () => {
    for (const key in rig.nodes) rig.nodes[key].rotation.set(0, 0, 0);
    rig.pelvis.position.copy(rig.pelvis.userData.at);
  };

  // Pose akhir dihaluskan (pegas teredam): tidak ada gerak yang tersentak, sendi mengikuti dengan lembut.
  const smoothed = new Map<any, [number, number, number]>();
  let pelvisY: number | null = null;
  const settle = (dt: number) => {
    const follow = 1 - Math.exp(-dt * 13);
    for (const key in rig.nodes) {
      const rotation = rig.nodes[key].rotation;
      const last = smoothed.get(key);
      if (!last) {
        smoothed.set(key, [rotation.x, rotation.y, rotation.z]);
        continue;
      }
      last[0] += (rotation.x - last[0]) * follow;
      last[1] += (rotation.y - last[1]) * follow;
      last[2] += (rotation.z - last[2]) * follow;
      rotation.set(last[0], last[1], last[2]);
    }
    const y = rig.pelvis.position.y;
    pelvisY = pelvisY === null ? y : pelvisY + (y - pelvisY) * follow;
    rig.pelvis.position.y = pelvisY;
  };

  return (time: number, dt: number) => {
    animate(time, dt);
    settle(dt);
  };

  function animate(time: number, dt: number) {
    reset();
    const t = time * style.tempo;
    clock += dt * style.tempo;
    const action = style.actions[index];
    const duration = DURATION[action];
    if (clock > duration + style.rest) {
      clock = 0;
      index = (index + 1) % style.actions.length;
    }
    const local = clock;
    const e = local > 0 && local < duration ? envelope(local, duration) : 0;
    const hand = style.hand;

    /* ---- santai: napas, berat badan berpindah, menoleh ---- */
    const breathe = Math.sin(t * 1.7);
    const sway = Math.sin(t * 0.62 + seed);
    rig.spine.rotation.x = -0.018 * breathe;
    rig.pelvis.rotation.z = 0.03 * sway * (1 + style.groove);
    rig.spine.rotation.z = -0.035 * sway * (1 + style.groove);
    rig.spine.rotation.y = 0.06 * drift(t * 0.5, seed + 1);
    rig.neck.rotation.y = 0.16 * drift(t * 0.3, seed);
    rig.neck.rotation.x = 0.03 * drift(t * 0.4, seed + 4);
    for (const side of sides) {
      const a = armOf(side);
      if (!a) continue;
      // Lengan santai sedikit menjauh dari badan dan berayun pelan bersama napas.
      a.shoulder.rotation.z = side * (0.06 + 0.02 * breathe);
      a.shoulder.rotation.x = 0.04 * Math.sin(t * 0.8 + side + seed);
      a.elbow.rotation.x = -0.12 - 0.04 * Math.sin(t * 0.8 + side);
    }

    // Lutut menekuk: pinggul turun, kaki tetap menapak (dua ruas sama panjang).
    let knees = 0.03 * style.groove * (1 + Math.sin(t * 2.4 + seed));

    /* ---- aksi khas ---- */
    const main = armOf(hand);
    const other = armOf(-hand as 1 | -1);
    if (e > 0) {
      switch (action) {
        case 'wave': {
          // Lambaian alami: lengan atas sedikit di atas bahu dan agak ke depan, siku menekuk ~90° sehingga
          // lengan bawah tegak, telapak menghadap depan. Lengan bawah mengayun dari siku (bahu ikut sedikit,
          // pergelangan menyusul seperti cambuk), baru mulai setelah tangan terangkat.
          const swing = Math.sin(local * 10.5) * smooth((local - 0.55) / 0.45) * smooth((duration - 0.6 - local) / 0.4);
          const follow = Math.sin(local * 10.5 - 0.9) * smooth((local - 0.55) / 0.45) * smooth((duration - 0.6 - local) / 0.4);
          if (main) {
            main.shoulder.rotation.z = hand * (0.06 + (1.68 + 0.07 * swing) * e);
            main.shoulder.rotation.y = -hand * 0.38 * e;
            main.elbow.rotation.z = hand * (1.3 + 0.42 * swing) * e;
            main.wrist.rotation.y = hand * 1.35 * e;
            main.wrist.rotation.z = hand * 0.22 * follow * e;
          }
          if (other) other.shoulder.rotation.z = -hand * (0.06 + 0.05 * e);
          // Badan sedikit condong menjauh dari lengan yang melambai, menoleh dan sedikit mengangguk ke arahnya.
          rig.spine.rotation.z += -hand * 0.05 * e;
          rig.spine.rotation.y += hand * (0.1 + 0.02 * swing) * e;
          rig.neck.rotation.y = rig.neck.rotation.y * (1 - e) + hand * 0.1 * e;
          rig.neck.rotation.x += 0.04 * e;
          knees += 0.02 * Math.abs(swing) * e;
          break;
        }
        case 'pump':
          if (main) {
            const beat = Math.abs(Math.sin(local * 6));
            main.shoulder.rotation.z = hand * (0.06 + (2.35 + 0.35 * beat) * e);
            main.elbow.rotation.z = hand * (0.5 - 0.4 * beat) * e;
            knees += 0.12 * beat * e;
          }
          rig.neck.rotation.x -= 0.15 * e;
          break;
        case 'stretch':
          for (const side of sides) {
            const a = armOf(side);
            if (!a) continue;
            a.shoulder.rotation.z = side * (0.06 + 2.7 * e);
            a.elbow.rotation.z = side * 0.35 * e;
          }
          rig.spine.rotation.x += 0.1 * e;
          rig.spine.rotation.z += 0.12 * Math.sin(local * 1.6) * e;
          rig.neck.rotation.x -= 0.2 * e;
          break;
        case 'clap': {
          const beat = Math.sin(local * 11);
          for (const side of sides) {
            const a = armOf(side);
            if (!a) continue;
            a.shoulder.rotation.x = -0.75 * e;
            a.shoulder.rotation.z = side * (0.06 - 0.12 * e);
            a.elbow.rotation.x = -1.05 * e;
            a.elbow.rotation.y = -side * (0.55 + 0.25 * beat) * e;
          }
          knees += 0.05 * (1 + beat) * e;
          break;
        }
        case 'akimbo':
          for (const side of sides) {
            const a = armOf(side);
            if (!a) continue;
            a.shoulder.rotation.z = side * (0.06 + 0.55 * e);
            a.shoulder.rotation.x = 0.15 * e;
            a.elbow.rotation.z = -side * 1.75 * e;
            a.elbow.rotation.x = 0.25 * e;
          }
          rig.spine.rotation.y += 0.22 * Math.sin(local * 0.9) * e;
          rig.neck.rotation.y += 0.35 * Math.sin(local * 0.9 + 0.5) * e;
          break;
        case 'point':
          if (main) {
            main.shoulder.rotation.x = -1.45 * e;
            main.shoulder.rotation.z = hand * (0.06 - 0.1 * e);
            main.elbow.rotation.x = -0.1 * e;
            main.wrist.rotation.x = 0.1 * Math.sin(local * 7) * e;
          }
          rig.spine.rotation.y += -hand * 0.15 * e;
          break;
        case 'thumbs':
          if (main) {
            main.shoulder.rotation.x = -0.85 * e;
            main.shoulder.rotation.z = hand * 0.2 * e;
            main.elbow.rotation.x = -1.35 * e;
            main.wrist.rotation.x = 0.12 * Math.sin(local * 5) * e;
          }
          rig.neck.rotation.x -= 0.06 * e;
          break;
        case 'look':
          rig.neck.rotation.y = 0.65 * Math.sin(local * 1.6) * e + rig.neck.rotation.y * (1 - e);
          rig.spine.rotation.y += 0.25 * Math.sin(local * 1.6 - 0.4) * e;
          if (other) {
            // Tangan menaungi mata, melihat jauh.
            other.shoulder.rotation.x = -1.2 * e;
            other.shoulder.rotation.z = hand * 0.35 * e;
            other.elbow.rotation.x = -1.7 * e;
          }
          break;
        case 'cheer': {
          // Juara dengan piala di tangan: memantul ringan dari lutut dan mengangguk senang (lengan diatur pemegang piala).
          const beat = 0.5 - 0.5 * Math.cos(local * 6.5);
          knees += 0.16 * beat * e;
          rig.neck.rotation.x += (0.05 * beat - 0.05) * e;
          break;
        }
        case 'bounce': {
          const beat = Math.abs(Math.sin(local * 5.5));
          knees += 0.22 * beat * e;
          for (const side of sides) {
            const a = armOf(side);
            if (!a) continue;
            a.shoulder.rotation.z = side * (0.06 + (1.6 + 0.5 * beat) * e);
            a.elbow.rotation.z = side * (0.6 - 0.3 * beat) * e;
          }
          break;
        }
      }
    }

    // Kepala tetap tegak: kemiringan pinggul dan badan diimbangi di leher, helm tidak ikut miring.
    rig.neck.rotation.z -= (rig.pelvis.rotation.z + rig.spine.rotation.z) * 0.9;

    for (const side of sides) {
      const leg = side === 1 ? rig.legs.P : rig.legs.N;
      if (!leg) continue;
      leg.hip.rotation.x = -knees;
      leg.knee.rotation.x = knees * 2;
      leg.ankle.rotation.x = -knees;
    }
    const length = rig.legs.P?.length ?? 0.5;
    rig.pelvis.position.y = rig.pelvis.userData.at.y - 2 * length * (1 - Math.cos(knees));
  }
}
