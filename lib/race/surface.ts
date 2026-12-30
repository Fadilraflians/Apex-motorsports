/* Permukaan sirkuit yang realistis, untuk semua model sirkuit tanpa mengubah berkasnya.
 *
 * Tekstur bawaan model terang dan datar. Shader materialnya ditambahi (onBeforeCompile):
 *  - aspal: gelap seperti aslinya, berbutir, bernoda, garis putih tetap putih;
 *  - rumput: hijau hidup dengan bercak dan helai halus;
 *  - basah (hujan): aspal gelap mengilap, genangan yang memantulkan langit, riak tetes hujan;
 *  - bayangan matahari dari tribun, pohon, pagar, dan jembatan (peta bayangan yang digambar bertahap).
 * Jenis permukaan ditentukan per piksel (kemiringan dan warna), jadi tidak bergantung pada nama material. */

import { weaveCarbon } from '@/lib/carbon-fiber';
import type { Scenery } from './scenery';
import type { Verge, VergeMap } from './verge';

type Uniform<T = any> = { value: T };

/** Garis cat di lintasan (bukan deretan pohon atau jejak karet). */
const PAINTED = /line/i;
const NOT_PAINTED = /tree|race/i;
const FOLIAGE = /tree|pine|bush|leaf|leaves/i;

export type SurfaceOptions = { sunDir: any; sunColor: any; /** Terang matahari dan warna cakrawala, untuk kilap aspal. */ shine: number; skyColor: any; wet: boolean; night: boolean; /** 0..1: kuat bayangan matahari. */ shade: number;
  /** Foto aspal, noda, rumput, dan cakrawala (lib/race/scenery.ts). */
  photos: Pick<Scenery, 'tar' | 'spots' | 'turf'> & { ring: any; ringTurn: number };
  /** Lahan di luar jalur yang seharusnya rumput atau kerikil (lib/race/verge.ts). */
  verge?: Verge;
  vergeMap?: VergeMap | null;
  /** HP: perhitungan ringkas (SURF_LITE). */
  lite?: boolean;
  /** Laptop/PC dengan GPU kuat: bayangan lebih rinci dan aspal berbutir halus dari dekat (SURF_RICH). */
  rich?: boolean;
  /** HP dengan grafis Ultra: hitungan ringkas ditambah rincian dekat (SURF_PLUS), kuatnya diatur surfFine saat balapan. */
  plus?: boolean; /** Sisi peta bayangan sirkuit (piksel). */ shadowSize?: number };

/** Derau ubin 256x256: R butiran halus, G awan bercak, B bercak besar, A sel (kerikil/helai). */
export function createNoise(THREE: any) {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  let seed = 1337;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const lattice = (cells: number) => {
    const grid = Float32Array.from({ length: cells * cells }, random);
    return (x: number, y: number) => {
      const fx = (x / N) * cells, fy = (y / N) * cells;
      const ix = Math.floor(fx), iy = Math.floor(fy);
      const u = fx - ix, v = fy - iy;
      const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      const at = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)];
      const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * su;
      const low = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * su;
      return top + (low - top) * sv;
    };
  };
  const octaves = (first: number, count: number) => {
    const layers = Array.from({ length: count }, (_, i) => lattice(first * 2 ** i));
    const out = new Float32Array(N * N);
    let low = Infinity, high = -Infinity;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let value = 0, weight = 0.5;
      for (const layer of layers) { value += layer(x, y) * weight; weight *= 0.5; }
      out[y * N + x] = value;
      low = Math.min(low, value); high = Math.max(high, value);
    }
    return out.map(value => (value - low) / (high - low));
  };
  const cloud = octaves(4, 6), patch = octaves(6, 5);
  const grain = Float32Array.from({ length: N * N }, random);
  // Sel: jarak ke titik terdekat (kerikil).
  const cells = 32;
  const points = Array.from({ length: cells * cells }, () => [random(), random()]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const near = (grain[i] * 2 + grain[y * N + ((x + 1) % N)] + grain[((y + 1) % N) * N + x]) / 4;
    const cx = (x / N) * cells, cy = (y / N) * cells;
    let best = 9;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const gx = Math.floor(cx) + ox, gy = Math.floor(cy) + oy;
      const p = points[((gy + cells) % cells) * cells + ((gx + cells) % cells)];
      best = Math.min(best, Math.hypot(gx + p[0] - cx, gy + p[1] - cy));
    }
    data[i * 4] = near * 255;
    data[i * 4 + 1] = cloud[i] * 255;
    data[i * 4 + 2] = patch[i] * 255;
    data[i * 4 + 3] = Math.min(1, best) * 255;
  }
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

const PARS_VERTEX = /* glsl */ `
varying vec3 vSurf;
`;
const VERTEX = /* glsl */ `
#include <project_vertex>
{
  vec4 surfWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    surfWorld = instanceMatrix * surfWorld;
  #endif
  vSurf = (modelMatrix * surfWorld).xyz;
}
`;

