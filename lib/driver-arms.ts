/* Lengan driver yang memegang setir. Kepalan menempel di lingkar setir dan berputar bersamanya; pergelangan menekuk,
   puntiran dibagi di sepanjang lengan bawah, dan siku mengikuti (dua ruas, bahu dan siku). Verteks lengan dihitung di
   sini, jadi siku dan pergelangan melengkung halus tanpa celah antar potongan. */
import { refine } from './mesh-refine';
import { steeringAxis, type Wheel } from './driver-model';

export type ArmJoints = { shoulder: number[]; elbow: number[] };
/** Skala dan letak model driver di kursi: ruang kursi = koordinat model * scale + offset. */
export type Placement = { scale: any; offset: any };

// Bagian lengan pada model duduk (nama node mesh glTF): lengan atas, lengan bawah, sarung tangan.
const PARTS = { right: ['Object_18', 'Object_16', 'Object_14'], left: ['Object_24', 'Object_22', 'Object_20'] };
const [UPPER, SLEEVE, GLOVE] = [0, 1, 2];
/* Tangan pada pose asli (koordinat model, sisi +x): pergelangan, dan pusat lubang kepalan tempat lingkar setir lewat. */
const WRIST = [0.547, 0.965, 0.865];
const HOLE = [0.503, 0.945, 1.05];
/** Setengah panjang daerah lentur di siku dan pergelangan (koordinat model). */
const ELBOW_BAND = 0.15;
const WRIST_BAND = 0.075;
/** Pergelangan: seberapa jauh tangan berputar mengelilingi lingkar setir, dan miring terhadapnya (radian). */
const FOLLOW = 0.8;
const LEAN = 0.32;
const MAX_STRETCH = 1.22;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const soft = (x: number, limit: number) => limit * Math.tanh(x / limit);

type Rest = { geometry: any; position: Float32Array; normal: Float32Array };
const cache = new Map<string, Rest>();

/* Bentuk lengan baju menurut z (sisi +x): pusat dan jari-jari potongan aslinya (hanya belasan titik, jadi bersudut),
   lalu jari-jari lengan yang sebenarnya: bulat, menebal di otot lengan bawah, dan merapat di pergelangan. */
const TUBE = [
  { z: -0.3, x: 0.43, y: 1.035, rx: 0.135, ry: 0.17, to: 0.15 },
  { z: 0.05, x: 0.466, y: 0.995, rx: 0.132, ry: 0.146, to: 0.137 },
  { z: 0.3, x: 0.49, y: 0.966, rx: 0.13, ry: 0.128, to: 0.127 },
  { z: 0.42, x: 0.5, y: 0.951, rx: 0.122, ry: 0.12, to: 0.124 },
  { z: 0.62, x: 0.516, y: 0.927, rx: 0.108, ry: 0.107, to: 0.1 },
];
const tube = (z: number) => {
  let i = 0;
  while (i < TUBE.length - 2 && z > TUBE[i + 1].z) i++;
  const a = TUBE[i], b = TUBE[i + 1], t = Math.min(1, Math.max(0, (z - a.z) / (b.z - a.z)));
  const mix = (from: number, to: number) => from + (to - from) * t;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), rx: mix(a.rx, b.rx), ry: mix(a.ry, b.ry), to: mix(a.to, b.to) };
};
/** Lipatan kain: rapat di sisi dalam siku, tipis di sepanjang lengan, dan bertumpuk di ujung lengan baju. */
const folds = (z: number, turn: number) => {
  const elbow = Math.exp(-(((z - 0.31) / 0.13) ** 2)), cuff = smooth(0.42, 0.56, z);
  const inner = 0.5 + 0.5 * Math.sin(turn);
  return elbow * (0.35 + 0.65 * inner) * 0.0085 * Math.sin(z * 62 + 1.6 * Math.sin(turn + 0.6))
    + cuff * 0.0045 * Math.sin(z * 84 + 1.1 * Math.sin(turn * 2 + 1))
    + 0.0035 * Math.sin(z * 23 + turn * 3 + 0.8 * Math.sin(turn * 2));
};

