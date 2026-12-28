/* Panggung 3D untuk menampilkan satu mobil. `three` tidak punya tipe, jadi objeknya bertipe any. */
import { createAero, type Aero, type AeroMode } from './car-aero';
import { carUrl, createCar, forgetLite, liteUrl, sharpTextures, warmLite } from './car-loader';
import { createDriverModel, type Seat } from './driver-model';
import { hideSteeringWheel } from './race/steering-wheel';
import { defaultDriver, type Driver } from './drivers';

export type CarInfo = { paintable: boolean };

export type CarStage = {
  /** Memuat mobil baru. Hasilnya null jika permintaan ini sudah digantikan yang lebih baru. */
  setCar: (url: string, onProgress?: (percent: number) => void, direction?: 1 | -1) => Promise<CarInfo | null>;
  /** Siapkan mobil lain di GPU di belakang layar, agar pilihan berikutnya muncul seketika. */
  prepare: (url: string) => void;
  /** Garasi: tampilkan versi garasi mobil-mobil ini dan siapkan semuanya (terdekat dulu). Dipanggil sebelum setCar. */
  preload: (urls: string[]) => void;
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
type Shared = { renderer: any; pmrem: any; room: any; environment: any; busy: boolean; holds: (() => void)[]; compiling: number; idle: (() => void) | null };
let shared: Shared | null = null;
let holdTimer = 0;

/** Layar HP 2-3x lebih padat dari piksel CSS: di bawah 2x mobilnya tampak buram. */
const sharpness = () => Math.min(window.devicePixelRatio || 1, window.matchMedia('(pointer: coarse)').matches ? 2 : 1.5);

function makeBase(THREE: any, RoomEnvironment: any) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(sharpness());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  // Membaca galat shader memaksa browser menunggu kartu grafis (0,1-0,3 dtk tiap mobil baru): hanya saat pengembangan.
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== 'production';
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  return { renderer, pmrem, room, environment, busy: false, holds: [], compiling: 0, idle: null } as Shared;
}

/*
 * Kompilasi shader di belakang layar. Renderer dan material baru boleh dibuang setelah semua kompilasi selesai:
 * compileAsync three.js memeriksa program shader lewat setTimeout, dan akan error (lalu tidak pernah selesai)
 * bila material atau renderer dibuang di tengah jalan.
 */
function compileOn(base: Shared, object: any, camera: any, scene: any): Promise<void> {
  base.compiling++;
  return Promise.resolve(base.renderer.compileAsync(object, camera, scene)).then(() => {}, () => {}).finally(() => {
    base.compiling--;
    if (base.compiling > 0) return;
    const run = base.idle;
    base.idle = null;
    run?.();
  });
}

/**
 * Simpan shader yang sudah jadi selama renderer hidup. three.js membuang shader begitu mobil terakhir yang memakainya
 * dilepas, padahal hampir semua mobil memakai belasan shader yang sama: mobil berikutnya jadi siap lebih cepat.
 */
function keepPrograms(renderer: any) {
  for (const program of renderer.info.programs ?? []) {
    if (program.kept) continue;
    program.kept = true;
    program.usedTimes++;
  }
}

/** Jalankan `run` begitu tidak ada kompilasi yang berjalan. */
function whenIdle(base: Shared, run: () => void) {
  if (base.compiling === 0) return run();
  const before = base.idle;
  base.idle = () => { before?.(); run(); };
}

function sharedBase(THREE: any, RoomEnvironment: any) {
  shared ??= makeBase(THREE, RoomEnvironment);
  return shared;
}

/** Lepas sisa mobil lama yang ditahan agar shader-nya bisa dipakai ulang panggung berikutnya. */
function releaseHolds(after = 0) {
  window.clearTimeout(holdTimer);
  const run = () => {
    const base = shared;
    if (base) whenIdle(base, () => base.holds.splice(0).forEach(release => release()));
  };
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
    await compileOn(base, car.object, camera, scene);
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
  // Garasi memakai versinya sendiri: unduhan dan shader-nya disiapkan juga.
  void sharpTextures(carUrl(file)).catch(() => {});
  const stand = await createCar(liteUrl(carUrl(file))).catch(() => null);
  if (!stand) return;
  if (base !== shared || base.busy) return stand.dispose();
  await compileOn(base, stand.object, camera, scene);
  if (base !== shared) return stand.dispose();
  base.holds.push(() => stand.dispose());
}