const SHADE_PARS = /* glsl */ `
// SURF_LITE (HP): hitungan yang tidak terlihat bedanya di layar kecil dilewati.
#ifdef SURF_LITE
#ifdef SURF_PLUS
uniform float surfFine;        // 2 = semua rincian, 1 = tanpa bayangan halus, 0 = seperti Standar
#define SURF_CAR_TAPS 12
#define SURF_SUN_NEAR (surfFine > 1.5 ? 4900.0 : 500.0)
#else
#define SURF_CAR_TAPS 8
#define SURF_SUN_NEAR 500.0
#endif
#elif defined(SURF_RICH)
#define SURF_CAR_TAPS 24
#define SURF_SUN_NEAR 16900.0
#else
#define SURF_CAR_TAPS 14
#define SURF_SUN_NEAR 3600.0
#endif
varying vec3 vSurf;
uniform float surfCrisp;       // geseran tingkat mipmap (negatif = lebih rinci)
uniform highp sampler2DShadow surfSun;
uniform mat4 surfSunMatrix;
uniform float surfShade;
uniform float surfTexel;
uniform float surfLift;     // jarak aman dari permukaannya sendiri (m): lebih besar saat matahari rendah
uniform highp sampler2DShadow surfCarSun;
uniform mat4 surfCarMatrix;
uniform float surfCarShade;
uniform sampler2D surfCarHigh;
uniform vec4 surfCarSoft;
// Bayangan mobil di aspal: tepinya tajam di dekat ban dan melembut makin tinggi bagian mobil yang menghalangi matahari.
float surfCarGround(vec3 p) {
  if (surfCarShade <= 0.0) return 1.0;
  vec3 c = (surfCarMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  float edge = smoothstep(0.0, 0.06, min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y)));
  if (edge <= 0.0 || c.z >= 1.0) return 1.0;
  // Tidak ada mobil di sekitar titik ini.
  if (textureLod(surfCarHigh, c.xy, 5.0).r <= 0.0005) return 1.0;
  float sum = 0.0, top = 0.0;
  for (int i = 0; i < 9; i++) {
    float a = float(i) * 2.3999632;
    float h = textureLod(surfCarHigh, c.xy + vec2(cos(a), sin(a)) * sqrt(float(i) / 8.0) * surfCarSoft.y, 0.0).r;
    sum += h * h;
    top += h;
  }
  if (top <= 0.0) return 1.0;
  float wide = surfCarSoft.z + sum / top * surfCarSoft.x, lit = 0.0;
  for (int i = 0; i < SURF_CAR_TAPS; i++) {
    float a = float(i) * 2.3999632 + 0.7;
    lit += texture(surfCarSun, vec3(c.xy + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / float(SURF_CAR_TAPS)) * wide, c.z));
  }
  return mix(1.0, lit / float(SURF_CAR_TAPS), edge * surfCarShade);
}
// Versi ringkas untuk bodi mobil dan rumput.
float surfCarLight(vec3 p) {
  if (surfCarShade <= 0.0) return 1.0;
  vec3 c = (surfCarMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  float edge = smoothstep(0.0, 0.06, min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y)));
  if (edge <= 0.0 || c.z >= 1.0) return 1.0;
  float t = surfCarSoft.w;
  float lit = texture(surfCarSun, vec3(c.xy + vec2(-0.7, -1.6) * t, c.z))
            + texture(surfCarSun, vec3(c.xy + vec2(1.6, -0.7) * t, c.z))
            + texture(surfCarSun, vec3(c.xy + vec2(0.7, 1.6) * t, c.z))
            + texture(surfCarSun, vec3(c.xy + vec2(-1.6, 0.7) * t, c.z));
  return mix(1.0, lit * 0.25, edge * surfCarShade);
}
float surfSunlight(vec3 p) {
  if (surfShade <= 0.0) return 1.0;
  vec3 c = (surfSunMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  float edge = smoothstep(0.0, 0.05, min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y)));
  if (edge <= 0.0 || c.z >= 1.0) return 1.0;
  float t = surfTexel;
  // Jauh: satu contoh saja (sudah dihaluskan perangkat keras), dekat: empat contoh.
  if (dot(p - cameraPosition, p - cameraPosition) > SURF_SUN_NEAR) return mix(1.0, texture(surfSun, vec3(c.xy, c.z)), edge * surfShade);
  #ifdef SURF_RICH
    // Peta dua kali lebih rapat: tepi daun dan pagar terbaca, dihaluskan sedikit seperti bayangan sungguhan.
    float soft = 0.0;
    for (int i = 0; i < 9; i++) {
      float a = float(i) * 2.3999632 + 0.4;
      soft += texture(surfSun, vec3(c.xy + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 9.0) * 1.9 * t, c.z));
    }
    return mix(1.0, soft / 9.0, edge * surfShade);
  #else
  #ifdef SURF_PLUS
    // Di sekitar mobil: tepi bayangan daun dan pagar dihaluskan dengan delapan contoh.
    if (surfFine > 1.5 && dot(p - cameraPosition, p - cameraPosition) < 900.0) {
      float soft = 0.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 2.3999632 + 0.4;
        soft += textureLod(surfSun, vec3(c.xy + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 8.0) * 1.7 * t, c.z), 0.0);
      }
      return mix(1.0, soft / 8.0, edge * surfShade);
    }
  #endif
  float lit = texture(surfSun, vec3(c.xy + vec2(-0.6, -1.1) * t, c.z))
            + texture(surfSun, vec3(c.xy + vec2(1.1, -0.6) * t, c.z))
            + texture(surfSun, vec3(c.xy + vec2(0.6, 1.1) * t, c.z))
            + texture(surfSun, vec3(c.xy + vec2(-1.1, 0.6) * t, c.z));
  return mix(1.0, lit * 0.25, edge * surfShade);
  #endif
}
`;

const PARS_FRAGMENT = /* glsl */ `
#include <common>
${SHADE_PARS}
// Batu kecil aspal dan pori kerb dari dekat: 0..1.
#if defined(SURF_RICH)
#define SURF_STONES 1.0
#elif defined(SURF_PLUS)
#define SURF_STONES min(surfFine, 1.0)
#endif
uniform sampler2D surfNoise;
uniform sampler2D surfGrit;    // R butiran aspal, G/B kemiringannya
uniform sampler2D surfSpots;   // noda dan bekas ban
uniform sampler2D surfTurf;    // helai rumput
uniform sampler2D surfRing;    // warna cakrawala keliling
uniform float surfRingTurn;
uniform float surfVerge;       // 1 = kerikil, 2 = bahan jalur yang di luar tepinya rumput dan kerikil
uniform sampler2D surfEdge;    // jarak dari tepi lintasan (m), dan ruas yang diolah
uniform vec4 surfEdgeAt;
uniform float surfPaint;       // 1 = garis cat, 0.4 = lapangan rumput, -1 = pohon
uniform vec4 surfTone;     // x: penguat aspal, y: penguat rumput, z: cerah rata-rata tekstur, w: penguat dedaunan
uniform float surfWet;     // 0 kering .. 1 basah kuyup
uniform float surfTime;
uniform vec3 surfSunDir;
uniform vec3 surfSunColor;
uniform float surfShine;
uniform vec3 surfSky;
// Riak tetes hujan: cincin yang melebar di tiap sel, waktunya acak. Hasilnya kemiringan air (x, z).
vec2 surfRipple(vec2 p, float time) {
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  vec4 h = fract(sin(vec4(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)), dot(cell, vec2(419.2, 371.9)), dot(cell, vec2(91.7, 57.3)))) * 43758.5453);
  float t = fract(time * (0.9 + h.z * 0.7) + h.w);
  vec2 d = f - (h.xy - 0.5) * 0.5;
  float r = length(d);
  float ring = sin((r - t * 0.42) * 52.0) * smoothstep(0.09, 0.0, abs(r - t * 0.42)) * (1.0 - t);
  return d / max(r, 1e-3) * ring;
}
`;

