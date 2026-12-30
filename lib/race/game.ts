/* Jalannya balapan: fisika mobil pemain, lawan, hitung mundur, kamera, dan peta kecil. */
import { carUrl, createCar } from '@/lib/car-loader';
import { createDriverModel, loadDriverKit } from '@/lib/driver-model';
import { detachSteeringWheel, hideSteeringWheel } from './steering-wheel';
import { driverById, drivers } from '@/lib/drivers';
import { createPad, rumble } from '@/lib/gamepad';
import { savingName } from '@/lib/weak-gpu';
import { layouts } from '@/lib/track-layouts';
import { loadTrackScene } from '@/lib/load-track';
import { createArena, createStartLights, installFilm, lookFor, lookName, prepareTrack, type LightColor } from './arena';
import { createAudio, type ImpactKind } from './audio';
import { contactShade, createCarShadows, loadSilhouette } from './car-shadows';
import { createDashboard } from './dashboard';
import { createMirrors, type Mirrors } from './mirrors';
import { createEffects } from './effects';
import { createFarDetail } from './far-detail';
import { createFilm } from './film';
import { createGrass } from './grass';
import { createLife, loadLife } from './life';
import { createRubber } from './rubber';
import { createFlames, isFormula } from './exhaust';
import { createRain, type Sprayer } from './rain';
import { engineSoundFor } from './engine-sounds';
import { CAR_ORDER, createRacingLine, racingLane } from './racing-line';
import { buildCourse, clamp, loadCourse, speedProfile, wrapAngle } from './course';
import { createSafetyCar, SAFETY_CAR } from './safety-car';
import { loadScenery } from './scenery';
import { createWheels, loadWheelSpecs } from './wheels';
import { createJoiner } from './join-parts';
import { createVergeMap, VERGES } from './verge';

export type Stats = { speed: number; acceleration: number; handling: number };
export type Entrant = { file: string; car: string; driver: string; color: string | null; driverId?: string };

export type RaceOptions = {
  trackId: number;
  title: string;
  laps: number;
  weather: string;
  /** Kualitas grafis: ULTRA = resolusi lebih tinggi (supersampling), anti-aliasing, dan pantulan lebih tajam. */
  graphics?: 'STANDAR' | 'ULTRA';
  /** Tambahan skill lawan dari tingkat kesulitan (negatif = lebih lambat). */
  rivalPace?: number;
  player: Entrant & { stats: Stats };
  rivals: Entrant[];
  muted: boolean;
  /** Driver (lib/drivers.ts) terlihat duduk di dalam mobil. */
  showDrivers?: boolean;
  /** Jalur hijau (panah garis balap di aspal) tampil saat mulai. */
  racingLine?: boolean;
  /** Autopilot gas/rem dan kemudi saat mulai (tombol pemain tetap mengambil alih). */
  autoGas?: boolean;
  autoSteer?: boolean;
  /** Safety car keluar saat ada tabrakan besar. */
  safetyCar?: boolean;
  /** Sudut kamera awal (indeks CAMERAS). */
  camera?: number;
  /** Dipanggil saat sudut kamera diganti, agar pilihannya disimpan. */
  onCamera?: (index: number) => void;
  /** Dipanggil saat autopilot diubah lewat keyboard (O), agar pilihannya disimpan. */
  onAutopilot?: (state: { autoGas: boolean; autoSteer: boolean }) => void;
  signal?: AbortSignal;
  onProgress: (message: string, percent: number) => void;
  onHud: (hud: Hud) => void;
  /** Dipanggil saat jalur hijau diubah lewat keyboard (G), agar pilihannya disimpan. */
  onRacingLine?: (on: boolean) => void;
};

export type Result = { driver: string; driverId?: string; car: string; time: number; you: boolean };
/** Satu baris klasemen langsung: selisih waktu ke pemimpin (detik; null = pemimpin atau belum terukur). */
export type Standing = { driver: string; car: string; you: boolean; gap: number | null; laps: number; finished: boolean };

export type Hud = {
  phase: 'countdown' | 'racing' | 'finished';
  /** Tur pembuka: kamera terbang satu putaran di atas sirkuit sebelum lampu start (bisa dilewati). */
  touring: boolean;
  lights: number;
  /** Warna lampu start: merah (satu per satu), kuning (siap), hijau (mulai). */
  lightColor: LightColor;
  go: boolean;
  lap: number;
  /** Kemajuan putaran berjalan, 0..1. */
  lapProgress: number;
  position: number;
  total: number;
  speed: number;
  gear: string;
  rpm: number;
  lapTime: number;
  bestLap: number | null;
  raceTime: number;
  wrongWay: boolean;
  brakeNow: boolean;
  paused: boolean;
  camera: string;
  muted: boolean;
  assist: boolean;
  racingLine: boolean;
  autoGas: boolean;
  autoSteer: boolean;
  /** Safety car memimpin (out), bersiap menepi (in), atau baru saja selesai (green). */
  safety: 'out' | 'in' | 'green' | null;
  safetyCar: boolean;
  results: Result[] | null;
  /** Selisih waktu ke mobil di depan dan di belakang pemain (detik); null = tidak ada / belum terukur. */
  gapAhead: number | null;
  gapBehind: number | null;
  /** Klasemen langsung semua peserta, urut posisi. */
  standings: Standing[];
};

export type Control = 'gas' | 'brake' | 'left' | 'right';

export const CAMERAS = ['Belakang dekat', 'Belakang jauh', 'Kap mesin', 'Helikopter', 'POV driver', 'Samping driver'];
/** Kamera dari mata driver di dalam kabin mobil asli. */
const POV = 4;
/** Kamera dari samping pintu driver: driver terlihat selama balapan. */
const SIDE = CAMERAS.indexOf('Samping driver');
/** Putaran setir maksimum (radian) saat kemudi penuh. */
const STEER_LOCK = 1.05;
const KEYS: Record<string, Control> = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
const BRAKE = 34;
const CAR_LENGTH = 4.7;
/** Mobil Formula 1 sungguhan jauh lebih panjang dan lebar daripada mobil jalan raya: 5,6 x 2 m. */
const FORMULA_LENGTH = 5.6;
const lengthOf = (file: string) => (isFormula(file) ? FORMULA_LENGTH : CAR_LENGTH);
const GEARS = 7;
const WHEELBASE = 2.75;
/** Lawan lebih jauh dari ini (meter) tidak terdengar. */
const HEARING = 90;
/** Mobil lawan lebih jauh dari ini (meter dari kamera) tidak digambar. */
const FAR_CAR = 280;
/** Lebih jauh dari ini (meter), bagian kecil mobil lawan tidak digambar. */
const DETAIL_FAR = 60, DETAIL_FAR_ULTRA = 80;
/** Driver lawan tetap digambar sampai jarak ini (meter). */
const DRIVER_FAR = 110;
/** Kaca kabin (bukan kaca lampu): dibuat bening di balapan supaya drivernya terlihat dari luar. */
const CABIN_GLASS = /window|glass|vitre|^fphong12sg1$|^material\.?004$/i;
const CLEAR_GLASS = 0.13;
const LAMP_GLASS = /light|lishgt|red|amber|orange|lamp|display|lcd/i;

const disposeTree = (root: any) => root?.traverse((object: any) => {
  object.geometry?.dispose();
  [object.material].flat().forEach((material: any) => {
    if (!material) return;
    Object.values(material).forEach((value: any) => value?.isTexture && value.dispose());
    material.dispose();
  });
});

