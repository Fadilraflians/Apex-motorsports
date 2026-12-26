/* Panggung 3D untuk menampilkan satu mobil. `three` tidak punya tipe, jadi objeknya bertipe any. */
import { createAero, type Aero, type AeroMode } from './car-aero';
import { carUrl, createCar } from './car-loader';
import { createDriverModel, type Seat } from './driver-model';
import { defaultDriver, type Driver } from './drivers';

export type CarInfo = { paintable: boolean };

export type CarStage = {
  /** Memuat mobil baru. Hasilnya null jika permintaan ini sudah digantikan yang lebih baru. */
  setCar: (url: string, onProgress?: (percent: number) => void) => Promise<CarInfo | null>;
  /** null = warna asli dari model. */
  setColor: (color: string | null) => void;
  setDriverVisible: (visible: boolean) => Promise<void>;
  /** Driver yang duduk di mobil (livery, kuncir, postur). */
  setDriver: (driver: Driver) => Promise<void>;
  /** Kamera mendekat ke kokpit untuk melihat driver. */
  setDriverFocus: (focus: boolean) => void;
  /** Tampilan aerodinamika: peta tekanan di bodi dan garis aliran udara. */
  setAero: (mode: AeroMode | null) => void;
  snapshot: () => string;
  dispose: () => void;
};

/*
 * Satu renderer dipakai bersama oleh panggung mobil di semua menu (Menu, Mobil, Balapan). Program shader
 * dan tekstur mobil tetap tersimpan di GPU saat pindah halaman, jadi mobil muncul seketika tanpa
 * kompilasi ulang (dulu setiap halaman membuat renderer baru: ~0,5–1 dtk sebelum mobil tampil).
 */
type Shared = { renderer: any; pmrem: any; room: any; environment: any; busy: boolean; holds: (() => void)[] };
let shared: Shared | null = null;
let holdTimer = 0;

function makeBase(THREE: any, RoomEnvironment: any) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  return { renderer, pmrem, room, environment, busy: false, holds: [] as (() => void)[] };
}

function sharedBase(THREE: any, RoomEnvironment: any) {
  shared ??= makeBase(THREE, RoomEnvironment);
  return shared;
}

/** Lepas sisa mobil lama yang ditahan agar shader-nya bisa dipakai ulang panggung berikutnya. */
function releaseHolds(after = 0) {
  window.clearTimeout(holdTimer);
  const run = () => shared?.holds.splice(0).forEach(release => release());
  if (after > 0) holdTimer = window.setTimeout(run, after);
  else run();
}

function addLights(THREE: any, scene: any) {
  const key = new THREE.DirectionalLight(0xfff1de, 2.2);
  key.position.set(4, 7, 5);
  const rim = new THREE.DirectionalLight(0x6ea4ff, 2);
  rim.position.set(-6, 3, -4);
  const accent = new THREE.DirectionalLight(0xffc98a, 0.9);
  accent.position.set(5, 1.5, -5);
  scene.add(key, rim, accent);
  scene.environmentIntensity = 0.8;
}

/**
 * Siapkan mobil pilihan di renderer bersama selagi aplikasi menganggur (shader dikompilasi, tekstur
 * diunggah), agar menu Mobil dan Balapan menampilkannya seketika sejak kunjungan pertama.
 */
export async function warmCarStage(file: string) {
  const [THREE, { RoomEnvironment }] = await Promise.all([import('three'), import('three/addons/environments/RoomEnvironment.js')]);
  if (shared?.busy) return;
  const base = sharedBase(THREE, RoomEnvironment);
  const car = await createCar(carUrl(file));
  if (base !== shared || base.busy) return car.dispose();
  const scene = new THREE.Scene();
  scene.environment = base.environment.texture;
  addLights(THREE, scene);
  scene.add(car.object);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  try {
    await base.renderer.compileAsync(car.object, camera, scene);
    car.object.traverse((mesh: any) => {
      if (!mesh.isMesh) return;
      [mesh.material].flat().forEach((material: any) =>
        Object.values(material).forEach((value: any) => value?.isTexture && base.renderer.initTexture(value)),
      );
    });
  } catch {
    // Gagal menyiapkan: panggung tetap mengompilasi sendiri saat dibuka.
  }
  if (base !== shared) return car.dispose();
  releaseHolds();
  base.holds.push(() => car.dispose());
}