// Tekstur dibaca setingkat lebih rinci dari biasanya: papan, pagar, dan marka di kejauhan tetap tajam. Tekstur dinding dan
// papan yang membesar dari dekat (aslinya hanya 128-512 piksel) ditegaskan tepinya: tulisan jadi bergaris bersih, bukan kabur.
const MAP = /* glsl */ `
#ifdef USE_MAP
{
  vec3 surfWall = cross(dFdx(vSurf), dFdy(vSurf));
  bool surfFloor = abs(surfWall.y) > 0.6 * length(surfWall);
  // Lantai (aspal) dilihat sangat landai: geseran penuh di sana menjadi garis-garis yang berkedip.
  vec4 surfRead = texture2D(map, vMapUv, surfFloor ? max(surfCrisp, -0.35) : surfCrisp);
  // Lubang pagar kawat dan celah daun tidak perlu dihitung cahaya dan bayangannya.
  #ifdef USE_ALPHATEST
    if (surfRead.a * diffuseColor.a < 0.04) discard;
  #elif !defined(OPAQUE)
    if (surfRead.a * diffuseColor.a < 0.012) discard;
  #endif
  #if !defined(SURF_LITE) || (defined(OPAQUE) && !defined(USE_ALPHATEST))
  vec2 surfSize = vec2(textureSize(map, 0)), surfAt = vMapUv * surfSize;
  float surfZoom = 1.0 / max(max(length(dFdx(surfAt)), length(dFdy(surfAt))), 1e-4);
  if (surfZoom > 1.2) {
    vec2 one = floor(surfAt - 0.5) + 0.5, f = surfAt - one, g = 1.0 - f;
    vec2 w0 = g * g * g / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
    vec2 low = w0 + w1, high = w2 + w3, a = (one - 1.0 + w1 / low) / surfSize, b = (one + 1.0 + w3 / high) / surfSize;
    vec4 smoothed = (textureLod(map, a, 0.0) * low.x + textureLod(map, vec2(b.x, a.y), 0.0) * high.x) * low.y
                  + (textureLod(map, vec2(a.x, b.y), 0.0) * low.x + textureLod(map, b, 0.0) * high.x) * high.y;
    vec2 t = 1.1 / surfSize;
    vec4 n = textureLod(map, vMapUv + vec2(0.0, t.y), 0.0), s = textureLod(map, vMapUv - vec2(0.0, t.y), 0.0);
    vec4 e = textureLod(map, vMapUv + vec2(t.x, 0.0), 0.0), w = textureLod(map, vMapUv - vec2(t.x, 0.0), 0.0);
    vec4 least = min(min(n, s), min(e, w)), most = max(max(n, s), max(e, w));
    vec4 middle = (least + most) * 0.5;
    surfRead = mix(surfRead, clamp(middle + (smoothed - middle) * 2.6, least, most), smoothstep(1.2, 2.4, surfZoom));
  }
  #endif
  diffuseColor *= surfRead;
}
#endif
`;