/** Bebaskan renderer bersama (mis. saat balapan dimulai, agar memori GPU dipakai arena balap). */
export function releaseCarStage() {
  if (!shared || shared.busy) return;
  const base = shared;
  shared = null;
  window.clearTimeout(holdTimer);
  whenIdle(base, () => {
    base.holds.splice(0).forEach(release => release());
    base.environment.dispose();
    base.pmrem.dispose();
    base.renderer.dispose();
    base.renderer.forceContextLoss();
  });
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

  // Bayangan lantai: tiap mobil membawa bayangannya sendiri (ikut meluncur saat berganti mobil).
  const shadowGeometry = new THREE.PlaneGeometry(1, 1);
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: radialTexture([[0, 'rgba(0,0,0,.85)'], [0.55, 'rgba(0,0,0,.55)'], [1, 'rgba(0,0,0,0)']]),
    transparent: true,
    depthWrite: false,
  });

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
    renderer.setPixelRatio(fullscreen ? Math.min(window.devicePixelRatio, 2) : sharpness());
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
    glide(now);
    renderer.render(scene, camera);
    frame = requestAnimationFrame(loop);
  };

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

  type Seated = { made: Awaited<ReturnType<typeof createDriverModel>>; object: any; id: string };
  type Shown = {
    url: string;
    car: Awaited<ReturnType<typeof createCar>>;
    group: any;
    shadow: any;
    /** Driver yang duduk di mobil ini; ikut meluncur bersama mobilnya. */
    driver: (Seated & { seat: Seat }) | null;
    /** Versi garasi (public/cars/lite). Tidak pernah ditukar dengan model penuh: mobil yang masuk tampilannya tetap satu. */
    lite: boolean;
    /** Tampilkan lagi setir bawaan mobil yang diganti setir buatan saat driver duduk. */
    ownWheel?: ((on: boolean) => void) | null;
  };
  type Prepared = { url: string; shown: Promise<Shown | null>; ready: boolean; listeners: Set<(percent: number) => void>; percent: number; dropped: boolean };

  let current: any = null;
  let car: Shown['car'] | null = null;
  let active: Shown | null = null;
  let color: string | null = null;
  let request = 0;
  let driverVisible = false;
  let driverChoice: Driver = defaultDriver;

  const placeFocus = (seat: Seat | null) => {
    // Titik pandang sedikit di bawah kepala driver (bahu), agar helm dan setir sama-sama masuk bingkai.
    seatPoint = seat ? new THREE.Vector3(seat.x, seat.y + seat.s * 0.85, seat.z) : null;
    // Sudut 3/4 depan dari sisi driver, setinggi jendela: driver terlihat lewat jendela samping dan kaca depan,
    // bodi mobil tetap utuh di bingkai (dulu dari atas dan terlalu dekat sehingga mobil memenuhi layar).
    if (seat) focusDirection.set(seat.x >= 0 ? 0.8 : -0.8, 0.34, 0.5).normalize();
    if (focus) focusUntil = performance.now() + 1600;
  };

  // Gagal atau terlalu lama: model tetap ditampilkan, shader diselesaikan saat render pertama.
  const compile = (object: any) => Promise.race([
    compileOn(base, object, camera, scene),
    new Promise<void>(resolve => window.setTimeout(resolve, 2500)),
  ]);

  /** Tunggu satu bingkai; batas waktu dipakai bila tab tidak sedang terlihat (rAF berhenti). */
  const nextFrame = () => new Promise<void>(resolve => { requestAnimationFrame(() => resolve()); window.setTimeout(resolve, 60); });

  /** Kirim tekstur ke GPU sedikit demi sedikit, agar putaran mobil lama tidak tersendat saat mobil baru disiapkan. */
  const upload = async (object: any, budget: () => number, cancelled: () => boolean) => {
    const textures = new Set<any>();
    object.traverse((mesh: any) => {
      if (mesh.isMesh) [mesh.material].flat().forEach((material: any) => Object.values(material).forEach((value: any) => value?.isTexture && textures.add(value)));
    });
    let started = performance.now();
    for (const texture of textures) {
      if (cancelled()) return;
      renderer.initTexture(texture);
      if (performance.now() - started < budget()) continue;
      await nextFrame();
      started = performance.now();
    }
  };

  /**
   * Gambar mobil sekali di luar pandangan, beberapa bagian per bingkai: geometrinya sudah ada di GPU sebelum mobil
   * mulai meluncur, jadi bingkai pertama perpindahan tidak tersendat.
   */
  const warm = async (group: any, budget: () => number, cancelled: () => boolean) => {
    const HIDDEN = 1;
    const meshes: { mesh: any; layers: number; culled: boolean }[] = [];
    group.traverse((mesh: any) => {
      if (!mesh.isMesh) return;
      meshes.push({ mesh, layers: mesh.layers.mask, culled: mesh.frustumCulled });
      mesh.layers.set(HIDDEN);
      mesh.frustumCulled = false;
    });
    group.position.set(0, -400, 0);
    scene.add(group);
    for (let i = 0; i < meshes.length && !cancelled();) {
      const first = i;
      for (let points = 0; i < meshes.length && points < budget(); i++) {
        points += meshes[i].mesh.geometry?.attributes?.position?.count ?? 0;
        meshes[i].mesh.layers.enable(0);
      }
      await nextFrame();
      for (let k = first; k < i; k++) meshes[k].mesh.layers.disable(0);
    }
    scene.remove(group);
    group.position.set(0, 0, 0);
    meshes.forEach(({ mesh, layers, culled }) => { mesh.layers.mask = layers; mesh.frustumCulled = culled; });
  };

  /** Muat, ukur, kompilasi, dan unggah satu mobil tanpa menampilkannya. */
  const assemble = async (url: string, onProgress: (percent: number) => void, cancelled: () => boolean): Promise<Shown | null> => {
    await still(url, cancelled);
    const next = await createCar(url, onProgress, () => still(url, cancelled));
    if (cancelled()) {
      next.dispose();
      return null;
    }
    const { group, shade } = arrange(next);
    // Shader dan tekstur siap sebelum mobil ditampilkan: kemunculannya tidak tersendat.
    await still(url, cancelled);
    const chosen = () => wanted === url;
    // Panggung sedang kosong menunggu mobil ini: tidak ada gerakan yang bisa tersendat, kerjakan secepatnya.
    const rush = () => chosen() && !slides.length && !active;
    await Promise.all([compile(group), upload(group, () => (rush() ? 60 : 6), cancelled)]);
    keepPrograms(renderer);
    await still(url, cancelled);
    if (!thumbnail && !cancelled()) await warm(group, () => (rush() ? 2_000_000 : chosen() ? 150_000 : 50_000), cancelled);
    if (cancelled()) {
      next.dispose();
      return null;
    }
    return { url, car: next, group, shadow: shade, driver: null, lite: false };
  };

  /** Skala, letak, dan bayangan mobil di panggung. */
  function arrange(next: Shown['car']) {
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
    const shade = new THREE.Mesh(shadowGeometry, shadowMaterial);
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = -0.015;
    shade.scale.set(size.x * scale * 1.35, size.z * scale * 1.25, 1);
    return { group, shade };
  }

  /*
   * Garasi: versi garasi semua mobil (~60 ribu segitiga) disimpan siap pakai. Gambar tajamnya baru diurai dan dikirim
   * ke GPU saat akan dipakai, dan hanya beberapa yang terakhir tetap di sana. Mobil baru masuk panggung setelah gambar
   * tajamnya terpasang, jadi yang terlihat selalu tampilan akhirnya.
   */
  const LITES = window.matchMedia('(pointer: coarse)').matches ? 16 : 60;
  const LITES_ON_GPU = window.matchMedia('(pointer: coarse)').matches ? 3 : 5;
  const lites = new Map<string, Promise<Shown | null>>();
  const ready = new Map<string, Shown>();
  const onGpu = new Set<Shown>();
  let litesWanted: string[] = [];
  const getLite = (url: string) => {
    let pending = lites.get(url);
    if (!pending) {
      pending = createCar(liteUrl(url)).then(async next => {
        const { group, shade } = arrange(next);
        const shown: Shown = { url, car: next, group, shadow: shade, driver: null, lite: true };
        if (!dead) await compile(group);
        if (dead) {
          next.dispose();
          return null;
        }
        keepPrograms(renderer);
        ready.set(url, shown);
        return shown;
      }).catch(() => {
        // Gagal diunduh: dicoba lagi bila dipilih lagi.
        lites.delete(url);
        return null;
      });
      lites.set(url, pending);
    }
    return pending;
  };
  const eachTexture = (shown: Shown, run: (texture: any) => void) => shown.group.traverse((mesh: any) => {
    if (mesh.isMesh) [mesh.material].flat().forEach((material: any) => Object.values(material).forEach((value: any) => value?.isTexture && run(value)));
  });
  // Tekstur tajam yang sedang dipakai tiap versi ringan, dan tempat asal gambar kecilnya.
  type Fine = { slots: { material: any; key: string; plain: any }[]; textures: any[]; ready: boolean; done: Promise<void> };
  const fine = new Map<Shown, Fine>();
  const gl: WebGL2RenderingContext = renderer.getContext();
  /** Piksel yang dikirim ke GPU per bingkai; mobil yang sedang ditunggu pemain dikirim lebih cepat. */
  const PORTION = 750_000, HURRY = 1_400_000;
  const soften = (shown: Shown) => {
    const used = fine.get(shown);
    if (!used) return;
    fine.delete(shown);
    used.slots.forEach(({ material, key, plain }) => { material[key] = plain; });
    used.textures.forEach(texture => texture.dispose());
  };
  /** Pasang gambar tajam mobil ini, bertahap supaya mobil yang sedang bergerak tidak tersendat. */
  const sharpen = (shown: Shown): Fine => {
    const existing = fine.get(shown);
    if (existing) return existing;
    const used: Fine = { slots: [], textures: [], ready: false, done: Promise.resolve() };
    fine.set(shown, used);
    used.done = dress(shown, used).then(() => { used.ready = true; }, () => {
      // Gagal diunduh: mobil tetap tampil dengan gambar kecilnya, dan dicoba lagi lain kali.
      if (fine.get(shown) === used) soften(shown);
    });
    return used;
  };
  const dress = async (shown: Shown, used: Fine) => {
    const stopped = () => dead || fine.get(shown) !== used;
    const images = await sharpTextures(shown.url);
    if (stopped()) return;
    const spots = new Map<any, { material: any; key: string }[]>();
    const small = new Set<any>();
    const seen = new Set<any>();
    shown.group.traverse((mesh: any) => {
      if (mesh.isMesh) for (const material of [mesh.material].flat()) {
        if (seen.has(material)) continue;
        seen.add(material);
        for (const [key, value] of Object.entries(material) as [string, any][]) {
          if (!value?.isTexture) continue;
          if (images.has(value.name)) spots.set(value, [...(spots.get(value) ?? []), { material, key }]);
          else small.add(value);
        }
      }
    });
    const portion = () => (wanted === shown.url && active !== shown ? HURRY : PORTION);
    let left = portion();
    const spend = async (pixels: number) => {
      left -= pixels;
      if (left > 0) return;
      await nextFrame();
      left = portion();
    };
    // Yang paling besar (cat bodi) paling dulu.
    const order = [...spots.keys()].sort((a, b) => images.get(b.name)!.size - images.get(a.name)!.size);
    const decoded = order.map(texture => createImageBitmap(images.get(texture.name)!, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    decoded.forEach(image => image.catch(() => {}));
    for (const texture of small) {
      if (stopped()) break;
      renderer.initTexture(texture);
      await spend(20_000);
    }
    for (let i = 0; i < order.length; i++) {
      const image = await decoded[i].catch(() => null);
      if (!image) continue;
      if (stopped()) {
        image.close();
        continue;
      }
      const texture = order[i].clone();
      texture.source = new THREE.Source(image);
      texture.anisotropy = 4;
      // Tempatnya disediakan dulu tanpa isi, lalu diisi per potong.
      texture.source.dataReady = false;
      texture.needsUpdate = true;
      renderer.initTexture(texture);
      used.textures.push(texture);
      for (let y = 0; y < image.height && !stopped();) {
        const rows = Math.min(image.height - y, Math.max(32, Math.floor(left / image.width)));
        renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(texture).__webglTexture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, image.width, rows, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        y += rows;
        if (y >= image.height) gl.generateMipmap(gl.TEXTURE_2D);
        renderer.state.unbindTexture();
        await spend(rows * image.width);
      }
      if (!stopped()) for (const { material, key } of spots.get(order[i])!) {
        used.slots.push({ material, key, plain: order[i] });
        material[key] = texture;
      }
      // Sudah di GPU: salinan besarnya di memori tidak diperlukan lagi.
      image.close();
    }
  };
  const toGpu = (shown: Shown) => {
    onGpu.delete(shown);
    onGpu.add(shown);
    for (const old of [...onGpu]) {
      if (onGpu.size <= LITES_ON_GPU) break;
      if (old === shown || old === active || old.url === wanted || warming.has(old) || slides.some(item => item.shown === old)) continue;
      onGpu.delete(old);
      soften(old);
      eachTexture(old, texture => texture.dispose());
      const clear = () => old.group.traverse((mesh: any) => { if (mesh.isMesh) mesh.geometry.dispose(); });
      clear();
      // Mobil dengan setir buatan punya dua geometri kabin (dengan dan tanpa setir bawaan).
      if (old.ownWheel) {
        old.ownWheel(true);
        clear();
        old.ownWheel(false);
      }
    }
    return sharpen(shown);
  };
  /** Mobil yang mungkin dipilih berikutnya: gambar dan geometrinya sudah di GPU sebelum diklik. */
  const warming = new Map<Shown, Promise<void>>();
  const warmGarage = async (shown: Shown) => {
    const taken = () => dead || wanted === shown.url || active === shown || slides.some(item => item.shown === shown);
    await toGpu(shown).done;
    if (taken() || warming.has(shown) || !onGpu.has(shown)) return;
    const work = warm(shown.group, () => 60_000, taken).finally(() => warming.delete(shown));
    warming.set(shown, work);
    await work;
  };
  const fillLites = async () => {
    const list = litesWanted;
    for (const url of [...lites.keys()]) {
      const shown = ready.get(url);
      if (list.includes(url) || !shown || shown === active || slides.some(item => item.shown === shown)) continue;
      lites.delete(url);
      ready.delete(url);
      onGpu.delete(shown);
      shown.car.dispose();
      forgetLite(url);
    }
    for (let i = 0; i < list.length; i++) {
      // Panggung yang sedang bergerak didahulukan.
      while (!dead && list === litesWanted && (slides.length > 0 || loading !== '' || !active)) await new Promise<void>(resolve => window.setTimeout(resolve, 90));
      if (dead || list !== litesWanted) return;
      if (lites.has(list[i])) continue;
      list.slice(i + 1, i + 5).forEach(url => lites.has(url) || warmLite(url));
      await getLite(list[i]);
      await nextFrame();
    }
    // Setelah semuanya siap, gambar tajamnya diunduh juga (tetap terkompresi), jadi mobil yang diklik tidak menunggu unduhan.
    for (const url of list) {
      while (!dead && list === litesWanted && (slides.length > 0 || loading !== '')) await new Promise<void>(resolve => window.setTimeout(resolve, 90));
      if (dead || list !== litesWanted) return;
      await sharpTextures(url).catch(() => {});
    }
  };

  // Mobil yang siap di GPU tetapi belum (atau tidak lagi) tampil: tetangga pilihan, mobil yang disorot, dan
  // mobil sebelumnya. Dibatasi karena tiap mobil memakai puluhan MB memori GPU.
  const prepared = new Map<string, Prepared>();
  const PREPARED = window.matchMedia('(pointer: coarse)').matches ? 2 : 4;
  const drop = (entry: Prepared) => {
    entry.dropped = true;
    void entry.shown.then(shown => shown && whenIdle(base, () => shown.car.dispose()), () => {});
  };
  // Mobil yang sedang ditunggu pemain tidak boleh tergusur oleh mobil lain yang disiapkan.
  let wanted = '';
  const keep = (entry: Prepared) => {
    prepared.delete(entry.url);
    prepared.set(entry.url, entry);
    for (const old of [...prepared.values()]) {
      if (prepared.size <= PREPARED) break;
      if (old.url === wanted || old === entry) continue;
      prepared.delete(old.url);
      drop(old);
    }
  };
  const begin = (url: string): Prepared => {
    const entry: Prepared = { url, listeners: new Set(), percent: 0, ready: false, dropped: false, shown: Promise.resolve(null) };
    entry.shown = assemble(url, percent => {
      entry.percent = percent;
      entry.listeners.forEach(listener => listener(percent));
    }, () => dead || entry.dropped);
    entry.shown.then(shown => {
      entry.ready = shown !== null;
      // Driver ikut didudukkan selagi mobilnya menunggu, jadi saat dipilih mobil langsung masuk.
      if (shown && driverVisible && wanted !== url) void still(url, () => dead || entry.dropped).then(() => { if (!dead && !entry.dropped && driverVisible) return seatDriver(shown); }).catch(() => {});
    }, () => { if (prepared.get(url) === entry) prepared.delete(url); });
    return entry;
  };
  const release = (shown: Shown) => {
    scene.remove(shown.group, shown.shadow);
    shown.group.position.set(0, 0, 0);
    shown.group.rotation.y = 0;
    if (shown.lite) return void takeDriver(shown);
    keep({ url: shown.url, shown: Promise.resolve(shown), ready: true, listeners: new Set(), percent: 100, dropped: false });
  };

  /*
   * Ganti mobil: begitu mobil lain diklik, mobil lama langsung meluncur pergi; yang baru menyusul masuk saat itu
   * juga bila sudah siap, atau segera setelah siap. Geraknya pegas teredam kritis dengan dorongan awal: berangkat
   * seketika, melaju, lalu mendarat lembut. Karena posisi dan lajunya selalu diteruskan, memilih mobil lain di
   * tengah jalan pun tidak membuat mobil melompat.
   */
  const calm = thumbnail || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SPRING = 7, SOFTEN = 14, PUSH = 2.2, YAW = 0.42;
  type Slide = { shown: Shown; x: number; v: number; aim: number; goal: number; leaving: boolean };
  let slides: Slide[] = [];
  let slideClock = 0;
  // Mobil pilihan pemain yang sedang disiapkan: mobil lain menunggu gilirannya.
  let loading = '';
  const across = new THREE.Vector3();
  /** Jarak meluncur sampai mobil benar-benar keluar bingkai. */
  const travel = () => baseDistance * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect + 2.6;
  /** Mobil yang belum dipilih baru disiapkan saat panggung tenang, supaya tidak mengganggu perpindahan. */
  async function still(url: string, cancelled: () => boolean) {
    while (!cancelled() && wanted !== url && (loading !== '' || slides.length > 0)) await new Promise<void>(resolve => window.setTimeout(resolve, 90));
  }
  const place = ({ shown, x }: Slide) => {
    across.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    shown.group.position.copy(across).multiplyScalar(x);
    shown.group.rotation.y = -YAW * Math.max(-1, Math.min(1, x / travel()));
    shown.shadow.position.set(shown.group.position.x, -0.015, shown.group.position.z);
    shown.shadow.rotation.z = shown.group.rotation.y;
  };
  const slideOf = (shown: Shown) => {
    let item = slides.find(entry => entry.shown === shown);
    if (!item) slides.push(item = { shown, x: 0, v: 0, aim: 0, goal: 0, leaving: false });
    return item;
  };
  function glide(now: number) {
    // Bingkai yang terlambat tidak dikejar: mobil tidak pernah meloncat, paling-paling meluncur sedikit lebih lama.
    const dt = Math.min(1 / 30, Math.max(0, (now - slideClock) / 1000));
    slideClock = now;
    if (!slides.length) return;
    const edge = travel() - 0.35;
    const decay = Math.exp(-SPRING * dt);
    slides = slides.filter(item => {
      item.aim += (item.goal - item.aim) * (1 - Math.exp(-SOFTEN * dt));
      const gap = item.x - item.aim;
      const pull = (item.v + SPRING * gap) * dt;
      item.x = item.aim + (gap + pull) * decay;
      item.v = (item.v - SPRING * pull) * decay;
      if (item.leaving && Math.abs(item.x) >= edge) {
        release(item.shown);
        return false;
      }
      const landed = !item.leaving && item.goal === 0 && Math.abs(item.x) < 0.002 && Math.abs(item.v) < 0.01;
      if (landed) item.x = 0;
      place(item);
      // Aliran udara baru digambar setelah mobil berhenti.
      if (landed && aeroMode && !aero && item.shown === active) aero = createAero(THREE, renderer, scene, item.shown.group, aeroMode);
      return !landed;
    });
  }
  /** Lepas mobil yang tampil dari panggung; sign = sisi keluarnya. */
  const leave = (sign: number) => {
    const shown = active;
    if (!shown) return;
    aero?.dispose();
    aero = null;
    active = null;
    current = null;
    car = null;
    if (calm) return release(shown);
    const item = slideOf(shown);
    item.leaving = true;
    // Berangkat pada bingkai berikutnya juga: tujuan tidak dihaluskan dan mobil langsung diberi dorongan.
    item.goal = item.aim = sign * travel();
    if (item.v * sign < PUSH * travel()) item.v = sign * PUSH * travel();
  };
  /** Jadikan mobil ini yang tampil; from = sisi masuknya, 0 = dari tempatnya sekarang. */
  const enter = (shown: Shown, from: number) => {
    active = shown;
    current = shown.group;
    car = shown.car;
    car.setColor(color);
    const seated = shown.driver;
    if (seated) seated.object.visible = driverVisible && seated.id === driverChoice.id;
    // Fokus kokpit tidak mundur dulu ke seluruh mobil: kamera menunggu kursi driver mobil baru.
    if (driverVisible && seated) placeFocus(seated.seat);
    else if (!focus) placeFocus(null);
    if (calm) {
      shown.group.position.set(0, 0, 0);
      shown.shadow.position.set(0, -0.015, 0);
      if (aeroMode) aero = createAero(THREE, renderer, scene, shown.group, aeroMode);
    } else {
      const item = slideOf(shown);
      if (from) {
        item.x = from * travel();
        item.aim = 0;
        item.v = -from * PUSH * travel() * 0.5;
      }
      item.leaving = false;
      item.goal = 0;
      place(item);
    }
    scene.add(shown.group, shown.shadow);
  };

  /** Dudukkan driver pilihan di mobil ini; shader-nya disiapkan dulu supaya tidak tersendat saat muncul. */
  const seatDriver = async (shown: Shown) => {
    const choice = driverChoice;
    const seated = () => dead || choice !== driverChoice || shown.driver?.id === choice.id;
    if (seated()) return;
    const next = await readyDriver();
    if (seated()) return;
    shown.driver?.object.parent?.remove(shown.driver.object);
    putDriver(shown, next);
  };

  /** Driver cadangan yang sudah siap digambar: bisa langsung duduk di mobil yang baru diklik. */
  let spare: Seated | null = null;
  const readyDriver = async (): Promise<Seated> => {
    const choice = driverChoice;
    if (spare?.id === choice.id) {
      const next = spare;
      spare = null;
      return next;
    }
    const made = await createDriverModel(THREE, choice);
    await compile(made.object);
    return { made, object: made.object, id: choice.id };
  };
  const fillSpare = async () => {
    if (dead || !driverVisible || spare?.id === driverChoice.id) return;
    const next = await readyDriver();
    if (!dead) spare = next;
  };
  /** Driver turun dari versi ringan dan jadi cadangan. */
  function takeDriver(shown: Shown) {
    const seated = shown.driver;
    if (!seated) return;
    shown.group.remove(seated.object);
    shown.driver = null;
    if (!spare && seated.id === driverChoice.id) spare = { made: seated.made, object: seated.object, id: seated.id };
  }
  const putDriver = (shown: Shown, { made, id }: Seated) => {
    const file = decodeURIComponent(shown.url.split('?')[0].split('/').pop() ?? '');
    const seat = made.seat(file, 1 / shown.group.scale.x);
    if (shown.ownWheel === undefined) shown.ownWheel = hideSteeringWheel(THREE, shown.group, shown.car.object, seat.wheel, 1 / shown.group.scale.x);
    shown.group.add(made.object);
    made.object.visible = driverVisible;
    shown.driver = { made, object: made.object, id, seat };
    if (shown === active) aero?.paint(made.object);
  };

  /** Pasang, ganti, atau sembunyikan driver di mobil yang tampil sekarang. */
  const refreshDriver = async () => {
    const shown = active;
    if (!shown) return;
    if (driverVisible) await seatDriver(shown);
    if (dead || shown !== active || !shown.driver) return;
    shown.driver.object.visible = driverVisible;
    shown.ownWheel?.(!driverVisible);
    if (driverVisible) placeFocus(shown.driver.seat);
    renderer.render(scene, camera);
  };

  /** Garasi: mobil lama langsung meluncur pergi, dan yang baru menyusul begitu tampilan akhirnya lengkap. */
  const enterGarage = async (id: number, stand: Shown, from: number) => {
    const current = () => !dead && id === request;
    const dressed = toGpu(stand);
    if (!dressed.ready || warming.has(stand)) {
      await Promise.race([Promise.all([dressed.done, warming.get(stand)]), new Promise<void>(resolve => window.setTimeout(resolve, 3000))]);
      // Driver didudukkan di bingkai berikutnya, supaya pekerjaannya tidak menumpuk.
      await nextFrame();
      if (!current()) return null;
    }
    if (driverVisible && stand.driver?.id !== driverChoice.id) {
      takeDriver(stand);
      // Driver ikut masuk bersama mobilnya (dibatasi waktu, agar tidak menahan mobilnya).
      if (spare?.id === driverChoice.id) {
        const next = spare;
        spare = null;
        putDriver(stand, next);
      } else await Promise.race([seatDriver(stand).catch(() => {}), new Promise<void>(resolve => window.setTimeout(resolve, 250))]);
      if (!current()) return null;
    }
    stand.ownWheel?.(!driverVisible);
    leave(-from);
    enter(stand, from);
    if (driverVisible) void refreshLater(stand).then(fillSpare).catch(() => {});
    if (!owned) releaseHolds(4000);
    return { paintable: stand.car.paintable };
  };
  const refreshLater = async (stand: Shown) => {
    await nextFrame();
    if (!dead && stand === active) await refreshDriver();
  };

  const clearCar = () => {
    aero?.dispose();
    aero = null;
    // Clone berbagi geometri dan tekstur dengan cache GLTF.
    for (const shown of new Set([active, ...slides.map(item => item.shown)])) {
      if (!shown) continue;
      scene.remove(shown.group, shown.shadow);
      shown.car.dispose();
    }
    // Tekstur versi ringan dipakai lagi oleh panggung berikutnya.
    [...fine.keys()].forEach(soften);
    ready.forEach(shown => shown.car.dispose());
    ready.clear();
    lites.clear();
    onGpu.clear();
    slides = [];
    prepared.forEach(drop);
    prepared.clear();
    active = null;
    current = null;
    car = null;
    shadowGeometry.dispose();
    shadowMaterial.map?.dispose();
    shadowMaterial.dispose();
  };

  if (!thumbnail) loop();

  return {
    async setCar(url, onProgress, direction = 1) {
      const id = ++request;
      wanted = url;
      loading = '';
      const pending = () => {
        const next = prepared.get(url) ?? begin(url);
        keep(next);
        return next;
      };
      if (active?.url === url) return { paintable: active.car.paintable };
      // Mobil yang masih meluncur keluar dipilih lagi: berbalik arah dari tempatnya.
      const returning = slides.find(item => item.leaving && item.shown.url === url);
      if (returning) {
        leave(returning.x > 0 ? -1 : 1);
        enter(returning.shown, 0);
        if (driverVisible) void refreshDriver();
        return { paintable: returning.shown.car.paintable };
      }
      // Mobil lama langsung meluncur pergi, tanpa menunggu mobil barunya siap.
      const before = active;
      if (!calm) leave(-direction);
      loading = url;
      if (litesWanted.length > 0) {
        try {
          const stand = ready.get(url) ?? await getLite(url);
          if (dead || id !== request) return null;
          // Versi garasinya gagal diunduh: lanjut memakai model penuh di bawah.
          if (stand) return await enterGarage(id, stand, direction);
        } finally {
          if (id === request) loading = '';
        }
        loading = url;
      }
      const entry = pending();
      if (onProgress) {
        entry.listeners.add(onProgress);
        onProgress(entry.percent);
      }
      let shown: Shown | null = null;
      try {
        shown = await entry.shown;
        // Driver ikut naik sebelum mobil masuk (dibatasi waktu, agar tidak menahan mobilnya).
        if (shown && driverVisible && id === request) {
          await Promise.race([seatDriver(shown).catch(() => {}), new Promise<void>(resolve => window.setTimeout(resolve, 250))]);
        }
      } catch (error) {
        // Gagal dimuat: mobil sebelumnya kembali ke panggung.
        if (id === request && !dead && before && !active) {
          const leaving = slides.some(item => item.shown === before);
          if (leaving || prepared.has(before.url)) {
            prepared.delete(before.url);
            enter(before, leaving ? 0 : -direction);
          }
        }
        throw error;
      } finally {
        if (id === request) loading = '';
        if (onProgress) entry.listeners.delete(onProgress);
      }
      // Sudah digantikan pilihan lain: mobil ini tetap tersimpan di daftar siap.
      if (dead || id !== request) return null;
      if (!shown) throw new Error('Model dibatalkan');
      if (prepared.get(url) === entry) prepared.delete(url);
      leave(-direction);
      enter(shown, direction);
      if (!owned) releaseHolds(4000);
      if (driverVisible) void refreshDriver().then(fillSpare).catch(() => {});
      return { paintable: shown.car.paintable };
    },
    preload(urls) {
      litesWanted = thumbnail ? [] : urls.slice(0, LITES);
      void fillLites();
    },
    prepare(url) {
      if (dead || url === active?.url || prepared.has(url) || slides.some(item => item.shown.url === url)) return;
      if (litesWanted.length) return void getLite(url).then(shown => { if (shown && !dead && ready.get(url) === shown) return warmGarage(shown); }).catch(() => {});
      keep(begin(url));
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
      // Mobil masih meluncur: dibuat setelah berhenti (lihat glide).
      aero = mode && current && !slides.length ? createAero(THREE, renderer, scene, current, mode) : null;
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
        clearCar();
        disposeObject(scene);
        disposeObject(room);
        environment.dispose();
        pmrem.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
      };
      whenIdle(base, release);
    },
  };
}
