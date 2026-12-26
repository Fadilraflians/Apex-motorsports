/* Permukaan sirkuit yang realistis, untuk semua model sirkuit tanpa mengubah berkasnya.
 *
 * Tekstur bawaan model terang dan datar. Shader materialnya ditambahi (onBeforeCompile):
 *  - aspal: gelap seperti aslinya, berbutir, bernoda, garis putih tetap putih;
 *  - rumput: hijau hidup dengan bercak dan helai halus;
 *  - basah (hujan): aspal gelap mengilap, genangan yang memantulkan langit, riak tetes hujan;
 *  - bayangan matahari dari tribun, pohon, pagar, dan jembatan (peta bayangan yang digambar bertahap).
 * Jenis permukaan ditentukan per piksel (kemiringan dan warna), jadi tidak bergantung pada nama material. */

type Uniform<T = any> = { value: T };

export type SurfaceOptions = { sunDir: any; sunColor: any; /** Terang matahari dan warna cakrawala, untuk kilap aspal. */ shine: number; skyColor: any; wet: boolean; night: boolean; /** 0..1: kuat bayangan matahari. */ shade: number };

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
  texture.anisotropy = 4;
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
varying vec3 vSurf;
uniform highp sampler2DShadow surfSun;
uniform mat4 surfSunMatrix;
uniform float surfShade;
uniform float surfTexel;
float surfSunlight(vec3 p) {
  if (surfShade <= 0.0) return 1.0;
  vec3 c = (surfSunMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  float edge = smoothstep(0.0, 0.05, min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y)));
  if (edge <= 0.0 || c.z >= 1.0) return 1.0;
  float t = surfTexel;
  // Jauh: satu contoh saja (sudah dihaluskan perangkat keras), dekat: empat contoh.
  if (dot(p - cameraPosition, p - cameraPosition) > 3600.0) return mix(1.0, texture(surfSun, vec3(c.xy, c.z)), edge * surfShade);
  float lit = texture(surfSun, vec3(c.xy + vec2(-0.6, -1.1) * t, c.z))
            + texture(surfSun, vec3(c.xy + vec2(1.1, -0.6) * t, c.z))
            + texture(surfSun, vec3(c.xy + vec2(0.6, 1.1) * t, c.z))
            + texture(surfSun, vec3(c.xy + vec2(-1.1, 0.6) * t, c.z));
  return mix(1.0, lit * 0.25, edge * surfShade);
}
`;

const PARS_FRAGMENT = /* glsl */ `
#include <common>
${SHADE_PARS}
uniform sampler2D surfNoise;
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

// Setelah warna tekstur diketahui: kenali permukaan dan perkaya warnanya.
const COLOR = /* glsl */ `
#include <alphatest_fragment>
float surfRough = -1.0;
float surfPuddle = 0.0;
float surfWetness = 0.0;
float surfLeaf = 0.0;
float surfTar = 0.0;
vec2 surfBump = vec2(0.0);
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
    vec2 p = vSurf.xz;
    // Bercak besar dan sedang terlihat dari mana saja; butiran hanya dihitung di dekat kamera.
    vec4 mid = texture2D(surfNoise, p * 0.061 + 0.37);
    vec4 wide = texture2D(surfNoise, p * 0.0071 + 0.11);
    float near = 1.0 - smoothstep(12.0, 60.0, away);
    vec4 fine = vec4(0.5), stone = vec4(0.5);
    if (near > 0.0) {
      fine = mix(fine, texture2D(surfNoise, p * 0.83), near);
      stone = mix(stone, texture2D(surfNoise, p * vec2(2.6, 2.3)), near);
    }

    // Aspal: agregat halus, noda dan tambalan samar, bercak besar. Kontras kasar tekstur bawaan diredam.
    float road = surfTone.x * (1.0 + (stone.r - 0.5) * 0.75 + (fine.r - 0.5) * 0.4 + (fine.g - 0.5) * 0.16 + (mid.g - 0.5) * 0.3 + (wide.b - 0.5) * 0.22);
    vec3 tar = mix(vec3(lum), c, 0.6) * mix(1.0, surfTone.z / max(lum, 0.02), 0.22 + 0.3 * near) * road * vec3(1.01, 1.0, 0.975);
    c = mix(c, tar, surfTar);

    // Rumput: warna ditarik ke hijau alami, bercak kering, helai dan bayangan kecil di antaranya.
    float dry = smoothstep(0.45, 0.85, wide.g * 0.6 + mid.b * 0.5);
    vec3 turf = lum * surfTone.y * mix(vec3(0.62, 1.2, 0.3), vec3(1.12, 1.12, 0.46), dry * 0.55);
    turf *= 1.0 + (stone.r - 0.5) * 1.5 + (fine.g - 0.5) * 0.55 + (mid.g - 0.5) * 0.45;
    c = mix(c, mix(c, turf, 0.78), grass);

    #ifdef SURF_WET
      // Air mengisi pori: warna menggelap. Genangan di cekungan (bercak derau), hanya di permukaan rata.
      float bare = flatness * (1.0 - grass);
      float pool = smoothstep(0.56, 0.7, mid.g * 0.62 + wide.b * 0.4 + (fine.g - 0.5) * 0.1);
      surfPuddle = pool * bare * surfTar * surfWet;
      surfWetness = surfWet * bare;
      c *= mix(1.0, mix(0.6, 0.42, surfPuddle), surfWetness);
      c *= mix(1.0, 0.8, surfWet * grass);
      surfRough = mix(0.3 + (fine.r - 0.5) * 0.18, 0.05, surfPuddle);
      surfBump = (fine.rg - 0.5) * 0.09 * (1.0 - surfPuddle * 0.92);
      if (away < 26.0 && bare > 0.0) {
        float close = 1.0 - smoothstep(12.0, 26.0, away);
        vec2 rings = surfRipple(p * 2.6, surfTime) + surfRipple(p * 3.7 + 7.3, surfTime * 1.1);
        surfBump += rings * close * mix(0.05, 0.2, surfPuddle);
      }
    #else
      surfBump = (stone.ra - 0.5) * 0.2 * surfTar;
    #endif
  }
  #ifdef USE_ALPHATEST
    // Dedaunan (kartu bersilang): disinari dari atas seperti tajuk pohon, tidak menghitam di sisi yang membelakangi.
    surfLeaf = green * (1.0 - smoothstep(0.8, 0.95, slope));
    c = mix(c, c * surfTone.w, surfLeaf);
  #endif
  diffuseColor.rgb = max(c, 0.0);
}
float surfLit = surfSunlight(vSurf + surfFace * sign(dot(surfFace, cameraPosition - vSurf)) * 0.22);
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
  float glint = pow(max(dot(grain, halfway), 0.0), 34.0) * (0.05 + 0.95 * rim * rim * rim * rim * rim);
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
  float toSun = max(dot(normalize(vSurf - cameraPosition), surfSunDir), 0.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor + surfSunColor * pow(toSun, 9.0) * 0.18, surfHaze);
}
#endif
`;

