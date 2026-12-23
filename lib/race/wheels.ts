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
const MAX_VISIBLE_SPIN = 20;

/** `object` adalah scene GLTF mobil. Geometri aslinya (dipakai bersama cache) tidak diubah. */
export function createWheels(THREE: any, object: any, specs: WheelSpec[] | undefined) {
  const geometries: any[] = [];
  const pivots: { pivot: any; radius: number; front: boolean }[] = [];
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
  }

  return {
    /** speed dalam m/detik (negatif = mundur), steer dalam radian (positif = kiri), scale = ukuran mobil di arena. */
    update(speed: number, steer: number, scale: number, dt: number) {
      for (const { pivot, radius, front } of pivots) {
        const spin = speed / (radius * scale);
        pivot.rotation.x = (pivot.rotation.x + MAX_VISIBLE_SPIN * Math.tanh(spin / MAX_VISIBLE_SPIN) * dt) % (Math.PI * 2);
        if (front) pivot.rotation.y = steer;
      }
    },
    dispose() {
      geometries.forEach(geometry => geometry.dispose());
    },
  };
}