// Setelah warna tekstur diketahui: kenali permukaan dan perkaya warnanya.
const COLOR = /* glsl */ `
#include <alphatest_fragment>
float surfRough = -1.0;
float surfPuddle = 0.0;
float surfWetness = 0.0;
float surfLeaf = 0.0;
float surfTar = 0.0;
vec2 surfBump = vec2(0.0);
float surfGrain = 0.5;
float surfLawn = 0.0;
vec3 surfFace = normalize(cross(dFdx(vSurf), dFdy(vSurf)));
{
  float slope = abs(surfFace.y);
  vec3 c = diffuseColor.rgb;
  float hi = max(max(c.r, c.g), c.b);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float green = smoothstep(0.03, 0.2, (c.g - max(c.r * 0.93, c.b)) / (hi + 0.03)) * step(c.b, c.g);
  if (slope > 0.35) {
    float away = length(vSurf - cameraPosition);
    float flatness = smoothstep(0.8, 0.95, slope);
    float lo = min(min(c.r, c.g), c.b);
    float sat = (hi - lo) / (hi + 0.03);
    surfTar = flatness * (1.0 - smoothstep(0.2, 0.36, sat)) * (1.0 - smoothstep(0.42, 0.66, lum));
    float grass = green * smoothstep(0.35, 0.8, slope);
    float field = step(0.3, surfPaint) * step(surfPaint, 0.5);
    if (field > 0.0) {
      // Corak besar di foto rumput bawaan (ranting, daun raksasa) diredam; helainya digambar dari foto rumput rapat.
      lum = mix(lum, surfTone.z, 0.82);
      c = mix(c, vec3(0.95, 1.06, 0.6) * lum, 0.82);
      grass = smoothstep(0.35, 0.7, slope);
      surfTar = 0.0;
    }
    vec2 p = vSurf.xz;
    // Lahan di luar jalur: rumput di tepinya, kerikil di belakangnya (lib/race/verge.ts).
    float stony = step(0.5, surfVerge) * step(surfVerge, 1.5) * flatness;
    if (surfVerge > 1.5 && surfTar > 0.0) {
      vec2 beyond = texture2D(surfEdge, (p - surfEdgeAt.xy) * surfEdgeAt.zw).rg;
      if (beyond.g > 0.4 && beyond.r > 0.6) {
        float wave = (texture2D(surfNoise, p * 0.043).g - 0.5) * 1.6 + (texture2D(surfNoise, p * 0.31).g - 0.5) * 0.5;
        float out1 = smoothstep(0.95, 1.1, beyond.r) * smoothstep(0.45, 0.6, beyond.g) * surfTar;
        stony = out1 * smoothstep(5.0, 5.35, beyond.r + wave);
        grass = max(grass, out1 - stony);
        lum = mix(lum, surfTone.z, 0.82 * out1);
        c = mix(c, vec3(0.95, 1.06, 0.6) * lum, 0.82 * out1);
        surfTar *= 1.0 - out1;
      }
    }
    if (stony > 0.0) { surfTar *= 1.0 - stony; grass *= 1.0 - stony; }
    // Butiran, noda, dan helai diambil dari foto aspal dan rumput asli; dari jauh fotonya melebur sendiri jadi rata.
    // Tiap foto dipakai dalam dua skala dan arah supaya pengulangannya tidak terbaca.
    vec4 mid = texture2D(surfNoise, p * 0.061 + 0.37);
    vec4 wide = texture2D(surfNoise, p * 0.0071 + 0.11);
    vec2 p2 = vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8) * 0.131;
    #ifdef SURF_LITE
      // Butiran sudah melebur rata sejauh ini.
      vec3 grit = vec3(0.5), grit2 = vec3(0.5);
      float seen = 1.0 - smoothstep(70.0, 110.0, away);
      if (seen > 0.0) {
        grit = mix(grit, texture2D(surfGrit, p * 0.47).rgb, seen);
        grit2 = mix(grit2, texture2D(surfGrit, p2).rgb, seen);
      }
    #else
      vec3 grit = texture2D(surfGrit, p * 0.47).rgb;
      vec3 grit2 = texture2D(surfGrit, p2).rgb;
    #endif
    #ifdef SURF_STONES
      // Dari dekat batu-batu kecil aspalnya terlihat sendiri-sendiri.
      vec3 stones = vec3(0.5);
      float fine = (1.0 - smoothstep(14.0, 34.0, away)) * SURF_STONES;
      if (fine > 0.0) stones = mix(stones, texture2D(surfGrit, vec2(p.x * 0.6 + p.y * 0.8, p.y * 0.6 - p.x * 0.8) * 1.45).rgb, fine);
    #endif
    float spots = texture2D(surfSpots, p * 0.047).r * 2.0;
    float near = 1.0 - smoothstep(15.0, 80.0, away);
    surfGrain = grit.r * spots;

    // Aspal: agregat, noda dan tambalan, bercak besar. Kontras kasar tekstur bawaan diredam.
    float road = surfTone.x * mix(1.0, grit.r * 2.0, 0.62) * mix(1.0, grit2.r * 2.0, 0.34) * mix(1.0, spots, 0.42) * (1.0 + (mid.g - 0.5) * 0.2 + (wide.b - 0.5) * 0.3);
    vec3 tar = mix(vec3(lum), c, 0.5) * mix(1.0, surfTone.z / max(lum, 0.02), 0.3 + 0.35 * near) * road * vec3(1.02, 1.0, 0.965);
    #ifdef SURF_STONES
      tar *= mix(1.0, stones.r * 2.0, 0.5);
    #endif

    // Garis cat (batas lintasan): putih atau kuning, sedikit aus, tidak ikut digelapkan seperti aspal.
    if (surfPaint > 0.5) {
      float paint = smoothstep(0.1, 0.26, lum);
      vec3 coat = c / max(hi, 0.05) * 0.74 * mix(1.0, grit.r * 2.0, 0.22) * mix(1.0, spots, 0.16);
      c = mix(vec3(0.1) * road / max(surfTone.x, 0.01), coat, paint);
      surfTar = 1.0 - paint;
      grass = 0.0;
    } else {
      c = mix(c, tar, surfTar);
    }

    // Rumput: warna ditarik ke hijau alami, bercak kering, helai dan bayangan kecil di antaranya.
    #ifdef SURF_LITE
    if (grass > 0.0) {
    #endif
    float dry = smoothstep(0.42, 0.85, wide.g * 0.6 + mid.b * 0.5);
    vec3 blades = texture2D(surfTurf, p * 0.37).rgb * 2.0;
    vec3 turf = lum * surfTone.y * mix(vec3(0.72, 1.1, 0.34), vec3(1.2, 1.08, 0.52), dry * 0.6);
    turf *= mix(vec3(1.0), blades, 0.8) * (1.0 + (mid.g - 0.5) * 0.5 + (wide.b - 0.5) * 0.35);
    c = mix(c, mix(c, turf, 0.86), grass);
    surfLawn = grass;
    #ifdef SURF_LITE
    }
    #endif

    if (stony > 0.0) {
      // Kerikil: batu-batu kecil berbayang, dengan alur dan gundukan lebar.
      float cell = texture2D(surfNoise, p * 0.43).a, cell2 = texture2D(surfNoise, p2 * 1.9 + 0.2).a;
      float pebble = mix(0.62, 1.22, smoothstep(0.05, 0.55, 1.0 - min(cell, cell2))) * mix(1.0, grit.r * 2.0, 0.5);
      vec3 stone = vec3(0.37, 0.31, 0.215) * mix(vec3(1.0), vec3(0.88, 0.94, 1.08), mid.b) * (1.0 + (mid.g - 0.5) * 0.36 + (wide.b - 0.5) * 0.3);
      c = mix(c, stone * mix(1.0, pebble, 0.35 + 0.65 * near), stony);
      sat = mix(sat, 0.0, stony);
      surfLawn = max(surfLawn, stony);
    }

    // Tanah dan tebing kemerahan ditarik ke cokelat alami; cat putih lebar (marka, kerb) tidak menyilaukan.
    float soil = (1.0 - field) * step(c.g, c.r) * step(c.b, c.g) * smoothstep(0.12, 0.25, sat) * (1.0 - smoothstep(0.5, 0.68, sat)) * (1.0 - grass);
    c = mix(c, dot(c, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.16, 0.99, 0.74), soil * 0.6);
    c *= 1.0 - 0.3 * smoothstep(0.5, 0.95, lum) * flatness * (1.0 - surfTar) * step(surfPaint, 0.5);

    #ifdef SURF_WET
      // Air mengisi pori: warna menggelap. Genangan di cekungan (bercak derau), hanya di permukaan rata.
      float bare = flatness * (1.0 - grass);
      float pool = smoothstep(0.56, 0.7, mid.g * 0.62 + wide.b * 0.4 + (grit2.r - 0.5) * 0.2);
      surfPuddle = pool * bare * surfTar * surfWet;
      surfWetness = surfWet * bare;
      c *= mix(1.0, mix(0.6, 0.42, surfPuddle), surfWetness);
      c *= mix(1.0, 0.8, surfWet * grass);
      surfRough = mix(0.3 + (grit.r - 0.5) * 0.3, 0.05, surfPuddle);
      surfBump = (grit.gb - 0.5) * 0.4 * (1.0 - surfPuddle * 0.94);
      if (away < 26.0 && bare > 0.0) {
        float close = 1.0 - smoothstep(12.0, 26.0, away);
        vec2 rings = surfRipple(p * 2.6, surfTime) + surfRipple(p * 3.7 + 7.3, surfTime * 1.1);
        surfBump += rings * close * mix(0.05, 0.2, surfPuddle);
      }
    #else
      surfBump = ((grit.gb - 0.5) * 1.1 + (grit2.gb - 0.5) * 0.5) * surfTar;
      #ifdef SURF_STONES
        surfBump += (stones.gb - 0.5) * 0.9 * surfTar;
      #endif
    #endif
  }
  #ifndef USE_ALPHATEST
  {
    // Tekstur bawaan sirkuit hanya 128-512 piksel: dari dekat kerb, beton, dan dinding diberi serat halus supaya tidak
    // tampak licin dan kabur. Aspal dan rumput sudah punya seratnya sendiri; papan berwarna hanya sedikit.
    float near2 = 1.0 - smoothstep(12.0, 55.0, length(vSurf - cameraPosition));
    vec3 side = abs(surfFace);
    vec2 at2 = side.y > 0.6 ? vSurf.xz : side.x > side.z ? vSurf.zy : vSurf.xy;
    #ifdef SURF_PLUS
    // Aspal, rumput, dan yang jauh tidak memakai serat ini.
    float grain = 1.0;
    if (near2 * (1.0 - surfTar) * (1.0 - surfLawn) > 0.004) grain = texture2D(surfGrit, at2 * 0.83).r * 2.0;
    #else
    float grain = texture2D(surfGrit, at2 * 0.83).r * 2.0;
    #endif
    float vivid = side.y > 0.6 ? 0.0 : smoothstep(0.2, 0.5, (hi - min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b)) / (hi + 0.03));
    float worn = (1.0 - surfTar) * (1.0 - surfLawn);
    c *= mix(1.0, grain, near2 * mix(0.42, 0.1, vivid) * worn);
    #ifdef SURF_STONES
      // Dari dekat sekali: pori cat dan beton, dua kali lebih halus, dan cat yang terkelupas mengikuti pori itu.
      float close2 = (1.0 - smoothstep(7.0, 24.0, length(vSurf - cameraPosition))) * worn * (1.0 - vivid) * SURF_STONES;
      if (close2 > 0.0) {
        float pore = texture2D(surfGrit, vec2(at2.x * 0.6 + at2.y * 0.8, at2.y * 0.6 - at2.x * 0.8) * 2.3).r * 2.0;
        c *= mix(1.0, pore, close2 * 0.5);
        c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))) * 0.7, close2 * 0.55 * (1.0 - smoothstep(0.4, 0.72, grain * 0.5 + pore * 0.5)));
      }
    #endif
  }
  #endif
  #ifdef USE_ALPHATEST
    // Dedaunan (kartu bersilang): disinari dari atas seperti tajuk pohon, tidak menghitam di sisi yang membelakangi.
    surfLeaf = max(green, step(surfPaint, -0.5)) * (1.0 - smoothstep(0.8, 0.95, slope));
    // Terang daun disamakan ke tajuk sungguhan: pinus yang nyaris hitam ikut terbaca, dan hijaunya tidak neon.
    vec3 leaf = c * surfTone.w * mix(1.0, 0.075 / max(lum * surfTone.w, 0.012), 0.55);
    float shade = dot(leaf, vec3(0.2126, 0.7152, 0.0722));
    c = mix(c, mix(leaf, shade * vec3(0.86, 1.1, 0.5), 0.45), surfLeaf);
  #endif
  diffuseColor.rgb = max(c, 0.0);
}
float surfLit = surfSunlight(vSurf + surfFace * sign(dot(surfFace, cameraPosition - vSurf)) * surfLift);
surfLit *= surfCarGround(vSurf + surfSunDir * 0.03);
#ifdef SURF_NIGHT
  // Lampu sorot menghadap ke lintasan: bangunan tinggi dan pepohonan di atasnya tenggelam dalam gelap.
  surfLit *= 1.0 - 0.9 * smoothstep(5.0, 38.0, vSurf.y - cameraPosition.y);
#endif
`;

