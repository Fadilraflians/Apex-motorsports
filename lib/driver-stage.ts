/* Panggung 3D halaman Pilih Driver: hanya driver berdiri di atas panggung bundar, tanpa mobil.
 * Cahaya dan lantai sama dengan panggung mobil (lib/car-stage.ts) agar tampilannya satu keluarga. */
import { createStandingDriver } from './driver-model';
import { createMotion, loadMotion, motionStyleFor, releaseRig, rigStanding } from './driver-motion';
import type { Driver } from './drivers';

export type DriverStage = {
  /** Ganti driver. Hasilnya false bila permintaan ini sudah digantikan yang lebih baru. */
  setDriver: (driver: Driver) => Promise<boolean>;
  dispose: () => void;
};

const HEIGHT = 1.8;

export async function createDriverStage(host: HTMLElement): Promise<DriverStage> {
  const [THREE, { OrbitControls }, { RoomEnvironment }] = await Promise.all([
    import('three'),
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/environments/RoomEnvironment.js'),
  ]);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.85;

  const key = new THREE.DirectionalLight(0xfff1de, 2.4);
  key.position.set(3, 6, 5);
  const rim = new THREE.DirectionalLight(0x6ea4ff, 2.2);
  rim.position.set(-5, 3, -4);
  const accent = new THREE.DirectionalLight(0xffc98a, 1.1);
  accent.position.set(4, 1.2, -4);
  scene.add(key, rim, accent);

  const radialTexture = (stops: [number, string][]) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    stops.forEach(([at, color]) => gradient.addColorStop(at, color));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(canvas);
  };
  const platform: any[] = [];
  const flat = (geometry: unknown, material: unknown, y: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    platform.push(mesh);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    scene.add(mesh);
    return mesh;
  };
  // Panggung bundar seukuran orang: lantai memudar, cincin emas, dan bayangan lembut di bawah kaki.
  flat(new THREE.CircleGeometry(1.35, 96), new THREE.MeshBasicMaterial({
    map: radialTexture([[0, 'rgba(92,100,120,.6)'], [0.65, 'rgba(32,36,46,.55)'], [1, 'rgba(10,12,16,0)']]),
    transparent: true, depthWrite: false,
  }), -0.01);
  flat(new THREE.RingGeometry(0.98, 1.0, 128), new THREE.MeshBasicMaterial({ color: 0xd7b472, transparent: true, opacity: 0.75 }), -0.005);
  flat(new THREE.RingGeometry(1.13, 1.142, 128), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12 }), -0.006);
  flat(new THREE.CircleGeometry(0.5, 48), new THREE.MeshBasicMaterial({
    map: radialTexture([[0, 'rgba(0,0,0,.75)'], [0.6, 'rgba(0,0,0,.35)'], [1, 'rgba(0,0,0,0)']]),
    transparent: true, depthWrite: false,
  }), -0.002);

  host.appendChild(renderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.enableDamping = true;
  // Hanya diputar mengelilingi driver, sudut pandang tetap setinggi dada.
  controls.minPolarAngle = Math.PI * 0.4;
  controls.maxPolarAngle = Math.PI * 0.52;
  controls.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.autoRotateSpeed = 1.1;
  controls.target.set(0, HEIGHT * 0.52, 0);
  renderer.domElement.style.touchAction = 'pan-y';

  // Mulai dari depan, sedikit menyamping: wajah, helm, dan livery baju langsung terlihat.
  const direction = new THREE.Vector3(0.38, 0.12, 1).normalize();
  const resize = () => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // Seluruh badan (dan sedikit panggung) masuk bingkai, juga di layar sempit/tegak.
    const fitHeight = HEIGHT * 1.32;
    const vertical = fitHeight / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const horizontal = (HEIGHT * 0.95) / 2 / Math.tan(Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect));
    const distance = Math.max(vertical, horizontal);
    const offset = camera.position.clone().sub(controls.target);
    camera.position.copy(controls.target).add((offset.lengthSq() > 0 ? offset.normalize() : direction.clone()).multiplyScalar(distance));
    controls.update();
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  let dead = false;
  let frame = 0;
  let current: any = null;
  let request = 0;
  // Driver baru muncul pelan dari bawah (naik + memudar masuk).
  let rise = 1;
  // Driver bergerak hidup (napas, menoleh, aksi khasnya), bukan patung.
  let motion: ((time: number, dt: number) => void) | null = null;
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    motion?.(now / 1000, dt);
    if (current && rise < 1) {
      rise = Math.min(1, rise + dt / 0.55);
      const ease = 1 - (1 - rise) ** 3;
      current.position.y = -0.25 * (1 - ease);
    }
    controls.update();
    renderer.render(scene, camera);
    frame = requestAnimationFrame(loop);
  };
  loop();

  const release = (root: any) => {
    releaseRig(root);
    root.traverse((object: any) => {
      // Geometri dan material dibagi dengan model dasar yang di-cache: yang dibuang hanya buatan sendiri (kuncir).
      if (object.isMesh && object.parent?.name === 'ponytail') object.material.dispose();
    });
  };

  return {
    async setDriver(driver) {
      const id = ++request;
      const [object, clips] = await Promise.all([createStandingDriver(THREE, driver, HEIGHT), loadMotion().catch(() => null)]);
      if (dead || id !== request) {
        release(object);
        return false;
      }
      // Rangka dipasang dulu, supaya shader yang disiapkan sudah yang bertulang (tidak tersendat saat driver muncul).
      const rig = rigStanding(THREE, object.children[0]);
      const move = rig && clips ? createMotion(THREE, rig, clips, motionStyleFor(driver.id)) : null;
      move?.(0, 0);
      await renderer.compileAsync(object, camera, scene).catch(() => {});
      if (dead || id !== request) {
        release(object);
        return false;
      }
      if (current) {
        scene.remove(current);
        release(current);
      }
      current = object;
      motion = move;
      rise = 0;
      current.position.y = -0.25;
      scene.add(current);
      return true;
    },
    dispose() {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      renderer.domElement.remove();
      if (current) release(current);
      platform.forEach(mesh => {
        mesh.geometry.dispose();
        mesh.material.map?.dispose();
        mesh.material.dispose();
      });
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
