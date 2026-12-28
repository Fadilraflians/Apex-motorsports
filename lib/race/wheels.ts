/* Roda mobil: dipisahkan dari mesh gabungan model supaya bisa berputar dan membelok.
   Letak roda tiap mobil ada di public/models/wheels.json (scripts/build_wheels.mjs). */

/** Segitiga per primitif: deret [lompat, banyak, lompat, banyak, ...]. */
type Runs = Record<string, number[]>;
/** Pusat, jari-jari, sisi dalam-luar sepanjang poros, arah poros [camber, toe], segitiga yang
    berputar, dan segitiga yang hanya ikut membelok (kaliper). Urutan: dua roda depan, lalu dua roda belakang. */
type WheelSpec = { c: [number, number, number]; r: number; x: [number, number]; a: [number, number]; spin: Runs; hub?: Runs };
export type WheelSpecs = Record<string, WheelSpec[]>;

export const loadWheelSpecs = (signal?: AbortSignal): Promise<WheelSpecs> =>
  fetch('/models/wheels.json?v=6', { signal })
    .then(response => (response.ok ? response.json() : {}))
    // Tanpa data ini balapan tetap jalan, hanya rodanya diam.
    .catch(() => ({}));

// Di atas laju ini putaran 60 fps tampak mundur (efek roda kereta di film), jadi putaran yang terlihat dibatasi halus.
const MAX_VISIBLE_SPIN = 26;
// Kabur gerak roda: mulai terlihat di atas BLUR_START rad/detik, penuh di BLUR_FULL (sekitar 25 dan 90 km/jam).
const BLUR_START = 20;
const BLUR_FULL = 70;