const ROUGHNESS = /* glsl */ `
#include <roughnessmap_fragment>
if (surfRough >= 0.0) roughnessFactor = mix(roughnessFactor, surfRough, min(1.0, surfWetness));
`;

const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), max(surfPuddle * 0.85, surfLeaf * 0.72)) + (viewMatrix * vec4(surfBump.x, 0.0, surfBump.y, 0.0)).xyz);
`;

// Kilap aspal kering: butirannya menangkap matahari rendah, dan aspal memucat di sudut pandang landai.
const GLOSS = /* glsl */ `
#ifndef SURF_WET
if (surfTar > 0.0) {
  vec3 toEye = normalize(cameraPosition - vSurf);
  vec3 halfway = normalize(toEye + surfSunDir);
  vec3 grain = normalize(vec3(surfBump.x, 1.0, surfBump.y));
  float rim = 1.0 - max(dot(toEye, halfway), 0.0);
  float glint = pow(max(dot(grain, halfway), 0.0), 26.0) * (0.04 + 0.5 * rim * rim * rim * rim * rim) * (0.55 + 0.9 * surfGrain);
  float graze = 1.0 - max(toEye.y, 0.0);
  graze *= graze; graze *= graze;
  outgoingLight += surfTar * (surfSunColor * glint * surfLit * surfShine + surfSky * graze * graze * 0.05);
}
#endif
#include <opaque_fragment>
`;

// Kabut: makin terang ke arah matahari, seperti udara sungguhan.
const FOG = /* glsl */ `
#ifdef USE_FOG
{
  float surfHaze = smoothstep(fogNear, fogFar, vFogDepth);
  vec3 surfWay = normalize(vSurf - cameraPosition);
  #ifdef SURF_RING
    // Kabut berwarna persis seperti langit di belakangnya.
    vec3 surfAir = texture2D(surfRing, vec2(atan(surfWay.z, surfWay.x) * 0.15915494 + surfRingTurn, 0.5)).rgb;
  #else
    vec3 surfAir = fogColor + surfSunColor * pow(max(dot(surfWay, surfSunDir), 0.0), 9.0) * 0.18;
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, surfAir, surfHaze);
}
#endif
`;

const lightsWithShade = (THREE: any, factor: string) => {
  const call = 'getDirectionalLightInfo( directionalLight, directLight );';
  const chunk: string = THREE.ShaderChunk.lights_fragment_begin;
  return chunk.replace(call, `${call}\n#if UNROLLED_LOOP_INDEX == 0\ndirectLight.color *= ${factor};\n#endif`);
};

const MIRROR_PARS = /* glsl */ `
uniform samplerCube surfMirror;
uniform float surfMirrorGain;
uniform vec3 surfSunDir;
uniform vec3 surfSunColor;
uniform float surfShine;
uniform float surfCabin;
`;
// Pantulan mengilap diambil dari kubus sirkuit di sekitar mobil; permukaan kusam tetap memakai peta langit yang halus.
const mirrored = (THREE: any) => {
  const call = /vec4 envMapColor = textureCubeUV\( envMap, envMapRotation \* reflectVec, roughness \);\s*return envMapColor\.rgb \* envMapIntensity;/;
  const chunk: string = THREE.ShaderChunk.envmap_physical_pars_fragment;
  return chunk.replace(call, `
      float surfSharp = 1.0 - smoothstep(0.42, 0.72, roughness);
      vec3 surfSoft = surfSharp < 1.0 ? textureCubeUV( envMap, envMapRotation * reflectVec, roughness ).rgb * envMapIntensity : vec3(0.0);
      if (surfSharp <= 0.0) return surfSoft;
      return mix(surfSoft, textureLod(surfMirror, reflectVec, roughness * 7.0).rgb * surfMirrorGain, surfSharp);`);
};
// Lapisan bening di atas cat: pantulan tajam yang menguat di sudut landai, dan kilau matahari.
const COAT = /* glsl */ `
#ifdef SURF_COAT
{
  vec3 toEye = normalize(vViewPosition);
  float rim = 1.0 - saturate(dot(nonPerturbedNormal, toEye));
  float fresnel = 0.045 + 0.955 * rim * rim * rim * rim * rim;
  vec3 way = inverseTransformDirection(reflect(-toEye, nonPerturbedNormal), viewMatrix);
  vec3 coat = textureLod(surfMirror, way, 0.4).rgb * surfMirrorGain;
  float glint = max(dot(way, surfSunDir), 0.0);
  outgoingLight = outgoingLight * (1.0 - fresnel) + coat * fresnel
    + surfSunColor * surfShine * surfLit * (pow(glint, 1400.0) * 5.0 + pow(glint, 90.0) * 0.05);
}
#endif
if (surfCabin > 0.0) outgoingLight += (diffuseColor.rgb * 0.17 + 0.006) * (1.0 - smoothstep(0.8, 1.5, length(vViewPosition)));
#include <opaque_fragment>
`;

