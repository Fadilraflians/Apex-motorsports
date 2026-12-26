/* Piala juara 1 dan cara memegangnya: dua tangan menggenggam gagang kiri-kanan di depan dada. */
import type { StandingRig } from './driver-motion';

/** Setengah jarak kedua gagang dan tinggi tengah gagang dari alas piala (meter). */
const HANDLE = { x: 0.176, y: 0.335 };

/** Piala bergagang dua, tinggi 43 cm. own() mencatat geometri dan material untuk dibuang nanti. */
export function createTrophy(THREE: any, own: <T>(thing: T) => T) {
  const gold = own(new THREE.MeshStandardMaterial({ color: 0xf0bd4e, metalness: 1, roughness: 0.17, envMapIntensity: 1.35, side: THREE.DoubleSide })) as any;
  const satin = own(new THREE.MeshStandardMaterial({ color: 0xc98f2c, metalness: 1, roughness: 0.42, envMapIntensity: 1.1 })) as any;
  const dark = own(new THREE.MeshStandardMaterial({ color: 0x14110e, metalness: 0.3, roughness: 0.32 })) as any;
  const group = new THREE.Group();
  const add = (geometry: any, material: any, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(own(geometry), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  // Alas dua tingkat dengan pelat nama emas.
  add(new THREE.CylinderGeometry(0.083, 0.088, 0.045, 48), dark, 0, 0.0225);
  add(new THREE.CylinderGeometry(0.071, 0.075, 0.032, 48), dark, 0, 0.061);
  add(new THREE.CylinderGeometry(0.0845, 0.0845, 0.005, 48), gold, 0, 0.0455);
  add(new THREE.CylinderGeometry(0.0775, 0.0785, 0.022, 24, 1, true, -0.42, 0.84), gold, 0, 0.061);

  // Kaki, batang bersimpul, dan mangkuk (bagian luar lalu dalam) dari satu profil halus yang diputar.
  const profile = new THREE.SplineCurve([
    [0.001, 0.077], [0.056, 0.078], [0.061, 0.084], [0.05, 0.094], [0.026, 0.112], [0.016, 0.137], [0.019, 0.151],
    [0.028, 0.16], [0.028, 0.168], [0.019, 0.177], [0.017, 0.19], [0.032, 0.208], [0.062, 0.232], [0.084, 0.268],
    [0.095, 0.315], [0.1, 0.36], [0.105, 0.4], [0.114, 0.424], [0.1165, 0.43], [0.111, 0.431], [0.101, 0.405],
    [0.094, 0.36], [0.088, 0.315], [0.077, 0.275], [0.054, 0.243], [0.001, 0.228],
  ].map(([r, y]) => new THREE.Vector2(r, y)));
  add(new THREE.LatheGeometry(profile.getPoints(150).map((p: any) => new THREE.Vector2(Math.max(0, p.x), p.y)), 64), gold);
  // Pita bertekstur satin mengelilingi mangkuk.
  for (const [y, r, tube] of [[0.3, 0.0925, 0.0035], [0.372, 0.1022, 0.003]]) {
    const band = add(new THREE.TorusGeometry(r, tube, 10, 64), satin, 0, y);
    band.rotation.x = Math.PI / 2;
  }

  // Gagang: keluar dari bawah bibir mangkuk, turun tegak (tempat menggenggam), kembali ke perut mangkuk.
  for (const side of [-1, 1]) {
    const path = new THREE.CatmullRomCurve3([
      [0.098, 0.388], [0.128, 0.412], [0.16, 0.41], [HANDLE.x, 0.385], [HANDLE.x, 0.335], [HANDLE.x, 0.285], [0.158, 0.255], [0.122, 0.245], [0.076, 0.258],
    ].map(([x, y]) => new THREE.Vector3(side * x, y, 0)), false, 'centripetal');
    add(new THREE.TubeGeometry(path, 60, 0.0078, 12), gold);
  }
  group.traverse((part: any) => { if (part.isMesh) part.castShadow = true; });
  return group;
}

/**
 * Pegang piala dengan dua tangan. Panggil hasilnya tiap bingkai SETELAH gerak badan (createMotion):
 * piala ditaruh di depan dada mengikuti kedua bahu, lalu tiap lengan diarahkan (IK dua ruas) sehingga
 * lubang genggaman tangan tepat berada di gagang dan searah dengannya. Lengan bawah diukur sampai titik
 * genggam, bukan sampai pangkal sarung tangan, jadi tangan tidak menembus mangkuk.
 */
export function holdTrophy(THREE: any, object: any, cup: any, rig: StandingRig): ((time: number) => void) | null {
  const { P, N } = rig.arms;
  if (!P?.grip || !N?.grip) return null;
  const V = () => new THREE.Vector3();
  const Q = () => new THREE.Quaternion();
  const s = V(), scale = V(), target = V(), dir = V(), pole = V(), elbow = V(), bend = V(), axis = V();
  const side = V(), up = V(), front = V(), sP = V(), sN = V(), mid = V();
  const objectQ = Q(), parentQ = Q();
  const matrix = new THREE.Matrix4(), x = V(), y = V(), z = V();
  /** Rotasi dengan sumbu y = a dan sumbu z sedekat mungkin ke b. */
  const basis = (a: any, b: any, out: any) => {
    y.copy(a).normalize();
    z.copy(b).addScaledVector(y, -b.dot(y)).normalize();
    x.crossVectors(y, z);
    return out.setFromRotationMatrix(matrix.makeBasis(x, y, z));
  };

  const arms = ([[P, 1], [N, -1]] as const).map(([arm, sign]) => {
    const at = (bone: any) => bone.userData.at;
    const upper = at(arm.elbow).clone().sub(at(arm.shoulder));
    const lower = arm.grip.clone().sub(at(arm.elbow));
    const forward = new THREE.Vector3(0, 0, 1);
    return {
      arm, sign, upper: upper.length(), lower: lower.length(),
      // Pose asli (tangan menggantung): lubang genggaman menghadap depan, siku menekuk ke depan.
      upperRest: basis(upper, forward, Q()).invert(),
      lowerRest: basis(lower, forward, Q()).invert(),
      grip: new THREE.Vector3(sign * HANDLE.x, HANDLE.y, 0),
      want: Q(),
    };
  });
  type Arm = (typeof arms)[number];
  // Pasang rotasi dunia pada tulang (rotasi asli tulang = rotasi model).
  const pose = (bone: any, world: any) => {
    bone.parent.getWorldQuaternion(parentQ);
    bone.quaternion.copy(parentQ.invert().multiply(world));
    bone.updateMatrixWorld(true);
  };
  const reach = (item: Arm) => {
    const { arm, sign } = item;
    arm.shoulder.getWorldPosition(s);
    target.copy(item.grip).applyMatrix4(cup.matrixWorld);
    const a = item.upper * scale.y, b = item.lower * scale.y;
    dir.copy(target).sub(s);
    const d = Math.min(Math.max(dir.length(), Math.abs(a - b) + 1e-3), (a + b) * 0.998);
    dir.normalize();
    // Siku jatuh ke bawah, sedikit keluar dan ke belakang.
    pole.copy(up).multiplyScalar(-1).addScaledVector(side, sign * 0.42).addScaledVector(front, -0.35);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    elbow.copy(s).addScaledVector(dir, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
    bend.copy(target).sub(elbow);
    dir.copy(elbow).sub(s);
    pose(arm.shoulder, basis(dir, bend, item.want).multiply(item.upperRest));
    // Lengan bawah: lubang genggaman searah gagang piala.
    axis.set(0, 1, 0).applyQuaternion(cup.getWorldQuaternion(item.want));
    pose(arm.elbow, basis(bend, axis, item.want).multiply(item.lowerRest));
    arm.wrist.quaternion.identity();
    arm.wrist.updateMatrixWorld(true);
  };

  return time => {
    object.updateMatrixWorld(true);
    object.getWorldQuaternion(objectQ);
    P.shoulder.getWorldPosition(sP);
    N.shoulder.getWorldPosition(sN);
    P.shoulder.getWorldScale(scale);
    mid.copy(sP).add(sN).multiplyScalar(0.5);
    up.set(0, 1, 0).applyQuaternion(objectQ);
    // Piala ikut badan yang menoleh: arah samping = garis kedua bahu (didatarkan).
    side.copy(sP).sub(sN);
    side.addScaledVector(up, -side.dot(up)).normalize();
    front.crossVectors(side, up);
    const lift = 0.5 + 0.5 * Math.sin(time * 1.5);
    const reachable = (arms[0].upper + arms[0].lower) * scale.y;
    cup.position.copy(mid)
      .addScaledVector(up, -HANDLE.y - reachable * (0.24 - 0.08 * lift))
      .addScaledVector(front, reachable * (0.53 + 0.02 * lift));
    object.worldToLocal(cup.position);
    // Miring sedikit ke arah penonton, dan bergoyang pelan.
    matrix.makeBasis(side, up, front);
    cup.quaternion.setFromRotationMatrix(matrix).premultiply(objectQ.invert());
    cup.rotateX(0.05 + 0.03 * lift);
    cup.rotateZ(0.025 * Math.sin(time * 1.1));
    cup.updateMatrixWorld(true);
    arms.forEach(reach);
  };
}
