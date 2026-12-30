/* Dunia balap: model sirkuit GLB asli dari folder Track ditambah langit, cahaya, dan cuaca.
 * Tidak ada lagi lintasan atau pemandangan buatan; semua yang terlihat berasal dari model. */
import { createReflections } from './reflections';
import type { Scenery } from './scenery';
import { createSurface, type Surface } from './surface';
import type { Verge, VergeMap } from './verge';

type Look = {
  top: number; horizon: number; fog: [number, number];
  /** Arah matahari (belum dinormalkan) dan kuat bayangannya 0..1. */
  dir: [number, number, number]; shade: number;
  sun: number; sunIntensity: number; sky: number; ground: number; ambient: number; environment: number;
  exposure: number; clouds: number; glow: number; rain: boolean;
  /** Kuat kontras dan warna kamera film. */ grade: number;
  /** Warna tampil aspal di cuaca ini, untuk mengisi celah antar bagian model. */ soil: [number, number, number];
};

const LOOKS: Record<string, Look> = {
  CERAH: {
    top: 0x86b0de, horizon: 0xdfe9f3, fog: [380, 2050], dir: [0.62, 0.74, 0.4], shade: 0.94,
    sun: 0xffedcf, sunIntensity: 5.3, sky: 0xdbe6f8, ground: 0x6f6650, ambient: 0.7, environment: 0.6,
    exposure: 1.0, clouds: 0.45, glow: 1, rain: false, grade: 1, soil: [0.37, 0.345, 0.31],
  },
  BERAWAN: {
    top: 0xc2cad5, horizon: 0xe2e6ea, fog: [320, 1900], dir: [0.45, 0.9, 0.3], shade: 0.4,
    sun: 0xf4f3f0, sunIntensity: 1.9, sky: 0xe8edf3, ground: 0x625d52, ambient: 1.3, environment: 0.7,
    exposure: 1.08, clouds: 0.8, glow: 0.35, rain: false, grade: 0.6, soil: [0.37, 0.37, 0.365],
  },
  HUJAN: {
    top: 0xa3abb4, horizon: 0xc6ccd1, fog: [60, 900], dir: [0.3, 1, 0.2], shade: 0,
    sun: 0xdfe6ee, sunIntensity: 0.7, sky: 0xdde3e9, ground: 0x45464a, ambient: 1.35, environment: 0.8,
    exposure: 1.04, clouds: 0.95, glow: 0.06, rain: true, grade: 0.5, soil: [0.27, 0.28, 0.29],
  },
  // Senja: matahari rendah keemasan, langit jingga ke ungu, bayangan panjang.
  SENJA: {
    top: 0x9297c4, horizon: 0xf9d8ae, fog: [300, 1800], dir: [0.82, 0.24, 0.42], shade: 0.84,
    sun: 0xffc28a, sunIntensity: 4.9, sky: 0xc2cee6, ground: 0x5e5348, ambient: 1.0, environment: 0.62,
    exposure: 1.1, clouds: 0.5, glow: 1, rain: false, grade: 0.75, soil: [0.31, 0.26, 0.26],
  },
  // Balapan malam di bawah lampu sorot: langit gelap, lintasan tetap terang dengan cahaya putih hangat dari atas.
  MALAM: {
    top: 0x02040c, horizon: 0x1a1f33, fog: [320, 1700], dir: [0.12, 1, 0.08], shade: 0,
    sun: 0xfff1dc, sunIntensity: 2.7, sky: 0xc9d3ee, ground: 0x2c2822, ambient: 1.1, environment: 0.5,
    exposure: 1.0, clouds: 0.3, glow: 0, rain: false, grade: 0.55, soil: [0.27, 0.27, 0.265],
  },
};

/** Kunci LOOKS untuk nama cuaca. */
export const lookName = (weather: string) => (weather.includes('HUJAN') ? 'HUJAN' : weather in LOOKS ? weather : 'BERAWAN');
export const lookFor = (weather: string) => LOOKS[lookName(weather)];

/** Kurva warna seperti kamera (Uchimura, dipakai Gran Turismo): bagian tengah apa adanya, terang melandai halus.
 *  Dipasang sebagai CustomToneMapping three.js, jadi dihitung di tiap bahan tanpa lintasan tambahan. */