/* Rumput tiga dimensi (lib/race/grass.ts): helai melebar sedikit di kejauhan supaya tidak berkedip, bergoyang oleh angin,
   dan berwarna sama dengan tanah di bawahnya. */
const GRASS_PARS = /* glsl */ `
attribute vec2 side; attribute vec4 spot; attribute float tall;
uniform vec3 grassFocus; uniform float grassTime; uniform float grassReach; uniform sampler2D surfNoise;
varying vec3 vTurf;
varying float vTip;
`;
const GRASS_VERTEX = /* glsl */ `
vec3 transformed;
{
  float away = distance(spot.xz, grassFocus.xz);
  float eye = distance(spot.xyz, cameraPosition);
  float spin = fract(sin(dot(spot.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
  mat2 turn = mat2(cos(spin), sin(spin), -sin(spin), cos(spin));
  float grown = tall * (1.0 - smoothstep(grassReach * 0.62, grassReach, away));
  vec2 flat2 = turn * (position.xz + side * (0.012 + 0.0012 * eye));
  float sway = (sin(grassTime * 2.1 + spot.x * 0.35 + spot.z * 0.21) + 0.5 * sin(grassTime * 5.3 + spot.z * 0.9)) * 0.16 * position.y;
  transformed = vec3(spot.x + flat2.x + sway * grown, spot.y + position.y * grown - 0.004, spot.z + flat2.y + sway * 0.6 * grown);
  vec4 mid = textureLod(surfNoise, spot.xz * 0.061 + 0.37, 1.0);
  vec4 wide = textureLod(surfNoise, spot.xz * 0.0071 + 0.11, 1.0);
  float dry = smoothstep(0.42, 0.85, wide.g * 0.6 + mid.b * 0.5);
  vTurf = spot.w * mix(vec3(0.72, 1.1, 0.34), vec3(1.2, 1.08, 0.52), dry * 0.6) * (1.0 + (mid.g - 0.5) * 0.5 + (wide.b - 0.5) * 0.35);
  vTurf *= mix(vec3(1.0), vec3(1.28, 1.12, 0.72), step(0.84, fract(spin * 7.31)) * 0.5);
  vTip = position.y;
}
`;

/** Setengah sisi kotak bayangan (m) dan jarak ke depan mobil. */
const HALF = 150;
const AHEAD = 95;
/** Peta bayangan digambar ulang setelah mobil maju sejauh ini, dibagi ke beberapa bingkai agar tidak tersendat. */
const RENEW = 42;
const SLICES = 6;