export async function createRace(host: HTMLElement, map: HTMLCanvasElement, options: RaceOptions, cancelled: () => boolean) {
  options.onProgress('Menyiapkan sirkuit', 3);
  const THREE: any = await import('three');
  if (cancelled()) return null;

  // Mobil, data lintasan (garis tengah, lebar, dinding, tinggi), dan model arena dimuat bersamaan.
  const entrants = [...options.rivals, options.player];
  let loaded = 0;
  let trackPercent = 0;
  const report = () => options.onProgress(
    trackPercent < 100 ? 'Memuat sirkuit' : `Memuat mobil di grid (${loaded}/${entrants.length})`,
    3 + trackPercent * 0.72 + (loaded / entrants.length) * 15,
  );
  const carsPromise = Promise.all(
    entrants.map(async entrant => {
      const car = await createCar(carUrl(entrant.file));
      loaded++;
      report();
      return car;
    }),
  );
  carsPromise.catch(() => {});
  // Safety car bukan syarat: bila gagal diunduh, balapan tetap jalan tanpanya.
  const safetyPromise = createCar(carUrl(SAFETY_CAR)).catch(() => null);
  const coursePromise = loadCourse(options.trackId, options.signal);
  const trackPromise = loadTrackScene(options.trackId, percent => {
    trackPercent = percent;
    report();
  }, options.signal);
  const wheelSpecsPromise = loadWheelSpecs(options.signal);
  const touchDevice = window.matchMedia('(pointer: coarse)').matches;
  // Foto langit dan tanah, dan bentuk ringan tiap mobil untuk bayangannya.
  const sceneryPromise = loadScenery(THREE, lookName(options.weather));
  const lifePromise = loadLife(THREE, options.trackId, options.signal);
  lifePromise.catch(() => {});
  const silhouettesPromise = carsPromise.then(() => Promise.all(entrants.map(entrant => loadSilhouette(THREE, entrant.file)))).catch(() => []);
  const safetyShape = loadSilhouette(THREE, SAFETY_CAR).catch(() => null);
  // Model driver pemain selalu dimuat: kamera POV memakai mata dan tangannya di setir.
  loadDriverKit().catch(() => {});
  const [courseData, gltf] = await Promise.all([coursePromise, trackPromise]);
  if (cancelled()) {
    disposeTree(gltf.scene);
    return null;
  }
  const course = buildCourse(courseData);
  const track = gltf.scene;
  // Titik ini berada di atas aspal (dengan kelonggaran 0,5 m di tepi)?
  const onRoad = (p: any) => {
    let index = -1;
    let best = Infinity;
    course.near(p.x, p.z, 30, (i, distance) => { if (distance < best) { best = distance; index = i; } });
    if (index < 0) return false;
    const { i, lateral } = course.locate(p.x, p.z, index);
    return lateral > -course.roadLeft[i] - 0.5 && lateral < course.roadRight[i] + 0.5;
  };
  // COTA: model sirkuitnya membawa 31 kubus rumput kecil (~1,4 m, material cota_pits_33) di sepanjang grid start dan
  // beberapa tempat lain. Semuanya dibuang utuh di mana pun letaknya; hamparan rumput (bukan kubus) tetap ada.
  if (options.trackId === 1) {
    dropSmallParts(THREE, track, mesh => [mesh.material].flat().some((m: any) => m?.name === 'cota_pits_33'), 2);
    // Spanduk Pirelli di gerbang start berimpit dengan panel logam di belakangnya (selisih ~2 mm): z-fighting
    // membuatnya berkedip. Spanduk selalu digambar di depan panel.
    // Sambungan aspal di model ini strip hitam pekat selebar ~20 cm; di lintasan asli hanya bekas aspal samar.
    track.traverse((part: any) => [part.material].flat().forEach((m: any) => {
      if (m?.name !== 'cota_pits_39') return;
      m.userData.overlay = true;
      m.opacity = 0.3;
    }));
    const banner = track.getObjectByName('mesh_217');
    if (banner?.material) {
      banner.material = banner.material.clone();
      banner.material.polygonOffset = true;
      banner.material.polygonOffsetFactor = -2;
      banner.material.polygonOffsetUnits = -8;
    }
  }
  // Shanghai: kubus "Allianz" berdiri di atas aspal di kotak grid (menutupi mobil). Kubus di luar aspal tetap ada.
  if (options.trackId === 5) {
    dropSmallParts(THREE, track, mesh => [mesh.material].flat().some((m: any) => m?.name === 'wall8'), 2, onRoad);
  }
  const trackTextures = prepareTrack(THREE, track);
  const rainy = lookFor(options.weather).rain;

  const ultra = options.graphics === 'ULTRA';
  // Layar HP kecil: bagian sekecil itu sudah tidak terbaca lebih dekat lagi.
  const detailFar = (ultra ? DETAIL_FAR_ULTRA : DETAIL_FAR) * (touchDevice ? 0.75 : 1);
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  // HP: layarnya 2-3x lebih padat dari piksel CSS. Dulu dirender 1x lalu diperbesar (buram); sekarang sampai
  // 2x (lebih dari itu tidak terlihat bedanya di layar HP). Skala resolusi dinamis di bawah menurunkannya
  // bila GPU tidak sanggup, tapi tidak pernah di bawah 1x piksel CSS.
  // Laptop/PC: kanvas sama dengan resolusi asli layar. Adegannya boleh digambar lebih besar dari kanvas (sampai 8K) lalu
  // dirapatkan, lihat maxScale di bawah.
  // Ultra di HP: sampai 3x (kepadatan layar HP kelas atas); mulainya lebih rendah, lihat startScale di bawah.
  const pixelRatio = Math.min(window.devicePixelRatio || 1, touchDevice ? 3 : ultra ? 2 : 1.5);
  renderer.setPixelRatio(pixelRatio);
  // Laptop/PC dengan kartu grafis sungguhan: bayangan, pantulan, rumput, dan benda jauh lebih rinci. HP dan kartu grafis
  // hemat daya memakai hitungan yang lebih ringan.
  const rich = !touchDevice && (() => {
    const context = renderer.getContext();
    const info = context.getExtension('WEBGL_debug_renderer_info');
    return !savingName(String(info ? context.getParameter(info.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER)));
  })();
  // HP dengan grafis Ultra: rincian aspal, bayangan, rumput, pantulan, dan penonton mendekati laptop RTX. Bila GPU-nya
  // kewalahan, rincian ini yang dikurangi (lihat setPlus), bukan ketajaman gambarnya.
  const plus = touchDevice && ultra;
  const roomy = plus && ((navigator as any).deviceMemory ?? 0) >= 4;
  // Laptop yang browsernya memakai grafis bawaan prosesor (Intel UHD dan sejenisnya): hitungan seringan HP, supaya lancar.
  const weak = !touchDevice && !rich;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = installFilm(THREE);
  // Jarak pandang sedikit di balik kabut: bagian sirkuit yang lebih jauh tidak digambar sama sekali.
  const camera = new THREE.PerspectiveCamera(62, 1, 0.4, 2200);
  // Sirkuit dipecah per petak, dan segitiga yang lebih kecil dari satu piksel di kejauhan tidak digambar.
  const farDetail = createFarDetail(THREE, track);
  const scenery = await sceneryPromise;
  const verge = VERGES[options.trackId];
  const arena = createArena(THREE, renderer, track, options.weather, {
    scenery, lite: touchDevice || weak, rich, plus, shadowSize: roomy ? 3072 : undefined, mirror: touchDevice ? (ultra ? 256 : 96) : rich ? (ultra ? 512 : 256) : 96,
    verge, vergeMap: verge?.parts ? createVergeMap(THREE, course, verge.parts, touchDevice ? 1024 : 2048) : null,
  });
  // Panel lampu start di gantry model (panel kecil seperti kotak marshal diabaikan).
  const startLights = createStartLights(THREE, arena.scene, (courseData.startLights ?? []).filter(panel => panel.width >= 2.5));
  const world = arena;
  // Sirkuit tidak pernah bergerak: matriksnya dihitung sekali, tidak diperiksa ulang tiap bingkai.
  track.updateMatrixWorld(true);
  track.traverse((object: any) => {
    object.matrixAutoUpdate = false;
    object.matrixWorldAutoUpdate = false;
  });
  world.scene.add(camera);
  // Matahari menjatuhkan bayangan mobil sungguhan ke aspal, kerb, rumput, dan mobil lain (lib/race/car-shadows.ts).
  let carShadows: ReturnType<typeof createCarShadows> | null = null;
  let dashboard: ReturnType<typeof createDashboard> | null = null;
  let mirrors: Mirrors | null = null;
  let safety: ReturnType<typeof createSafetyCar> | null = null;
  let raceGroups: any[] = [];
  let raceShadows: any[] = [];
  let raceModels: Awaited<ReturnType<typeof createCar>>[] = [];
  const raceWheels: ReturnType<typeof createWheels>[] = [];
  let clearGlass: any[] = [];
  let clearJoined = () => {};
  let shadowTexture: any = null;
  let disposeCarMaterials = () => {};
  let disposeRain = () => {};
  let clearContacts = () => {};
  let sceneDestroyed = false;

  const destroyScene = () => {
    if (sceneDestroyed) return;
    sceneDestroyed = true;
    // Mobil berbagi geometri dengan cache GLTF; keluarkan dari arena sebelum membersihkan lintasan.
    raceGroups.forEach(group => world.scene.remove(group));
    raceShadows.forEach(shadow => {
      shadow.geometry?.dispose();
      shadow.material?.dispose();
    });
    raceWheels.forEach(wheels => wheels.dispose());
    disposeCarMaterials();
    clearGlass.forEach(material => material.dispose());
    clearJoined();
    carShadows?.dispose();
    dashboard?.dispose();
    mirrors?.dispose();
    safety?.dispose();
    raceModels.forEach(model => model.dispose());
    shadowTexture?.dispose();
    clearContacts();
    disposeRain();
    world.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };

  /* ---------- Mobil ---------- */
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 128;
  {
    // Bayangan kontak: gelap di bawah lantai mobil, memudar tepat di luar bodinya.
    const ctx = shadowCanvas.getContext('2d')!;
    const pixels = ctx.createImageData(128, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const u = Math.abs(x - 63.5) / 63.5, v = Math.abs(y - 63.5) / 63.5;
      // Jarak ke kotak bodi bersudut bulat (bodi = 0,66 x 0,8 dari bidang ini).
      const du = Math.max(0, u - 0.5) / 0.4, dv = Math.max(0, v - 0.7) / 0.26;
      const d = Math.min(1, Math.hypot(du, dv));
      pixels.data[(y * 128 + x) * 4 + 3] = 235 * (1 - d) ** 1.7;
    }
    ctx.putImageData(pixels, 0, 0);
  }
  shadowTexture = new THREE.CanvasTexture(shadowCanvas);

  const models = await carsPromise.catch(error => {
    destroyScene();
    throw error;
  });
  const safetyModel = await safetyPromise;
  raceModels = safetyModel ? [...models, safetyModel] : models;
  const wheelSpecs = await wheelSpecsPromise;
  if (cancelled()) {
    destroyScene();
    return null;
  }

  const carMaterials = new Map<any, any>();
  const shaded = (material: any) => {
    if (!carMaterials.has(material)) carMaterials.set(material, arena.surface.patchCar(material));
    return carMaterials.get(material);
  };
  disposeCarMaterials = () => carMaterials.forEach((copy, original) => { if (copy !== original) copy.dispose(); });
  const buildBody = (model: (typeof models)[number], file: string, color: string | null) => {
    model.setColor(color);
    const object = model.object;
    object.traverse((part: any) => {
      if (!part.isMesh) return;
      part.castShadow = true;
      // Mobil ikut teduh saat lewat di bawah jembatan, tribun, atau pohon.
      part.material = Array.isArray(part.material) ? part.material.map(shaded) : shaded(part.material);
    });
    object.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(object);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const length = lengthOf(file);
    const scale = length / Math.max(size.x, size.z);
    // Bagian kecil (emblem, kisi, sabuk...) dan isi kabin/mesin yang tertutup kaca gelap atau bodi: disembunyikan
    // saat mobil jauh. Hanya beberapa piksel, tapi tiap bagian satu draw call dan interior+mesin ~20% segitiga mobil.
    // Diambil sebelum roda dipisah agar roda tidak ikut.
    const details: any[] = [];
    const partBox = new THREE.Box3();
    const partSize = new THREE.Vector3();
    object.traverse((part: any) => {
      if (!part.isMesh || !part.visible) return;
      partBox.setFromObject(part).getSize(partSize);
      const name = `${part.name} ${[part.material].flat().map((m: any) => m?.name ?? '').join(' ')}`;
      const inner = /interior|engine|seat|dash|cockpit|pedal|belt/i.test(name) && !/glass|window|paint|body/i.test(name);
      if (inner || Math.max(partSize.x, partSize.y, partSize.z) < Math.max(size.x, size.z) * 0.1) details.push(part);
    });
    const wheels = createWheels(THREE, object, wheelSpecs[file]);
    raceWheels.push(wheels);
    const holder = new THREE.Group();
    object.position.set(object.position.x - center.x, object.position.y - bounds.min.y, object.position.z - center.z);
    holder.add(object);
    holder.scale.setScalar(scale);
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    group.add(holder);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(size.x * scale * 1.5, size.z * scale * 1.25).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
    );
    shadow.position.y = 0.04;
    group.add(shadow);
    world.scene.add(group);
    raceGroups.push(group);
    raceShadows.push(shadow);
    // Setengah lebar dan panjang bodi (tanpa spion; bumper membulat) untuk tabrakan dengan tembok.
    const half = { x: clamp((size.x * scale) / 2 - 0.08, 0.8, 1.02), z: length / 2 - 0.12 };
    // Letak model di dalam grup: dipakai bentuk ringannya untuk bayangan.
    holder.updateMatrix();
    const place = holder.matrix.clone().multiply(new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
    return { group, length, height: size.y * scale, wheels, scale, details, detailed: true, pilot: null as any, half, place, shadow };
  };
  const bodies = models.map((model, index) => buildBody(model, entrants[index].file, entrants[index].color));
  const safetyBody = safetyModel ? buildBody(safetyModel, SAFETY_CAR, null) : null;

  // Driver duduk di tiap mobil: model dibagi bersama, hanya livery dan postur yang berbeda.
  // Driver pemain selalu dibuat (untuk kamera POV); di kamera lain hanya tampil bila driver ditampilkan.
  options.onProgress('Driver masuk ke kokpit', 92);
  const made = await Promise.all(entrants.map((entrant, index) =>
    entrant.driverId && (options.showDrivers || index === entrants.length - 1)
      ? createDriverModel(THREE, driverById(entrant.driverId)).catch(() => null)
      : null));
  // Pengemudi safety car: driver yang tidak sedang dipakai pemain.
  const marshal = safetyBody && options.showDrivers
    ? await createDriverModel(THREE, driverById(drivers.find(item => item.id !== options.player.driverId)!.id)).catch(() => null)
    : null;
  if (cancelled()) {
    destroyScene();
    return null;
  }
  if (marshal && safetyBody && safetyModel) {
    const seat = marshal.seat(SAFETY_CAR, CAR_LENGTH / 4);
    hideSteeringWheel(THREE, safetyBody.group, safetyModel.object, seat.wheel, CAR_LENGTH / 4);
    safetyBody.group.add(marshal.object);
    safetyBody.pilot = marshal.object;
  }
  made.forEach((item, index) => {
    if (!item) return;
    const unit = lengthOf(entrants[index].file) / 4;
    const place = item.seat(entrants[index].file, unit);
    hideSteeringWheel(THREE, bodies[index].group, models[index].object, place.wheel, unit);
    bodies[index].group.add(item.object);
    // Driver lawan disembunyikan saat mobilnya jauh sekali (driver pemain diatur kamera).
    if (index !== entrants.length - 1) bodies[index].pilot = item.object;
  });
  const playerDriverModel = made[entrants.length - 1] ?? null;
  // Setir mobil pemain ikut berputar (terlihat jelas di kamera POV); tangan driver mengikutinya.
  const playerWheel = (await loadDriverKit().catch(() => null))?.seats[entrants[entrants.length - 1].file]?.wheel;
  const playerSteering = playerWheel
    ? detachSteeringWheel(THREE, bodies[bodies.length - 1].group, models[models.length - 1].object, playerWheel, bodies[bodies.length - 1].length / 4)
    : null;
  const playerSeated = playerDriverModel?.object ?? null;
  // Panel instrumen yang menyala, terlihat di kamera POV.
  if (playerDriverModel) {
    const { file } = entrants[entrants.length - 1];
    const wheel = (await loadDriverKit()).seats[file]?.wheel;
    if (wheel) {
      const { group } = bodies[bodies.length - 1];
      const { rim, dash } = playerDriverModel.cabin();
      const solid: any[] = [];
      for (const root of [models[models.length - 1].object, dash]) {
        root?.traverse((part: any) => {
          if (part.isMesh && part.visible && ![part.material].flat().some((m: any) => m?.transparent && (m.opacity < 0.97 || /glass|window|windscreen/i.test(m.name)))) solid.push(part);
        });
      }
      const eyes = playerDriverModel.eye(new THREE.Vector3());
      const unit = bodies[bodies.length - 1].length / 4;
      dashboard = createDashboard(THREE, group, eyes, wheel, rim ?? group.getObjectByName('steering-wheel') ?? null, solid, unit);
      // Kaca spion memperlihatkan jalan dan mobil di belakang.
      mirrors = createMirrors(THREE, renderer, world.scene, group, {
        file, unit, eye: eyes, solid, width: rich ? 1024 : touchDevice ? 640 : 512, hide: () => [grass?.mesh, ...(rich ? [] : life?.parts ?? [])],
      });
    }
  }
  const silhouettes = await silhouettesPromise;
  const safetyOutline = await safetyShape;
  if (cancelled()) {
    silhouettes.forEach(geometry => geometry?.dispose());
    safetyOutline?.dispose();
    destroyScene();
    return null;
  }
  // Bentuk ringan tiap mobil, dalam ruang grupnya.
  const outlines = [...bodies.map((body, index) => ({ body, geometry: silhouettes[index], file: entrants[index].file })), ...(safetyBody ? [{ body: safetyBody, geometry: safetyOutline, file: SAFETY_CAR }] : [])];
  outlines.forEach(({ body, geometry }) => geometry?.applyMatrix4(body.place));
  // Teduh kolong mengikuti bentuk mobilnya; mobil yang sama memakai hitungan yang sama.
  const contacts = new Map<string, ReturnType<typeof contactShade>>();
  for (const { body, geometry, file } of outlines) {
    if (!geometry) continue;
    if (!contacts.has(file)) contacts.set(file, contactShade(THREE, geometry));
    const { texture, plane } = contacts.get(file)!;
    body.shadow.geometry.dispose();
    body.shadow.geometry = plane;
    body.shadow.material.map = texture;
    body.shadow.material.side = THREE.DoubleSide;
    body.shadow.position.y = 0.025;
    arena.surface.patchContact(body.shadow.material);
  }
  clearContacts = () => contacts.forEach(({ texture }) => texture.dispose());
  if (arena.shade > 0 && silhouettes.some(Boolean)) {
    const shadows = createCarShadows(THREE, renderer, arena.sun.position.clone().normalize(), arena.surface.uniforms, Math.min(0.94, arena.shade + 0.1), {
      size: rich ? 4096 : 2048, cloudy: arena.shade < 0.6,
    });
    outlines.forEach(({ body, geometry }) => geometry && shadows.add(body.group, geometry));
    carShadows = shadows;
  } else outlines.forEach(({ geometry }) => geometry?.dispose());
  const everyBody = safetyBody ? [...bodies, safetyBody] : bodies;
  // Mobil digambar setelah panah garis balap, sehingga panah di aspal tidak pernah menimpa bodi.
  everyBody.forEach(({ group }) => group.traverse((part: any) => {
    if (part.isMesh && ![part.material].flat().some((m: any) => m?.transparent)) part.renderOrder = CAR_ORDER;
  }));
  // Kaca kabin yang gelap atau buram menyembunyikan driver dari luar. Bahannya disalin: menu memakai model yang sama.
  const cabinGlass = new Map<any, any>();
  if (options.showDrivers) everyBody.forEach(({ group }) => group.traverse((part: any) => {
    const m = part.isMesh && !Array.isArray(part.material) ? part.material : null;
    if (!m?.transparent || m.opacity <= CLEAR_GLASS || !CABIN_GLASS.test(m.name) || LAMP_GLASS.test(m.name)) return;
    if (!cabinGlass.has(m)) {
      const clear = m.clone();
      clear.opacity = m.map ? m.opacity * 0.5 : CLEAR_GLASS;
      clear.depthWrite = false;
      cabinGlass.set(m, clear);
    }
    part.material = cabinGlass.get(m);
  }));
  // Potongan yang tidak bergerak satu sama lain digabung: jauh lebih sedikit perintah gambar per bingkai.
  {
    const joiner = createJoiner(THREE, arena.surface.patchCar);
    clearJoined = joiner.dispose;
    const list = (root: any, skip: Set<any>) => {
      const found: any[] = [];
      const walk = (node: any) => { if (skip.has(node) || !node.visible) return; if (node.isMesh) found.push(node); node.children.forEach(walk); };
      walk(root);
      return found;
    };
    const cars = [...bodies.map((body, index) => ({ body, object: models[index].object })), ...(safetyBody && safetyModel ? [{ body: safetyBody, object: safetyModel.object }] : [])];
    for (const { body, object } of cars) {
      const moving = new Set<any>(body.wheels.rigs.map(({ pivot }) => pivot));
      const small = new Set(body.details);
      const made = joiner.join(object, list(object, moving), part => small.has(part));
      body.details = [...body.details.filter(part => part.parent), ...made.filter(({ marked }) => marked).map(({ mesh }) => mesh)];
      // Roda: hanya bagian padatnya; cakram kabur dan bara rem berubah sendiri tiap bingkai.
      for (const { hub, spinner } of body.wheels.rigs) {
        const solid = (part: any) => !part.material?.transparent;
        joiner.join(spinner, list(spinner, new Set()).filter(solid));
        joiner.join(hub, list(hub, new Set([spinner])).filter(solid));
      }
      // Driver lawan duduk diam; driver pemain menggerakkan tangan dan kepalanya.
      if (body.pilot) joiner.join(body.pilot, list(body.pilot, new Set()));
    }
  }
  // Kaca gelap mobil pemain dibuat bening di kamera POV supaya jalan di depan terlihat jelas.
  const povGlass: { part: any; normal: any; clear: any }[] = [];
  bodies[bodies.length - 1].group.traverse((part: any) => {
    const m = part.isMesh && !Array.isArray(part.material) ? part.material : null;
    if (!m?.transparent || !(m.opacity < 0.97 || /glass|window|windscreen|windshield|vitre/i.test(m.name))) return;
    const clear = m.clone();
    clear.opacity = Math.min(m.opacity, 0.1);
    clear.depthWrite = false;
    povGlass.push({ part, normal: m, clear });
  });
  clearGlass = [...povGlass.map(item => item.clear), ...cabinGlass.values()];
  const showDrivers = options.showDrivers === true;

  /* ---------- Keadaan pembalap ---------- */
  const { stats } = options.player;
  const top = 76 + (stats.speed - 84) * 0.9;
  const accel = 13 + (stats.acceleration - 77) * 0.2;
  const grip = 25 + (stats.handling - 72) * 0.25;
  // Batas aspal kiri/kanan berbeda di tiap titik lintasan.
  const roomLeft = (i: number) => course.roadLeft[i];
  const roomRight = (i: number) => course.roadRight[i];
  const playerProfile = speedProfile(course, top, grip, BRAKE * 0.85);
  let showLine = options.racingLine !== false;
  // Garis balap ideal (lengkungan sekecil mungkin): dipakai jalur hijau, AI, dan autopilot.
  const lineLane = racingLane(course);
  if (safetyBody) safety = createSafetyCar(THREE, course, safetyBody, playerProfile, { scale: safetyBody.scale });
  const racingLine = createRacingLine(THREE, world.scene, course, lineLane, playerProfile, showLine);
  createRubber(THREE, world.scene, course, lineLane, playerProfile, arena.surface.noise, rainy);
  // Rumput tiga dimensi di sekitar pemain.
  const grass = createGrass(THREE, world.scene, track, course, arena.surface, touchDevice
    ? { most: ultra ? 16000 : 4200, reach: ultra ? 65 : 36, blades: ultra ? 7 : 5, gap: 0.4 }
    : rich ? { most: ultra ? 42000 : 24000, reach: ultra ? 92 : 70, blades: 7, gap: 0.33 }
    : { most: ultra ? 9000 : 6000, reach: ultra ? 48 : 38, blades: 5, gap: 0.4 });
  // Penonton, bendera, helikopter TV, dan burung.
  const lifeKit = await lifePromise.catch(() => null);
  const life = lifeKit && createLife(THREE, world.scene, course, lifeKit, {
    most: touchDevice ? (ultra ? 11000 : 8000) : rich ? 30000 : 13000, reach: rich ? 900 : plus ? 600 : 380, flags: rich ? 220 : plus ? 120 : 70,
    rain: rainy, night: arena.night, dusk: lookName(options.weather) === 'SENJA', smooth: rich,
  });
  // Skala gambar terhadap layar (lihat adaptResolution).
  let renderScale = 1;
  const grow = (dt: number) => {
    // Kira-kira 1,3 piksel pada resolusi yang sedang dipakai.
    farDetail.update(camera.position, dt, Math.max(rich ? 0.0004 : weak ? 0.0011 : ultra ? 0.0005 : 0.0008, (rich ? 1.05 : 2.2) / (renderer.domElement.height * Math.min(2, renderScale))));
    const at = player.body.group.position, reach = touchDevice ? 17 : rich ? 36 : 24;
    grass?.update(dt, at.x + Math.sin(player.heading) * reach, at.y, at.z + Math.cos(player.heading) * reach);
  };
  const effects = createEffects(THREE, world.scene);
  // Setir F1 kecil dan responsif: putarannya lebih sedikit daripada mobil jalan raya.
  const steerLock = isFormula(entrants[entrants.length - 1].file) ? 0.85 : STEER_LOCK;
  const flames = createFlames(THREE, world.scene, entrants.map(entrant => entrant.file), bodies.map(body => body.length / 4));
  const flameBodies = bodies.map(({ group }) => group);
  // Hujan: tetes, cipratan, dan air yang dilempar ban tiap mobil.
  const rain = rainy ? createRain(THREE, world.scene, arena.surface.noise, world.scene.fog.color) : null;
  const sprayers: Sprayer[] = bodies.map(({ group, wheels, height, length }) => {
    rain?.lamp(group, length, height);
    return { contacts: wheels.contacts(group), owed: 0, owedDrops: 0 };
  });
  const roadUp = new THREE.Vector3();
  disposeRain = () => rain?.dispose();
  if (rain && playerDriverModel) {
    playerDriverModel.eye(roadUp);
    rain.windscreen(bodies[bodies.length - 1].group, roadUp);
  }
  // Serpihan cat ikut warna mobil.
  const paintOf = (color: string | null): [number, number, number] | undefined => {
    if (!color) return undefined;
    const c = new THREE.Color(color);
    return [c.r, c.g, c.b];
  };

  const audio = createAudio(rainy);
  const racers = entrants.map((entrant, index) => {
    const you = index === entrants.length - 1;
    // Tingkat kesulitan menggeser kecepatan lawan; batas 1.02 agar AI tetap bisa menikung tanpa menabrak.
    const skill = you ? 0.97 : Math.min(1.02, [0.965, 0.94, 0.915][index % 3] + (options.rivalPace ?? 0));
    const sound = engineSoundFor(entrant.file);
    return {
      ...entrant, you, skill, body: bodies[index],
      profile: you ? playerProfile : speedProfile(course, top * skill, grip * skill, BRAKE * 0.72),
      dirt: 0, dirtSide: 1, x: 0, z: 0, heading: 0, v: 0, s: 0, lane: 0, laneRate: 0, progress: 0, index: 0,
      laps: 0, lapStart: 0, best: null as number | null, finish: null as number | null, delay: 0,
      // AI: lajur grid saat start, sisi menyalip yang sedang dipakai, dan lama jalan sudah lega
      gridLane: 0, passSide: 0, clearTime: 0,
      // Pencatat waktu: saat mobil melewati tiap titik ukur (SECTORS per putaran), untuk selisih waktu seperti F1.
      marks: [] as number[],
      // Suara dan roda: gigi, gas, kecepatan & arah bingkai sebelumnya, dan sudut belok roda depan
      gear: 1, throttle: 0, lastV: 0, accel: 0, lastHeading: 0, wheelAngle: 0,
      voice: audio.voice(sound, you),
      // Pengereman: tekanan rem 0..1 (dihaluskan), panas cakram, dan letupan knalpot (sisa tenaga, jeda berikutnya).
      // Letupan dan api hanya untuk mobil F1.
      pops: isFormula(entrant.file) ? sound.pops : 0, formula: isFormula(entrant.file),
      braking: 0, brakeHeat: 0, crackle: 0, nextPop: 0, armed: true, skid: 0,
      // Tabrakan: dorongan menyamping (m/s) yang mereda, putaran badan (rad/s), dan guncangan bodi
      // (pegas teredam: belok, guling, angguk) yang terlihat sesaat setelah benturan.
      kickX: 0, kickZ: 0, spin: 0,
      joltYaw: 0, joltYawV: 0, joltRoll: 0, joltRollV: 0, joltPitch: 0, joltPitchV: 0,
      paint: paintOf(entrant.color),
    };
  });
  type Racer = (typeof racers)[number];
  const SECTORS = 60;
  const sectorLength = () => course.length / SECTORS;
  const markTimes = () => {
    for (const racer of racers) {
      if (racer.finish !== null && racer.marks.length > options.laps * SECTORS) continue;
      const reached = Math.floor(racer.progress / sectorLength());
      while (racer.marks.length <= reached && racer.marks.length <= options.laps * SECTORS) racer.marks.push(raceTime);
    }
  };
  /** Selisih waktu `behind` terhadap `ahead` di titik ukur terakhir yang dilewati `behind`. */
  const timeGap = (ahead: Racer, behind: Racer) => {
    const at = behind.marks.length - 1;
    if (at < 0 || at >= ahead.marks.length) return null;
    return Math.max(0, behind.marks[at] - ahead.marks[at]);
  };
  const player = racers[racers.length - 1];

  const input: Record<Control, boolean> = { gas: false, brake: false, left: false, right: false };
  /** Kemudi analog dari setir layar atau gyro: -1 (kanan) .. 1 (kiri); null = tidak dipakai. */
  let analog: number | null = null;
  // Controller (PS4 dan sejenisnya), dibaca tiap bingkai. Kemudi: -1 (kanan) .. 1 (kiri).
  const pad = createPad();
  let padGas = 0;
  let padBrake = 0;
  let padSteer = 0;
  let padActive = -1e9; // kapan terakhir dipakai (ms): hanya bergetar bila sedang dipegang
  let sinceRumble = 0;
  let muted = options.muted;
  let paused = false;
  let assist = true;
  let autoGas = options.autoGas === true;
  let autoSteer = options.autoSteer === true;
  // Gas 0..1 dan rem yang benar-benar dipakai (tombol pemain atau autopilot), untuk suara mesin dan ban.
  let playerGas = 0;
  let playerBrake = 0;
  // Guncangan kamera setelah benturan (0..1, mereda sendiri) dan getar HP terakhir.
  let shake = 0;
  let lastBuzz = 0;
  let cameraMode = Math.min(CAMERAS.length - 1, Math.max(0, options.camera ?? 0));
  let phase: Hud['phase'] = 'countdown';
  let countdown = 0;
  // Tur pembuka: sisa detik terbang di atas sirkuit. Hanya sekali setelah memuat; ulang balapan langsung ke grid.
  // Sekitar 200 m per detik: cukup pelan untuk menikmati pemandangan (COTA ±27 detik, Spa ±34 detik).
  const TOUR_TIME = clamp(course.length / 200, 22, 34);
  let tour = TOUR_TIME;
  const skipTour = () => { tour = 0; };
  let lights = 0;
  let lightColor: LightColor = 'off';
  let hold = 1;
  let raceTime = 0;
  let steer = 0;
  let touching = false;
  // Untuk suara ban: seberapa dekat ban ke batas cengkeraman (0..1) dan apakah di luar aspal.
  let tyreSlip = 0;
  let offroad = false;
  let results: Result[] | null = null;
  // Safety car: kapan boleh keluar lagi, sisa detik tulisan "balapan lanjut", dan berapa kali sudah keluar.
  let safetyOn = options.safetyCar !== false;
  let safetyNext = 0;
  let safetyGreen = 0;
  let safetyTime = 0;
  let safetyRuns = 0;
  let cameraHeading = 0;
  let time = 0;
  audio.setMuted(muted);

  type Mover = Pick<Racer, 'x' | 'z' | 'heading' | 'v' | 's' | 'lane' | 'laneRate' | 'progress' | 'index' | 'body' | 'paint'
    | 'joltYaw' | 'joltYawV' | 'joltRoll' | 'joltRollV' | 'joltPitch' | 'joltPitchV'>;
  /** Semua mobil di aspal, termasuk safety car bila sedang di lintasan. */
  const traffic = (): Mover[] => (safety && safety.onRoad() ? [...racers, safety.car] : racers);
  const spanOf = (a: Mover, b: Mover) => (a.body.length + b.body.length) / 2;
  const neutral = () => safety !== null && (safety.car.state === 'out' || safety.car.state === 'in');
  /** Selama safety car bertugas: laju tertinggi agar tetap berbaris di belakang mobil di depannya (tidak menyalip). */
  const queueSpeed = (racer: Mover) => {
    let lead: Mover | null = null;
    let nearest = Infinity;
    for (const other of traffic()) {
      if (other === racer) continue;
      let gap = other.progress - racer.progress;
      gap -= Math.floor(gap / course.length) * course.length;
      if (gap < nearest) { nearest = gap; lead = other; }
    }
    if (!lead) return Infinity;
    // Safety car yang lampunya sudah mati melaju pergi: rombongan tidak ikut mengejarnya.
    const pace = lead === safety?.car && safety.car.state === 'in' ? Math.min(lead.v, 36) : lead.v;
    return Math.max(0, pace + clamp((nearest - 11) * 0.45, -10, 26));
  };

  const pose = (racer: Mover, y: number, slope: number, roll = 0, bank = 0) => {
    const along = Math.cos(wrapAngle(racer.heading - course.at(racer.s).heading));
    const safeSlope = clamp(slope, -0.25, 0.25);
    const safeBank = clamp(bank, -0.16, 0.16);
    racer.body.group.position.set(racer.x, y + Math.abs(racer.joltRoll) * 0.6, racer.z);
    racer.body.group.rotation.set(
      -Math.atan(safeSlope * along) + racer.joltPitch,
      racer.heading + racer.joltYaw,
      roll - Math.atan(safeBank * along) + racer.joltRoll,
    );
  };

  /** Guncangan bodi akibat benturan: dorongan pada pegas teredam (belok, guling, angguk). */
  const jolt = (racer: Mover, yaw: number, roll: number, pitch: number) => {
    racer.joltYawV = clamp(racer.joltYawV + yaw, -3, 3);
    racer.joltRollV = clamp(racer.joltRollV + roll, -2.5, 2.5);
    racer.joltPitchV = clamp(racer.joltPitchV + pitch, -2, 2);
  };

  /** Efek benturan di titik kontak: percikan, asap, serpihan, suara, guncangan kamera, dan getar HP.
   *  (nx, nz) = arah menjauh dari permukaan yang ditabrak; (vx, vz) = kecepatan mobil; strength 0..1. */
  const impact = (
    racer: Racer, kind: ImpactKind, strength: number,
    x: number, y: number, z: number, nx: number, nz: number, vx: number, vz: number, ground: number,
  ) => {
    const s = clamp(strength, 0, 1);
    effects.sparks(x, y, z, nx, nz, vx, vz, s, ground);
    if (s > 0.18) effects.smoke(x, y, z, vx, vz, s * (kind === 'wall' ? 1 : 0.6), ground);
    if (s > 0.28) effects.debris(x, y, z, vx, vz, s, ground, racer.paint);
    // Arah suara: dari sisi kontak relatif terhadap kamera.
    const dx = x - player.x;
    const dz = z - player.z;
    const right = -dx * Math.cos(cameraHeading) + dz * Math.sin(cameraHeading);
    const distance = Math.hypot(dx, dz);
    const near = clamp(1 - distance / HEARING, 0, 1);
    audio.impact(s * (racer.you ? 1 : 0.4 + 0.6 * near), kind, clamp(right / Math.max(distance, 1.5), -1, 1) * 0.7);
    if (racer.you || distance < 8) {
      shake = Math.max(shake, s * (racer.you ? 1 : 0.6));
      const now = performance.now();
      if (s > 0.12 && now - lastBuzz > 160) {
        lastBuzz = now;
        if (now - padActive < 15000) {
          rumble(0.25 + s * 0.75, 0.3 + s * 0.5, 120 + s * 220);
          sinceRumble = -0.3;
        } else if ('vibrate' in navigator) try { navigator.vibrate(Math.round(18 + s * 70)); } catch {}
      }
    }
  };

  /** Kendali otomatis: mengikuti garis balap dan menghindari mobil di depan.
   *  Lajur berubah halus (seperti setir sungguhan), keputusan menyalip tidak berganti-ganti,
   *  dan saat start mobil tetap di lajur grid lalu perlahan masuk ke garis balap. */
  const drive = (racer: Racer, dt: number, pace: number) => {
    const here = course.at(racer.s);
    const look = course.indexAt(racer.s + 8 + racer.v * 0.35).i;
    const left = -(roomLeft(here.i) - 1.4);
    const right = roomRight(here.i) - 1.4;
    let wanted = lineLane[look];
    // Start: tetap di lajur grid sampai iring-iringan merenggang.
    const merge = clamp((raceTime - 2.5) / 4, 0, 1);
    wanted = racer.gridLane + (wanted - racer.gridLane) * merge;

    // Mobil paling dekat di depan pada lajur yang sama.
    let blocker: Mover | null = null;
    let blockGap = Infinity;
    const slow = neutral();
    if (slow) racer.passSide = 0;
    for (const other of traffic()) {
      if (other === racer) continue;
      let gap = other.progress - racer.progress;
      gap -= Math.round(gap / course.length) * course.length;
      if (gap > 0 && gap < 12 + racer.v * 0.35 && Math.abs(other.lane - racer.lane) < 2.4 && gap < blockGap) {
        blocker = other;
        blockGap = gap;
      }
    }
    // Jarak pusat ke pusat saat bumper bersentuhan.
    const touch = blocker ? spanOf(racer, blocker) : CAR_LENGTH;
    let limit = slow ? queueSpeed(racer) : Infinity;
    // Menyalip hanya setelah start selesai (iring-iringan sudah merenggang) dan bila memang
    // lebih cepat dari mobil di depan. Selain itu cukup menjaga jarak di belakangnya,
    // supaya mobil tidak banting setir begitu lampu hijau.
    const canPass = !slow && raceTime > 6 && blocker !== null && racer.v > blocker.v + 1.5;
    if (blocker && !canPass && !racer.passSide) {
      if (blockGap < touch + 6) limit = Math.min(limit, Math.max(0, blocker.v - (blockGap < touch + 2 ? 1 : 0)));
    } else if (blocker) {
      racer.clearTime = 0;
      if (!racer.passSide) {
        // pilih sisi yang lebih lapang, lalu pertahankan sampai selesai menyalip
        const roomOnRight = right - blocker.lane;
        const roomOnLeft = blocker.lane - left;
        racer.passSide = roomOnRight >= roomOnLeft ? 1 : -1;
      }
      wanted = blocker.lane + racer.passSide * 3.4;
      if (wanted > right || wanted < left) {
        // sisi itu tertutup: tetap di belakang, jangan zig-zag
        wanted = racer.lane;
        limit = Math.max(0, blocker.v - 0.5);
      }
      if (blockGap < touch + 2.5) limit = Math.min(limit, Math.max(0, blocker.v - 0.5));
    } else if (racer.passSide) {
      racer.clearTime += dt;
      if (racer.clearTime > 1.5) racer.passSide = 0;
      else wanted = racer.lane;
    }
    wanted = clamp(wanted, left, right);

    // Perubahan lajur halus: kecepatan menyamping dibatasi dan berubah perlahan.
    const desired = clamp((wanted - racer.lane) * 1.1, -2.4, 2.4);
    racer.laneRate += (desired - racer.laneRate) * Math.min(1, dt * 2.5);
    racer.lane = clamp(racer.lane + racer.laneRate * dt, left - 0.3, right + 0.3);

    const target = Math.min(limit, racer.profile[here.i] * pace * (slow ? 0.82 : 1));
    const gain = accel * racer.skill * Math.max(0, 1 - (racer.v / (top * 1.06)) ** 2);
    racer.v = Math.max(0, racer.v + clamp(target - racer.v, -BRAKE * dt, gain * dt));
    racer.progress += racer.v * dt;
    racer.s = ((racer.progress % course.length) + course.length) % course.length;
    const p = course.at(racer.s, racer.lane);
    racer.x = p.x;
    racer.z = p.z;
    racer.index = p.i;
    racer.heading = p.heading - Math.atan(racer.laneRate / Math.max(racer.v, 14));
    pose(racer, p.y, p.slope, clamp(p.curve * racer.v * racer.v * 0.0012, -0.035, 0.035), p.bank);
  };

  /** Kecepatan yang dituju autopilot gas: profil garis balap, dan jaga jarak dari mobil tepat di depan. */
  const autoSpeed = (p: Racer) => {
    let want = playerProfile[course.indexAt(p.s + Math.max(0, p.v) * 0.25).i] * 0.97;
    for (const other of traffic()) {
      if (other === p) continue;
      let gap = other.progress - p.progress;
      gap -= Math.round(gap / course.length) * course.length;
      if (gap > 0 && gap < 10 + p.v * 0.4 && Math.abs(other.lane - p.lane) < 2.3) {
        want = Math.min(want, Math.max(0, other.v - (gap < spanOf(p, other) + 3 ? 2 : 0)));
      }
    }
    if (neutral()) want = Math.min(want, queueSpeed(p));
    return want;
  };

  const wallHit = { depth: 0, nx: 0, nz: 0 };
  const drivePlayer = (dt: number) => {
    const p = player;
    const surface = p.lane < -(roomLeft(p.index) + 1.4) || p.lane > roomRight(p.index) + 1.4;
    const traction = grip * (rainy ? 0.92 : 1) * (surface ? 0.6 : 1);
    const rate = Math.min(Math.abs(p.v) / 8, traction / Math.max(Math.abs(p.v), 1));

    // Kemudi: tombol pemain selalu menang; tanpa tombol, autopilot mengejar titik di garis balap (pure pursuit).
    const buttons = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const handTurn = padSteer || analog || 0;
    const analogTurn = !buttons && Math.abs(handTurn) > 0.03 ? handTurn : 0;
    const turning = buttons || analogTurn;
    let wantSteer = turning;
    const steering = autoSteer && !turning && p.v > 0.5;
    if (steering) {
      const ahead = 5 + p.v * 0.45;
      const at = course.indexAt(p.s + ahead).i;
      const lane = clamp(lineLane[at], -(roomLeft(at) - 1.6), roomRight(at) - 1.6);
      const aim = course.at(p.s + ahead, lane);
      const error = wrapAngle(Math.atan2(aim.x - p.x, aim.z - p.z) - p.heading);
      // laju belok yang dibutuhkan = kelengkungan busur ke titik itu x kecepatan
      wantSteer = clamp(((2 * Math.sin(error)) / ahead) * p.v / Math.max(rate, 0.05), -1, 1);
    }
    // Setir layar / gyro mengikuti tangan lebih cepat (sudah halus dari gerak tangan sendiri).
    steer += (wantSteer - steer) * Math.min(1, dt * (analogTurn ? 12 : turning ? 5.5 : 10));

    // Gas/rem: tombol pemain selalu menang; tanpa tombol, autopilot menjaga kecepatan garis balap.
    // Gas autopilot bertahap (seperti kaki sungguhan), bukan hidup-mati, supaya mesin tidak tersendat-sendat.
    let gas = input.gas ? 1 : padGas;
    let brake = input.brake || padBrake > 0;
    let brakeForce = input.brake ? BRAKE : BRAKE * Math.max(0.15, padBrake);
    let autoBraking = false;
    const drag = 0.45 + 0.00045 * p.v * p.v;
    const power = accel * Math.max(0, 1 - (p.v / (top * 1.07)) ** 2) * (surface ? 0.55 : 1);
    if (autoGas && !gas && !brake) {
      const want = autoSpeed(p);
      if (p.v > want + 0.8) {
        brake = true;
        autoBraking = true;
        brakeForce = clamp((p.v - want) * 3, 4, BRAKE);
      } else {
        gas = clamp((drag + (want - p.v) * 2.4) / Math.max(power, 0.5), 0, 1);
      }
    }
    playerGas = brake ? 0 : gas;
    playerBrake = brake && p.v > 0.5 ? brakeForce / BRAKE : 0;
    let a = gas * power;
    if (brake) a = p.v > 0.5 ? -brakeForce : autoBraking ? 0 : -9;
    a -= Math.sign(p.v) * drag;
    if (surface) a -= Math.sign(p.v) * Math.min(14, Math.abs(p.v) * 0.28);
    // Di belakang safety car laju pemain ikut dibatasi, jadi tidak bisa menyalip.
    if (neutral() && p.v > 0) {
      const over = p.v - queueSpeed(p);
      if (over > 0) a = Math.min(a, -clamp(over * 4, 2, 26));
    }
    p.v = Math.max(-12, p.v + a * dt);
    if (!gas && !brake && Math.abs(p.v) < 0.5) p.v = 0;

    // Putaran badan setelah benturan, mereda dalam sepersekian detik.
    p.heading += (steer * rate * Math.sign(p.v) + p.spin) * dt;
    p.spin *= Math.exp(-dt * 4);
    // Ban berdecit saat menikung dekat batas cengkeraman atau mengerem keras di kecepatan tinggi.
    const cornering = Math.abs(steer * rate * p.v) / traction;
    let slip = p.v > 12 ? clamp((cornering - 0.7) / 0.3, 0, 1) : 0;
    if (brake && !autoBraking && p.v > 16) slip = Math.max(slip, 0.35 + 0.45 * Math.min(1, p.v / top));
    tyreSlip = slip;
    offroad = surface;
    // Bantuan kemudi: saat tombol belok dilepas, hidung mobil mengikuti arah lintasan.
    if (assist && !steering && !turning && p.v > 4) {
      const aim = course.at(p.s + 6 + p.v * 0.22, p.lane).heading;
      const error = wrapAngle(aim - p.heading);
      if (Math.abs(error) < 0.75) p.heading += clamp(error * 2.2, -rate, rate) * dt;
    }
    const sin = Math.sin(p.heading);
    const cos = Math.cos(p.heading);
    // Dorongan menyamping dari benturan ikut menggeser mobil, lalu mereda (ban mencengkeram lagi).
    p.x += (sin * p.v + p.kickX) * dt;
    p.z += (cos * p.v + p.kickZ) * dt;
    const settle = Math.exp(-dt * 3.2);
    p.kickX *= settle;
    p.kickZ *= settle;

    const found = course.locate(p.x, p.z, p.index);
    const i = found.i;
    p.index = i;
    p.lane = found.lateral;
    // Empat sudut bodi diuji terhadap muka tembok, bukan titik tengah mobil: hidung dan buntut mobil yang miring
    // di tikungan berhenti tepat di tembok, tidak masuk ke dalamnya.
    let depth = 0;
    let inX = 0;
    let inZ = 0;
    let cornerX = 0;
    let cornerZ = 0;
    const { half } = p.body;
    for (let corner = 0; corner < 4; corner++) {
      const cx = corner & 1 ? half.x : -half.x;
      const cz = corner & 2 ? half.z : -half.z;
      const px = p.x + cos * cx + sin * cz;
      const pz = p.z - sin * cx + cos * cz;
      const wall = course.wallDepth(px, pz, i, wallHit);
      if (wall.depth > depth) {
        depth = wall.depth;
        inX = wall.nx;
        inZ = wall.nz;
        cornerX = px;
        cornerZ = pz;
      }
    }
    if (depth > 0) {
      // Arah menembus dinding (dunia) = normal muka tembok; arah keluar = kebalikannya.
      p.x -= inX * depth;
      p.z -= inZ * depth;
      const into = (sin * inX + cos * inZ) * Math.sign(p.v);
      // Sisi tembok terhadap arah lintasan: -1 kiri, 1 kanan.
      const side = Math.sign(inZ * course.tx[i] - inX * course.tz[i]) || 1;
      // Dorongan yang membawa mobil ke dinding dipantulkan.
      const kickInto = p.kickX * inX + p.kickZ * inZ;
      if (kickInto > 0) {
        p.kickX -= inX * kickInto * 1.3;
        p.kickZ -= inZ * kickInto * 1.3;
      }
      const speed = Math.abs(p.v);
      const hitSpeed = speed * Math.max(0, into) + Math.max(0, kickInto);
      const here = course.at(p.s, p.lane);
      const contactX = cornerX - inX * (depth + 0.05);
      const contactZ = cornerZ - inZ * (depth + 0.05);
      if (into > 0.02) {
        if (!touching || hitSpeed > 3.5) {
          // Benturan baru: sisa kecepatan = komponen sejajar dinding dikurangi gesekan saat menghantam,
          // mobil memantul menjauh, dan hidungnya terlempar sedikit keluar dari dinding.
          const along = Math.sqrt(Math.max(0, 1 - into * into));
          p.v *= Math.max(0.12, along - 0.4 * into);
          const bounce = Math.min(7.5, hitSpeed * 0.3);
          p.kickX -= inX * bounce;
          p.kickZ -= inZ * bounce;
          p.spin += side * Math.sign(p.v || 1) * Math.min(2.4, into * 2.6);
          jolt(p, side * into * 2.2, -side * Math.min(1.6, hitSpeed * 0.06), -Math.min(1.2, hitSpeed * 0.025));
          if (hitSpeed > 1.2) {
            impact(p, 'wall', hitSpeed / 22, contactX, here.y + 0.4, contactZ, -inX, -inZ, sin * p.v, cos * p.v, here.y);
            if (hitSpeed > 17) callSafety();
          }
        } else {
          // Menggesek dinding: kecepatan terkikis pelan.
          p.v *= 1 - dt * 0.7;
        }
        // Hidung mobil berputar sejajar muka tembok, cepat tapi tidak seketika.
        const track = course.heading[i];
        let along = Math.atan2(-inZ, inX);
        if (Math.cos(wrapAngle(along - track)) < 0) along += Math.PI;
        // Ujung pembatas yang hampir melintang: sejajarkan ke arah lintasan saja.
        if (Math.abs(wrapAngle(along - track)) > 1) along = track;
        const facing = Math.cos(wrapAngle(p.heading - track)) >= 0 ? 0 : Math.PI;
        p.heading += wrapAngle(along + facing - p.heading) * (1 - Math.exp(-dt * (12 + 45 * into)));
      }
      // Bodi bergesekan dengan dinding: percikan api terus keluar selama kontak di kecepatan tinggi.
      if (speed > 6 && Math.random() < dt * 40) {
        effects.sparks(contactX, here.y + 0.35, contactZ, -inX, -inZ, sin * p.v, cos * p.v, 0.1 + Math.min(0.3, (speed / top) * 0.35), here.y);
      }
      const moved = course.locate(p.x, p.z, i);
      p.index = moved.i;
      p.lane = moved.lateral;
      touching = true;
    } else touching = false;

    let moved = found.s - p.s;
    moved -= Math.round(moved / course.length) * course.length;
    p.progress += moved;
    p.s = found.s;
    const here = course.at(p.s, p.lane);
    pose(p, here.y, here.slope, clamp(-steer * p.v * 0.0006, -0.035, 0.035), here.bank);
  };

  /** Tabrakan pemain dengan lawan: dipisahkan, lalu tukar momentum seperti dua mobil bermassa sama
   *  (memantul sedikit, gesekan bodi saat bersenggolan), ditambah putaran dan guncangan bodi. */
  /** Lawan dengan lawan tidak boleh saling tembus (dulu hanya pemain yang bertabrakan): yang bersebelahan
   *  didorong ke lajurnya masing-masing, yang menempel di belakang mundur dan menyamakan kecepatan. */
  const separateRivals = () => {
    const WIDTH = 2.1;
    for (let a = 0; a < racers.length; a++) {
      const one = racers[a];
      if (one.you) continue;
      for (let b = a + 1; b < racers.length; b++) {
        const two = racers[b];
        if (two.you) continue;
        let gap = two.progress - one.progress;
        gap -= Math.round(gap / course.length) * course.length;
        const side = two.lane - one.lane;
        const overlapLong = spanOf(one, two) - Math.abs(gap);
        const overlapSide = WIDTH - Math.abs(side);
        if (overlapLong <= 0 || overlapSide <= 0) continue;
        if (overlapSide < overlapLong * 0.7) {
          const push = (overlapSide / 2) * (Math.sign(side) || 1);
          one.lane = clamp(one.lane - push, -(roomLeft(one.index) - 1), roomRight(one.index) - 1);
          two.lane = clamp(two.lane + push, -(roomLeft(two.index) - 1), roomRight(two.index) - 1);
          // Tidak terus menyerong ke arah mobil di sebelahnya.
          if (Math.sign(one.laneRate) === Math.sign(side)) one.laneRate *= 0.5;
          if (Math.sign(two.laneRate) === -Math.sign(side)) two.laneRate *= 0.5;
        } else {
          const front = gap > 0 ? two : one;
          const rear = gap > 0 ? one : two;
          rear.progress -= overlapLong;
          rear.s = ((rear.progress % course.length) + course.length) % course.length;
          rear.v = Math.min(rear.v, front.v);
        }
      }
    }
  };

  const collide = (dt: number) => {
    const sin = Math.sin(player.heading);
    const cos = Math.cos(player.heading);
    for (const other of safety ? [...racers, safety.car] : racers) {
      if (other.you) continue;
      const dx = other.x - player.x;
      const dz = other.z - player.z;
      const forward = dx * sin + dz * cos;
      const sideways = dx * cos - dz * sin; // positif = kiri pemain
      const overlapLong = spanOf(player, other) - Math.abs(forward);
      const overlapSide = 2.15 - Math.abs(sideways);
      if (overlapLong <= 0 || overlapSide <= 0) continue;
      // Normal kontak (dari pemain ke lawan) di sumbu yang tumpang-tindihnya paling kecil.
      const lateral = overlapSide < overlapLong * 0.7;
      let nx: number, nz: number, depth: number;
      if (lateral) {
        const away = Math.sign(sideways) || 1; // kiri pemain = (cos, -sin)
        nx = cos * away;
        nz = -sin * away;
        depth = overlapSide;
      } else {
        const ahead = Math.sign(forward) || 1;
        nx = sin * ahead;
        nz = cos * ahead;
        depth = overlapLong;
      }
      // Pisahkan: separuh pemain mundur, separuh lawan bergeser (lajur & jarak tempuhnya).
      player.x -= nx * depth * 0.5;
      player.z -= nz * depth * 0.5;
      const otx = course.tx[other.index];
      const otz = course.tz[other.index];
      const shove = depth * 0.5;
      // Safety car yang parkir berada di luar aspal: batasnya tembok.
      const edgeLeft = other === safety?.car ? course.wallLeft[other.index] - 0.8 : roomLeft(other.index) - 1;
      const edgeRight = other === safety?.car ? course.wallRight[other.index] - 0.8 : roomRight(other.index) - 1;
      other.lane = clamp(other.lane + (nx * -otz + nz * otx) * shove, -edgeLeft, edgeRight);
      other.progress += (nx * otx + nz * otz) * shove;

      // Kecepatan relatif di titik kontak.
      const pvx = sin * player.v + player.kickX;
      const pvz = cos * player.v + player.kickZ;
      const ovx = Math.sin(other.heading) * other.v;
      const ovz = Math.cos(other.heading) * other.v;
      const rx = pvx - ovx;
      const rz = pvz - ovz;
      const closing = rx * nx + rz * nz;
      // Gesekan bodi saat bersenggolan (komponen sejajar permukaan kontak).
      const tx = rx - nx * closing;
      const tz = rz - nz * closing;
      const sliding = Math.hypot(tx, tz);
      const contactX = player.x + dx * 0.5;
      const contactZ = player.z + dz * 0.5;
      const ground = course.at(player.s, player.lane).y;
      if (closing > 0.05) {
        const j = (1.25 * closing) / 2; // massa sama, koefisien pantul 0,25
        // Senggolan depan-belakang hampir tanpa gesekan menyamping: mobil tidak terdorong miring keluar jalur.
        const friction = sliding > 0.01 ? Math.min((lateral ? 0.35 : 0.1) * j, sliding / 2) / sliding : 0;
        // Perubahan kecepatan pemain: -n·j - t·gesekan; lawan kebalikannya.
        const ix = nx * j + tx * friction;
        const iz = nz * j + tz * friction;
        const alongPlayer = -(ix * sin + iz * cos);
        player.v += alongPlayer;
        player.kickX += -ix - sin * alongPlayer;
        player.kickZ += -iz - cos * alongPlayer;
        other.v = Math.max(0, other.v + ix * otx + iz * otz);
        other.laneRate = clamp(other.laneRate + ix * -otz + iz * otx, -7, 7);
        // Putaran akibat benturan di luar titik tengah (lengan = setengah jarak antar pusat).
        const torque = (dz * 0.5 * -ix - dx * 0.5 * -iz) / 2.2;
        // Putaran dibuat kecil: disenggol di ekor (lawan dari belakang) hampir tidak memutar mobil pemain,
        // senggolan samping hanya menggeser sedikit arah, tidak membuat mobil oleng/belok sendiri.
        const turn = forward < 0 ? 0.03 : lateral ? 0.08 : 0.05;
        player.spin = clamp(player.spin + torque * turn, -0.6, 0.6);
        const strength = closing / 16;
        jolt(player, torque * 0.12, (lateral ? -Math.sign(sideways) : 0) * Math.min(1.2, closing * 0.08), lateral ? 0 : -Math.sign(forward) * Math.min(1, closing * 0.05));
        jolt(other, -torque * 0.2, (lateral ? Math.sign(sideways) : 0) * Math.min(1.2, closing * 0.08), lateral ? 0 : Math.sign(forward) * Math.min(1, closing * 0.05));
        if (closing > 1) {
          impact(player, 'car', strength, contactX, ground + 0.45, contactZ, -nx, -nz, (pvx + ovx) / 2, (pvz + ovz) / 2, ground);
          if (closing > 14) callSafety();
          if (strength > 0.3) effects.debris(contactX, ground + 0.4, contactZ, ovx, ovz, strength * 0.7, ground, other.paint);
        }
      }
      // Bodi bergesekan sambil melaju: percikan dan sedikit perlambatan.
      if (lateral && sliding > 2.5 && Math.random() < dt * 30) {
        effects.sparks(contactX, ground + 0.4, contactZ, -nx, -nz, (pvx + ovx) / 2, (pvz + ovz) / 2, Math.min(0.3, 0.08 + sliding / 40), ground);
      }
    }
  };

  /** Tabrakan besar: safety car keluar, bila balapan masih cukup panjang untuk dilanjutkan sesudahnya. */
  const callSafety = () => {
    if (!safety || !safetyOn || phase !== 'racing' || neutral() || raceTime < Math.max(14, safetyNext) || safetyRuns >= 3) return;
    const leader = ordered()[0];
    if (goal() - leader.progress < course.length * 0.5 + 1900) return;
    if (!safety.deploy(leader.s, player.s)) return;
    safetyRuns++;
    safetyGreen = safetyTime = 0;
    startLights.set('yellow', 5);
    audio.beep(520, 0.35);
  };
  const driveSafety = (dt: number) => {
    if (!safety) return;
    const { car } = safety;
    // Melaju begitu lampu merah pertama menyala, sehingga lintasan kosong saat lampu hijau.
    if (car.state === 'grid' && phase === 'countdown' && tour <= 0 && countdown > 1.2) safety.leave();
    let follower = Infinity;
    for (const racer of racers) {
      let gap = car.progress - racer.progress;
      gap -= Math.floor(gap / course.length) * course.length;
      follower = Math.min(follower, gap);
    }
    if (car.state === 'out') {
      safetyTime += dt;
      const ending = goal() - ordered()[0].progress < 1300;
      if (car.led > Math.min(course.length * 0.38, 1900) || safetyTime > 75 || ending) safety.recall();
    }
    const before = car.state;
    const p = safety.update(dt, follower, lineLane);
    // Sudah keluar dari aspal: lintasan bebas, balapan dilanjutkan.
    if (car.state === 'in' && !safety.onRoad()) {
      car.state = 'leaving';
      safetyGreen = 3.2;
      safetyNext = raceTime + 60;
      startLights.set('green');
      audio.beep(880, 0.5);
    } else if (before === 'in' && car.state === 'parked') safetyGreen = 3.2;
    if (safetyGreen > 0) {
      safetyGreen -= dt;
      if (safetyGreen <= 0) startLights.set('off');
    }
    pose(car, p.y, p.slope, 0, p.bank);
  };

  const place = () => {
    racers.forEach((racer, index) => {
      // Pemain selalu start paling belakang.
      const slot = racer.you ? racers.length - 1 : index;
      // Kotak grid bercat di model bila ada; jika tidak, grid selang-seling 8 m.
      const boxes = courseData.grid ?? [];
      const box = boxes[slot];
      // Grid lebih panjang dari kotak bercat: lanjut di belakang kotak terakhir dengan jarak yang sama.
      // Lajur selang-seling: slot ke-k di belakang mengikuti kotak dua slot sebelumnya (lajur sama), mundur 2 jarak.
      const n = boxes.length;
      const extra = slot - n + 1;
      const pitch = n > 1 ? (boxes[0].s - boxes[n - 1].s) / (n - 1) : 8;
      const ref = n > 1 ? boxes[n - 2 + ((extra - 1) % 2)] : boxes[0];
      racer.progress = box ? box.s : ref ? ref.s - (n > 1 ? 2 * pitch * Math.ceil(extra / 2) : extra * 9) : -5 - slot * 8 - 2.4;
      racer.s = course.length + racer.progress;
      racer.lane = box ? box.lane : ref ? (n > 1 ? ref.lane : extra % 2 ? -ref.lane : ref.lane) : slot % 2 ? -3 : 3;
      racer.gridLane = racer.lane;
      racer.marks = [];
      racer.passSide = 0;
      racer.clearTime = 0;
      const p = course.at(racer.s, racer.lane);
      Object.assign(racer, {
        x: p.x, z: p.z, heading: p.heading, index: p.i, v: 0, laneRate: 0, laps: 0, lapStart: 0, best: null, finish: null,
        gear: 1, throttle: 0, lastV: 0, accel: 0, lastHeading: p.heading, wheelAngle: 0,
        kickX: 0, kickZ: 0, spin: 0, joltYaw: 0, joltYawV: 0, joltRoll: 0, joltRollV: 0, joltPitch: 0, joltPitchV: 0,
      });
      racer.delay = 0.12 + Math.random() * 0.3;
      pose(racer, p.y, p.slope, 0, p.bank);
    });
    if (safety) {
      safety.reset(Math.max(...racers.map(racer => racer.progress)));
      const p = course.at(safety.car.s, safety.car.lane);
      pose(safety.car, p.y, p.slope, 0, p.bank);
    }
    safetyNext = safetyGreen = safetyTime = safetyRuns = 0;
    cameraHeading = player.heading;
    shake = 0;
    effects.clear();
    flames.clear();
    for (const racer of racers) Object.assign(racer, { braking: 0, brakeHeat: 0, crackle: 0, armed: true });
    rain?.clear();
    phase = 'countdown';
    countdown = 0;
    introReady = false;
    lights = 0;
    lightColor = 'off';
    startLights.set('off');
    hold = 0.6 + Math.random() * 1.2;
    raceTime = 0;
    steer = 0;
    results = null;
    paused = false;
  };

  const ordered = () =>
    [...racers].sort((a, b) =>
      a.finish !== null || b.finish !== null ? (a.finish ?? Infinity) - (b.finish ?? Infinity) : b.progress - a.progress);

  const goal = () => options.laps * course.length;

  const step = (dt: number) => {
    // Mesin hidup sejak di grid: konteks audio yang masih tertahan aturan autoplay dinyalakan tanpa menunggu gas
    // (murah: hanya memanggil resume() bila konteksnya belum berjalan).
    if (tour <= 0 && !paused) audio.resume();
    driveSafety(dt);
    if (phase === 'countdown') {
      if (tour > 0) {
        tour = Math.max(0, tour - dt);
        return;
      }
      countdown += dt;
      // Merah menyala satu per satu, lalu semua kuning (siap), lalu hijau = mulai.
      const next = clamp(Math.floor((countdown - 1.4) / 0.85) + 1, 0, 5);
      if (next > lights) {
        lights = next;
        lightColor = 'red';
        audio.beep(440);
      }
      const ready = 1.4 + 5 * 0.85;
      if (countdown > ready && lightColor === 'red') {
        lightColor = 'yellow';
        audio.beep(560, 0.25);
      }
      if (countdown > ready + hold) {
        phase = 'racing';
        lightColor = 'green';
        audio.beep(880, 0.5);
      }
      startLights.set(lightColor, lights);
      return;
    }
    if (lightColor === 'green' && raceTime > 3) {
      lightColor = 'off';
      lights = 0;
      startLights.set('off');
    }
    raceTime += dt;
    for (const racer of racers) {
      if (racer.you && phase === 'racing') drivePlayer(dt);
      else if (racer.you) drive(racer, dt, 0.55);
      else if (raceTime > racer.delay) {
        // Lawan sedikit menyesuaikan diri agar persaingan tetap rapat.
        const gap = clamp((player.progress - racer.progress) / 2500, -0.05, 0.045);
        drive(racer, dt, racer.finish === null ? 1 + gap : 0.55);
      }
    }
    if (phase === 'racing') {
      separateRivals();
      collide(dt);
    }
    markTimes();

    for (const racer of racers) {
      if (racer.finish !== null || racer.progress < (racer.laps + 1) * course.length) continue;
      const lapTime = raceTime - racer.lapStart;
      racer.laps++;
      racer.lapStart = raceTime;
      racer.best = racer.best === null ? lapTime : Math.min(racer.best, lapTime);
      if (racer.laps >= options.laps) {
        racer.finish = raceTime;
        if (racer.you) {
          phase = 'finished';
          audio.beep(660, 0.6);
          player.lane = clamp(player.lane, -(roomLeft(player.index) - 1.3), roomRight(player.index) - 1.3);
        }
      }
    }
    if (phase === 'finished') {
      // Waktu pembalap yang belum finis diperkirakan dari kecepatan rata-ratanya.
      results = racers
        .map(racer => ({
          driver: racer.driver,
          driverId: racer.driverId,
          car: racer.car,
          you: racer.you,
          time: racer.finish ?? raceTime + (goal() - racer.progress) / Math.max(20, racer.progress / raceTime),
        }))
        .sort((a, b) => a.time - b.time);
    }
  };

  /* ---------- Kamera ---------- */
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  // Tur pembuka dan peralihan ke kamera balap: titik awal peralihan diambil dari bingkai terakhir tur.
  const tourEye = new THREE.Vector3();
  const tourLook = new THREE.Vector3();
  const tourPoint = new THREE.Vector3();
  const introEye = new THREE.Vector3();
  const introLook = new THREE.Vector3();
  const chaseEye = new THREE.Vector3();
  // Lihat sekeliling: klik-tahan lalu geser mouse/jari di layar memutar kamera mengelilingi mobil, sampai ke depan mobil. Dilepas, kamera kembali pelan ke belakang mobil.
  // Kamera pengemudi hanya menoleh ke kiri dan kanan (sampai jendela samping), seperti kepala orang yang duduk.
  const POV_TURN = 1.4;
  const look360 = { yaw: 0, pitch: 0, dragging: false, x: 0, y: 0, id: -1, idle: 0 };
  const chaseLook = new THREE.Vector3();
  let tourStarted = false;
  let introReady = false;
  /** Rata-rata beberapa titik lintasan di sekitar jarak s: jalur kamera halus, tidak ikut patah di chicane. */
  const smoothTrackPoint = (target: any, distance: number, spread: number) => {
    target.set(0, 0, 0);
    for (let k = -2; k <= 2; k++) {
      const p = course.at(distance + k * spread);
      target.x += p.x; target.y += p.y; target.z += p.z;
    }
    return target.multiplyScalar(1 / 5);
  };
  // Arah pandang POV di ruang mobil: lurus ke depan, sedikit menunduk ke jalan.
  const POV_LOOK = new THREE.Vector3(0, -0.4, 10);
  let pov = false;
  let sinceRear = 99; // bingkai sejak kaca spion terakhir digambar
  const setNear = (near: number) => {
    if (camera.near === near) return;
    camera.near = near;
    camera.updateProjectionMatrix();
  };

  /**
   * Kamera di belakang mobil tidak pernah masuk ke balik tembok: di tikungan rapat (sirkuit jalan raya) ia digeser ke
   * dalam lintasan. Hanya titik lintasan di dekat mobil yang diperiksa, supaya ruas di sebelahnya tidak ikut terbaca.
   */
  const camShift = { x: 0, z: 0 };
  const keepInside = (dt: number) => {
    const reach = Math.ceil(Math.hypot(eye.x - player.x, eye.z - player.z) / course.step) + 3;
    let best = Infinity;
    let i = player.index;
    for (let k = -reach; k <= reach; k++) {
      const j = course.wrap(player.index + k);
      const d = (course.x[j] - eye.x) ** 2 + (course.z[j] - eye.z) ** 2;
      if (d < best) { best = d; i = j; }
    }
    const lane = -(eye.x - course.x[i]) * course.tz[i] + (eye.z - course.z[i]) * course.tx[i];
    // Tembok tersempit di sekitar kamera, supaya pandangan ke mobil juga tidak terpotong ujung pembatas.
    const walls = lane < 0 ? course.wallLeft : course.wallRight;
    let room = Infinity;
    for (let k = -2; k <= 2; k++) room = Math.min(room, walls[course.wrap(i + k)]);
    const over = Math.max(0, Math.abs(lane) - Math.max(1, room - 0.55)) * Math.sign(lane);
    const wantX = over * course.tz[i];
    const wantZ = -over * course.tx[i];
    // Masuk ke dalam dengan cepat, kembali ke tempat semula dengan lembut.
    const ease = 1 - Math.exp(-dt * (Math.hypot(wantX, wantZ) > Math.hypot(camShift.x, camShift.z) ? 22 : 5));
    camShift.x += (wantX - camShift.x) * ease;
    camShift.z += (wantZ - camShift.z) * ease;
    eye.x += camShift.x;
    eye.z += camShift.z;
  };

  // Kamera dekat: jarak ke bumper belakang sama untuk semua mobil.
  const chase = 5.2 + (player.body.length - CAR_LENGTH) / 2;
  const moveCamera = (dt: number) => {
    const car = player.body.group.position;
    const speed = Math.min(1, Math.abs(player.v) / top);
    cameraHeading += wrapAngle(player.heading - cameraHeading) * (1 - Math.exp(-dt * 7));
    const sin = Math.sin(cameraHeading);
    const cos = Math.cos(cameraHeading);
    const slope = clamp(course.at(player.s).slope, -0.2, 0.2);
    const touring = phase === 'countdown' && tour > 0;
    const intro = phase === 'countdown' && (touring || countdown < 3.2);
    const povNow = cameraMode === POV && !intro && playerDriverModel !== null;
    // Kamera kap berada di kepala driver: sembunyikan driver pemain agar tidak menghalangi.
    // Kamera POV ada di dalam helm: hanya kepalanya yang disembunyikan, badan dan tangan di setir tetap tampak.
    if (playerSeated) {
      playerSeated.visible = povNow || (showDrivers && (intro || cameraMode !== 2));
      if (povNow !== pov) {
        playerDriverModel!.setPov(povNow);
        dashboard?.show(povNow);
        mirrors?.show(povNow);
        sinceRear = 99;
        // Cahaya kabin: interior yang teduh tetap terbaca dari kursi pengemudi.
        arena.surface.uniforms.surfCabin.value = povNow ? 1 : 0;
        povGlass.forEach(({ part, normal, clear }) => { part.material = povNow ? clear : normal; });
      }
    }
    pov = povNow;
    // Setir dan tangan: kemudi ke kiri (steer positif) = setir berputar berlawanan jarum jam dilihat driver.
    const wheelAngle = intro ? 0 : -steer * steerLock;
    playerSteering?.set(wheelAngle);
    playerDriverModel?.steer(wheelAngle);
    audio.setView(cameraMode === POV && !intro);
    let fov = 60 + speed * 18;
    if (touring) {
      // Tur pembuka: terbang satu putaran penuh di atas lintasan, menatap jalan di depan, lalu berakhir
      // tinggi di belakang grid. Pelan di awal dan akhir, cepat di tengah.
      const u = 1 - tour / TOUR_TIME;
      const ease = u * u * (3 - 2 * u);
      const along = player.s - 70 + ease * course.length;
      const height = 26 + 22 * Math.sin(Math.PI * u);
      smoothTrackPoint(tourPoint, along, 22);
      chaseEye.set(tourPoint.x, tourPoint.y + height, tourPoint.z);
      smoothTrackPoint(tourPoint, along + 150, 30);
      chaseLook.copy(tourPoint);
      if (!tourStarted) {
        tourStarted = true;
        tourEye.copy(chaseEye);
        tourLook.copy(chaseLook);
      }
      // Diredam sedikit agar gerakan kamera mulus seperti drone.
      tourEye.lerp(chaseEye, 1 - Math.exp(-dt * 5));
      tourLook.lerp(chaseLook, 1 - Math.exp(-dt * 3));
      eye.copy(tourEye);
      look.copy(tourLook);
      introEye.copy(eye);
      introLook.copy(look);
      introReady = true;
      fov = 58;
    } else if (phase === 'countdown' && countdown < 3.2) {
      // Turun dari udara ke belakang mobil pemain (tanpa lompatan), selesai tepat sebelum lampu merah penuh.
      if (!introReady) {
        introEye.set(car.x - sin * 30, car.y + 16, car.z - cos * 30);
        introLook.set(car.x + sin * 10, car.y, car.z + cos * 10);
        introReady = true;
      }
      const t = countdown / 3.2;
      const ease = t * t * t * (t * (t * 6 - 15) + 10);
      chaseEye.set(car.x - sin * chase, car.y + 1.9 - slope * 3, car.z - cos * chase);
      chaseLook.set(car.x + sin * 6, car.y + 0.85 + slope * 6, car.z + cos * 6);
      eye.lerpVectors(introEye, chaseEye, ease);
      look.lerpVectors(introLook, chaseLook, ease);
      fov = 58 + 2 * ease;
    } else if (cameraMode === 2) {
      const h = player.body.height;
      eye.set(car.x + Math.sin(player.heading) * 0.45, car.y + h * 1.02 + 0.08, car.z + Math.cos(player.heading) * 0.45);
      look.set(eye.x + Math.sin(player.heading) * 30, eye.y - 2.4 + slope * 30, eye.z + Math.cos(player.heading) * 30);
      fov = 68 + speed * 16;
    } else if (cameraMode === 3) {
      eye.set(car.x - sin * 20, car.y + 30, car.z - cos * 20);
      look.set(car.x + sin * 8, car.y, car.z + cos * 8);
      fov = 55;
    } else if (povNow) {
      // Mata driver di kabin mobil: ikut miring/menanjak bersama mobil, sedikit menunduk ke jalan.
      const group = player.body.group;
      group.updateMatrixWorld(true);
      playerDriverModel!.eye(eye);
      look.copy(eye).add(POV_LOOK);
      group.localToWorld(eye);
      group.localToWorld(look);
      up.set(0, 1, 0).applyQuaternion(group.quaternion);
      // Cukup lebar supaya kedua kaca spion masuk layar (mobil formula dan prototipe).
      fov = Math.max(72 + speed * 8, Math.min(83, (Math.atan((mirrors?.reach ?? 0) / camera.aspect) * 360) / Math.PI));
    } else if (cameraMode === POV) {
      const h = player.body.height;
      eye.set(car.x + sin * 0.22, car.y + h * 0.76, car.z + cos * 0.22);
      look.set(eye.x + sin * 120, eye.y - 1.2 + slope * 120, eye.z + cos * 120);
      fov = 76 + speed * 5;
    } else if (cameraMode === SIDE) {
      // Dari samping pintu driver, serong ke depan: driver memegang setir terlihat lewat jendela, jalan tetap tampak.
      const h = player.body.height;
      const group = player.body.group;
      group.updateMatrixWorld(true);
      const side = (playerSeated?.position.x ?? 0) < -0.02 ? -1 : 1;
      group.localToWorld(eye.set(side * 2.4, h * 1.08, -0.4));
      group.localToWorld(look.set(side * 0.3, h * 0.66, 1.45));
      fov = 64 + speed * 5;
    } else {
      const distance = cameraMode === 1 ? 13 : chase;
      const height = cameraMode === 1 ? 5 : 1.9;
      eye.set(car.x - sin * distance, car.y + height - slope * distance * 0.6, car.z - cos * distance);
      look.set(car.x + sin * 6, car.y + 0.85 + slope * 6, car.z + cos * 6);
    }
    if (cameraMode === POV) {
      look360.yaw = clamp(look360.yaw, -POV_TURN, POV_TURN);
      look360.pitch = 0;
    }
    if (!look360.dragging) {
      look360.idle += dt;
      if (look360.idle > 0.5) {
        const back = 1 - Math.exp(-dt * 3.2);
        look360.yaw -= wrapAngle(look360.yaw) * back;
        look360.pitch -= look360.pitch * back;
      }
    }
    if (!intro && (Math.abs(look360.yaw) > 0.002 || Math.abs(look360.pitch) > 0.002)) {
      const ys = Math.sin(look360.yaw);
      const yc = Math.cos(look360.yaw);
      if (cameraMode === 2 || cameraMode === POV) {
        // Di kabin: kepala menoleh (pandangan berputar di sekitar mata).
        const dx = look.x - eye.x;
        const dz = look.z - eye.z;
        const flat = Math.hypot(dx, dz);
        look.x = eye.x + dx * yc + dz * ys;
        look.z = eye.z - dx * ys + dz * yc;
        look.y += look360.pitch * flat;
      } else {
        // Di luar: kamera mengorbit mobil; makin jauh diputar, makin menatap mobil.
        const cx = car.x;
        const cy = car.y + 0.8;
        const cz = car.z;
        const ex = eye.x - cx;
        const ez = eye.z - cz;
        const reach = Math.hypot(ex, ez);
        eye.x = cx + ex * yc + ez * ys;
        eye.z = cz - ex * ys + ez * yc;
        eye.y += look360.pitch * reach;
        const focus = Math.min(1, Math.abs(wrapAngle(look360.yaw)) / 0.9 + Math.max(0, look360.pitch));
        const lx = look.x - cx;
        const lz = look.z - cz;
        look.x = cx + lx * yc + lz * ys;
        look.z = cz - lx * ys + lz * yc;
        look.x += (cx - look.x) * focus;
        look.y += (cy - look.y) * focus;
        look.z += (cz - look.z) * focus;
      }
    }
    if (!intro && (cameraMode < 2 || cameraMode === SIDE)) keepInside(dt);
    // Rapat ke tembok: kamera samping naik melewati mobil, bukan masuk ke bodinya.
    if (!intro && cameraMode === SIDE) eye.y += Math.hypot(camShift.x, camShift.z) * 0.75;
    // Guncangan kamera setelah benturan: getaran halus (gabungan beberapa gelombang, bukan acak kasar)
    // yang cepat mereda. Di kabin kepala yang terhentak, jadi arah pandang ikut bergoyang.
    if (shake > 0.004 && !intro && cameraMode !== 3) {
      const inside = povNow || cameraMode === 2 || cameraMode === POV;
      const amount = Math.pow(shake, 1.5) * (inside ? 0.06 : 0.28);
      const t = time;
      const ox = (Math.sin(t * 53) + 0.6 * Math.sin(t * 89 + 1.3)) * amount;
      const oy = (Math.sin(t * 61 + 0.7) + 0.5 * Math.sin(t * 97 + 2.1)) * amount;
      const oz = Math.sin(t * 71 + 2.4) * amount * 0.6;
      eye.x += ox; eye.y += oy; eye.z += oz;
      if (inside) { look.x += ox * 14; look.y += oy * 10; look.z += oz * 14; }
    }
    shake *= Math.exp(-dt * 5.5);
    // Kabin dekat sekali dengan mata: bidang potong dekat diperkecil hanya di kamera POV.
    setNear(povNow ? 0.1 : 0.4);
    if (!povNow) up.set(0, 1, 0);
    camera.up.copy(up);
    camera.position.copy(eye);
    camera.lookAt(look);
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  };

  /* ---------- Mengerem: letupan dan api knalpot, percikan dasar mobil Formula, cakram rem membara ---------- */
  const brakeEffects = (racer: Racer, slot: number, speed: number, rpm: number, downshift: boolean, driving: boolean, dt: number) => {
    const force = phase === 'countdown' ? 0 : driving ? playerBrake : clamp((-racer.accel - 6) / 14, 0, 1);
    racer.braking += (force - racer.braking) * Math.min(1, dt * 14);
    // Rem karbon: panas naik cepat di kecepatan tinggi, lalu mendingin perlahan oleh angin.
    const heating = racer.braking * Math.min(1, speed / 55) * 2.1;
    racer.brakeHeat = clamp(racer.brakeHeat + (heating * (1 - racer.brakeHeat) - racer.brakeHeat * (0.22 + speed * 0.006)) * dt, 0, 1);

    const at = racer.body.group.position;
    const away = racer.you ? 0 : at.distanceTo(camera.position);
    if (away > 110 || !racer.body.group.visible) {
      racer.crackle = 0;
      return;
    }
    racer.body.wheels.heat(away < 60 ? racer.brakeHeat : 0);

    if (racer.braking < 0.15) racer.armed = true;
    if (racer.pops > 0) {
      // Rem diinjak saat putaran tinggi: letupan pertama langsung, disusul letupan kecil yang merapat lalu habis.
      // Tiap turun gigi memicu letupan lagi.
      if (racer.armed && racer.braking > 0.4 && speed > 14 && rpm > 0.34) {
        racer.armed = false;
        racer.crackle = Math.min(1, 0.5 + rpm * 0.6);
        racer.nextPop = 0;
      } else if (downshift && racer.braking > 0.3 && speed > 9) {
        racer.crackle = Math.max(racer.crackle, 0.75);
        racer.nextPop = Math.min(racer.nextPop, 0.03);
      }
      if (racer.crackle > 0.14 && racer.braking > 0.12) {
        racer.nextPop -= dt;
        if (racer.nextPop <= 0) {
          const strength = clamp(racer.crackle * (0.35 + 0.65 * racer.pops) * (0.55 + Math.random() * 0.6), 0, 1);
          // Rentetan rapat 3-6 letupan, jeda sebentar, lalu rentetan berikutnya: "brap... brap-brap".
          racer.nextPop = Math.random() < 0.78 ? 0.032 + Math.random() * 0.03 : 0.13 + Math.random() * 0.12;
          if (racer.you) racer.voice.pop(strength);
          else {
            const dx = racer.x - player.x;
            const dz = racer.z - player.z;
            const distance = Math.hypot(dx, dz);
            const near = clamp(1 - distance / HEARING, 0, 1);
            const right = -dx * Math.cos(cameraHeading) + dz * Math.sin(cameraHeading);
            racer.voice.pop(strength, 0.5 * near * near, (0.8 * right) / Math.max(distance, 8));
          }
          // Letupan kecil cukup terdengar; yang besar menyemburkan api.
          if (strength > 0.26) flames.fire(slot, clamp(0.25 + strength * 0.85, 0, 1));
        }
        racer.crackle *= Math.exp(-dt * 1.15);
      } else racer.crackle = 0;
    }

    // Formula: hidung menukik, papan titanium di dasar mobil menggesek aspal dan menyemburkan ekor percikan.
    if (racer.formula && racer.braking > 0.35 && speed > 24 && !(racer.you && offroad)) {
      const press = clamp((speed - 20) / 40, 0, 1) * racer.braking;
      // Mobil memantul: percikan datang bergelombang, bukan ajeg.
      const bounce = Math.max(0, 0.45 + 0.75 * Math.sin(time * 31 + slot * 2) * Math.sin(time * 12.7 + slot));
      racer.skid += press * bounce * dt * (away < 45 ? 520 : 200) * (rainy ? 0.4 : 1);
      const count = Math.floor(racer.skid);
      if (count > 0) {
        racer.skid -= count;
        const sin = Math.sin(racer.heading), cos = Math.cos(racer.heading);
        effects.skid(at.x - sin * 1.35, at.y, at.z - cos * 1.35, sin, cos, racer.v, Math.min(count, 24));
      }
    }
  };

  /* ---------- Debu, kerikil, dan rumput yang terlempar ban di luar lintasan ---------- */
  const throwDirt = (racer: (typeof racers)[number], slot: number, speed: number, dt: number) => {
    const { i } = course.indexAt(racer.s);
    if (speed < 4 || !grass || (racer.lane < 0 ? -racer.lane < course.roadLeft[i] - 1.4 : racer.lane < course.roadRight[i] - 1.4)) return;
    const at = racer.body.group.position;
    if (Math.hypot(at.x - camera.position.x, at.z - camera.position.z) > 120) return;
    racer.dirt += dt * clamp(speed / 22, 0.3, 1) * (touchDevice ? 26 : 46);
    const sin = Math.sin(racer.heading), cos = Math.cos(racer.heading);
    while (racer.dirt >= 1) {
      racer.dirt--;
      // Kedua ban belakang bergantian; masing-masing melihat tanah di bawahnya sendiri.
      const side = (racer.dirtSide = -racer.dirtSide) * 0.85;
      const x = at.x - sin * 1.3 + cos * side, z = at.z - cos * 1.3 - sin * side;
      const ground = grass.kindAt(x, z);
      if (ground) effects.dirt(x, at.y, z, sin * racer.v, cos * racer.v, ground === 'kerikil', rainy, clamp(speed / 40, 0.2, 1));
    }
  };

  /* ---------- Putaran roda dan suara mesin ---------- */
  const animateCars = (dt: number) => {
    if (dt <= 0) return;
    racers.forEach((racer, slot) => {
      // Lawan yang jauh dari kamera (beberapa piksel saja) tidak digambar: grid besar tetap ringan.
      if (!racer.you) {
        const distance = Math.hypot(racer.x - camera.position.x, racer.z - camera.position.z);
        const far = distance > FAR_CAR;
        racer.body.group.visible = !far;
        const detailed = distance < detailFar;
        if (detailed !== racer.body.detailed) {
          racer.body.detailed = detailed;
          for (const part of racer.body.details) part.visible = detailed;
        }
        if (racer.body.pilot) racer.body.pilot.visible = distance < DRIVER_FAR;
        if (far) {
          racer.lastV = racer.v;
          racer.lastHeading = racer.heading;
        }
      }
      const speed = Math.abs(racer.v);
      const driving = racer.you && phase !== 'finished';

      // Roda depan: pemain mengikuti setir, lawan mengikuti perubahan arahnya.
      const turned = wrapAngle(racer.heading - racer.lastHeading);
      const angle = driving ? steer * (0.36 - 0.2 * Math.min(1, speed / top)) : Math.atan((WHEELBASE * turned) / (Math.max(speed, 5) * dt));
      racer.wheelAngle += (clamp(angle, -0.36, 0.36) - racer.wheelAngle) * Math.min(1, dt * 9);
      if (racer.body.group.visible) racer.body.wheels.update(racer.v, racer.wheelAngle, racer.body.scale, dt);

      // Guncangan bodi setelah benturan: pegas teredam (w0 = 14 rad/s, redaman 0,3) yang kembali ke semula.
      racer.joltYawV += (-196 * racer.joltYaw - 8.4 * racer.joltYawV) * dt;
      racer.joltYaw = clamp(racer.joltYaw + racer.joltYawV * dt, -0.28, 0.28);
      racer.joltRollV += (-196 * racer.joltRoll - 8.4 * racer.joltRollV) * dt;
      racer.joltRoll = clamp(racer.joltRoll + racer.joltRollV * dt, -0.2, 0.2);
      racer.joltPitchV += (-196 * racer.joltPitch - 8.4 * racer.joltPitchV) * dt;
      racer.joltPitch = clamp(racer.joltPitch + racer.joltPitchV * dt, -0.15, 0.15);

      // Gas mobil yang dikemudikan komputer (lawan, dan mobil pemain setelah finis) ditebak dari percepatannya.
      // Percepatan dihaluskan dan gasnya bertingkat: dulu nilainya 0/1 per bingkai, jadi saat mobil melambat pelan
      // gas berkedip-kedip tiap bingkai dan suara mesin terdengar putus-putus/rusak (paling jelas setelah finis).
      racer.accel += ((racer.v - racer.lastV) / Math.max(dt, 1e-3) - racer.accel) * Math.min(1, dt * 3);
      const pushing = speed > 1 ? clamp((racer.accel + 1.2) / 3.5, 0, 1) : 0;
      const wanted = driving ? (phase === 'racing' ? playerGas : revving() && !input.brake && !padBrake ? 1 : 0) : pushing;
      racer.throttle += (wanted - racer.throttle) * Math.min(1, dt * (driving ? 12 : 2.5));
      racer.lastV = racer.v;
      racer.lastHeading = racer.heading;

      // Gigi turun sedikit di bawah batas naiknya, supaya tidak bolak-balik di satu kecepatan.
      const gearSize = top / GEARS;
      let gear = Math.min(GEARS, 1 + Math.floor(speed / gearSize));
      if (gear === racer.gear - 1 && speed > gear * gearSize * 0.95) gear = racer.gear;
      const downshift = gear < racer.gear;
      if (gear !== racer.gear) {
        racer.voice.shift(gear > racer.gear);
        racer.gear = gear;
      }
      // Gigi teratas lebih panjang: kecepatan puncak dicapai sedikit di bawah garis merah,
      // jadi pembatas putaran tidak meraung terus di trek lurus.
      let rpm = gear === GEARS
        ? Math.min(0.96, speed / (top * 1.13))
        : Math.max(0.08, speed / (gear * gearSize));
      // Kopling selip: mesin sudah meraung sebelum mobilnya melaju.
      if (gear === 1) rpm = Math.max(rpm, 0.08 + racer.throttle * (phase === 'countdown' ? 0.67 : 0.42));
      // Di grid (sejak lampu start mulai, setelah tur pembuka) semua mesin hidup: langsam tinggi dan sesekali
      // digeber seperti grid sungguhan. Langsam biasa (~1000 rpm) bernada terlalu rendah untuk speaker laptop/HP,
      // jadi dulu mesin baru terdengar setelah digas.
      let voiceGas = racer.throttle;
      if (phase === 'countdown' && tour <= 0) {
        const blip = racer.you ? 0 : Math.max(0, Math.sin(time * (1.7 + (slot % 5) * 0.31) + slot * 2.3)) ** 8 * 0.32;
        rpm = Math.max(rpm, 0.2 + blip + 0.015 * Math.sin(time * 9 + slot));
        voiceGas = Math.max(voiceGas, 0.32 + blip * 1.5);
      }

      brakeEffects(racer, slot, speed, rpm, downshift, driving, dt);
      if (phase === 'racing' || phase === 'finished') throwDirt(racer, slot, speed, dt);
      if (racer.you) {
        racer.voice.set(rpm, voiceGas);
        const racing = phase === 'racing';
        audio.road({
          speed: speed / top,
          slip: racing ? tyreSlip : 0,
          offroad: racing && offroad && speed > 2,
          scrape: racing && touching ? Math.min(1, speed / 30) : 0,
        });
      }
      else {
        const dx = racer.x - player.x;
        const dz = racer.z - player.z;
        const distance = Math.hypot(dx, dz);
        const near = clamp(1 - distance / HEARING, 0, 1);
        const right = -dx * Math.cos(cameraHeading) + dz * Math.sin(cameraHeading);
        racer.voice.set(rpm, voiceGas, 0.5 * near * near, (0.8 * right) / Math.max(distance, 8));
      }
    });
  };

  const animateSafety = (dt: number) => {
    if (!safety || dt <= 0) return;
    const { car } = safety;
    safety.animate(dt, Math.hypot(car.x - camera.position.x, car.z - camera.position.z), { far: FAR_CAR, detail: detailFar, driver: DRIVER_FAR });
  };

  /* ---------- Peta kecil ---------- */
  const mapContext = map.getContext('2d')!;
  const SIZE = 220;
  const MAP_RES = 2;
  map.width = map.height = SIZE * MAP_RES;
  mapContext.scale(MAP_RES, MAP_RES);
  // Peta diputar (tanpa dicerminkan) sama seperti denah di menu.
  const rotation = layouts[options.trackId]?.rotation ?? 0;
  const cr = Math.cos(rotation);
  const sr = Math.sin(rotation);
  const mx = (x: number, z: number) => cr * x - sr * z;
  const mz = (x: number, z: number) => sr * x + cr * z;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < course.n; i++) {
    const tx = mx(course.x[i], course.z[i]);
    const tz = mz(course.x[i], course.z[i]);
    minX = Math.min(minX, tx);
    maxX = Math.max(maxX, tx);
    minZ = Math.min(minZ, tz);
    maxZ = Math.max(maxZ, tz);
  }
  const mapScale = (SIZE - 24) / Math.max(maxX - minX, maxZ - minZ);
  const toMap = (x: number, z: number): [number, number] => {
    const tx = mx(x, z);
    const tz = mz(x, z);
    return [
      SIZE / 2 + (tx - (minX + maxX) / 2) * mapScale,
      SIZE / 2 + (tz - (minZ + maxZ) / 2) * mapScale,
    ];
  };
  const outline = new Path2D();
  for (let i = 0; i < course.n; i += 3) {
    const [x, y] = toMap(course.x[i], course.z[i]);
    if (i) outline.lineTo(x, y);
    else outline.moveTo(x, y);
  }
  outline.closePath();
  // Garis lintasan dan garis start tidak berubah: digambar sekali ke kanvas cadangan,
  // lalu tiap pembaruan peta cukup ditempel ulang (jauh lebih ringan daripada menggambar ulang jalurnya).
  const mapBase = document.createElement('canvas');
  mapBase.width = mapBase.height = SIZE * MAP_RES;
  {
    const base = mapBase.getContext('2d')!;
    base.scale(MAP_RES, MAP_RES);
    base.lineJoin = 'round';
    base.lineCap = 'round';
    base.strokeStyle = 'rgba(0,0,0,.55)';
    base.lineWidth = 12;
    base.stroke(outline);
    base.strokeStyle = '#4a5266';
    base.lineWidth = 7;
    base.stroke(outline);
    base.strokeStyle = '#eef1f7';
    base.lineWidth = 2.5;
    base.stroke(outline);
    // garis start: strip kotak-kotak tegak lurus lintasan
    const start = toMap(course.x[0], course.z[0]);
    const next = toMap(course.x[3], course.z[3]);
    base.translate(...start);
    base.rotate(Math.atan2(next[1] - start[1], next[0] - start[0]));
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 2; column++) {
        base.fillStyle = (row + column) % 2 ? '#0b0d12' : '#ffffff';
        base.fillRect(column * 3 - 3, row * 3 - 6, 3, 3);
      }
    }
  }
  const dot = (racer: Racer) => {
    const [x, y] = toMap(racer.x, racer.z);
    if (racer.you) {
      mapContext.beginPath();
      mapContext.arc(x, y, 11, 0, Math.PI * 2);
      mapContext.fillStyle = 'rgba(255,48,69,.3)';
      mapContext.fill();
    }
    mapContext.beginPath();
    mapContext.arc(x, y, racer.you ? 6 : 4.5, 0, Math.PI * 2);
    mapContext.fillStyle = racer.you ? '#ff3045' : '#ffd21c';
    mapContext.fill();
    mapContext.lineWidth = 2;
    mapContext.strokeStyle = racer.you ? '#ffffff' : '#08090d';
    mapContext.stroke();
  };
  const drawMap = () => {
    mapContext.clearRect(0, 0, SIZE, SIZE);
    mapContext.drawImage(mapBase, 0, 0, SIZE, SIZE);
    // lawan dulu, pemain paling atas
    for (const racer of racers) if (!racer.you) dot(racer);
    if (safety && neutral()) {
      const [x, y] = toMap(safety.car.x, safety.car.z);
      mapContext.beginPath();
      mapContext.arc(x, y, 6.5, 0, Math.PI * 2);
      mapContext.fillStyle = time % 0.6 < 0.3 ? '#ff8a00' : '#ffffff';
      mapContext.fill();
      mapContext.lineWidth = 2;
      mapContext.strokeStyle = '#08090d';
      mapContext.stroke();
    }
    dot(player);
  };

  /* ---------- Data untuk layar ---------- */
  // Belum ada titik ukur bersama (awal lap / baru start): perkiraan dari jarak dan kecepatan.
  const gapOf = (ahead: Racer, behind: Racer) =>
    timeGap(ahead, behind) ?? Math.max(0, (ahead.progress - behind.progress) / Math.max(behind.v, 15));
  let gapCache: ReturnType<typeof computeGaps> | null = null;
  let gapAge = 0;
  // Klasemen cukup dihitung ulang ~4 kali per detik (mata tidak melihat bedanya, layar lebih ringan).
  const gaps = () => {
    if (!gapCache || ++gapAge >= 4) {
      gapAge = 0;
      gapCache = computeGaps();
    }
    return gapCache;
  };
  const computeGaps = () => {
    const order = ordered();
    const leader = order[0];
    const at = order.indexOf(player);
    const standings: Standing[] = order.map((racer, index) => ({
      driver: racer.driver, car: racer.car, you: racer.you, laps: racer.laps, finished: racer.finish !== null,
      gap: index === 0 ? null : racer.finish !== null && leader.finish !== null ? racer.finish - leader.finish : gapOf(leader, racer),
    }));
    return {
      gapAhead: at > 0 ? gapOf(order[at - 1], player) : null,
      gapBehind: at < order.length - 1 ? gapOf(player, order[at + 1]) : null,
      standings,
    };
  };
  const publish = () => {
    const speed = Math.abs(player.v);
    const gearSize = top / GEARS;
    const gear = Math.min(GEARS, 1 + Math.floor(speed / gearSize));
    const rpm = phase === 'countdown' ? (revving() ? 0.75 : 0.12) : Math.min(1, 0.25 + ((speed - (gear - 1) * gearSize) / gearSize) * 0.75);
    const aim = playerProfile[course.indexAt(player.s + speed * 0.55).i];
    const position = ordered().indexOf(player) + 1;
    if (pov) {
      dashboard?.update({
        speed: speed * 3.6, gear: player.v < -0.5 ? 'R' : speed < 0.5 ? 'N' : String(gear), rpm,
        lapTime: phase === 'racing' ? raceTime - player.lapStart : 0, lap: player.laps + 1, laps: options.laps, position, total: racers.length,
        abs: playerBrake > 0.6 && speed > 20, brake: playerBrake > 0.05, slip: tyreSlip > 0.25 || offroad, headlights: rainy || lookName(options.weather) === 'MALAM',
      });
    }
    options.onHud({
      phase,
      touring: phase === 'countdown' && tour > 0,
      lights,
      lightColor,
      go: phase === 'racing' && raceTime < 1.4,
      lap: clamp(player.laps + 1, 1, options.laps),
      lapProgress: clamp((player.progress - player.laps * course.length) / course.length, 0, 1),
      position,
      total: racers.length,
      speed: Math.round(speed * 3.6),
      gear: player.v < -0.5 ? 'R' : speed < 0.5 ? 'N' : String(gear),
      rpm,
      lapTime: phase === 'racing' ? raceTime - player.lapStart : 0,
      bestLap: player.best,
      raceTime: player.finish ?? raceTime,
      wrongWay: phase === 'racing' && player.v > 4 && Math.cos(wrapAngle(player.heading - course.heading[player.index])) < -0.2,
      brakeNow: phase === 'racing' && speed > aim * 1.1 + 4,
      paused,
      camera: CAMERAS[cameraMode],
      muted,
      assist,
      racingLine: showLine,
      autoGas,
      autoSteer,
      safety: safetyGreen > 0 ? 'green' : neutral() ? (safety!.car.state as 'out' | 'in') : null,
      safetyCar: safetyOn,
      results,
      ...gaps(),
    });
  };

  /* ---------- Masukan ---------- */
  const release = () => { (Object.keys(input) as Control[]).forEach(key => (input[key] = false)); analog = null; padGas = padBrake = padSteer = 0; };
  const setPaused = (value: boolean) => {
    if (phase === 'finished') return;
    paused = value;
    release();
    audio.setMuted(muted || paused);
    publish();
  };
  const recover = () => {
    if (phase !== 'racing') return;
    const p = course.at(player.s, 0);
    Object.assign(player, { x: p.x, z: p.z, heading: p.heading, v: 0, lane: 0, index: p.i });
    cameraHeading = p.heading;
    pose(player, p.y, p.slope, 0, p.bank);
  };
  const cycleCamera = () => {
    cameraMode = (cameraMode + 1) % CAMERAS.length;
    options.onCamera?.(cameraMode);
    publish();
  };
  const toggleAutoGas = () => {
    autoGas = !autoGas;
    publish();
    return autoGas;
  };
  const toggleAutoSteer = () => {
    autoSteer = !autoSteer;
    publish();
    return autoSteer;
  };
  /** Autopilot penuh nyala/mati (tombol AUTO di layar sentuh, tombol O di keyboard). */
  const toggleAutopilot = () => {
    const on = !(autoGas && autoSteer);
    autoGas = on;
    autoSteer = on;
    publish();
    return on;
  };
  const toggleMuted = () => {
    muted = !muted;
    audio.setMuted(muted || paused);
    publish();
    return muted;
  };
  const toggleRacingLine = () => {
    showLine = !showLine;
    racingLine.setVisible(showLine);
    publish();
    return showLine;
  };
  const toggleSafetyCar = () => {
    safetyOn = !safetyOn;
    publish();
    return safetyOn;
  };
  const toggleAssist = () => {
    assist = !assist;
    publish();
  };

  const keydown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    audio.resume();
    // Tombol apa pun saat tur pembuka: langsung ke grid.
    if (tour > 0 && !paused && event.code !== 'Escape' && event.code !== 'KeyP') {
      event.preventDefault();
      skipTour();
      return;
    }
    const control = KEYS[event.code];
    if (control) {
      event.preventDefault();
      if (!paused) input[control] = true;
      return;
    }
    if (event.repeat) return;
    if (event.code === 'Escape' || event.code === 'KeyP') {
      event.preventDefault();
      setPaused(!paused);
    }
    if (event.code === 'KeyC') cycleCamera();
    if (event.code === 'KeyR') recover();
    if (event.code === 'KeyM') toggleMuted();
    if (event.code === 'KeyG') options.onRacingLine?.(toggleRacingLine());
    if (event.code === 'KeyO') {
      const on = toggleAutopilot();
      options.onAutopilot?.({ autoGas: on, autoSteer: on });
    }
  };
  const pollPad = (dt: number) => {
    const state = pad.read();
    padGas = padBrake = padSteer = 0;
    if (!state) return;
    const { hits } = state;
    if (hits.size || state.gas || state.brake || state.steer) padActive = performance.now();
    if (hits.size) audio.resume();
    if (hits.has('options')) {
      setPaused(!paused);
      return;
    }
    if (paused) return;
    // Tombol apa pun saat tur pembuka: langsung ke grid.
    if (tour > 0) {
      if (hits.size) skipTour();
      return;
    }
    padGas = state.gas;
    padBrake = state.brake;
    padSteer = state.steer;
    if (hits.has('triangle')) cycleCamera();
    if (hits.has('share')) recover();
    if (hits.has('square')) {
      const on = toggleAutopilot();
      options.onAutopilot?.({ autoGas: on, autoSteer: on });
    }
    // Stik kanan: melihat ke arah stik (kanan = ke kanan, bawah = ke belakang), dan kembali sendiri setelah dilepas.
    if (!look360.dragging && (state.lookX || state.lookY)) {
      const follow = 1 - Math.exp(-dt * 9);
      const want = cameraMode === POV ? -state.lookX * POV_TURN : -Math.atan2(state.lookX, -state.lookY) * Math.min(1, Math.hypot(state.lookX, state.lookY));
      look360.yaw = wrapAngle(look360.yaw + wrapAngle(want - look360.yaw) * follow);
      look360.idle = 0.4;
    }
    // Keluar jalur atau ban kehilangan cengkeraman terasa halus di tangan.
    sinceRumble += dt;
    if (sinceRumble > 0.11 && phase === 'racing' && Math.abs(player.v) > 8 && performance.now() - padActive < 15000) {
      const rough = offroad ? 0.35 : tyreSlip > 0.5 ? 0.18 * tyreSlip : 0;
      if (rough) rumble(offroad ? 0.22 : 0, rough, 140);
      sinceRumble = 0;
    }
  };
  function revving() { return input.gas || padGas > 0.1; }
  /** Controller mati atau kabelnya terlepas di tengah balapan: jeda, jangan biarkan mobil melaju sendiri. */
  const padLost = () => { if (performance.now() - padActive < 15000 && !paused && tour <= 0) setPaused(true); };
  const keyup = (event: KeyboardEvent) => {
    const control = KEYS[event.code];
    if (control) input[control] = false;
  };
  const hidden = () => document.hidden && !paused && setPaused(true);
  const lookDown = (event: PointerEvent) => {
    if (event.button !== 0 || look360.dragging) return;
    look360.dragging = true;
    look360.id = event.pointerId;
    look360.x = event.clientX;
    look360.y = event.clientY;
    renderer.domElement.style.cursor = 'grabbing';
  };
  const lookMove = (event: PointerEvent) => {
    if (!look360.dragging || event.pointerId !== look360.id) return;
    const scale = 5.5 / Math.max(320, host.clientWidth);
    look360.yaw = wrapAngle(look360.yaw - (event.clientX - look360.x) * scale);
    look360.pitch = clamp(look360.pitch + (event.clientY - look360.y) * scale * 0.6, -0.25, 0.9);
    look360.x = event.clientX;
    look360.y = event.clientY;
  };
  const lookUp = (event: PointerEvent) => {
    if (event.pointerId !== look360.id) return;
    look360.dragging = false;
    look360.id = -1;
    look360.idle = 0;
    renderer.domElement.style.cursor = 'grab';
  };
  renderer.domElement.style.cursor = 'grab';
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.addEventListener('pointerdown', lookDown);
  window.addEventListener('pointermove', lookMove);
  window.addEventListener('pointerup', lookUp);
  window.addEventListener('pointercancel', lookUp);
  // Klik/sentuh apa pun di layar juga menyalakan suara (bukan hanya tombol gas).
  const wake = () => audio.resume();
  window.addEventListener('pointerdown', wake, true);
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', release);
  window.addEventListener('gamepaddisconnected', padLost);
  document.addEventListener('visibilitychange', hidden);

  host.appendChild(renderer.domElement);
  const resize = () => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  // Skala resolusi dinamis tanpa mengubah ukuran kanvas: mengubah ukuran kanvas sendiri membuat satu
  // bingkai tersendat (~100 ms). Saat GPU berat, adegan digambar lebih kecil di pojok kiri-bawah kanvas
  // (warna dan tone mapping persis sama dengan biasa), area itu disalin ke tekstur, lalu direntangkan ke
  // layar penuh. Pada skala 1 adegan digambar langsung tanpa langkah tambahan.
  const gl = renderer.getContext();
  let scalable = true;
  const film = createFilm(THREE, renderer, {
    rainy, night: arena.night, grade: arena.grade,
    shadeTaps: touchDevice ? (ultra ? 8 : 6) : rich ? 16 : 0, rays: rich, beams: plus, room: rich ? (ultra ? 2 : 1.5) : 1,
    // Grafis bawaan laptop: terlalu berat. HP: pikselnya sudah sangat rapat dan memorinya terbatas.
    samples: rich ? 4 : 0,
    sunDir: arena.glare.dir, sunColor: arena.glare.color, sunPower: arena.glare.power,
  });
  const draw = () => {
    // Kamera kap terpasang di luar mobil, jadi lensanya basah. (Dari kursi pengemudi tetesnya ada di kaca depan.)
    film.lens.value = rainy && cameraMode === 2 && tour <= 0 ? 1 : 0;
    arena.surface.uniforms.surfCrisp.value = -0.35 + Math.log2(Math.min(1, scalable ? renderScale : 1));
    if (scalable) film.render(world.scene, camera, renderScale);
    else renderer.render(world.scene, camera);
  };

  place();
  moveCamera(0);
  // Peta bayangan matahari di sekitar grid disiapkan sebelum balapan tampil.
  world.update(camera, 0, player.body.group.position, player.heading, true);
  carShadows?.update(player.body.group.position, player.heading);
  world.reflect(player.body.group.position, true);
  grow(0);
  options.onProgress('Menyalakan mesin', 92);
  // Unggah semua tekstur dan kompilasi shader sekarang, bukan saat pertama terlihat di tengah balapan (penyebab tersendat).
  options.onProgress('Menyiapkan grafis', 94);
  // Filter anisotropik: aspal, kerb, dan marka di kejauhan tetap tajam dari sudut pandang rendah kamera balap.
  const anisotropy = Math.min(rich ? 16 : 8, renderer.capabilities.getMaxAnisotropy());
  world.scene.traverse((object: any) => {
    for (const material of [object.material].flat()) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        const texture = value as any;
        if (texture?.isTexture && !texture.isCubeTexture && texture.generateMipmaps !== false && texture.anisotropy < anisotropy) {
          texture.anisotropy = anisotropy;
          texture.needsUpdate = true;
        }
      }
    }
  });
  trackTextures.forEach(texture => renderer.initTexture(texture));
  // Material transparan dua sisi (kaca mobil, pagar, tribun) normalnya digambar dua kali per bingkai, dan
  // three.js menyusun ulang program shadernya tiap bingkai karena itu. Satu lintasan saja: hemat & stabil.
  world.scene.traverse((object: any) => {
    for (const material of [object.material].flat()) {
      if (material?.transparent && material.side === THREE.DoubleSide) material.forceSinglePass = true;
    }
  });
  farDetail.bundle(renderer);
  await renderer.compileAsync(world.scene, camera).catch(() => {});
  // Satu render "pemanasan" dengan semua objek dianggap terlihat: geometri dan tekstur seluruh sirkuit,
  // kokpit, driver, dan efek langsung diunggah ke GPU sekarang (di balik layar memuat). Tanpa ini, bagian
  // sirkuit yang baru pertama kali tampil diunggah di tengah balapan dan membuat game tersendat.
  {
    const culled: any[] = [];
    const hidden: any[] = [];
    world.scene.traverse((object: any) => {
      if (object.frustumCulled) { culled.push(object); object.frustumCulled = false; }
      if (!object.visible) { hidden.push(object); object.visible = true; }
    });
    renderer.render(world.scene, camera);
    culled.forEach(object => (object.frustumCulled = true));
    hidden.forEach(object => (object.visible = false));
    moveCamera(0);
    // Olahan kamera film dipanaskan sekarang. Bila perangkat menolaknya (kesalahan WebGL atau shader), adegan selalu
    // digambar langsung ke kanvas tanpa olahan dan tanpa skala dinamis.
    let refused = false;
    const report = renderer.debug.onShaderError;
    renderer.debug.onShaderError = () => { refused = true; };
    gl.getError();
    renderScale = 0.9;
    draw();
    mirrors?.render();
    renderScale = 1;
    renderer.debug.onShaderError = report;
    if (refused || gl.getError() !== gl.NO_ERROR) {
      console.warn('Olahan kamera tidak didukung, memakai gambar langsung.');
      renderer.setRenderTarget(null);
      scalable = false;
      // Tanpa skala dinamis, resolusi tetap: pilih yang aman untuk GPU HP.
      if (pixelRatio > 1.25) {
        renderer.setPixelRatio(Math.min(pixelRatio, 1.25));
        resize();
      }
    }
  }

  let frame = 0;
  let previous = performance.now();
  let sinceHud = 1;
  let sinceMap = 0.03;
  let sinceMirror = 0;
  // Resolusi menyesuaikan beban GPU, dinilai tiap setengah detik. Perubahan skala tidak mengubah ukuran
  // kanvas (lihat draw), jadi bisa sering dan halus tanpa satu bingkai pun tersendat. Naik dicoba pelan;
  // bila percobaan naik ternyata membuat lambat, skala turun lagi dan percobaan berikutnya ditunda lebih lama.
  // HP: ketajaman didahulukan. Paling rendah 2 piksel per piksel CSS (Ultra 2,4); bila masih berat, efek kecil yang dikurangi.
  // Grafis bawaan laptop: di bawah 0,85 gambarnya kabur dan bergerigi, padahal tidak lebih lancar (bebannya bukan di piksel).
  // HP Ultra: selama masih ada rincian yang bisa dikurangi, gambarnya tetap seresolusi layar (lihat setPlus).
  const minScale = touchDevice ? Math.min(1, (ultra ? 2.4 : 2) / pixelRatio) : rich ? 1 : 0.85;
  // Di GPU kuat adegan digambar lebih besar dari layar: Standar sampai 1,5x, Ultra sampai 8K (7680 piksel).
  const maxScale = () => {
    const { width } = renderer.domElement;
    // HP Ultra: sampai 1,5x piksel layarnya (sekitar 4K); lebih dari itu memori Safari tidak cukup.
    if (touchDevice) return ultra ? Math.max(1, Math.min(1.5, 3840 / width)) : 1;
    return Math.max(1, Math.min(ultra ? 4 : 1.5, (ultra ? 7680 : 3840) / width, renderer.capabilities.maxTextureSize / width));
  };
  // HP mulai sedikit di bawah penuh lalu naik sendiri bila GPU sanggup: awal balapan tidak tersendat.
  if (touchDevice && pixelRatio > 1.25) renderScale = Math.max(minScale, Math.min(1, 2.6 / pixelRatio));
  // Nyaris penuh (mis. 0,99): pas satu banding satu dengan layar, tidak direntangkan sedikit.
  if (plus || (touchDevice && renderScale > 0.95)) renderScale = 1;
  // GPU kuat langsung digambar lebih besar dari layar: mobil di depan yang hanya puluhan piksel ikut tajam sejak awal.
  if (rich) renderScale = Math.min(1.5, maxScale());
  // Rem darurat bertahap: bayangan celah, rumput 3D, pantulan dibekukan, bayangan mobil.
  let slowAtFloor = 0;
  let extras = 4;
  const fullShading = film.shading;
  const dropExtras = () => {
    slowAtFloor = 0;
    if (plus) trial = null; // yang membuat lancar efeknya, bukan resolusinya
    extras--;
    if (extras === 3) film.shading = false;
    if (extras === 2 && grass) grass.mesh.visible = false;
    if (extras === 0) arena.surface.uniforms.surfCarShade.value = 0;
  };
  // Rincian HP Ultra: 3 = lengkap, 2 = tanpa bayangan halus dan berkas cahaya, 1 = juga setengah rumput dan penonton dekat
  // saja, 0 = seperti Standar. Tingkat terakhir diingat, supaya balapan berikutnya tidak mulai dengan tersendat.
  const PLUS_KEY = 'apex-hp-rinci';
  let trial: { scale: number; average: number } | null = null;
  let plusLevel = 0;
  let plusFrom = 0; // lama bingkai sebelum rincian pertama dikurangi
  let plusEasy = 0; // berapa penilaian berturut-turut GPU-nya longgar
  let plusTries = 2;
  let plusHeld = false; // terbukti bukan rincian ini yang memberatkan
  const setPlus = (level: number) => {
    plusLevel = level;
    trial = null;
    plusEasy = 0;
    arena.surface.uniforms.surfFine.value = Math.min(2, level === 3 ? 2 : level);
    film.beams = level >= 3;
    grass?.thin(level >= 2 ? 1 : 0.5);
    if (life) life.far.value = level >= 2 ? 600 : 380;
    try { localStorage.setItem(PLUS_KEY, String(level)); } catch { /* penyimpanan ditutup: tidak apa-apa */ }
  };
  if (plus) {
    let saved = 3;
    try { saved = Number(localStorage.getItem(PLUS_KEY) ?? 3); } catch { /* idem */ }
    setPlus(saved >= 0 && saved <= 3 ? saved : 3);
  }
  let perfTime = 0;
  let perfFrames = 0;
  let holdScale = 1; // detik pertama: bingkai awal belum mewakili, jangan dinilai
  let goodWindows = 0;
  let upBlock = 0;
  let backoff = 2;
  let probing = false;
  // Mode Daya Rendah iPhone mengunci semua halaman di 30 bingkai per detik walau GPU-nya longgar. Dari jarak antar bingkai
  // saja itu tidak bisa dibedakan dari GPU yang kewalahan, jadi bila bingkai rapi 1/30 detik, beberapa bingkai tidak digambar
  // (gambar terakhir tetap di layar): kalau iramanya tetap 1/30, memang dikunci dan resolusi dinaikkan lagi.
  let locked = false;
  let onBeat = 0;
  let idle = 0; // sisa bingkai uji tanpa gambar
  let idleBeats = 0;
  let sinceCheck = 0;
  let nextCheck = 0; // detik sampai uji berikutnya boleh dilakukan
  // HP mengejar 60 bingkai: di bawah 54 bayangan celah dimatikan. Resolusi baru turun ke batas kedua di bawah 42, dan rumput 3D
  // serta pantulan dikurangi di bawah 32: gambar tajam lebih penting daripada 60 bingkai pas.
  const slowest = () => (!touchDevice ? 1 / 32 : extras === 4 ? 1 / 54 : floor > lastFloor ? 1 / 42 : 1 / 32);
  let floor = plusLevel > 0 ? 1 : minScale;
  // trial: bila resolusi sudah diturunkan 0,13 lebih tetapi tidak lebih lancar, hambatannya bukan jumlah piksel (CPU, HP panas):
  // resolusi dikembalikan dan tidak diturunkan lagi untuk sementara, supaya gambar tidak buram percuma.
  let keepSharp = 0;
  const lastFloor = touchDevice ? Math.min(minScale, (plus ? 2.2 : 1.6) / pixelRatio) : minScale;
  // Ternyata bukan GPU yang lambat: semua yang sempat dimatikan dinyalakan lagi.
  const restoreExtras = () => {
    if (extras < 4) {
      extras = 4;
      film.shading = fullShading;
      if (grass) grass.mesh.visible = true;
    }
    if (plus && plusLevel < 3) setPlus(3);
    floor = plusLevel > 0 && !plusHeld ? 1 : minScale;
    slowAtFloor = 0;
    upBlock = 0;
    backoff = 2;
  };
  const beats: number[] = [];
  const adaptResolution = (frameTime: number) => {
    if (document.hidden || paused || !scalable) return;
    upBlock -= frameTime;
    keepSharp -= frameTime;
    sinceCheck += frameTime;
    if (idle > 0) {
      // Dua bingkai pertama masih menunggu GPU menyelesaikan gambar sebelumnya.
      if (--idle < 5 && Math.abs(frameTime - 1 / 30) < 0.008) idleBeats++;
      if (idle === 0) {
        locked = idleBeats >= 4;
        // Uji terasa sebagai jeda sangat singkat: kalau ternyata GPU-nya yang lambat, jangan sering diulang.
        nextCheck = locked ? 45 : 240;
        if (locked) restoreExtras();
        perfTime = perfFrames = onBeat = 0;
        beats.length = 0;
      }
      return;
    }
    if (holdScale > 0) {
      holdScale -= frameTime;
      return;
    }
    // Satu bingkai yang sangat lama (tab berpindah, GC) tidak mewakili kecepatan biasa.
    perfTime += Math.min(frameTime, 0.05);
    perfFrames++;
    beats.push(frameTime);
    if (Math.abs(frameTime - 1 / 30) < 0.008) onBeat++;
    if (perfTime < 0.5) return;
    // Di bawah 24 fps potongan tadi menutupi lama bingkai yang sebenarnya: dipakai nilai tengahnya, supaya tetap ketahuan
    // bila menurunkan resolusi tidak menolong (yang lambat CPU-nya) dan gambarnya tidak buram percuma.
    let average = perfTime / perfFrames;
    if (average > 0.042) average = Math.max(average, beats.sort((a, b) => a - b)[beats.length >> 1]);
    beats.length = 0;
    const steady = onBeat / perfFrames > 0.85 && Math.abs(average - 1 / 30) < 0.002;
    onBeat = 0;
    if (average < 1 / 40) locked = false;
    perfTime = 0;
    perfFrames = 0;
    if (steady && !locked && sinceCheck >= nextCheck) {
      sinceCheck = 0;
      idle = 7;
      idleBeats = 0;
      return;
    }
    if (average > (locked ? 1 / 28 : 1 / 55)) {
      goodWindows = plusEasy = 0;
      if (probing) {
        // HP: tiap percobaan yang gagal terasa sebagai sentakan, jadi cepat berhenti mencoba.
        backoff = Math.min(touchDevice ? 60 : 30, backoff * (touchDevice ? 3 : 2));
        upBlock = backoff;
      }
      probing = false;
      if (plus && renderScale > 1) {
        // HP Ultra: kelebihan di atas ukuran layar dilepas sekaligus, lalu rinciannya yang dinilai.
        renderScale = 1;
        trial = null;
        slowAtFloor = 0;
        return;
      }
      if (trial && trial.scale - renderScale > (plus ? 0.06 : 0.13)) {
        // HP Ultra turunnya sedikit-sedikit: hasil yang diharapkan mengikuti jumlah piksel yang berkurang.
        const enough = plus ? 1 - 0.35 * (1 - (renderScale / trial.scale) ** 2) : 0.92;
        // Di bawah 30 bingkai per detik kelancaran didahulukan; batas bawah HP Ultra tetap tajam (2 piksel per piksel CSS).
        if (average > trial.average * enough && !(plus && average > 1 / 30)) {
          renderScale = trial.scale;
          keepSharp = 60;
          slowAtFloor = 0;
        }
        trial = null;
      }
      if (plusLevel > 0 && !plusHeld && renderScale <= 1.001) {
        slowAtFloor = average > (locked ? 1 / 28 : plusLevel > 1 ? 1 / 54 : 1 / 45) ? slowAtFloor + 1 : 0;
        if (slowAtFloor < 3) return;
        slowAtFloor = 0;
        plusFrom ||= average;
        if (plusLevel === 1 && average > plusFrom * 0.94) {
          // Dikurangi pun tidak lebih lancar: bebannya di tempat lain, jadi rinciannya dikembalikan.
          plusHeld = true;
          setPlus(3);
        } else setPlus(plusLevel - 1);
        if (plusLevel === 0 || plusHeld) floor = minScale;
        return;
      }
      if (keepSharp > 0 && !(plus && average > 1 / 30)) {
        slowAtFloor = average > 1 / 32 ? slowAtFloor + 1 : 0;
        if (slowAtFloor >= 3 && extras > 1) dropExtras();
        return;
      }
      trial ??= { scale: renderScale, average };
      if (renderScale <= floor + 0.001) {
        // Laptop: sedikit di bawah 60 tidak apa-apa; yang dihindari adalah balapan yang benar-benar tersendat.
        slowAtFloor = average > (locked ? 1 / 28 : slowest()) ? slowAtFloor + 1 : 0;
        if (slowAtFloor >= (rich ? 8 : 3)) {
          if (extras === 4 || floor <= lastFloor) {
            if (extras > 1 || (extras > 0 && average > 1 / 24)) dropExtras();
            // HP yang sangat lemah: tetap bisa dimainkan walau lebih lembut.
            else if (touchDevice && average > 1 / 24) floor = Math.min(floor, (plus ? 2 : 1.1) / pixelRatio);
          } else {
            floor = lastFloor;
            slowAtFloor = 0;
          }
        }
      } else slowAtFloor = 0;
      renderScale = Math.max(floor, renderScale - (renderScale > 1 ? 0.2 : average > 1 / 40 ? 0.1 : 0.05));
    } else if (locked ? steady : average < 1 / 58) {
      probing = false;
      trial = null;
      // Sudah lama longgar (mis. setelah kerumunan di garis start): satu tingkat rincian dikembalikan.
      if (plus && plusLevel < 3 && plusTries > 0 && renderScale >= 1 && ++plusEasy >= 16) {
        plusTries--;
        plusFrom = 0;
        floor = 1;
        setPlus(plusLevel + 1);
        return;
      }
      if (++goodWindows >= (backoff > 2 ? 4 : 2) && upBlock <= 0 && renderScale < maxScale()) {
        goodWindows = 0;
        renderScale = Math.min(maxScale(), renderScale + (renderScale >= 1 ? 0.1 : 0.05));
        probing = true;
      }
    } else {
      goodWindows = 0;
    }
  };

  const loop = (now: number) => {
    const frameTime = Math.max(0, (now - previous) / 1000);
    const dt = Math.min(0.05, frameTime);
    previous = now;
    adaptResolution(frameTime);
    pollPad(dt);
    if (!paused) {
      time += dt;
      // Dua langkah kecil per bingkai agar tabrakan dinding tetap stabil.
      step(dt / 2);
      step(dt / 2);
      moveCamera(dt);
      world.update(camera, dt, player.body.group.position, player.heading);
      if (extras > 0) {
        carShadows?.update(player.body.group.position, player.heading);
        // Pantulan tidak perlu tiap bingkai: laptop sepertiganya, HP seperempatnya, grafis hemat daya seperenamnya.
        if (extras > 1 && ++sinceMirror >= (touchDevice ? 4 : rich ? 3 : 6)) {
          sinceMirror = 0;
          world.reflect(player.body.group.position);
        }
      }
      grow(dt);
      racingLine.update(player.s, Math.abs(player.v));
      animateCars(dt);
      animateSafety(dt);
      // Ukuran partikel dihitung terhadap tinggi area yang benar-benar digambar.
      const drawnHeight = renderer.domElement.height * (scalable ? renderScale : 1);
      effects.update(dt, camera, drawnHeight);
      flames.update(dt, flameBodies);
      life?.update(dt, player.body.group.position, player.s, player.v);
      if (rain) {
        racers.forEach((racer, slot) => {
          const at = racer.body.group.position;
          rain.spray(sprayers[slot], at, racer.heading, racer.v, at.distanceTo(camera.position), dt);
        });
        const group = player.body.group;
        roadUp.set(0, 1, 0).applyQuaternion(group.quaternion);
        rain.update(dt, camera, drawnHeight, { position: group.position, up: roadUp }, { inside: pov, speed: Math.abs(player.v) });
        film.lensTime.value += dt;
      }
    }
    if (idle === 0) {
      draw();
      // Kaca spion bergantian dengan bingkai yang memperbarui pantulan bodi, supaya bebannya tidak menumpuk.
      if (mirrors?.on && ++sinceRear >= (rich ? 2 : touchDevice ? 3 : 4) && (sinceMirror > 0 || sinceRear > 5)) {
        sinceRear = 0;
        mirrors.render();
      }
    }
    // Layar (React) dan peta kecil diperbarui bergantian di bingkai berbeda, tidak menumpuk di satu bingkai.
    sinceHud += dt;
    sinceMap += dt;
    if (sinceHud > 0.066) {
      sinceHud = 0;
      publish();
    } else if (sinceMap > 0.08) {
      sinceMap = 0;
      drawMap();
    }
    frame = requestAnimationFrame(loop);
  };

  const dispose = () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    renderer.domElement.removeEventListener('pointerdown', lookDown);
    window.removeEventListener('pointermove', lookMove);
    window.removeEventListener('pointerup', lookUp);
    window.removeEventListener('pointercancel', lookUp);
    window.removeEventListener('pointerdown', wake, true);
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', release);
    window.removeEventListener('gamepaddisconnected', padLost);
    document.removeEventListener('visibilitychange', hidden);
    audio.close();
    film.dispose();
    destroyScene();
  };

  if (cancelled()) {
    dispose();
    return null;
  }
  frame = requestAnimationFrame(loop);

  return {
    setControl(control: Control, pressed: boolean) {
      audio.resume();
      if (pressed && tour > 0) skipTour();
      input[control] = pressed && !paused;
    },
    /** Kemudi analog (setir layar/gyro): -1 kanan .. 1 kiri, null = lepas. */
    setSteer(value: number | null) {
      analog = value === null || paused ? null : clamp(value, -1, 1);
    },
    setPaused,
    skipIntro: skipTour,
    recover,
    cycleCamera,
    toggleMuted,
    toggleAssist,
    toggleSafetyCar,
    toggleRacingLine,
    toggleAutoGas,
    toggleAutoSteer,
    toggleAutopilot,
    restart() {
      release();
      skipTour();
      place();
      audio.setMuted(muted);
    },
    dispose,
  };
}