/** Bulatkan potongan lengan baju dan beri lipatan; tutup di ujungnya (di dalam lengan) mengikuti. */
function roundSleeve(position: Float32Array, normal: Float32Array, side: number, part: number) {
  // Kain lengan atas sedikit di luar lengan bawah, supaya sambungannya seperti jahitan, bukan celah.
  const lift = part === UPPER ? 0.004 : 0;
  const surface = (z: number, turn: number) => {
    const c = tube(z), r = c.to + lift + folds(z, turn);
    return [c.x + Math.cos(turn) * r, c.y + Math.sin(turn) * r, z];
  };
  for (let i = 0; i < position.length; i += 3) {
    const z = position[i + 2], c = tube(z), x = side * position[i];
    // Pangkal lengan atas tetap seperti aslinya: di situ ia menempel pada bahu baju.
    const free = smooth(-0.2, 0.0, z);
    if (free <= 0) continue;
    const u = (x - c.x) / c.rx, v = (position[i + 1] - c.y) / c.ry;
    const turn = Math.atan2(v, u), out = Math.min(1, Math.hypot(u, v) / 0.8);
    const goal = surface(z, turn);
    for (let k = 0; k < 2; k++) {
      const middle = k ? c.y : c.x, now = k ? position[i + 1] : x;
      const next = now + (middle + (goal[k] - middle) * out - now) * free;
      position[i + k] = k ? next : side * next;
    }
    if (out < 1) continue;
    const du = surface(z, turn + 0.05), dz = surface(z + 0.006, turn);
    const a = [du[0] - goal[0], du[1] - goal[1], 0], b = [dz[0] - goal[0], dz[1] - goal[1], 0.006];
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const size = Math.hypot(n[0], n[1], n[2]) || 1;
    for (let k = 0; k < 3; k++) normal[i + k] += ((k ? 1 : side) * (n[k] / size) - normal[i + k]) * free;
  }
}

/** Jala lengan yang dirapatkan, sekali per potongan; ujung lengan baju dan pangkal sarung tangan dirapikan. */
function restMesh(THREE: any, mesh: any, part: number, merge: (geometry: any) => any): Rest {
  const known = cache.get(mesh.name);
  if (known) return known;
  const geometry = merge(refine(THREE, mesh.geometry, part === GLOVE ? 0.05 : 0.036, part === GLOVE ? 0.75 : 0));
  const position = geometry.attributes.position.array as Float32Array;
  const side = Math.sign(mesh.geometry.attributes.position.getX(0)) || 1;
  if (part !== GLOVE) roundSleeve(position, geometry.attributes.normal.array as Float32Array, side, part);
  for (let i = 0; i < position.length; i += 3) {
    const z = position[i + 2];
    // Sarung tangan keluar dari dalam lengan baju: pangkalnya dirampingkan, ujung lengan baju dilebarkan sedikit.
    const k = part === SLEEVE ? 1 + 0.07 * smooth(0.44, 0.58, z) : part === GLOVE ? 0.84 + 0.16 * smooth(0.58, 0.8, z) : 1;
    if (k === 1) continue;
    const cx = side * 0.512, cy = 0.935;
    position[i] = cx + (position[i] - cx) * k;
    position[i + 1] = cy + (position[i + 1] - cy) * k;
  }
  if (part === SLEEVE) {
    // Gambar baju ditarik sedikit ke dalam potongannya: warna potongan sebelahnya tidak bocor di jahitan.
    const uv = geometry.attributes.uv.array as Float32Array;
    for (let k = 0; k < 2; k++) {
      let low = Infinity, high = -Infinity;
      for (let i = k; i < uv.length; i += 2) { low = Math.min(low, uv[i]); high = Math.max(high, uv[i]); }
      for (let i = k; i < uv.length; i += 2) uv[i] = (low + high) / 2 + (uv[i] - (low + high) / 2) * (k ? 0.87 : 0.95);
    }
  }
  const rest = { geometry, position: position.slice(), normal: (geometry.attributes.normal.array as Float32Array).slice() };
  cache.set(mesh.name, rest);
  return rest;
}