export function createSurface(THREE: any, renderer: any, options: SurfaceOptions) {
  const noise = createNoise(THREE);
  const lite = options.lite ? `#define SURF_LITE\n${options.plus ? '#define SURF_PLUS\n' : ''}` : options.rich ? '#define SURF_RICH\n' : '';
  /** Sisi peta bayangan sirkuit (piksel). */
  const SIZE = options.shadowSize ?? (options.rich ? 4096 : 2048);
  const shading = options.shade > 0;
  const makeTarget = () => {
    const depth = new THREE.DepthTexture(shading ? SIZE : 4, shading ? SIZE : 4, THREE.UnsignedIntType);
    depth.format = THREE.DepthFormat;
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    const target = new THREE.WebGLRenderTarget(shading ? SIZE : 4, shading ? SIZE : 4, { depthTexture: depth, format: THREE.RedFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    // Dibuat di GPU sekarang juga: shader selalu mengikat peta ini, juga di cuaca tanpa bayangan matahari.
    renderer.initRenderTarget(target);
    return target;
  };
  // Dua peta: yang lama tetap dipakai selagi yang baru digambar.
  let shown = makeTarget();
  let drawn = shading ? makeTarget() : shown;

  // Pengganti bila fotonya gagal diunduh: abu-abu rata.
  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  flat.needsUpdate = true;
  const { photos } = options;

  const uniforms: Record<string, Uniform> = {
    surfCrisp: { value: 0 },
    surfFine: { value: 2 },
    surfEdge: { value: options.vergeMap?.texture ?? flat },
    surfEdgeAt: { value: options.vergeMap?.frame ?? new THREE.Vector4() },
    surfGrit: { value: photos.tar ?? flat },
    surfSpots: { value: photos.spots ?? flat },
    surfTurf: { value: photos.turf ?? flat },
    surfRing: { value: photos.ring ?? flat },
    surfRingTurn: { value: photos.ringTurn },
    surfCarSun: { value: shown.depthTexture },
    surfCarMatrix: { value: new THREE.Matrix4() },
    surfCarShade: { value: 0 },
    surfCarHigh: { value: flat },
    surfCarSoft: { value: new THREE.Vector4(0, 0, 0, 1 / 2048) },
    surfMirror: { value: null },
    surfMirrorGain: { value: 1 },
    surfCabin: { value: 0 },
    surfNoise: { value: noise },
    surfWet: { value: options.wet ? 1 : 0 },
    surfTime: { value: 0 },
    surfSunDir: { value: options.sunDir },
    surfSunColor: { value: options.sunColor },
    surfShine: { value: options.shine },
    surfSky: { value: options.skyColor },
    surfSun: { value: shown.depthTexture },
    surfSunMatrix: { value: new THREE.Matrix4() },
    surfShade: { value: 0 },
    surfTexel: { value: 1 / SIZE },
    surfLift: { value: Math.max(0.22, 0.36 * Math.hypot(options.sunDir.x, options.sunDir.z)) },
  };

  /* ---------- Warna rata-rata tekstur ---------- */
  const probe = document.createElement('canvas');
  probe.width = probe.height = 8;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const means = new Map<any, number[]>();
  const meanOf = (material: any): number[] => {
    const image = material.map?.image;
    const tint = [material.color?.r ?? 1, material.color?.g ?? 1, material.color?.b ?? 1];
    if (!image || !ctx) return tint;
    let mean = means.get(image);
    if (!mean) {
      mean = [0.3, 0.3, 0.3];
      try {
        ctx.clearRect(0, 0, 8, 8);
        ctx.drawImage(image, 0, 0, 8, 8);
        const pixels = ctx.getImageData(0, 0, 8, 8).data;
        let weight = 0;
        const sum = [0, 0, 0];
        for (let i = 0; i < pixels.length; i += 4) {
          const a = pixels[i + 3] / 255;
          weight += a;
          for (let k = 0; k < 3; k++) sum[k] += linear(pixels[i + k] / 255) * a;
        }
        if (weight > 0) mean = sum.map(v => v / weight);
      } catch {
        // Gambar tidak bisa dibaca: pakai nilai tengah.
      }
      means.set(image, mean);
    }
    return mean.map((v, i) => v * tint[i]);
  };

  /* Tekstur rumput: hampir semua pikselnya warna tanah/daun dan cukup banyak yang hijau. */
  const lawn = document.createElement('canvas');
  lawn.width = lawn.height = 32;
  const lawnCtx = lawn.getContext('2d', { willReadFrequently: true });
  const lawns = new Map<any, boolean>();
  const turfs = new Set<any>();
  const isLawn = (material: any) => {
    const image = material.map?.image;
    if (!image || !lawnCtx || material.transparent || material.alphaTest > 0 || material.userData?.overlay) return false;
    let found = lawns.get(image);
    if (found === undefined) {
      found = false;
      try {
        lawnCtx.clearRect(0, 0, 32, 32);
        lawnCtx.drawImage(image, 0, 0, 32, 32);
        const data = lawnCtx.getImageData(0, 0, 32, 32).data;
        let earth = 0, green = 0, lum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
          lum += (r + g + b) / 3 / 1024;
          if (a > 250 && g > b * 1.08 && r > b * 0.9 && g > r * 0.82 && g < 190) earth++;
          if (g > r * 1.015 && g > b * 1.15) green++;
        }
        found = earth > 1024 * 0.88 && green > 1024 * 0.3 && lum > 24 && lum < 135;
      } catch { /* gambar tidak bisa dibaca */ }
      lawns.set(image, found);
    }
    return found;
  };

  // Cuaca kering memakai material Lambert: jauh lebih ringan daripada PBR penuh (tanpa peta pantulan), sedangkan kilap
  // aspal dihitung sendiri di atas. Hujan memakai PBR karena aspal basah memantulkan langit.
  const patched = new Map<any, any>();
  const tones = new Map<any, any>();
  const patchGround = (source: any): any => {
    if (!source?.isMeshStandardMaterial) return source;
    const known = patched.get(source);
    if (known) return known;
    let material = source;
    if (!options.wet) {
      material = new THREE.MeshLambertMaterial({
        name: source.name, color: source.color, map: source.map, alphaTest: source.alphaTest, transparent: source.transparent, opacity: source.opacity,
        side: source.side, depthWrite: source.depthWrite, emissive: source.emissive, emissiveMap: source.emissiveMap, emissiveIntensity: source.emissiveIntensity,
        polygonOffset: source.polygonOffset, polygonOffsetFactor: source.polygonOffsetFactor, polygonOffsetUnits: source.polygonOffsetUnits, vertexColors: source.vertexColors,
      });
      material.userData = source.userData;
    }
    patched.set(source, material);
    // Bahan yang bening total tidak terlihat, tapi tetap dihitung bila digambar.
    if (material.transparent && material.opacity < 0.01) material.visible = false;
    const [r, g, b] = meanOf(source);
    const lum = Math.max(0.01, 0.2126 * r + 0.7152 * g + 0.0722 * b);
    // Aspal sungguhan memantulkan ~10% cahaya, rumput ~9%: tekstur yang terlalu terang diturunkan ke sana.
    const road = Math.min(1.15, Math.max(0.3, (options.night ? 0.105 : 0.128) / lum));
    const { verge } = options;
    const painted = verge?.painted?.test(source.name) || (PAINTED.test(source.name) && !NOT_PAINTED.test(source.name));
    const turf = Math.min(1.3, Math.max(0.35, 0.092 / lum));
    const tone = new THREE.Vector4(road, turf, lum, Math.min(2.6, Math.max(0.8, 0.085 / lum)));
    tones.set(material, new THREE.Vector4(road, turf, lum, painted ? 1 : 0));
    const field = !painted && (verge?.lawn?.test(source.name) || isLawn(source));
    if (field) turfs.add(material);
    const own = { ...uniforms, surfTone: { value: tone }, surfPaint: { value: field ? 0.4 : painted ? 1 : FOLIAGE.test(source.name) ? -1 : 0 },
      surfVerge: { value: verge?.gravel?.test(source.name) ? 1 : options.vergeMap && verge?.shared?.test(source.name) ? 2 : 0 } };
    material.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, own);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS_VERTEX}`).replace('#include <project_vertex>', VERTEX);
      shader.fragmentShader = lite + (options.wet ? '#define SURF_WET\n' : '') + (options.night ? '#define SURF_NIGHT\n' : '') + (photos.ring ? '#define SURF_RING\n' : '') + shader.fragmentShader
        .replace('#include <common>', PARS_FRAGMENT)
        .replace('#include <map_fragment>', MAP)
        .replace('#include <alphatest_fragment>', COLOR)
        .replace('#include <roughnessmap_fragment>', ROUGHNESS)
        .replace('#include <normal_fragment_maps>', NORMAL)
        .replace('#include <lights_fragment_begin>', lightsWithShade(THREE, 'surfLit'))
        .replace('#include <opaque_fragment>', GLOSS)
        .replace('#include <fog_fragment>', FOG);
    };
    material.customProgramCacheKey = () => `surface-ground-${options.wet}-${options.night}-${!!photos.ring}`;
    return material;
  };

  /** Rumput tiga dimensi. */
  const patchGrass = (material: any, extra: Record<string, Uniform>) => {
    material.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, uniforms, extra);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS_VERTEX}${GRASS_PARS}`).replace('#include <begin_vertex>', GRASS_VERTEX).replace('#include <project_vertex>', VERTEX);
      shader.fragmentShader = lite + (photos.ring ? '#define SURF_RING\n' : '') + shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${SHADE_PARS}\nuniform vec3 surfSunDir; uniform vec3 surfSunColor; uniform sampler2D surfRing; uniform float surfRingTurn; uniform float surfWet; varying vec3 vTurf; varying float vTip;`)
        .replace('#include <alphatest_fragment>', `diffuseColor.rgb = vTurf * mix(0.62, 1.5, vTip) * (1.0 - 0.2 * surfWet);
