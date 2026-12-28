/* Foto langit dan tekstur tanah (public/scenery, dibuat scripts/build_scenery.py). Bila gagal diunduh, balapan tetap
   jalan dengan langit dan butiran buatan shader. */

// Naikkan setiap kali isi public/scenery berubah: berkasnya disimpan browser sehari.
const SCENERY_VERSION = 1;
const url = (name: string) => `/scenery/${name}?v=${SCENERY_VERSION}`;

type SkyInfo = { low: number; skies: Record<string, { sun: [number, number]; horizon: [number, number, number][] }> };
export type Sky = {
  texture: any;
  /** Ketinggian terbawah foto (derajat). */
  low: number;
  /** Arah matahari di foto: keliling dan ketinggian (derajat). */
  sun: [number, number];
  /** Warna cakrawala keliling (siap tampil), 64 x 1. */
  ring: any;
  horizon: [number, number, number];
};
export type Scenery = { sky: Sky | null; tar: any; spots: any; turf: any };

const PHOTOS: Record<string, string> = { CERAH: 'cerah', BERAWAN: 'berawan', SENJA: 'senja', HUJAN: 'hujan' };

/** look = nama cuaca (kunci LOOKS); small = HP: foto langit setengah ukuran. */
export async function loadScenery(THREE: any, look: string, small: boolean): Promise<Scenery> {
  const loader = new THREE.TextureLoader();
  const image = (name: string) => loader.loadAsync(url(name)).catch(() => null);
  const tile = (name: string) => image(name).then((texture: any) => {
    if (texture) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    return texture;
  });
  const photo = PHOTOS[look];
  const [info, picture, tar, spots, turf] = await Promise.all([
    photo ? fetch(url('langit.json')).then(r => r.json() as Promise<SkyInfo>).catch(() => null) : null,
    photo ? image(`langit-${photo}${small ? '-s' : ''}.webp`) : null,
    tile('aspal.jpg'), tile('noda.webp'), tile('rumput.webp'),
  ]);
  let sky: Sky | null = null;
  const about = info?.skies[photo];
  if (picture && about) {
    picture.wrapS = THREE.RepeatWrapping;
    // Tanpa mipmap: tidak ada garis di sambungan kiri-kanan foto.
    picture.generateMipmaps = false;
    picture.minFilter = THREE.LinearFilter;
    const n = about.horizon.length;
    const data = new Uint8Array(n * 4);
    const mean: [number, number, number] = [0, 0, 0];
    about.horizon.forEach((c, i) => {
      c.forEach((v, k) => { data[i * 4 + k] = Math.round(v * 255); mean[k] += v / n; });
      data[i * 4 + 3] = 255;
    });
    const ring = new THREE.DataTexture(data, n, 1);
    ring.wrapS = THREE.RepeatWrapping;
    ring.minFilter = ring.magFilter = THREE.LinearFilter;
    ring.needsUpdate = true;
    sky = { texture: picture, low: info!.low, sun: about.sun, ring, horizon: mean };
  }
  return { sky, tar, spots, turf };
}
