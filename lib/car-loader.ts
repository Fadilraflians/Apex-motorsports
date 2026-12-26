/* Memuat model mobil sekali saja, lalu memakainya ulang di semua halaman. */

const PAINT = /paint|body|carroceria|exterior|_ext\d*$|^coloured$/i;
const NOT_PAINT = /caliper|window|glass|light|badge|misc|chassis|black|carbon|rough|trim|nero|interior|wheel|rim/i;
// Model yang catnya polos atau bernama lain: nama material bodi dan cat pabrikan yang dipasang.
const FACTORY: Record<string, { material: string; color: string; metalness: number; roughness: number }> = {
  '2022_lamborghini_countach_lpi800.glb': { material: 'carpaint', color: '#f2b200', metalness: 0.35, roughness: 0.24 },
  '2017_lamborghini_terzo_millennio.glb': { material: 'Carosserie', color: '#41464e', metalness: 0.75, roughness: 0.3 },
  'lamborghini_gt_vision.glb': { material: 'Material.001', color: '#f0560a', metalness: 0.55, roughness: 0.26 },
};
// Celah pada bodi yang memperlihatkan ban dari belakang: ditutup kisi gelap. Kotak [x0, x1, y0, y1, z], satuan model, dicerminkan kiri-kanan.
const COVERS: Record<string, [number, number, number, number, number]> = {
  '2017_lamborghini_terzo_millennio.glb': [0.19, 0.43, 0.135, 0.29, -0.722],
};
// Model yang disimpan siap pakai. Tiap model memakai puluhan MB memori GPU, jadi jangan terlalu banyak.
const LIMIT = 5;

type Entry = {
  scene: Promise<any>;
  listeners: Set<(percent: number) => void>;
  percent: number;
  users: number;
  disposePending: boolean;
  disposed: boolean;
};

const cache = new Map<string, Entry>();
const prefetching = new Set<string>();

// /cars disimpan browser sehari: model yang dibangun ulang diberi versi baru agar salinan lama tidak terpakai.
// Naikkan angka ini setiap kali isi public/cars berubah. Versi 3: tekstur WebP dan geometri meshopt (compress_cars.mjs).
const CARS_VERSION = 5;
export const carUrl = (file: string) => `/cars/${encodeURIComponent(file)}?v=${CARS_VERSION}`;

function disposeModel(root: any) {
  root.traverse((object: any) => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    [object.material].flat().forEach((material: any) => {
      Object.values(material).forEach((value: any) => value?.isTexture && value.dispose());
      material.dispose();
    });
  });
}

function disposeEntry(entry: Entry) {
  if (entry.disposed) return;
  if (entry.users > 0) {
    entry.disposePending = true;
    return;
  }
  entry.disposed = true;
  entry.scene.then(disposeModel).catch(() => {});
}

function releaseEntry(entry: Entry) {
  entry.users = Math.max(0, entry.users - 1);
  if (entry.users === 0 && entry.disposePending) disposeEntry(entry);
}

function load(url: string): Entry {
  const existing = cache.get(url);
  if (existing) {
    // Pindahkan ke urutan terbaru.
    cache.delete(url);
    cache.set(url, existing);
    return existing;
  }
  const entry: Entry = { listeners: new Set(), percent: 0, scene: Promise.resolve(), users: 0, disposePending: false, disposed: false };
  entry.scene = Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]).then(
    ([{ GLTFLoader }, { MeshoptDecoder }]) =>
      new Promise((resolve, reject) => {
        new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(
          url,
          (gltf: any) => resolve(gltf.scene),
          (event: ProgressEvent) => {
            if (!event.total) return;
            entry.percent = Math.min(99, Math.round((event.loaded / event.total) * 100));
            entry.listeners.forEach(listener => listener(entry.percent));
          },
          reject,
        );
      }),
  );
  entry.scene.catch(() => cache.delete(url));
  cache.set(url, entry);
  if (cache.size > LIMIT) {
    const [oldUrl, old] = cache.entries().next().value!;
    cache.delete(oldUrl);
    disposeEntry(old);
  }
  return entry;
}

/**
 * Salinan mobil siap pakai. Geometri dan tekstur dipakai bersama;
 * material cat disalin supaya tiap salinan bisa berwarna sendiri.
 */
export async function createCar(url: string, onProgress?: (percent: number) => void) {
  const entry = load(url);
  entry.users++;
  let ownershipTransferred = false;
  if (onProgress) {
    entry.listeners.add(onProgress);
    onProgress(entry.percent);
  }
  try {
    const object = (await entry.scene).clone(true);
    const file = decodeURIComponent(url.split('?')[0].split('/').pop() ?? '');
    const factory = FACTORY[file];
    const copies = new Map<any, any>();
    const paints: { material: any; original: any }[] = [];
    object.traverse((mesh: any) => {
      if (!mesh.isMesh) return;
      const swap = (material: any) => {
        // GLTFLoader menghapus titik pada nama, jadi keduanya dibandingkan tanpa titik.
        const body = factory ? material.name.replace(/\./g, '') === factory.material.replace(/\./g, '') : PAINT.test(material.name) && !NOT_PAINT.test(material.name);
        if (!material.color || !body) return material;
        if (!copies.has(material)) {
          const copy = material.clone();
          if (factory) {
            copy.color.set(factory.color);
            copy.metalness = factory.metalness;
            copy.roughness = factory.roughness;
          }
          copies.set(material, copy);
          paints.push({ material: copy, original: copy.color.clone() });
        }
        return copies.get(material);
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
    const extras: any[] = [];
    if (COVERS[file]) {
      const { BoxGeometry, Mesh, MeshStandardMaterial } = await import('three');
      const [x0, x1, y0, y1, z] = COVERS[file];
      const geometry = new BoxGeometry(x1 - x0, y1 - y0, 0.004);
      const material = new MeshStandardMaterial({ color: 0x060708, roughness: 0.85, metalness: 0.2 });
      extras.push(geometry, material);
      // Ditaruh paling akhir: nomor mesh bawaan model dipakai data roda (wheels.json).
      for (const side of [-1, 1]) {
        const cover = new Mesh(geometry, material);
        cover.position.set(side * (x0 + x1) / 2, (y0 + y1) / 2, z);
        object.add(cover);
      }
    }
    const car = {
      object,
      paintable: paints.length > 0,
      disposed: false,
      dispose() {
        if (this.disposed) return;
        this.disposed = true;
        copies.forEach(material => material.dispose());
        extras.forEach(item => item.dispose());
        releaseEntry(entry);
      },
      /** null = warna asli model. */
      setColor(color: string | null) {
        paints.forEach(({ material, original }) => (color ? material.color.set(color) : material.color.copy(original)));
      },
    };
    ownershipTransferred = true;
    return car;
  } finally {
    if (onProgress) entry.listeners.delete(onProgress);
    if (!ownershipTransferred) releaseEntry(entry);
  }
}

/**
 * Unduh dan olah model lebih awal (masuk cache model), agar menu Mobil dan Balapan langsung menampilkan
 * mobil pilihan tanpa menunggu unduhan dan penguraian GLB.
 */
export function warmCar(file: string) {
  load(carUrl(file));
}

/** Unduh lebih awal ke cache browser (tanpa mengolah), agar pindah mobil terasa instan. */
export function prefetchCar(file: string) {
  const url = carUrl(file);
  if (cache.has(url) || prefetching.has(url)) return;
  prefetching.add(url);
  fetch(url, { priority: 'low' } as RequestInit)
    .catch(() => {})
    .finally(() => prefetching.delete(url));
}