export function installFilm(THREE: any) {
  const plain = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  const chunks = THREE.ShaderChunk;
  if (chunks.tonemapping_pars_fragment.includes(plain)) {
    chunks.tonemapping_pars_fragment = chunks.tonemapping_pars_fragment.replace(plain, `
vec3 filmCurve( vec3 x ) {
  const float P = 1.0, a = 1.08, m = 0.22, l = 0.4, c = 1.28;
  const float l0 = ( P - m ) * l / a, S0 = m + l0, S1 = m + a * l0, C2 = a * P / ( P - S1 );
  vec3 w0 = 1.0 - smoothstep( 0.0, m, x ), w2 = step( m + l0, x ), w1 = 1.0 - w0 - w2;
  vec3 T = m * pow( x / m, vec3( c ) ), S = P - ( P - S1 ) * exp( - C2 * ( x - S0 ) / P ), L = m + a * ( x - m );
  return T * w0 + L * w1 + S * w2;
}
vec3 CustomToneMapping( vec3 color ) {
  color = max( color * toneMappingExposure, 0.0 );
  // Warna sangat terang memudar ke putih, seperti sensor kamera; bukan menjadi warna neon.
  float peak = max( color.r, max( color.g, color.b ) );
  color = mix( color, vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.05 + 0.24 * smoothstep( 0.9, 3.4, peak ) );
  return saturate( filmCurve( color ) );
}`);
  }
  return THREE.CustomToneMapping;
}