/** Lengan kiri/kanan `object` (salinan model duduk). pose(null) = pose asli, tangan lurus ke depan. */
export function createArm(THREE: any, object: any, joints: ArmJoints, which: 'left' | 'right', merge: (geometry: any) => any) {
  const side = which === 'right' ? 1 : -1;
  const meshes = PARTS[which].map(name => object.getObjectByName(name));
  if (meshes.some(mesh => !mesh)) return null;
  const skins = meshes.map((mesh, part) => {
    const rest = restMesh(THREE, mesh, part, merge);
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(rest.geometry.index);
    geometry.setAttribute('uv', rest.geometry.attributes.uv);
    geometry.setAttribute('position', new THREE.BufferAttribute(rest.position.slice(), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(rest.normal.slice(), 3));
    geometry.computeBoundingSphere();
    mesh.geometry = geometry;
    return { rest, geometry };
  });

  const v3 = () => new THREE.Vector3();
  const quat = () => new THREE.Quaternion();
  const S = v3(), E = v3(), W = v3(), H = v3(), palm = v3(), upperRest = v3(), lowerRest = v3();
  const axis = v3(), tangent = v3(), forward = v3(), grip = v3(), wrist = v3(), elbow = v3(), fore = v3(), reach = v3(), bend = v3(), flat = v3(), n = v3(), p = v3();
  const base = quat(), turn = quat(), hand = quat(), extra = quat(), upperQ = quat(), foreQ = quat(), twist = quat(), relative = quat(), q = quat(), twisted = quat();
  const pole = v3();

  return (place: Placement | null, wheel?: Wheel, angle = 0) => {
    if (!place || !wheel) {
      skins.forEach(({ rest, geometry }) => {
        geometry.attributes.position.array.set(rest.position);
        geometry.attributes.normal.array.set(rest.normal);
        geometry.attributes.position.needsUpdate = geometry.attributes.normal.needsUpdate = true;
      });
      return;
    }
    // Arah siku: ke bawah dan ke luar; di kokpit Formula rapat ke badan supaya tidak menembus dinding kokpit.
    if (wheel.tuck) pole.set(side * wheel.tuck, -1, 0); else pole.set(side, -1.25, -0.1);
    // Semua dihitung dalam ukuran ruang kursi (skala model tidak seragam), dengan titik asal model driver.
    const { scale, offset } = place;
    S.set(...joints.shoulder).multiply(scale);
    E.set(...joints.elbow).multiply(scale);
    W.set(side * WRIST[0], WRIST[1], WRIST[2]).multiply(scale);
    H.set(side * HOLE[0], HOLE[1], HOLE[2]).multiply(scale);
    palm.copy(H).sub(W);
    upperRest.copy(E).sub(S);
    lowerRest.copy(W).sub(E);
    const upperLength = upperRest.length(), lowerLength = lowerRest.length();
    upperRest.normalize();
    lowerRest.normalize();

    // Titik genggam dan arah lingkar setir di titik itu, sesudah setir diputar.
    axis.copy(steeringAxis(THREE, wheel.tilt));
    turn.setFromAxisAngle(axis, angle);
    base.setFromAxisAngle(n.set(1, 0, 0), (wheel.tilt * Math.PI) / 180).premultiply(turn);
    grip.set(...(wheel.grip[side > 0 ? 1 : 0] as [number, number, number]));
    p.set(...(wheel.c as [number, number, number]));
    grip.sub(p).applyQuaternion(turn).add(p).sub(offset);
    tangent.set(0, 1, 0).applyQuaternion(base);
    forward.set(0, 0, 1).applyQuaternion(base);

    hand.copy(base);
    let stretch = 1;
    for (let pass = 0; pass < 4; pass++) {
      wrist.copy(palm).applyQuaternion(hand).negate().add(grip);
      reach.copy(wrist).sub(S);
      const far = reach.length();
      // Setir di luar jangkauan (kabin sempit): kedua ruas lengan sedikit memanjang supaya tangan tetap di setir.
      stretch = Math.min(MAX_STRETCH, Math.max(1, far / ((upperLength + lowerLength) * 0.985)));
      const l1 = upperLength * stretch, l2 = lowerLength * stretch;
      const dist = Math.min(l1 + l2 - 1e-5, Math.max(Math.abs(l1 - l2) + 1e-5, far));
      reach.divideScalar(far || 1);
      const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
      bend.copy(pole).addScaledVector(reach, -pole.dot(reach)).normalize();
      elbow.copy(S).addScaledVector(reach, along).addScaledVector(bend, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
      fore.copy(wrist).sub(elbow).normalize();
      if (pass === 3) break;
      // Tangan boleh berputar mengelilingi lingkar setir dan sedikit miring: pergelangan mengikuti arah lengan bawah.
      const lift = fore.dot(tangent);
      flat.copy(fore).addScaledVector(tangent, -lift).normalize();
      const round = Math.atan2(n.crossVectors(forward, flat).dot(tangent), forward.dot(flat));
      extra.setFromAxisAngle(tangent, soft(round, FOLLOW));
      hand.copy(base).premultiply(extra);
      flat.copy(forward).applyQuaternion(extra);
      n.crossVectors(flat, tangent).normalize();
      hand.premultiply(extra.setFromAxisAngle(n, soft(0.6 * Math.asin(Math.max(-1, Math.min(1, lift))), LEAN)));
    }

    upperQ.setFromUnitVectors(upperRest, n.copy(elbow).sub(S).normalize());
    n.copy(lowerRest).applyQuaternion(upperQ);
    foreQ.setFromUnitVectors(n, fore).multiply(upperQ);
    // Puntiran tangan terhadap lengan bawah: sebagian besar terjadi di lengan bawah, bukan di pergelangan.
    relative.copy(foreQ).invert().multiply(hand);
    let roll = 2 * Math.atan2(relative.x * lowerRest.x + relative.y * lowerRest.y + relative.z * lowerRest.z, relative.w);
    if (roll > Math.PI) roll -= 2 * Math.PI; else if (roll < -Math.PI) roll += 2 * Math.PI;

    const elbowZ = joints.elbow[2];
    skins.forEach(({ rest, geometry }) => {
      const out = geometry.attributes.position.array as Float32Array;
      const normals = geometry.attributes.normal.array as Float32Array;
      for (let i = 0; i < out.length; i += 3) {
        const z = rest.position[i + 2];
        const atWrist = smooth(WRIST[2] - WRIST_BAND, WRIST[2] + WRIST_BAND, z);
        const atElbow = smooth(elbowZ - ELBOW_BAND, elbowZ + ELBOW_BAND, z);
        const pivot = z > WRIST[2] - WRIST_BAND ? W : E;
        const to = pivot === W ? wrist : elbow;
        p.set(rest.position[i], rest.position[i + 1], z).multiply(scale).sub(pivot);
        if (atWrist >= 1) q.copy(hand);
        else {
          if (stretch > 1) {
            const line = atElbow < 0.5 ? upperRest : lowerRest;
            p.addScaledVector(line, p.dot(line) * (stretch - 1) * (1 - atWrist));
          }
          if (atElbow > 0) {
            twist.setFromAxisAngle(lowerRest, roll * smooth(elbowZ + 0.02, WRIST[2] - 0.02, z));
            twisted.copy(foreQ).multiply(twist);
            if (atWrist > 0) q.copy(twisted).slerp(hand, atWrist);
            else q.copy(upperQ).slerp(twisted, atElbow);
          } else q.copy(upperQ);
        }
        p.applyQuaternion(q).add(to).divide(scale);
        out[i] = p.x; out[i + 1] = p.y; out[i + 2] = p.z;
        n.set(rest.normal[i], rest.normal[i + 1], rest.normal[i + 2]).divide(scale).normalize().applyQuaternion(q).multiply(scale).normalize();
        normals[i] = n.x; normals[i + 1] = n.y; normals[i + 2] = n.z;
      }
      geometry.attributes.position.needsUpdate = geometry.attributes.normal.needsUpdate = true;
      geometry.computeBoundingSphere();
    });
  };
}