const lightsWithShade = (THREE: any, factor: string) => {
  const call = 'getDirectionalLightInfo( directionalLight, directLight );';
  const chunk: string = THREE.ShaderChunk.lights_fragment_begin;
  return chunk.replace(call, `${call}\n#if UNROLLED_LOOP_INDEX == 0\ndirectLight.color *= ${factor};\n#endif`);
};

const SIZE = 2048;
/** Setengah sisi kotak bayangan (m) dan jarak ke depan mobil. */
const HALF = 150;
const AHEAD = 95;
/** Peta bayangan digambar ulang setelah mobil maju sejauh ini, dibagi ke beberapa bingkai agar tidak tersendat. */
const RENEW = 42;
const SLICES = 6;

export function createSurface(THREE: any, renderer: any, options: SurfaceOptions) {
  const noise = createNoise(THREE);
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

  const uniforms: Record<string, Uniform> = {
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

  // Cuaca kering memakai material Lambert: jauh lebih ringan daripada PBR penuh (tanpa peta pantulan), sedangkan kilap
  // aspal dihitung sendiri di atas. Hujan memakai PBR karena aspal basah memantulkan langit.
  const patched = new Map<any, any>();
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
    const [r, g, b] = meanOf(source);
    const lum = Math.max(0.01, 0.2126 * r + 0.7152 * g + 0.0722 * b);
    // Aspal sungguhan memantulkan ~10% cahaya, rumput ~9%: tekstur yang terlalu terang diturunkan ke sana.
    const road = Math.min(1.15, Math.max(0.3, (options.night ? 0.13 : 0.105) / lum));
    const turf = Math.min(1.3, Math.max(0.35, 0.092 / lum));
    const own = { ...uniforms, surfTone: { value: new THREE.Vector4(road, turf, lum, Math.min(2.6, Math.max(0.8, 0.085 / lum))) } };
    material.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, own);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS_VERTEX}`).replace('#include <project_vertex>', VERTEX);
      shader.fragmentShader = (options.wet ? '#define SURF_WET\n' : '') + shader.fragmentShader
        .replace('#include <common>', PARS_FRAGMENT)
        .replace('#include <alphatest_fragment>', COLOR)
        .replace('#include <roughnessmap_fragment>', ROUGHNESS)
        .replace('#include <normal_fragment_maps>', NORMAL)
        .replace('#include <lights_fragment_begin>', lightsWithShade(THREE, 'surfLit'))
        .replace('#include <opaque_fragment>', GLOSS)
        .replace('#include <fog_fragment>', FOG);
    };
    material.customProgramCacheKey = () => `surface-ground-${options.wet}`;
    return material;
  };

  /** Material mobil: hanya terkena bayangan sirkuit (mobil menggelap saat lewat di bawah jembatan atau tribun). */
  const patchCar = (material: any) => {
    if (!shading || !material?.isMeshStandardMaterial) return material;
    const copy = material.clone();
    copy.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS_VERTEX}`).replace('#include <project_vertex>', VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${SHADE_PARS}`)
        .replace('#include <lights_fragment_begin>', `float surfLit = surfSunlight(vSurf);\n${lightsWithShade(THREE, 'surfLit')}`);
    };
    copy.customProgramCacheKey = () => 'surface-car';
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
    patchCar,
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
      shown.dispose();
      drawn.dispose();
      solid.dispose();
      depthMaterials.forEach(material => material.dispose());
    },
  };
}

export type Surface = ReturnType<typeof createSurface>;