/** Siapkan model sirkuit: statis (tanpa hitung matriks tiap bingkai) dan material yang aman. */
export function prepareTrack(THREE: any, track: any) {
  const textures = new Set<any>();
  track.traverse((object: any) => {
    object.matrixAutoUpdate = false;
    object.updateMatrix();
    if (!object.isMesh) return;
    object.castShadow = false;
    object.receiveShadow = false;
    [object.material].flat().forEach((material: any) => {
      if (!material) return;
      // Ekspor Sketchfab kadang memakai metalness 1 tanpa peta logam: tampak hitam tanpa pantulan.
      if (material.metalness > 0.5 && !material.metalnessMap) material.metalness = 0.05;
      // Tanpa ini tribun, dinding, dan tanah mengilap seperti plastik.
      if ('roughness' in material && !material.roughnessMap && !material.transparent) material.roughness = Math.max(material.roughness, 0.78);
      if (material.alphaTest > 0) material.transparent = false;
      // Lapisan tipis di atas aspal (karet racing line, bekas ban): selalu di atas aspal, tanpa kedip z-fighting.
      if (material.userData?.overlay) {
        material.transparent = true;
        material.depthWrite = false;
        material.polygonOffset = true;
        material.polygonOffsetFactor = -2;
        material.polygonOffsetUnits = -2;
      }
      for (const value of Object.values(material)) if ((value as any)?.isTexture) textures.add(value);
      material.side = material.side ?? THREE.FrontSide;
    });
  });
  track.updateMatrixWorld(true);
  return textures;
}

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 soil; uniform float fill; uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor;
  uniform float sunGlow; uniform float cover; uniform float time; uniform float night; uniform float radiance;
  uniform sampler2D noise;
  varying vec3 vDir;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float field(vec2 uv){
    return texture2D(noise, uv * 0.021 + time * 0.00018).g * 0.56 + texture2D(noise, uv * 0.067 - time * 0.0002).b * 0.27
         + texture2D(noise, uv * 0.23).g * 0.12 + texture2D(noise, uv * 0.71).b * 0.05;
  }
  void main(){
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    // Udara: pucat di cakrawala, makin pekat ke atas; terang di sekitar matahari.
    vec3 col = mix(horizon, top, 1.0 - exp(-h * 4.2));
    col = mix(col, horizon, exp(-h * 16.0) * 0.6);
    float mu = max(dot(d, sunDir), 0.0);
    col += sunColor * (pow(mu, 6.0) * 0.12 + pow(mu, 48.0) * 0.2 + pow(mu, 700.0) * 1.6) * sunGlow;
    if (d.y > 0.01) {
      vec2 uv = d.xz / (d.y + 0.11) * 7.0;
      float n = field(uv);
      float low = 0.86 - cover * 0.62;
      float body = smoothstep(low, low + 0.2, n);
      // Sisi awan yang menghadap matahari terang, perut awan kelabu.
      float beyond = field(uv + normalize(sunDir.xz + 1e-3) * 1.7);
      float lit = clamp(0.62 + (n - beyond) * mix(3.4, 1.5, smoothstep(0.6, 0.9, cover)), 0.0, 1.0);
      vec3 bright = mix(vec3(0.93, 0.95, 0.97), sunColor, 0.22 + 0.3 * pow(mu, 3.0) * sunGlow);
      vec3 belly = mix(top, horizon, 0.5) * mix(0.84, 0.8, cover);
      vec3 cloud = mix(belly, mix(horizon * 1.02, bright, 0.35 + 0.65 * (1.0 - smoothstep(0.7, 0.95, cover))), lit);
      cloud = mix(cloud, belly * 1.12, smoothstep(low + 0.18, low + 0.42, n) * 0.55);
      // malam: awan tipis disinari cahaya kota dari bawah, bukan matahari
      cloud = mix(cloud, vec3(0.1, 0.1, 0.14), night);
      col = mix(col, cloud, body * smoothstep(0.01, 0.13, d.y) * 0.94);
    }
    if (night > 0.5 && d.y > 0.04) {
      // bintang: titik kecil acak yang berkelip pelan, memudar dekat cakrawala yang terang oleh kota
      vec2 cell = floor(d.xz / (d.y + 0.35) * 260.0);
      float star = step(0.9965, hash(cell)) * (0.55 + 0.45 * sin(time * 1.7 + hash(cell + 3.1) * 40.0));
      col += vec3(0.85, 0.9, 1.0) * star * smoothstep(0.04, 0.35, d.y) * 0.8;
      // pendar oranye kota di cakrawala
      col += vec3(0.13, 0.105, 0.1) * pow(1.0 - h, 6.0) * 0.6;
    }
    // radiance > 0: untuk peta pantulan (cahaya linear); selain itu warna siap tampil.
    // Cahaya langit dibuat lebih netral: teduh di bawah tribun tidak membiru.
    if (radiance > 0.0) col = mix(vec3(dot(pow(max(col, 0.0), vec3(1.9)), vec3(0.3, 0.5, 0.2))), pow(max(col, 0.0), vec3(1.9)), 0.35) * radiance + sunColor * pow(mu, 900.0) * 14.0 * sunGlow;
    if (radiance <= 0.0) col = mix(col, soil, fill * smoothstep(-0.012, -0.03, vDir.y / length(vDir)));
    gl_FragColor = vec4(col, 1.0);
  }`;

// Langit dari foto (public/scenery): diputar supaya mataharinya tepat di arah cahaya. Titik derau halus mencegah garis gradasi.
const PHOTO_FRAGMENT = /* glsl */ `
  uniform vec3 soil; uniform float fill; uniform sampler2D photo; uniform float turn; uniform float low; uniform float radiance; uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunGlow;
  varying vec3 vDir;
  void main(){
    vec3 d = normalize(vDir);
    float up = (asin(clamp(d.y, -1.0, 1.0)) * 57.29578 - low) / (90.0 - low);
    vec3 col = texture2D(photo, vec2(atan(d.z, d.x) * 0.15915494 + turn, clamp(up, 0.002, 0.998))).rgb;
    float mu = max(dot(d, sunDir), 0.0);
    if (radiance > 0.0) {
      col = pow(col, vec3(2.2)) * radiance;
      col += sunColor * (pow(mu, 24.0) * 0.5 + pow(mu, 900.0) * 14.0) * sunGlow;
    } else {
      col += sunColor * (pow(mu, 10.0) * 0.05 + pow(mu, 120.0) * 0.12) * sunGlow * (1.0 - col);
      col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    }
    if (radiance <= 0.0) col = mix(col, soil, fill * smoothstep(-0.012, -0.03, vDir.y / length(vDir)));
    gl_FragColor = vec4(col, 1.0);
  }`;

export type ArenaOptions = { scenery: Scenery; /** Sisi kubus pantulan (piksel). */ mirror: number; /** Lihat SurfaceOptions. */ verge?: Verge; vergeMap?: VergeMap | null; lite?: boolean; rich?: boolean; plus?: boolean; shadowSize?: number };

export function createArena(THREE: any, renderer: any, track: any, weather: string, options: ArenaOptions) {
  const look = lookFor(weather);
  const night = look === LOOKS.MALAM;
  const scene = new THREE.Scene();
  const photo = options.scenery.sky;
  const horizon = photo ? new THREE.Color().setRGB(...photo.horizon) : new THREE.Color(look.horizon);
  scene.background = horizon;
  scene.fog = new THREE.Fog(horizon, look.fog[0], look.fog[1]);
  renderer.toneMappingExposure = look.exposure;

  // Permukaan kering (Lambert) tidak memakai peta pantulan: cahaya langitnya dititipkan ke lampu belahan ini.
  scene.add(new THREE.HemisphereLight(look.sky, look.ground, look.ambient * (look.rain ? 1 : 1.75)));
  const sun = new THREE.DirectionalLight(look.sun, look.sunIntensity);
  sun.position.set(...look.dir).normalize();
  scene.add(sun);
  const bounce = new THREE.DirectionalLight(look.sky, look.sunIntensity * 0.1);
  bounce.position.set(-0.5, 0.35, -0.45);
  scene.add(bounce);
  const sunDir = sun.position.clone().normalize();

  // Putaran foto langit: mataharinya dibawa ke arah cahaya.
  const turn = photo ? photo.sun[0] / 360 + 0.5 - Math.atan2(sunDir.z, sunDir.x) / (Math.PI * 2) : 0;

  /* Permukaan: aspal, rumput, basah, dan bayangan matahari. */
  const surface: Surface = createSurface(THREE, renderer, { sunDir, sunColor: new THREE.Color(look.sun), shine: look.sunIntensity * look.glow, skyColor: horizon, wet: look.rain, night, shade: look.shade, verge: options.verge, vergeMap: options.vergeMap, lite: options.lite, rich: options.rich, plus: options.plus, shadowSize: options.shadowSize,
    photos: { ...options.scenery, ring: photo?.ring ?? null, ringTurn: turn },
  });
  surface.patchTrack(track);

  /* Langit: foto, atau (malam, atau fotonya gagal diunduh) kubah atmosfer dengan awan dari derau dan pendar matahari. */
  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(look.top) },
      horizon: { value: horizon.clone() },
      sunDir: { value: sunDir },
      sunColor: { value: new THREE.Color(look.sun) },
      sunGlow: { value: look.glow },
      cover: { value: look.clouds },
      night: { value: night ? 1 : 0 },
      time: { value: 40 },
      radiance: { value: 0 },
      // Celah serambut di antara potongan aspal model menampakkan langit (titik-titik terang): di bawah cakrawala diisi warna aspal.
      soil: { value: new THREE.Vector3(...look.soil) },
      // Dari udara (tur sirkuit, helikopter) yang tampak di luar peta tetap kabut langit.
      fill: { value: 1 },
      noise: { value: surface.noise },
      ...(photo ? { photo: { value: photo.texture }, turn: { value: turn }, low: { value: photo.low } } : {}),
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: photo ? PHOTO_FRAGMENT : SKY_FRAGMENT,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), skyMaterial);
  sky.frustumCulled = false;

  /* Pantulan: langit yang sama di atas, tanah di bawah; dipakai cat mobil, kaca, dan aspal basah. */
  const pmrem = new THREE.PMREMGenerator(renderer);
  const mirror = new THREE.Scene();
  const ground = new THREE.Mesh(
    new THREE.SphereGeometry(90, 24, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: new THREE.Color(look.ground).multiplyScalar(night ? 0.5 : look.rain ? 0.45 : 0.8) }),
  );
  // Pagar, tribun, dan pepohonan di sekeliling: pita gelap tipis di atas cakrawala.
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(80, 80, 11, 32, 1, true),
    new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: horizon.clone().multiplyScalar(0.28) }),
  );
  skirt.position.y = 3;
  skyMaterial.uniforms.radiance.value = night ? 1.2 : 1.55;
  mirror.add(sky, ground, skirt);
  const reflections = pmrem.fromScene(mirror, 0, 1, 200);
  skyMaterial.uniforms.radiance.value = 0;
  [ground, skirt].forEach(part => { part.geometry.dispose(); part.material.dispose(); });
  scene.environment = reflections.texture;
  scene.environmentIntensity = look.environment;

  /* Pantulan sirkuit di sekitar mobil pemain. */
  const mirrorSky = new THREE.Mesh(sky.geometry, skyMaterial.clone());
  for (const name of ['photo', 'noise']) if (skyMaterial.uniforms[name]) mirrorSky.material.uniforms[name].value = skyMaterial.uniforms[name].value;
  mirrorSky.material.uniforms.radiance.value = night ? 1.2 : 1.55;
  mirrorSky.material.uniforms.sunGlow.value = look.glow * 0.4;
  mirrorSky.frustumCulled = false;
  mirrorSky.renderOrder = 50;
  mirrorSky.matrixAutoUpdate = mirrorSky.matrixWorldAutoUpdate = false;
  const share = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k / Math.PI);
  const mirrorCube = createReflections(THREE, renderer, track, mirrorSky, {
    sunDir, sun: share(look.sun, look.sunIntensity * (look.shade > 0 ? 0.8 : 1)), sky: share(look.sky, look.ambient * 1.75), ground: share(look.ground, look.ambient * 1.75),
    haze: horizon.clone().setRGB(...(horizon.toArray().map((v: number) => v ** 2.2) as [number, number, number])),
  }, surface.toneOf, options.mirror);
  surface.uniforms.surfMirror.value = mirrorCube.texture;

  // Digambar setelah semua benda padat: piksel langit yang tertutup sirkuit tidak dihitung sama sekali.
  sky.renderOrder = 50;
  scene.add(sky);
  scene.add(track);

  let time = 40;
  return {
    scene,
    sun,
    surface,
    /** Matahari untuk silau lensa: warna dan kuatnya (0 = tertutup awan/malam). */
    glare: { dir: sunDir, color: new THREE.Color(look.sun), power: look.glow >= 1 ? 1 : 0 },
    night,
    grade: look.grade,
    rain: look.rain,
    shade: look.shade,
    /** Gambar pantulan sekitar mobil pemain: satu sisi kubus, atau semuanya (all). */
    reflect: mirrorCube.update,
    /** at, heading: mobil pemain (peta bayangan matahari mengikutinya). now = siapkan seluruh peta sekarang juga. */
    update(camera: any, dt: number, at?: any, heading = 0, now = false) {
      time += dt;
      sky.position.copy(camera.position);
      skyMaterial.uniforms.time.value = time;
      if (at) {
        skyMaterial.uniforms.fill.value = Math.max(0, Math.min(1, 1.6 - Math.abs(camera.position.y - at.y) / 8));
        surface.update(dt, at, heading, now);
      }
    },
    dispose() {
      surface.dispose();
      mirrorCube.dispose();
      mirrorSky.material.dispose();
      photo?.texture.dispose();
      reflections.dispose();
      pmrem.dispose();
      scene.traverse((object: any) => {
        object.geometry?.dispose();
        [object.material].flat().forEach((material: any) => {
          if (!material) return;
          Object.values(material).forEach((value: any) => value?.isTexture && value.dispose());
          material.dispose();
        });
      });
    },
  };
}

export type LightColor = 'off' | 'red' | 'yellow' | 'green';

const LAMP_COLORS: Record<Exclude<LightColor, 'off'>, number> = { red: 0xff1a1a, yellow: 0xffc21a, green: 0x1aff5a };

/** Lampu start di panel gantry model: 5 kolom x 2 baris, merah menyala satu per satu, lalu kuning, lalu hijau. */
export function createStartLights(THREE: any, scene: any, panels: { x: number; y: number; z: number; width: number; height: number; heading: number }[]) {
  const columns = 5;
  const lamps: { column: number; core: any; glow: any }[] = [];
  const offColor = new THREE.Color(0x1c0c0c);
  const group = new THREE.Group();
  for (const panel of panels) {
    const holder = new THREE.Group();
    holder.position.set(panel.x, panel.y, panel.z);
    holder.rotation.y = panel.heading;
    const spacing = panel.width / columns;
    const radius = Math.min(spacing * 0.34, panel.height * 0.2);
    const coreGeometry = new THREE.CircleGeometry(radius, 20);
    const glowGeometry = new THREE.CircleGeometry(radius * 2.4, 20);
    for (let column = 0; column < columns; column++) {
      for (const row of [-0.22, 0.22]) {
        const core = new THREE.Mesh(coreGeometry, new THREE.MeshBasicMaterial({ color: offColor.clone(), toneMapped: false }));
        const glow = new THREE.Mesh(glowGeometry, new THREE.MeshBasicMaterial({
          color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        }));
        const x = -panel.width / 2 + spacing * (column + 0.5);
        core.position.set(x, row * panel.height, 0.14);
        glow.position.set(x, row * panel.height, 0.16);
        holder.add(core, glow);
        lamps.push({ column, core, glow });
      }
    }
    group.add(holder);
  }
  scene.add(group);
  let shown = '';
  return {
    /** count = jumlah kolom merah yang menyala; kuning dan hijau menyalakan semua kolom. */
    set(color: LightColor, count = columns) {
      const key = `${color}:${count}`;
      if (key === shown) return;
      shown = key;
      for (const lamp of lamps) {
        const on = color !== 'off' && (color !== 'red' || lamp.column < count);
        if (on) {
          const hex = LAMP_COLORS[color as Exclude<LightColor, 'off'>];
          lamp.core.material.color.setHex(hex).multiplyScalar(1.6);
          lamp.glow.material.color.setHex(hex);
          lamp.glow.material.opacity = 0.55;
        } else {
          lamp.core.material.color.copy(offColor);
          lamp.glow.material.opacity = 0;
        }
      }
    },
  };
}