float surfLit = surfSunlight(vSurf + vec3(0.0, 0.12, 0.0));
surfLit *= surfCarLight(vSurf + surfSunDir * 0.03);`)
        // Kedua sisi helai disinari dari atas, sama dengan tanahnya.
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_begin>', lightsWithShade(THREE, 'surfLit'))
        .replace('#include <opaque_fragment>', `
          // Matahari menembus helai: bercahaya bila dilihat melawan cahaya.
          outgoingLight += vTurf * surfSunColor * surfLit * vTip * 0.9 * pow(max(dot(normalize(vSurf - cameraPosition), surfSunDir), 0.0), 3.0);
          #include <opaque_fragment>`)
        .replace('#include <fog_fragment>', FOG);
    };
    material.customProgramCacheKey = () => `surface-grass-${!!photos.ring}`;
    return material;
  };

  /** Teduh kolong mobil (lihat contactShade): di aspal yang disinari matahari langsung pengaruhnya lebih kecil. */
  const patchContact = (material: any) => {
    material.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS_VERTEX}`).replace('#include <project_vertex>', VERTEX);
      shader.fragmentShader = lite + shader.fragmentShader.replace('#include <common>', `#include <common>\n${SHADE_PARS}`)
        .replace('#include <opaque_fragment>', `diffuseColor.a *= 0.96 - ${(0.68 * options.shade).toFixed(3)} * surfCarGround(vSurf) * surfSunlight(vSurf + vec3(0.0, surfLift, 0.0));\n#include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => `surface-contact-${options.shade}`;
    return material;
  };

  /** Material mobil: teduh di bawah jembatan, tribun, dan mobil lain; cat dan kacanya memantulkan sirkuit di
   *  sekelilingnya; bagian karbon beranyaman. */
  const patchCar = (material: any) => {
    if (!material?.isMeshStandardMaterial) return material;
    const copy = material.clone();
    const { carbon, paint, finish } = material.userData;
    const coat = paint && !(material.clearcoat > 0);
    copy.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS_VERTEX}`).replace('#include <project_vertex>', VERTEX);
      shader.fragmentShader = lite + (coat ? '#define SURF_COAT\n' : '') + shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${SHADE_PARS}\n${MIRROR_PARS}`)
        .replace('#include <envmap_physical_pars_fragment>', mirrored(THREE))
        .replace('#include <lights_fragment_begin>', `float surfLit = surfSunlight(vSurf);\nif (surfCarShade > 0.0) surfLit *= surfCarLight(vSurf + inverseTransformDirection(normal, viewMatrix) * 0.05 + surfSunDir * 0.09);\n${lightsWithShade(THREE, 'surfLit')}`)
        .replace('#include <opaque_fragment>', COAT);
      if (carbon) weaveCarbon(shader, carbon === 'mapped');
      // Potongan polos gabungan (lib/race/join-parts.ts): kekasaran dan kelogaman tiap titik.
      if (finish) {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 finish;\nvarying vec2 vFinish;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish.xy;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFinish;')
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;');
      }
      // Kisi, lampu, emblem, dan stiker mobil di depan tetap tajam dari jauh.
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n  diffuseColor *= texture2D(map, vMapUv, surfCrisp - 0.4);\n#endif');
    };
    copy.customProgramCacheKey = () => `surface-car-${carbon ?? ''}-${!!coat}-${!!finish}`;
    return copy;
  };

  /* ---------- Bayangan matahari dari sirkuit ---------- */
  const casters = new THREE.Scene();
  casters.matrixWorldAutoUpdate = false;
  const depthMaterials = new Map<any, any>();
  const solid = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
  const light = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 900);
  let count = 0;

  const patchTrack = (track: any) => {
    track.traverse((object: any) => {
      if (!object.isMesh) return;
      object.material = Array.isArray(object.material) ? object.material.map(patchGround) : patchGround(object.material);
      const materials = [object.material].flat();
      if (!shading) return;
      const material = materials[0];
      if (!material || material.userData?.overlay || material.transparent) return;
      let depth = solid;
      if (material.alphaTest > 0 && material.map) {
        depth = depthMaterials.get(material.map);
        if (!depth) {
          depth = solid.clone();
          depth.map = material.map;
          depth.alphaTest = 0.4;
          depthMaterials.set(material.map, depth);
        }
      }
      const caster = new THREE.Mesh(object.geometry, depth);
      caster.matrixAutoUpdate = false;
      caster.matrixWorldAutoUpdate = false;
      caster.matrixWorld.copy(object.matrixWorld);
      caster.layers.set(count % SLICES);
      count++;
      casters.add(caster);
    });
  };

  const centre = new THREE.Vector3(1e9, 0, 0);
  const goal = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  let slice = -1;
  const right = new THREE.Vector3(), lift = new THREE.Vector3();
  const aim = (x: number, y: number, z: number) => {
    light.position.set(x, y, z).addScaledVector(options.sunDir, 420);
    light.up.set(0, 1, 0);
    light.lookAt(x, y, z);
    light.updateMatrix();
    light.matrixWorld.copy(light.matrix);
    // Digeser tepat kelipatan satu piksel peta: tepi bayangan tidak merayap saat mobil melaju.
    const texel = (HALF * 2) / SIZE;
    right.setFromMatrixColumn(light.matrixWorld, 0);
    lift.setFromMatrixColumn(light.matrixWorld, 1);
    const a = light.position.dot(right), b = light.position.dot(lift);
    light.position.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(lift, Math.round(b / texel) * texel - b);
    light.updateMatrix();
    light.matrixWorld.copy(light.matrix);
    light.matrixWorldInverse.copy(light.matrixWorld).invert();
  };
  const drawSlice = (index: number) => {
    const before = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const shadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(drawn);
    renderer.autoClear = false;
    if (index === 0) renderer.clear(true, true, false);
    light.layers.set(index);
    renderer.render(casters, light);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    renderer.shadowMap.autoUpdate = shadowAuto;
  };
  const swap = () => {
    matrix.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse);
    uniforms.surfSunMatrix.value.copy(matrix);
    [shown, drawn] = [drawn, shown];
    uniforms.surfSun.value = shown.depthTexture;
    uniforms.surfShade.value = options.shade;
  };

  return {
    uniforms,
    noise,
    patchTrack,
    /** Penguat warna bahan sirkuit (sudah ditambal), untuk salinan sederhananya di pantulan. */
    toneOf: (material: any) => tones.get(material) ?? new THREE.Vector4(1, 1, 0.3, 1),
    /** Bahan ini lapangan rumput? */
    isTurf: (material: any) => turfs.has(material),
    /** Bahan yang digambar sebagai kerikil? */
    isGravel: (material: any) => Boolean(material.name && options.verge?.gravel?.test(material.name)),
    /** Lahan aspal yang diolah menjadi rumput/kerikil di titik ini (lib/race/verge.ts). */
    vergeAt: (x: number, z: number) => options.vergeMap?.kindAt(x, z) ?? null,
    patchCar,
    patchContact,
    patchGrass,
    /** at = posisi mobil pemain, heading = arah hadapnya. now = true: gambar seluruh peta saat itu juga. */
    update(dt: number, at: any, heading: number, now = false) {
      uniforms.surfTime.value += dt;
      if (!shading || !count) return;
      if (slice < 0) {
        goal.set(at.x + Math.sin(heading) * AHEAD, at.y, at.z + Math.cos(heading) * AHEAD);
        if (!now && goal.distanceTo(centre) < RENEW) return;
        centre.copy(goal);
        aim(goal.x, goal.y, goal.z);
        slice = 0;
      }
      do {
        drawSlice(slice++);
      } while (now && slice < SLICES);
      if (slice >= SLICES) {
        slice = -1;
        swap();
      }
    },
    dispose() {
      noise.dispose();
      flat.dispose();
      options.vergeMap?.texture.dispose();
      [photos.tar, photos.spots, photos.turf, photos.ring].forEach(texture => texture?.dispose());
      shown.dispose();
      drawn.dispose();
      solid.dispose();
      depthMaterials.forEach(material => material.dispose());
    },
  };
}

export type Surface = ReturnType<typeof createSurface>;
