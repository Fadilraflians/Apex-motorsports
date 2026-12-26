/* Podium akhir balapan: juara 1, 2, dan 3 berdiri di atas podium bertingkat (2 - 1 - 3).
 * Hanya juara 1 yang mengangkat piala; konfeti emas berjatuhan pelan di belakang mereka. */
import { createStandingDriver } from './driver-model';
import { createMotion, loadMotion, motionStyleFor, releaseRig, rigStanding, type Clip } from './driver-motion';
import type { Driver } from './drivers';
import { createTrophy, holdTrophy } from './trophy';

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
  const ownThing = own;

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
    const [object, clips] = await Promise.all([createStandingDriver(THREE, driver, HEIGHT).catch(() => null), loadMotion().catch(() => null)]);
    if (!object || dead) return;
    object.position.set(x, height, 0.04);
    // Juara 2 dan 3 sedikit menghadap ke tengah.
    object.rotation.y = place === 1 ? 0 : -x * 0.18;
    // Merayakan di podium: juara 1 memamerkan piala, juara 2 dan 3 bertepuk tangan, bersorak, dan melambai.
    const rig = rigStanding(THREE, object.children[0]);
    if (rig && clips) {
      const own = motionStyleFor(driver.id);
      const acts: Clip[] = place === 1 ? ['gembira'] : place === 2 ? ['tepuk', 'lambai', 'gembira'] : ['lambai', 'tepuk', 'gembira'];
      const motion = createMotion(THREE, rig, clips, { ...own, acts, rest: place === 1 ? 3 : 1.4 });
      const cup = place === 1 ? createTrophy(THREE, ownThing) : null;
      const hold = cup && holdTrophy(THREE, object, cup, rig);
      if (cup && hold) {
        object.add(cup);
        motions.push((time, dt) => { motion(time, dt); hold(time); });
      } else {
        motions.push(motion);
      }
      // Pose pertama dihitung sebelum tampil: tidak ada bingkai dengan lengan menggantung.
      motions[motions.length - 1](performance.now() / 1000, 0);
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