/** Bebaskan renderer bersama (mis. saat balapan dimulai, agar memori GPU dipakai arena balap). */
export function releaseCarStage() {
  if (!shared || shared.busy) return;
  const base = shared;
  shared = null;
  window.clearTimeout(holdTimer);
  base.holds.splice(0).forEach(release => release());
  base.environment.dispose();
  base.pmrem.dispose();
  base.renderer.dispose();
  base.renderer.forceContextLoss();
}

export async function createCarStage(
  host: HTMLElement,
  { zoom = true, thumbnail = false }: { zoom?: boolean; thumbnail?: boolean } = {},
): Promise<CarStage> {
  const [THREE, { OrbitControls }, { RoomEnvironment }] = await Promise.all([
    import('three'),
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/environments/RoomEnvironment.js'),
  ]);

  // Renderer bersama dipakai bila sedang bebas; panggung kedua yang tampil bersamaan membuat renderer sendiri.
  const owned = thumbnail || Boolean(shared?.busy);
  const base = owned ? makeBase(THREE, RoomEnvironment) : sharedBase(THREE, RoomEnvironment);
  base.busy = !owned;
  const { renderer, pmrem, room, environment } = base;
  if (thumbnail) renderer.setPixelRatio(1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(thumbnail ? 28 : 32, 1, 0.1, 100);
  scene.environment = environment.texture;
  addLights(THREE, scene);

  const radialTexture = (stops: [number, string][]) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    stops.forEach(([offset, color]) => gradient.addColorStop(offset, color));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(canvas);
  };

  const flat = (geometry: unknown, material: unknown, y: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    scene.add(mesh);
    return mesh;
  };

  if (!thumbnail) {
    flat(
      new THREE.CircleGeometry(3.7, 96),
      new THREE.MeshBasicMaterial({
        map: radialTexture([[0, 'rgba(92,100,120,.6)'], [0.65, 'rgba(32,36,46,.55)'], [1, 'rgba(10,12,16,0)']]),
        transparent: true,
        depthWrite: false,
      }),
      -0.06,
    );
    flat(new THREE.RingGeometry(2.72, 2.75, 128), new THREE.MeshBasicMaterial({ color: 0xd7b472, transparent: true, opacity: 0.7 }), -0.035);
    flat(new THREE.RingGeometry(3.1, 3.124, 128), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.11 }), -0.04);
  }

  const shadow = flat(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: radialTexture([[0, 'rgba(0,0,0,.85)'], [0.55, 'rgba(0,0,0,.55)'], [1, 'rgba(0,0,0,0)']]),
      transparent: true,
      depthWrite: false,
    }),
    -0.015,
  );
  shadow.visible = false;

  host.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = !thumbnail;
  controls.enablePan = false;
  controls.enableZoom = zoom;
  controls.enableDamping = true;
  controls.minPolarAngle = Math.PI * 0.22;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.autoRotate = !thumbnail && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.autoRotateSpeed = 0.9;
  controls.target.set(0, thumbnail ? 0.55 : 0.5, 0);
  // Tanpa zoom (menu utama), geser vertikal di layar sentuh tetap menggulir halaman.
  if (!zoom) renderer.domElement.style.touchAction = 'pan-y';

  const direction = new THREE.Vector3(0.74, 0.3, 0.86).normalize();
  let baseDistance = 0;
  // Fokus kokpit: titik pandang dan jarak kamera bergeser halus selama beberapa frame.
  let focus = false;
  let focusUntil = 0;
  let focusClock = 0;
  let seatPoint: any = null;
  const resize = () => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    const fullscreen = host.closest('.showroom, .hangar-stage')?.matches(':fullscreen') ?? false;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, fullscreen ? 2 : 1.35));
    renderer.setSize(width, height);
    // Kanvas boleh melebar ke kiri di luar bingkainya ([data-stage-frame], mis. menu utama) agar lantai
    // panggung tidak terpotong garis lurus. Bidikan kamera tetap seperti kanvas seukuran bingkai: area tambahan
    // hanya memperlihatkan sisa lantai yang memudar.
    const frame = host.closest('[data-stage-frame]');
    const bleed = frame ? Math.max(0, Math.min(width - 1, frame.getBoundingClientRect().left - host.getBoundingClientRect().left)) : 0;
    const framed = width - bleed;
    if (bleed > 0) {
      camera.aspect = (framed + 2 * bleed) / height;
      camera.setViewOffset(framed + 2 * bleed, height, 0, 0, width, height);
    } else {
      camera.aspect = width / height;
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
    const next = (fullscreen ? 6.5 : thumbnail ? 5.5 : 7.2) * Math.max(1, 1.45 / (framed / height));
    if (Math.abs(next - baseDistance) < 0.01) return;
    baseDistance = next;
    controls.minDistance = next * (focus ? 0.36 : 0.7);
    controls.maxDistance = next * 1.35;
    camera.position.copy(direction).multiplyScalar(next).add(controls.target);
    controls.update();
    // Ukuran berubah saat fokus kokpit: dekati lagi driver dari jarak baru.
    if (focus) focusUntil = performance.now() + 1600;
  };
  resize();
  // Mengubah ukuran mengosongkan kanvas: gambar lagi saat itu juga agar tidak berkedip satu frame.
  const observer = new ResizeObserver(() => {
    resize();
    if (!dead) renderer.render(scene, camera);
  });
  observer.observe(host);

  let dead = false;
  let frame = 0;
  const home = new THREE.Vector3(0, thumbnail ? 0.55 : 0.5, 0);
  const shift = new THREE.Vector3();
  const offset = new THREE.Vector3();
  // Arah pandang kokpit: depan-samping sisi driver dan agak tinggi, menembus kaca depan/samping.
  const focusDirection = new THREE.Vector3();
  const autoRotate = controls.autoRotate;
  const moveFocus = () => {
    const now = performance.now();
    // Berbasis waktu (bukan jumlah frame) agar sama cepatnya di perangkat lambat.
    const step = 1 - Math.exp(-Math.min(now - focusClock, 500) / 160);
    focusClock = now;
    if (now > focusUntil) return;
    const goal = focus && seatPoint ? seatPoint : home;
    shift.copy(controls.target);
    controls.target.lerp(goal, step);
    camera.position.add(shift.subVectors(controls.target, shift));
    offset.subVectors(camera.position, controls.target);
    const want = baseDistance * (focus && seatPoint ? 0.58 : 1);
    const length = offset.length() + (want - offset.length()) * step;
    if (focus && seatPoint) offset.normalize().lerp(focusDirection, step);
    offset.setLength(length);
    camera.position.copy(controls.target).add(offset);
  };
  let aero: Aero | null = null;
  let aeroMode: AeroMode | null = null;
  let aeroClock = performance.now();
  // Mode asap: kamera pindah pelan ke sudut samping (seperti foto terowongan angin) dan berhenti berputar.
  let viewGoal: any = null;
  let viewUntil = 0;
  const moveView = () => {
    if (!viewGoal || performance.now() > viewUntil) return;
    offset.subVectors(camera.position, controls.target);
    const length = offset.length();
    offset.normalize().lerp(viewGoal, 0.07).normalize().multiplyScalar(length);
    camera.position.copy(controls.target).add(offset);
  };
  const loop = () => {
    moveView();
    const now = performance.now();
    aero?.update(Math.min(0.1, (now - aeroClock) / 1000));
    aeroClock = now;
    moveFocus();
    controls.update();
    renderer.render(scene, camera);
    frame = requestAnimationFrame(loop);
  };
  if (!thumbnail) loop();

  const disposeObject = (root: any) => {
    root.traverse((object: any) => {
      if (!object.isMesh) return;
      object.geometry?.dispose();
      [object.material].flat().forEach((material: any) => {
        Object.values(material).forEach((value: any) => value?.isTexture && value.dispose());
        material.dispose();
      });
    });
  };

  let current: any = null;
  let car: Awaited<ReturnType<typeof createCar>> | null = null;
  let color: string | null = null;
  let request = 0;
  let driverVisible = false;
  let driverChoice: Driver = defaultDriver;
  let currentDriver: any = null;
  let currentDriverId = '';
  let driverToken = 0;
  let currentFile = '';

  const placeFocus = (seat: Seat | null) => {
    // Titik pandang sedikit di bawah kepala driver (bahu), agar helm dan setir sama-sama masuk bingkai.
    seatPoint = seat ? new THREE.Vector3(seat.x, seat.y + seat.s * 0.85, seat.z) : null;
    // Sudut 3/4 depan dari sisi driver, setinggi jendela: driver terlihat lewat jendela samping dan kaca depan,
    // bodi mobil tetap utuh di bingkai (dulu dari atas dan terlalu dekat sehingga mobil memenuhi layar).
    if (seat) focusDirection.set(seat.x >= 0 ? 0.8 : -0.8, 0.34, 0.5).normalize();
    if (focus) focusUntil = performance.now() + 1600;
  };

  // Kompilasi shader yang sedang berjalan: renderer baru boleh dibuang setelah semuanya selesai,
  // karena compileAsync three.js memeriksa program shader lewat setTimeout dan akan error
  // (lalu tidak pernah selesai) bila renderer/material dibuang di tengah jalan.
  let compiling = 0;
  let disposeWhenIdle: (() => void) | null = null;
  const compile = async (object: any) => {
    compiling++;
    // Gagal atau terlalu lama: model tetap ditampilkan, shader diselesaikan saat render pertama.
    const done = Promise.resolve(renderer.compileAsync(object, camera, scene)).catch(() => {}).finally(() => {
      compiling--;
      if (compiling === 0 && disposeWhenIdle) disposeWhenIdle();
    });
    await Promise.race([done, new Promise(resolve => window.setTimeout(resolve, 2500))]);
  };

  /** Kirim tekstur ke GPU sedikit demi sedikit, agar putaran mobil lama tidak tersendat saat mobil baru disiapkan. */
  const upload = async (object: any, cancelled: () => boolean) => {
    const textures = new Set<any>();
    object.traverse((mesh: any) => {
      if (mesh.isMesh) [mesh.material].flat().forEach((material: any) => Object.values(material).forEach((value: any) => value?.isTexture && textures.add(value)));
    });
    let started = performance.now();
    for (const texture of textures) {
      if (cancelled()) return;
      renderer.initTexture(texture);
      if (performance.now() - started < 7) continue;
      // Jeda satu frame; batas waktu dipakai bila tab tidak sedang terlihat (rAF berhenti).
      await new Promise<void>(resolve => { requestAnimationFrame(() => resolve()); window.setTimeout(resolve, 60); });
      started = performance.now();
    }
  };

  /** Pasang, ganti, atau sembunyikan driver di mobil yang tampil sekarang. */
  const refreshDriver = async () => {
    const token = ++driverToken;
    const group = current;
    if (!driverVisible || !group) {
      if (currentDriver) currentDriver.visible = false;
      return;
    }
    if (currentDriver?.parent === group && currentDriverId === driverChoice.id) {
      currentDriver.visible = true;
      return;
    }
    const wanted = driverChoice;
    const made = await createDriverModel(THREE, wanted);
    if (dead || token !== driverToken || group !== current) return;
    currentDriver?.parent?.remove(currentDriver);
    placeFocus(made.seat(currentFile, 1 / group.scale.x));
    group.add(made.object);
    aero?.paint(made.object);
    currentDriver = made.object;
    currentDriverId = wanted.id;
    await compile(made.object);
    if (!dead) renderer.render(scene, camera);
  };

  const clearCar = () => {
    aero?.dispose();
    aero = null;
    if (!current) return;
    scene.remove(current);
    // Clone berbagi geometri dan tekstur dengan cache GLTF.
    car?.dispose();
    current = null;
    car = null;
    shadow.visible = false;
  };

  return {
    async setCar(url, onProgress) {
      const id = ++request;
      const file = decodeURIComponent(url.split('?')[0].split('/').pop() ?? '');
      const next = await createCar(url, percent => id === request && onProgress?.(percent));
      if (dead || id !== request) {
        next.dispose();
        return null;
      }

      const model = next.object;
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const scale = 4 / Math.max(size.x, size.y, size.z);
      model.position.x -= center.x;
      model.position.y -= bounds.min.y;
      model.position.z -= center.z;
      const group = new THREE.Group();
      group.add(model);
      group.scale.setScalar(scale);
      next.setColor(color);
      // Kompilasi shader sebelum model baru ditampilkan agar kemunculan 3D stabil.
      await compile(group);
      await upload(group, () => dead || id !== request);
      if (dead || id !== request) {
        next.dispose();
        return null;
      }

      aero?.dispose();
      aero = null;
      const previous = current;
      const previousCar = car;
      scene.add(group);
      if (previous) scene.remove(previous);
      previousCar?.dispose();
      current = group;
      currentFile = file;
      currentDriver = null;
      currentDriverId = '';
      placeFocus(null);
      car = next;
      car.setColor(color);
      shadow.scale.set(size.x * scale * 1.35, size.z * scale * 1.25, 1);
      shadow.visible = true;
      // Render satu kali sebelum viewer melepas status loading agar tekstur dan shader siap ditampilkan.
      if (aeroMode) aero = createAero(THREE, renderer, scene, group, aeroMode);
      renderer.render(scene, camera);
      if (!owned) releaseHolds(4000);
      // Mobil langsung tampil; driver menyusul duduk begitu modelnya siap (tidak menahan kemunculan mobil).
      if (driverVisible) void refreshDriver();
      return { paintable: car.paintable };
    },
    setColor(next) {
      color = next;
      car?.setColor(color);
    },
    async setDriverVisible(visible) {
      driverVisible = visible;
      await refreshDriver();
      if (!dead) renderer.render(scene, camera);
    },
    async setDriver(driver) {
      if (driver.id === driverChoice.id) return;
      driverChoice = driver;
      await refreshDriver();
    },
    setDriverFocus(next) {
      focus = next;
      focusUntil = performance.now() + 1600;
      // Kokpit diam agar driver tidak tertutup atap saat kamera berputar ke belakang.
      controls.autoRotate = autoRotate && !next;
      controls.minDistance = baseDistance * (next ? 0.36 : 0.7);
    },
    setAero(mode) {
      if (mode === aeroMode) return;
      aeroMode = mode;
      if (mode === 'smoke') {
        viewGoal = new THREE.Vector3(1, 0.14, -0.12).normalize();
        viewUntil = performance.now() + 2000;
        controls.autoRotate = false;
      } else {
        viewGoal = null;
        controls.autoRotate = autoRotate && !focus;
      }
      aero?.dispose();
      aero = mode && current ? createAero(THREE, renderer, scene, current, mode) : null;
    },
    snapshot() {
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/webp', 0.86);
    },
    dispose() {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      renderer.domElement.remove();
      if (!owned) {
        // Renderer bersama tetap hidup. Isi panggung ditahan sebentar: shader dan teksturnya dipakai ulang
        // oleh panggung di halaman berikutnya, lalu dilepas setelah mobil di sana tampil.
        base.busy = false;
        base.holds.push(() => {
          clearCar();
          disposeObject(scene);
        });
        return;
      }
      const release = () => {
        disposeWhenIdle = null;
        clearCar();
        disposeObject(scene);
        disposeObject(room);
        environment.dispose();
        pmrem.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
      };
      if (compiling > 0) disposeWhenIdle = release;
      else release();
    },
  };
}
