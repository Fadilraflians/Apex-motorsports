/* Podium akhir balapan: juara 1, 2, dan 3 berdiri di atas podium bertingkat (2 - 1 - 3).
 * Hanya juara 1 yang mengangkat piala; konfeti emas berjatuhan pelan di belakang mereka. */
import { createStandingDriver } from './driver-model';
import { createMotion, motionStyleFor, releaseRig, rigStanding, type Action } from './driver-motion';
import type { Driver } from './drivers';

export type PodiumStage = { dispose: () => void };

const HEIGHT = 1.8;
// [tempat, x, tinggi podium]: urutan kiri ke kanan seperti podium sungguhan.
const STEPS: [number, number, number][] = [[2, -1.22, 0.62], [1, 0, 0.9], [3, 1.22, 0.42]];
const WIDTH = 1.16;
const DEPTH = 0.95;

export async function createPodiumStage(host: HTMLElement, podium: Driver[]): Promise<PodiumStage> {
  const [THREE, { RoomEnvironment }] = await Promise.all([
    import('three'),
    import('three/addons/environments/RoomEnvironment.js'),
  ]);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 80);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.9;

  const key = new THREE.DirectionalLight(0xfff1de, 2.3);
  key.position.set(3, 7, 6);
  const rim = new THREE.DirectionalLight(0x6ea4ff, 1.8);
  rim.position.set(-5, 4, -4);
  const glow = new THREE.SpotLight(0xffd88a, 30, 12, Math.PI / 9, 0.6, 1.4);
  glow.position.set(0, 6.5, 2.5);
  glow.target.position.set(0, 2.2, 0);
  scene.add(key, rim, glow, glow.target);

  const owned: any[] = [];
  const own = <T,>(thing: T) => { owned.push(thing); return thing; };

  /* ---------- Podium ---------- */
  const numberTexture = (place: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const colors = { 1: ['#f7e8c4', '#b48a48'], 2: ['#f4f4f4', '#8d939b'], 3: ['#f2c194', '#8f5a2f'] }[place]!;
    const gradient = ctx.createLinearGradient(0, 40, 0, 220);
    gradient.addColorStop(0, colors[0]);
    gradient.addColorStop(1, colors[1]);
    ctx.fillStyle = gradient;
    ctx.font = 'italic 700 190px Syncopate, Saira, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(place), 128, 136);
    const texture = own(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
  const blockMaterial = own(new THREE.MeshStandardMaterial({ color: 0x15161c, metalness: 0.55, roughness: 0.38 }));
  const edgeMaterial = own(new THREE.MeshStandardMaterial({ color: 0xd7b472, metalness: 1, roughness: 0.28, emissive: 0x3a2a10 }));
  for (const [place, x, height] of STEPS) {
    const block = new THREE.Mesh(own(new THREE.BoxGeometry(WIDTH, height, DEPTH)), blockMaterial);
    block.position.set(x, height / 2, 0);
    block.receiveShadow = true;
    const edge = new THREE.Mesh(own(new THREE.BoxGeometry(WIDTH + 0.02, 0.035, DEPTH + 0.02)), edgeMaterial);
    edge.position.set(x, height - 0.017, 0);
    const label = new THREE.Mesh(
      own(new THREE.PlaneGeometry(0.56, 0.56)),
      own(new THREE.MeshBasicMaterial({ map: numberTexture(place), transparent: true, depthWrite: false })),
    );
    label.position.set(x, Math.max(0.24, height * 0.5), DEPTH / 2 + 0.002);
    scene.add(block, edge, label);
  }
  // Lantai: bayangan lembut yang memudar ke tepi.
  {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, 'rgba(0,0,0,.7)');
    gradient.addColorStop(0.55, 'rgba(0,0,0,.3)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    const floor = new THREE.Mesh(
      own(new THREE.PlaneGeometry(6, 3)),
      own(new THREE.MeshBasicMaterial({ map: own(new THREE.CanvasTexture(canvas)), transparent: true, depthWrite: false })),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.002;
    scene.add(floor);
  }

  /* ---------- Piala ---------- */
  const trophy = () => {
    const gold = own(new THREE.MeshStandardMaterial({ color: 0xe8c068, metalness: 1, roughness: 0.18, emissive: 0x2a1c06 }));
    const dark = own(new THREE.MeshStandardMaterial({ color: 0x1b1712, metalness: 0.4, roughness: 0.5 }));
    const group = new THREE.Group();
    // Profil cawan diputar (lathe): kaki, batang, mangkuk lebar.
    const profile = [
      [0, 0.1], [0.05, 0.1], [0.05, 0.13], [0.025, 0.16], [0.02, 0.22], [0.035, 0.25], [0.09, 0.3],
      [0.115, 0.36], [0.12, 0.42], [0.112, 0.425], [0.105, 0.36], [0.08, 0.305], [0, 0.29],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const cup = new THREE.Mesh(own(new THREE.LatheGeometry(profile, 40)), gold);
    const base = new THREE.Mesh(own(new THREE.CylinderGeometry(0.075, 0.085, 0.1, 32)), dark);
    base.position.y = 0.05;
    const plate = new THREE.Mesh(own(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 32)), gold);
    plate.position.y = 0.106;
    group.add(cup, base, plate);
    for (const side of [-1, 1]) {
      const handle = new THREE.Mesh(own(new THREE.TorusGeometry(0.05, 0.009, 10, 24, Math.PI * 1.2)), gold);
      handle.position.set(side * 0.118, 0.36, 0);
      handle.rotation.z = side > 0 ? -Math.PI * 0.6 : Math.PI * 1.6;
      group.add(handle);
    }
    group.traverse((part: any) => { if (part.isMesh) part.castShadow = true; });
    return group;
  };

  /* ---------- Konfeti ---------- */
  const CONFETTI = 140;
  const confetti = new THREE.InstancedMesh(
    own(new THREE.PlaneGeometry(0.045, 0.07)),
    own(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.9 })),
    CONFETTI,
  );
  const palette = [0xf6e5bd, 0xd7b472, 0xffffff, 0xe10d1c, 0x9c7841];
  const bits = Array.from({ length: CONFETTI }, (_, i) => {
    confetti.setColorAt(i, new THREE.Color(palette[i % palette.length]));
    return {
      x: (Math.random() - 0.5) * 5.2, y: Math.random() * 4.5, z: -0.9 - Math.random() * 1.4,
      fall: 0.25 + Math.random() * 0.35, sway: Math.random() * Math.PI * 2, spin: (Math.random() - 0.5) * 6,
    };
  });
  scene.add(confetti);
  const holder = new THREE.Object3D();

  /* ---------- Kamera ---------- */
  const target = new THREE.Vector3(0, 1.55, 0);
  const resize = () => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  host.appendChild(renderer.domElement);

  // Seluruh podium (lebar ~3,7 m, tinggi sampai piala ~3,3 m) masuk bingkai di layar lebar maupun tegak.
  const distanceFor = () => {
    const half = Math.tan((camera.fov * Math.PI) / 360);
    return Math.max(3.5 / 2 / half, 3.9 / 2 / (half * camera.aspect)) + DEPTH;
  };

  /* ---------- Driver ---------- */
  const people: { object: any; at: number; base: number }[] = [];
  const motions: ((time: number, dt: number) => void)[] = [];
  let dead = false;
  const started = performance.now();
  STEPS.forEach(async ([place, x, height]) => {
    const driver = podium[place - 1];
    if (!driver) return;
    const object = await createStandingDriver(THREE, driver, HEIGHT, place === 1 ? 'champion' : 'standing').catch(() => null);
    if (!object || dead) return;
    object.position.set(x, height, 0.04);
    // Juara 2 dan 3 sedikit menghadap ke tengah.
    object.rotation.y = place === 1 ? 0 : -x * 0.18;
    let cup: any = null;
    if (place === 1 && object.userData.grip) {
      cup = trophy();
      cup.position.copy(object.userData.grip).add(new THREE.Vector3(0, -0.1, 0));
      object.add(cup);
    }
    // Merayakan di podium: juara 1 memamerkan piala sambil melompat kecil, juara 2 dan 3 bertepuk tangan dan melambai.
    const rig = rigStanding(THREE, object.children[0]);
    if (rig) {
      const hold = cup ? ((object.userData.grip.x < 0 ? -1 : 1) as 1 | -1) : undefined;
      const own = motionStyleFor(driver.id);
      const actions: Action[] = place === 1 ? ['bounce', 'bounce', 'pump'] : place === 2 ? ['clap', 'wave', 'thumbs'] : ['wave', 'clap', 'pump'];
      const motion = createMotion(rig, { ...own, actions, rest: 0.5, groove: 0.7, tempo: own.tempo * 1.05 }, { hold });
      if (cup && rig.arms.P && rig.arms.N) {
        // Juara mengangkat piala tinggi di atas kepala dengan dua tangan (menggenggam kedua gagangnya).
        const lift = liftWithBothHands(THREE, object, cup, rig.arms.P, rig.arms.N);
        motions.push((time, dt) => { motion(time, dt); lift(time); });
      } else {
        if (cup && hold) {
          object.updateMatrixWorld(true);
          (hold === 1 ? rig.arms.P : rig.arms.N)?.wrist.attach(cup);
        }
        motions.push(motion);
      }
    }
    await renderer.compileAsync(object, camera, scene).catch(() => {});
    if (dead) return;
    object.visible = false;
    scene.add(object);
    // Muncul bergiliran: juara 3, lalu 2, lalu 1.
    people.push({ object, at: ({ 3: 0.15, 2: 0.55, 1: 1 } as Record<number, number>)[place], base: height });
  });

  let frame = 0;
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = (now - started) / 1000;
    for (const motion of motions) motion(now / 1000, dt);

    for (const person of people) {
      const local = Math.min(1, Math.max(0, (t - person.at) / 0.7));
      person.object.visible = local > 0;
      const ease = 1 - (1 - local) ** 3;
      person.object.position.y = person.base - 0.35 * (1 - ease);
    }
    bits.forEach((bit, i) => {
      bit.y -= bit.fall * dt;
      if (bit.y < 0) bit.y += 4.6;
      holder.position.set(bit.x + Math.sin(t * 1.3 + bit.sway) * 0.12, bit.y, bit.z);
      holder.rotation.set(t * bit.spin, t * bit.spin * 0.7, bit.sway);
      holder.updateMatrix();
      confetti.setMatrixAt(i, holder.matrix);
    });
    confetti.instanceMatrix.needsUpdate = true;

    // Kamera bergeser pelan ke kiri-kanan agar podium terasa hidup.
    const distance = distanceFor();
    const sway = Math.sin(t * 0.35) * 0.28;
    camera.position.set(Math.sin(sway) * distance, target.y + 0.35, Math.cos(sway) * distance);
    camera.lookAt(target);
    renderer.render(scene, camera);
    frame = requestAnimationFrame(loop);
  };
  loop();

  return {
    dispose() {
      dead = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const thing of owned) thing.dispose?.();
      for (const person of people) {
        releaseRig(person.object);
        person.object.traverse((part: any) => { if (part.isMesh && part.parent?.name === 'ponytail') part.material.dispose(); });
      }
      confetti.dispose();
      environment.dispose();
      pmrem.dispose();
      room.dispose?.();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

type Joint3 = { shoulder: any; elbow: any; wrist: any };

/**
 * Piala diangkat dua tangan: piala melayang di atas kepala mengikuti bahu (ikut memantul bersama badan),
 * kedua lengan diarahkan dengan IK dua tulang ke dasar piala (dipegang dari bawah), siku membuka ke samping.
 * P = lengan di sisi +x model, N = sisi -x.
 */
function liftWithBothHands(THREE: any, object: any, cup: any, P: Joint3, N: Joint3) {
  const V = () => new THREE.Vector3();
  const s = V(), e = V(), w = V(), t = V(), dir = V(), bend = V(), want = V(), from = V(), to = V();
  const pole = V(), side = V(), upWorld = V(), fwd = V(), mid = V(), sP = V(), sN = V(), local = V();
  const q = new THREE.Quaternion(), parentQ = new THREE.Quaternion(), objectQ = new THREE.Quaternion();
  const length = (arm: Joint3) => [arm.elbow.position.length(), arm.wrist.position.length()] as const;
  const [p1, p2] = length(P);
  const [n1, n2] = length(N);
  const scale = new THREE.Vector3();
  // Putar tulang (rotasi di ruang dunia) dengan mengubah rotasi lokalnya.
  const turn = (bone: any, a: any, b: any) => {
    q.setFromUnitVectors(a, b);
    bone.parent.getWorldQuaternion(parentQ);
    const inv = parentQ.clone().invert();
    bone.quaternion.premultiply(inv.multiply(q).multiply(parentQ));
    bone.updateMatrixWorld(true);
  };
  const reach = (arm: Joint3, target: any, sign: number, l1: number, l2: number) => {
    arm.shoulder.quaternion.identity();
    arm.elbow.quaternion.identity();
    arm.wrist.quaternion.identity();
    arm.shoulder.updateMatrixWorld(true);
    arm.shoulder.getWorldPosition(s);
    arm.shoulder.getWorldScale(scale);
    const k = scale.x;
    const a1 = l1 * k, a2 = l2 * k;
    dir.copy(target).sub(s);
    const d = Math.min(Math.max(dir.length(), Math.abs(a1 - a2) + 1e-3), (a1 + a2) * 0.999);
    dir.normalize();
    // Arah siku: ke samping luar, sedikit ke bawah dan ke depan.
    pole.copy(side).multiplyScalar(sign).addScaledVector(upWorld, -0.35).addScaledVector(fwd, 0.25);
    bend.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    const along = (a1 * a1 - a2 * a2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, a1 * a1 - along * along));
    want.copy(s).addScaledVector(dir, along).addScaledVector(bend, h);
    arm.elbow.getWorldPosition(e);
    turn(arm.shoulder, from.copy(e).sub(s).normalize(), to.copy(want).sub(s).normalize());
    arm.elbow.getWorldPosition(e);
    arm.wrist.getWorldPosition(w);
    turn(arm.elbow, from.copy(w).sub(e).normalize(), to.copy(target).sub(e).normalize());
  };
  const handleP = new THREE.Vector3(0.1, -0.07, 0);
  const handleN = new THREE.Vector3(-0.1, -0.07, 0);
  return (time: number) => {
    object.updateMatrixWorld(true);
    object.getWorldQuaternion(objectQ);
    side.set(1, 0, 0).applyQuaternion(objectQ);
    upWorld.set(0, 1, 0).applyQuaternion(objectQ);
    fwd.set(0, 0, 1).applyQuaternion(objectQ);
    // Bahu setelah gerak badan (memantul), sebelum lengan diarahkan.
    for (const arm of [P, N]) { arm.shoulder.quaternion.identity(); arm.elbow.quaternion.identity(); }
    P.shoulder.updateMatrixWorld(true);
    N.shoulder.updateMatrixWorld(true);
    P.shoulder.getWorldPosition(sP);
    N.shoulder.getWorldPosition(sN);
    mid.copy(sP).add(sN).multiplyScalar(0.5);
    const reachLen = Math.min(p1 + p2, n1 + n2) * scale.x || 0.6;
    P.shoulder.getWorldScale(scale);
    const arms = Math.min(p1 + p2, n1 + n2) * scale.x || reachLen;
    // Diangkat-turunkan pelan dan sedikit bergoyang, seperti memamerkan piala ke penonton.
    const pump = Math.sin(time * 2.4);
    const height = arms * (0.9 + 0.05 * pump) + 0.07;
    const bottom = mid.clone().addScaledVector(upWorld, height).addScaledVector(fwd, 0.06);
    local.copy(bottom);
    object.worldToLocal(local);
    cup.position.copy(local);
    cup.rotation.set(0, 0, Math.sin(time * 1.3) * 0.06);
    cup.updateMatrixWorld(true);
    reach(P, t.copy(handleP).applyMatrix4(cup.matrixWorld), 1, p1, p2);
    reach(N, t.copy(handleN).applyMatrix4(cup.matrixWorld), -1, n1, n2);
  };
}
