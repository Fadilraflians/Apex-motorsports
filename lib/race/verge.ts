/* Tepi lintasan. Beberapa model sirkuit memakai aspal abu-abu untuk semua lahan di luar jalur, sehingga batas lintasannya
 * tidak terbaca. Di sini ditentukan lahan mana yang seharusnya rumput atau kerikil:
 *  - bahan yang memang terpisah dari jalurnya disebut namanya;
 *  - bila lahan itu sebahan dengan jalurnya, dipakai peta jarak dari tepi lintasan pada ruas yang disebut (L kiri, R kanan). */
import type { Course } from './course';

export type Verge = {
  lawn?: RegExp; gravel?: RegExp;
  /** Garis cat yang nama bahannya tidak menyebut garis. */ painted?: RegExp;
  /** Bahan jalur yang juga dipakai lahan di luarnya. */ shared?: RegExp;
  parts?: ['L' | 'R', number, number][];
};

export const VERGES: Record<number, Verge> = {
  1: { lawn: /^cota_pits_(26|29)$/, gravel: /^cota_pits_32$/, painted: /^cota_pits_28$/ },
  3: { painted: /^MOTOROLA_63$/ },
  5: { lawn: /^(Prato|14)$/, gravel: /^Out$/, shared: /^tarmac$/, parts: [['R', 1730, 1890], ['L', 4545, 4640]] },
  7: {
    shared: /^drs_floor_a_01\.001_(76|75|14)$/,
    parts: [['L', 470, 605], ['L', 1190, 1325], ['R', 2430, 2525], ['L', 2560, 2705], ['L', 3355, 3515], ['R', 3600, 3705], ['L', 3850, 4030]],
  },
  9: { gravel: /^asph_mid\.001$/, shared: /^asph\.003$/, parts: [['R', 530, 870], ['R', 3125, 3300]] },
  10: {
    shared: /^asphalt\.001$/,
    parts: [['L', 290, 900], ['R', 470, 720], ['R', 780, 1320], ['L', 1080, 1320], ['R', 1560, 1920], ['L', 2285, 2730], ['L', 2880, 3240],
      ['L', 3590, 3990], ['R', 3960, 4020], ['L', 4020, 4090], ['L', 4790, 5110], ['L', 5400, 5660]],
  },
};

/** Lebar lahan yang diolah dari tepi lintasan (m). */
const WIDE = 46;

export type VergeMap = { texture: any; /** x, z sudut dan 1/ukuran. */ frame: any; kindAt(x: number, z: number): 'rumput' | 'kerikil' | null };

/** Peta jarak (m) dari tepi lintasan; kanal kedua 1 di ruas yang diolah. */
export function createVergeMap(THREE: any, course: Course, parts: NonNullable<Verge['parts']>, size: number): VergeMap {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < course.n; i++) {
    x0 = Math.min(x0, course.x[i]); x1 = Math.max(x1, course.x[i]);
    z0 = Math.min(z0, course.z[i]); z1 = Math.max(z1, course.z[i]);
  }
  x0 -= WIDE + 12; z0 -= WIDE + 12; x1 += WIDE + 12; z1 += WIDE + 12;
  const w = x1 - x0, h = z1 - z0;
  const cols = w >= h ? size : Math.ceil((size * w) / h), rows = w >= h ? Math.ceil((size * h) / w) : size;
  const away = new Float32Array(cols * rows).fill(60), on = new Uint8Array(cols * rows);
  const pace = Math.min(w / cols, h / rows) * 0.6;
  const spot = (s: number, lane: number) => {
    const { i, u } = course.indexAt(s);
    const j = course.wrap(i + 1);
    // Arah lintasan dihaluskan antar titik ukur: tanpa itu tersisa celah berbentuk kipas jauh di sisi luar tikungan.
    const tx = course.tx[i] + (course.tx[j] - course.tx[i]) * u, tz = course.tz[i] + (course.tz[j] - course.tz[i]) * u, size = Math.hypot(tx, tz);
    const x = course.x[i] + (course.x[j] - course.x[i]) * u - (tz / size) * lane, z = course.z[i] + (course.z[j] - course.z[i]) * u + (tx / size) * lane;
    return Math.floor(((z - z0) / h) * rows) * cols + Math.floor(((x - x0) / w) * cols);
  };
  for (const [side, from, to] of parts) {
    const sign = side === 'L' ? -1 : 1;
    const road = side === 'L' ? course.roadLeft : course.roadRight, wall = side === 'L' ? course.wallLeft : course.wallRight;
    // Di sisi luar tikungan titik-titiknya merenggang: langkahnya diperkecil supaya tidak berlubang.
    for (let s = from; s <= to; s += pace / (1 + (WIDE + 14) * Math.abs(course.curve[course.indexAt(s).i]))) {
      const { i } = course.indexAt(s);
      const far = Math.min(WIDE, wall[i] - road[i] + 0.5);
      for (let d = -4; d <= far; d += pace) {
        const k = spot(s, sign * (road[i] + d));
        if (away[k] > d) away[k] = d;
        on[k] = 1;
      }
    }
  }
  // Jalur balapnya sendiri (juga ruas lain yang lewat di dekatnya) tidak pernah tertutup.
  for (let s = 0; s < course.length; s += pace) {
    const { i } = course.indexAt(s);
    for (let lane = -course.roadLeft[i]; lane <= course.roadRight[i]; lane += pace) {
      const k = spot(s, lane), d = Math.max(-course.roadLeft[i] - lane, lane - course.roadRight[i]);
      if (away[k] > d) away[k] = d;
    }
  }
  const data = new Uint16Array(cols * rows * 2);
  const one = THREE.DataUtils.toHalfFloat(1);
  for (let k = 0; k < away.length; k++) {
    data[k * 2] = THREE.DataUtils.toHalfFloat(away[k]);
    data[k * 2 + 1] = on[k] ? one : 0;
  }
  const texture = new THREE.DataTexture(data, cols, rows, THREE.RGFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return {
    texture,
    frame: new THREE.Vector4(x0, z0, 1 / w, 1 / h),
    kindAt(x, z) {
      const cx = Math.floor(((x - x0) / w) * cols), cz = Math.floor(((z - z0) / h) * rows);
      if (cx < 0 || cz < 0 || cx >= cols || cz >= rows) return null;
      const k = cz * cols + cx;
      return !on[k] || away[k] < 0.8 ? null : away[k] < 4.5 ? 'rumput' : 'kerikil';
    },
  };
}
