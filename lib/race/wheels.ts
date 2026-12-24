/* Roda mobil: dipisahkan dari mesh gabungan model supaya bisa berputar dan membelok.
   Letak roda tiap mobil ada di public/models/wheels.json (scripts/build_wheels.py). */

/** Pusat, jari-jari, batas samping, dan primitif yang berputar. Urutan: dua roda depan, lalu dua roda belakang. */
type WheelSpec = { c: [number, number, number]; r: number; x: [number, number]; parts: number[] };
export type WheelSpecs = Record<string, WheelSpec[]>;

export const loadWheelSpecs = (signal?: AbortSignal): Promise<WheelSpecs> =>
  fetch('/models/wheels.json', { signal })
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
  const pivots: { pivot: any; radius: number; front: boolean }[] = [];
  const blurs: any[] = [];
  let blurMaterial: any = null;
  if (specs) {
    object.updateMatrixWorld(true);
    const toObject = object.matrixWorld.clone().invert();
    const meshes: any[] = [];
    object.traverse((part: any) => { if (part.isMesh) meshes.push(part); });
    for (const [index, spec] of specs.entries()) {
      const pivot = new THREE.Group();
      pivot.position.set(...spec.c);
      pivot.rotation.order = 'YXZ';
      pivots.push({ pivot, radius: spec.r, front: index < 2 });
    }

    const subset = (source: any, indices: number[]) => {
      const geometry = new THREE.BufferGeometry();
      // Titik-titiknya dipakai bersama; hanya daftar segitiganya yang berbeda.
      for (const name in source.attributes) geometry.setAttribute(name, source.attributes[name]);
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
      geometries.push(geometry);
      return geometry;
    };

    const point = new THREE.Vector3();
    meshes.forEach((mesh, part) => {
      const mine = specs.map((spec, wheel) => ({ spec, wheel })).filter(({ spec }) => spec.parts.includes(part));
      const source = mesh.geometry;
      if (!mine.length || !source.index) return;
      const matrix = toObject.clone().multiply(mesh.matrixWorld);
      const position = source.attributes.position;
      const owner = new Int8Array(position.count).fill(-1);
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(matrix);
        for (const { spec, wheel } of mine) {
          if (point.x > spec.x[0] && point.x < spec.x[1] && Math.hypot(point.y - spec.c[1], point.z - spec.c[2]) < spec.r) {
            owner[i] = wheel;
            break;
          }
        }
      }
      const rest: number[] = [];
      const taken: number[][] = specs.map(() => []);
      const list = source.index.array;
      for (let i = 0; i < list.length; i += 3) {
        const a = list[i], b = list[i + 1], c = list[i + 2];
        const wheel = owner[a];
        (wheel >= 0 && wheel === owner[b] && wheel === owner[c] ? taken[wheel] : rest).push(a, b, c);
      }
      const inverse = matrix.clone().invert();
      for (const { spec, wheel } of mine) {
        if (!taken[wheel].length) continue;
        const geometry = subset(source, taken[wheel]);
        geometry.boundingSphere = new THREE.Sphere(
          new THREE.Vector3(...spec.c),
          Math.hypot(spec.r, spec.x[1] - spec.x[0]),
        ).applyMatrix4(inverse);
        const copy = new THREE.Mesh(geometry, mesh.material);
        copy.castShadow = mesh.castShadow;
        copy.matrixAutoUpdate = false;
        copy.matrix.makeTranslation(-spec.c[0], -spec.c[1], -spec.c[2]).multiply(matrix);
        pivots[wheel].pivot.add(copy);
      }
      mesh.geometry = subset(source, rest);
    });
    pivots.forEach(({ pivot }) => object.add(pivot));

    // Warna pelek: material roda polos (tanpa tekstur) paling terang; pelek bertekstur dianggap perak.
    let rim = new THREE.Color(0x9aa0a8);
    let best = -1;
    pivots.forEach(({ pivot }) => pivot.traverse((part: any) => {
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
    });
    const disc = new THREE.CircleGeometry(1, 40);
    geometries.push(disc);
    specs.forEach((spec, wheel) => {
      // Cakram di sisi luar roda (menghadap keluar mobil), ikut membelok bersama roda depan.
      const side = spec.c[0] >= 0 ? 1 : -1;
      const outer = (side > 0 ? spec.x[1] : spec.x[0]) - spec.c[0];
      const mesh = new THREE.Mesh(disc, blurMaterial);
      mesh.scale.setScalar(spec.r * 0.985);
      mesh.rotation.y = side * Math.PI / 2;
      mesh.position.x = outer + side * spec.r * 0.01;
      mesh.renderOrder = 2;
      mesh.visible = false;
      pivots[wheel].pivot.add(mesh);
      blurs.push(mesh);
    });
  }

  return {
    /** speed dalam m/detik (negatif = mundur), steer dalam radian (positif = kiri), scale = ukuran mobil di arena. */
    update(speed: number, steer: number, scale: number, dt: number) {
      let fastest = 0;
      for (const { pivot, radius, front } of pivots) {
        const spin = speed / (radius * scale);
        fastest = Math.max(fastest, Math.abs(spin));
        pivot.rotation.x = (pivot.rotation.x + MAX_VISIBLE_SPIN * Math.tanh(spin / MAX_VISIBLE_SPIN) * dt) % (Math.PI * 2);
        if (front) pivot.rotation.y = steer;
      }
      if (blurMaterial) {
        const t = Math.min(1, Math.max(0, (fastest - BLUR_START) / (BLUR_FULL - BLUR_START)));
        blurMaterial.opacity = 0.9 * t * t * (3 - 2 * t);
        const show = blurMaterial.opacity > 0.02;
        for (const mesh of blurs) mesh.visible = show;
      }
    },
    dispose() {
      geometries.forEach(geometry => geometry.dispose());
      blurMaterial?.map?.dispose();
      blurMaterial?.dispose();
    },
  };
}