export type Race = NonNullable<Awaited<ReturnType<typeof createRace>>>;

/**
 * Buang bagian kecil yang terpisah (sisi terpanjang < `size` meter) dari satu mesh sirkuit, misalnya kotak penanda
 * bawaan model. Bagian besar di mesh yang sama (hamparan rumput) tetap utuh.
 */
function dropSmallParts(THREE: any, track: any, match: (mesh: any) => boolean, size: number, where?: (centre: any) => boolean) {
  track.updateMatrixWorld(true);
  const meshes: any[] = [];
  track.traverse((object: any) => { if (object.isMesh && object.geometry?.index && match(object)) meshes.push(object); });
  meshes.forEach(mesh => dropParts(THREE, mesh, size, where));
}

function dropParts(THREE: any, mesh: any, size: number, where?: (centre: any) => boolean) {
  const geometry = mesh.geometry;
  const position = geometry.attributes.position;
  const index = geometry.index.array as ArrayLike<number>;
  const parent = Array.from({ length: position.count }, (_, i) => i);
  const root = (v: number): number => {
    while (parent[v] !== v) v = parent[v] = parent[parent[v]];
    return v;
  };
  for (let i = 0; i < index.length; i += 3) {
    parent[root(index[i + 1])] = root(index[i]);
    parent[root(index[i + 2])] = root(index[i]);
  }
  const boxes = new Map<number, any>();
  const point = new THREE.Vector3();
  // Sisi-sisi kubus menyimpan titik sudutnya sendiri-sendiri: titik yang berimpit disatukan supaya kubus
  // dikenali sebagai satu benda, bukan enam bidang yang sebagian tertinggal.
  const corners = new Map<string, number>();
  for (let v = 0; v < position.count; v++) {
    point.fromBufferAttribute(position, v).applyMatrix4(mesh.matrixWorld);
    const key = `${Math.round(point.x * 500)},${Math.round(point.y * 500)},${Math.round(point.z * 500)}`;
    const twin = corners.get(key);
    if (twin === undefined) corners.set(key, v);
    else parent[root(v)] = root(twin);
  }
  for (let v = 0; v < position.count; v++) {
    const key = root(v);
    if (!boxes.has(key)) boxes.set(key, new THREE.Box3());
    boxes.get(key).expandByPoint(point.fromBufferAttribute(position, v).applyMatrix4(mesh.matrixWorld));
  }
  const small = new Set<number>();
  const extent = new THREE.Vector3();
  const centre = new THREE.Vector3();
  boxes.forEach((box, key) => {
    box.getSize(extent);
    const largest = Math.max(extent.x, extent.y, extent.z);
    if (largest < size && Math.min(extent.x, extent.y, extent.z) > largest * 0.3 && (!where || where(box.getCenter(centre)))) small.add(key);
  });
  if (!small.size) return;
  const kept: number[] = [];
  for (let i = 0; i < index.length; i += 3) if (!small.has(root(index[i]))) kept.push(index[i], index[i + 1], index[i + 2]);
  geometry.setIndex(kept);
}