/** Tekstur pelek berputar cepat seperti tertangkap kamera: jari-jari melebur jadi cakram, ban tetap gelap. */
function blurTexture(THREE: any, rim: any) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const c = size / 2;
  const rgb = (k: number, a: number) => `rgba(${Math.round(rim.r * 255 * k)},${Math.round(rim.g * 255 * k)},${Math.round(rim.b * 255 * k)},${a})`;
  // Ban tidak ditutup (dindingnya tetap terlihat seperti aslinya); hanya pelek yang jari-jarinya melebur:
  // agak tembus pandang agar kaliper rem dan cakram tetap terlihat di baliknya.
  const face = g.createRadialGradient(c, c, 0, c, c, c * 0.72);
  face.addColorStop(0, rgb(0.4, 0.9));
  face.addColorStop(0.15, rgb(0.6, 0.8));
  face.addColorStop(0.22, rgb(0.95, 0.42));
  face.addColorStop(0.78, rgb(0.9, 0.36));
  face.addColorStop(0.92, rgb(1.1, 0.7));
  face.addColorStop(0.985, rgb(0.7, 0.75));
  face.addColorStop(1, rgb(0.7, 0));
  g.fillStyle = face;
  g.beginPath(); g.arc(c, c, c * 0.72, 0, Math.PI * 2); g.fill();
  // garis melingkar halus (jejak tepi jari-jari dan baut yang berputar)
  for (let i = 0; i < 26; i++) {
    const r = c * (0.12 + Math.random() * 0.58);
    g.strokeStyle = Math.random() < 0.5 ? rgb(1.25, 0.12 + Math.random() * 0.12) : 'rgba(0,0,0,0.14)';
    g.lineWidth = 0.6 + Math.random() * 1.6;
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** `object` adalah scene GLTF mobil. Geometri aslinya (dipakai bersama cache) tidak diubah. */
export function createWheels(THREE: any, object: any, specs: WheelSpec[] | undefined) {
  const geometries: any[] = [];
  // pivot = membelok; spinner di dalamnya = berputar pada poros roda yang sebenarnya (camber ikut).
  const pivots: { pivot: any; hub: any; spinner: any; radius: number; front: boolean }[] = [];
  const blurs: any[] = [];
  let blurMaterial: any = null;
  // Cakram rem yang membara setelah pengereman keras, di balik jari-jari pelek.
  const discs: any[] = [];
  let discMaterial: any = null;
  let glow = 0;
  if (specs) {
    object.updateMatrixWorld(true);
    const toObject = object.matrixWorld.clone().invert();
    const meshes: any[] = [];
    object.traverse((part: any) => { if (part.isMesh) meshes.push(part); });
    const frames: any[] = [];
    for (const [index, spec] of specs.entries()) {
      const front = index < 2;
      const pivot = new THREE.Group();
      pivot.position.set(...spec.c);
      const hub = new THREE.Group();
      // Roda depan yang sedang membelok pada modelnya diluruskan; toe kecil bawaan mobil dipertahankan.
      const toe = front && Math.abs(spec.a[1]) > 0.035 ? 0 : spec.a[1];
      hub.rotation.set(0, toe, spec.a[0], 'YZX');
      const spinner = new THREE.Group();
      hub.add(spinner);
      pivot.add(hub);
      pivots.push({ pivot, hub, spinner, radius: spec.r, front });
      // ruang mobil -> kerangka roda: pusat di 0, poros di sumbu X
      const frame = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, spec.a[1], spec.a[0], 'YZX')).invert();
      frames.push(frame.multiply(new THREE.Matrix4().makeTranslation(-spec.c[0], -spec.c[1], -spec.c[2])));
    }

    const subset = (source: any, indices: number[]) => {
      const geometry = new THREE.BufferGeometry();
      // Titik-titiknya dipakai bersama; hanya daftar segitiganya yang berbeda.
      for (const name in source.attributes) geometry.setAttribute(name, source.attributes[name]);
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
      geometries.push(geometry);
      return geometry;
    };

    meshes.forEach((mesh, part) => {
      const source = mesh.geometry;
      const mine = specs.flatMap((spec, wheel) => [
        { wheel, runs: spec.spin[part], group: pivots[wheel].spinner },
        { wheel, runs: spec.hub?.[part], group: pivots[wheel].hub },
      ]).filter(({ runs }) => runs?.length);
      if (!mine.length || !source.index) return;
      const matrix = toObject.clone().multiply(mesh.matrixWorld);
      const list = source.index.array;
      const moved = new Uint8Array(list.length / 3);
      for (const { wheel, runs, group } of mine) {
        const taken: number[] = [];
        let t = 0;
        for (let i = 0; i < runs!.length; i += 2) {
          t += runs![i];
          for (const end = Math.min(t + runs![i + 1], moved.length); t < end; t++) {
            if (moved[t]) continue;
            moved[t] = 1;
            taken.push(list[t * 3], list[t * 3 + 1], list[t * 3 + 2]);
          }
        }
        if (!taken.length) continue;
        const spec = specs[wheel];
        const geometry = subset(source, taken);
        const copy = new THREE.Mesh(geometry, mesh.material);
        copy.castShadow = mesh.castShadow;
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(frames[wheel]).multiply(matrix);
        geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.hypot(spec.r, spec.x[1] - spec.x[0]) * 1.2).applyMatrix4(copy.matrix.clone().invert());
        group.add(copy);
      }
      const rest: number[] = [];
      for (let t = 0; t < moved.length; t++) if (!moved[t]) rest.push(list[t * 3], list[t * 3 + 1], list[t * 3 + 2]);
      mesh.geometry = subset(source, rest);
    });
    pivots.forEach(({ pivot }) => object.add(pivot));

    // Warna pelek: material roda polos (tanpa tekstur) paling terang; pelek bertekstur dianggap perak.
    let rim = new THREE.Color(0x9aa0a8);
    let best = -1;
    pivots.forEach(({ spinner }) => spinner.traverse((part: any) => {
      [part.material].flat().forEach((material: any) => {
        const color = material?.color;
        if (!color || material.map) return;
        const light = color.r * 0.3 + color.g * 0.59 + color.b * 0.11;
        if (light > best && !material.transparent) { best = light; rim = color.clone(); }
      });
    }));
    blurMaterial = new THREE.MeshStandardMaterial({
      map: blurTexture(THREE, rim), transparent: true, opacity: 0, depthWrite: false,
      metalness: 0.3, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2,
      // Alfa di belakangnya dibiarkan (penanda mobil, lihat film.ts).
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    const disc = new THREE.CircleGeometry(1, 40);
    geometries.push(disc);
    const ring = new THREE.RingGeometry(0.3, 0.6, 40, 3);
    geometries.push(ring);
    // Paling terang di tengah lintasan kampas, meredup ke tepi dalam dan luar.
    const shade = new Float32Array(ring.attributes.position.count * 3);
    for (let i = 0; i < ring.attributes.position.count; i++) {
      const r = Math.hypot(ring.attributes.position.getX(i), ring.attributes.position.getY(i));
      shade.fill(r < 0.32 || r > 0.58 ? 0.25 : 1, i * 3, i * 3 + 3);
    }
    ring.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    discMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    specs.forEach((spec, wheel) => {
      // Cakram di sisi luar roda (menghadap keluar mobil), ikut membelok bersama roda depan.
      const side = spec.c[0] >= 0 ? 1 : -1;
      const outer = side > 0 ? spec.x[1] : spec.x[0];
      const mesh = new THREE.Mesh(disc, blurMaterial);
      mesh.scale.setScalar(spec.r * 0.985);
      mesh.rotation.y = side * Math.PI / 2;
      mesh.position.x = outer + side * spec.r * 0.01;
      mesh.renderOrder = 2;
      mesh.visible = false;
      pivots[wheel].hub.add(mesh);
      blurs.push(mesh);
      const brake = new THREE.Mesh(ring, discMaterial);
      brake.scale.setScalar(spec.r);
      brake.rotation.y = side * Math.PI / 2;
      brake.position.x = outer - side * (spec.x[1] - spec.x[0]) * 0.42;
      // Setelah cakram pelek berputar, agar baranya tetap tembus terlihat.
      brake.renderOrder = 3;
      brake.visible = false;
      pivots[wheel].hub.add(brake);
      discs.push(brake);
    });
  }

  return {
    /** Titik sentuh ban ke aspal pada koordinat `group` (x samping, z maju); perkiraan umum bila datanya tidak ada. */
    contacts(group: any) {
      group.updateMatrixWorld(true);
      const found = pivots.map(({ pivot, front }) => {
        const at = group.worldToLocal(pivot.getWorldPosition(new THREE.Vector3()));
        return { x: at.x as number, z: at.z as number, front };
      });
      const side = [-1, 1];
      return found.length >= 4 ? found : side.flatMap(x => [{ x: x * 0.8, z: 1.35, front: true }, { x: x * 0.82, z: -1.35, front: false }]);
    },
    /** speed dalam m/detik (negatif = mundur), steer dalam radian (positif = kiri), scale = ukuran mobil di arena. */
    update(speed: number, steer: number, scale: number, dt: number) {
      let fastest = 0;
      for (const { pivot, spinner, radius, front } of pivots) {
        const spin = speed / (radius * scale);
        fastest = Math.max(fastest, Math.abs(spin));
        spinner.rotation.x = (spinner.rotation.x + MAX_VISIBLE_SPIN * Math.tanh(spin / MAX_VISIBLE_SPIN) * dt) % (Math.PI * 2);
        if (front) pivot.rotation.y = steer;
      }
      if (blurMaterial) {
        const t = Math.min(1, Math.max(0, (fastest - BLUR_START) / (BLUR_FULL - BLUR_START)));
        blurMaterial.opacity = 0.9 * t * t * (3 - 2 * t);
        const show = blurMaterial.opacity > 0.02;
        for (const mesh of blurs) mesh.visible = show;
      }
    },
    /** Panas rem 0..1: 0 = dingin (tidak digambar), 1 = membara jingga-kuning. */
    heat(value: number) {
      if (!discMaterial || (value === glow) || Math.abs(value - glow) < 0.004 && value > 0) return;
      glow = value;
      const show = value > 0.06;
      for (const mesh of discs) mesh.visible = show;
      if (show) discMaterial.color.setRGB(1.5 * value, 0.42 * value * value, 0.07 * value * value * value);
    },
    dispose() {
      discMaterial?.dispose();
      geometries.forEach(geometry => geometry.dispose());
      blurMaterial?.map?.dispose();
      blurMaterial?.dispose();
    },
  };
}
