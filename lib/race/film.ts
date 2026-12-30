/* Kamera film: gambar arena diolah sekali lagi sebelum tampil, seperti hasil kamera siaran sungguhan.
 *
 *  - teduh sekitar (SSAO): celah, kolong mobil, dan kaki tembok menggelap;
 *  - pendar cahaya terang dan silau matahari yang tertutup bila ada benda di depannya;
 *  - tepi benda dihaluskan, permukaan dipertajam, kontras dan warna seperti foto, tepi gambar sedikit redup.
 *  Tidak ada buram gerak: sekeliling tetap tajam saat melaju.
 *
 * Skala gambar (terhadap layar): di atas 1 adegan digambar lebih besar dari layar (sampai 8K) lalu dirapatkan; di bawah 1
 * digambar lebih kecil lalu dibesarkan dengan filter tajam (SHARP_UP).
 *
 * Adegan digambar ke tekstur dengan warna dan tone mapping yang persis sama dengan gambar langsung ke kanvas. Skala
 * dinamis hanya mengecilkan area yang dipakai; tekstur dibuat ulang hanya bila skalanya melewati ukuran yang ada. */
import { LENS } from './rain';

const FULL = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const AO_FRAGMENT = /* glsl */ `
  uniform sampler2D depthMap; uniform vec2 region; uniform vec2 limit; uniform vec2 span; uniform vec2 planes; uniform vec2 size;
  varying vec2 vUv;
  float far(vec2 uv) {
    float d = texture2D(depthMap, min(uv * region, limit)).r;
    return planes.x * planes.y / (planes.y - d * (planes.y - planes.x));
  }
  vec3 at(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * span * z, z); }
  void main() {
    float z = far(vUv);
    if (z > 140.0) { gl_FragColor = vec4(1.0); return; }
    vec3 p = at(vUv, z);
    vec2 t = 1.0 / size;
    // Arah permukaan dari tetangga yang paling dekat kedalamannya (tepi benda tidak ikut tercampur).
    float zr = far(vUv + vec2(t.x, 0.0)), zl = far(vUv - vec2(t.x, 0.0)), zu = far(vUv + vec2(0.0, t.y)), zd = far(vUv - vec2(0.0, t.y));
    vec3 dx = abs(zr - z) < abs(zl - z) ? at(vUv + vec2(t.x, 0.0), zr) - p : p - at(vUv - vec2(t.x, 0.0), zl);
    vec3 dy = abs(zu - z) < abs(zd - z) ? at(vUv + vec2(0.0, t.y), zu) - p : p - at(vUv - vec2(0.0, t.y), zd);
    vec3 n = normalize(cross(dy, dx));
    if (dot(n, p) > 0.0) n = -n;
    float reach = clamp(0.75 / (z * span.y * 2.0), 3.0 * t.y, 0.11);
    // Arah contoh berputar dalam kotak 4x4 piksel; CALM_FRAGMENT merata-ratakan tepat satu kotak, jadi tidak tersisa bintik.
    vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
    float turn = (mod(cell.x * 5.0 + cell.y * 9.0 + floor(cell.y * 0.5) * 2.0, 16.0) + 0.5) / 16.0 * 6.2831853;
    float shade = 0.0;
    for (int i = 0; i < TAPS; i++) {
      float k = (float(i) + 0.6) / float(TAPS);
      float a = turn + float(i) * 2.3999632;
      vec2 uv = vUv + vec2(cos(a) * span.y / span.x, sin(a)) * reach * k;
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
      vec3 v = at(uv, far(uv)) - p;
      float d2 = dot(v, v);
      shade += max(dot(v, n) - 0.012 * z * 0.12 - 0.015, 0.0) / (d2 + 0.03) * smoothstep(1.7, 0.5, sqrt(d2));
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - shade * 0.95 / float(TAPS), 0.0, 1.0)), 1.0);
  }`;

const CALM_FRAGMENT = /* glsl */ `
  uniform sampler2D source; uniform vec2 region; uniform vec2 limit; uniform vec2 size;
  varying vec2 vUv;
  float pick(vec2 o) { return texture2D(source, min((vUv + o / size) * region, limit)).r; }
  void main() { gl_FragColor = vec4(vec3((pick(vec2(-0.5)) + pick(vec2(1.5)) + pick(vec2(-0.5, 1.5)) + pick(vec2(1.5, -0.5))) * 0.25), 1.0); }`;

const BRIGHT_FRAGMENT = /* glsl */ `
  uniform sampler2D source; uniform vec2 region; uniform vec2 limit; uniform vec2 size;
  varying vec2 vUv;
  vec3 pick(vec2 o) {
    vec3 c = texture2D(source, min((vUv + o / size) * region, limit)).rgb;
    // Terang sungguhan, bukan sekadar warna pekat: cat merah tidak ikut berpendar.
    float peak = max(c.r, max(c.g, c.b)) * 0.4 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.6;
    return c * smoothstep(0.76, 0.98, peak);
  }
  void main() { gl_FragColor = vec4((pick(vec2(-0.25)) + pick(vec2(0.25)) + pick(vec2(-0.25, 0.25)) + pick(vec2(0.25, -0.25))) * 0.25, 1.0); }`;

const SOFT_FRAGMENT = /* glsl */ `
  uniform sampler2D source; uniform vec2 size;
  varying vec2 vUv;
  void main() {
    vec2 t = 1.0 / size;
    vec3 c = texture2D(source, vUv).rgb * 0.28;
    c += (texture2D(source, vUv + t * vec2(1.0, 0.4)).rgb + texture2D(source, vUv - t * vec2(1.0, 0.4)).rgb
        + texture2D(source, vUv + t * vec2(-0.4, 1.0)).rgb + texture2D(source, vUv - t * vec2(-0.4, 1.0)).rgb) * 0.18;
    gl_FragColor = vec4(c, 1.0);
  }`;

/* Berkas cahaya versi HP: dihitung di gambar seperempat ukuran, lalu dilembutkan. */
const BEAM_FRAGMENT = /* glsl */ `
  uniform sampler2D depthMap; uniform vec2 region; uniform vec2 limit; uniform vec2 span; uniform vec3 sunAt;
  varying vec2 vUv;
  void main() {
    float close = length((vUv - sunAt.xy) * vec2(span.x / span.y, 1.0)), open = 0.0;
    if (close < 0.7) {
      vec2 way = (sunAt.xy - vUv) * min(1.0, 0.5 / max(close, 0.001)) / 14.0;
      vec2 q = vUv + way * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      for (int i = 0; i < 14; i++) {
        q += way;
        if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) open += step(0.99999, textureLod(depthMap, min(q * region, limit), 0.0).r);
      }
      open /= 14.0;
      open *= open * exp(-close * 2.4) * smoothstep(0.7, 0.15, close);
    }
    gl_FragColor = vec4(vec3(open), 1.0);
  }`;

const SHOW_VERTEX = /* glsl */ `
  uniform sampler2D depthMap; uniform vec2 region; uniform vec3 sunAt; uniform vec2 span;
  varying vec2 vUv; varying float vSun;
  void main() {
    vUv = uv;
    // Seberapa banyak matahari terlihat: contoh kedalaman di sekelilingnya.
    float seen = 0.0;
    if (sunAt.z > 0.0) for (int i = 0; i < 12; i++) {
      float a = float(i) * 2.4, r = 0.004 + 0.0016 * float(i);
      vec2 q = sunAt.xy + vec2(cos(a) * span.y / span.x, sin(a)) * r;
      if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) seen += step(0.99999, textureLod(depthMap, q * region, 0.0).r);
    }
    vSun = seen / 12.0 * sunAt.z;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const showFragment = (rainy: boolean) => /* glsl */ `
  uniform sampler2D source; uniform sampler2D depthMap; uniform sampler2D aoMap; uniform sampler2D glowA; uniform sampler2D glowB; uniform sampler2D glowC;
  uniform vec2 region; uniform vec2 limit; uniform vec2 texel; uniform vec2 aoTexel; uniform vec2 aoRegion; uniform vec2 aoLimit;
  uniform vec2 wide; uniform float ao; uniform float glow; uniform float sharp; uniform float grade;
  uniform vec3 sunAt; uniform vec3 sunColor; uniform vec2 span; uniform sampler2D beamMap; uniform float beam;
  varying vec2 vUv; varying float vSun;
  ${rainy ? LENS : ''}
  float dimAt(vec2 uv) { return texture2D(aoMap, min(uv * aoRegion, aoLimit)).r; }
  vec4 take(vec2 uv) { return texture2D(source, min(uv * region, limit)); }
  void main() {
    vec2 at = vUv;
    float shine = 0.0;
    ${rainy ? `if (lens > 0.0) {
      vec2 q = vec2(vUv.x * lensAspect, vUv.y);
      vec3 drops = lensLayer(q + 9.1, 34.0, 0.3 * lens, 0.0) + lensLayer(q + 3.7, 19.0, 0.4 * lens * lens, 0.05) + lensLayer(q, 10.0, 0.26 * lens * lens, 0.0);
      at = clamp(vUv - drops.xy * vec2(1.0 / lensAspect, 1.0) * 1.5, 0.0, 1.0);
      shine = drops.z * 0.1;
    }` : ''}
    vec3 c = take(at).rgb;
    // Gambar jauh lebih besar dari layar: rata-rata empat contoh supaya semua pikselnya terpakai.
    if (wide.x > 0.0) c = (take(at + wide).rgb + take(at - wide).rgb + take(at + vec2(wide.x, -wide.y)).rgb + take(at + vec2(-wide.x, wide.y)).rgb) * 0.25;

    // Penajam yang mengikuti kontras setempat (tidak membuat pinggiran putih).
    vec3 u = take(at + vec2(0.0, texel.y)).rgb, d = take(at - vec2(0.0, texel.y)).rgb;
    vec3 r = take(at + vec2(texel.x, 0.0)).rgb, l = take(at - vec2(texel.x, 0.0)).rgb;
    vec3 low = min(c, min(min(u, d), min(l, r))), high = max(c, max(max(u, d), max(l, r)));
    vec3 room = sqrt(clamp(min(low, 1.0 - high) / max(high, 0.001), 0.0, 1.0));
    vec3 k = -room * sharp;
    // Tepi benda: dihaluskan searah garis tepinya (pengganti atau pelengkap MSAA). Selain tepi tetap dipertajam.
    const vec3 W = vec3(0.299, 0.587, 0.114);
    float span4 = dot(high - low, W);
    if (span4 > max(0.045, dot(high, W) * 0.13)) {
      float nw = dot(take(at + vec2(-texel.x, texel.y)).rgb, W), ne = dot(take(at + texel).rgb, W);
      float sw = dot(take(at - texel).rgb, W), se = dot(take(at + vec2(texel.x, -texel.y)).rgb, W);
      // Kecerahan berubah ke atas = tepi mendatar, jadi dihaluskan mendatar; begitu pula sebaliknya.
      vec2 way = vec2((sw + se) - (nw + ne), (ne + se) - (nw + sw)) * vec2(1.0, -1.0);
      float least = 1.0 / (min(abs(way.x), abs(way.y)) + max((nw + ne + sw + se) * 0.03125, 0.0078));
      way = clamp(way * least, -6.0, 6.0) * texel;
      vec3 one = 0.5 * (take(at + way * (1.0 / 3.0 - 0.5)).rgb + take(at + way * (2.0 / 3.0 - 0.5)).rgb);
      vec3 two = one * 0.5 + 0.25 * (take(at - way * 0.5).rgb + take(at + way * 0.5).rgb);
      float lum2 = dot(two, W);
      float a = min(dot(c, W), min(min(nw, ne), min(sw, se))), b = max(dot(c, W), max(max(nw, ne), max(sw, se)));
      c = lum2 < a || lum2 > b ? one : two;
      // Tepi sudah halus; isi bidangnya (lampu, sirip, tulisan di mobil) dipertegas lagi tanpa melewati warna sekitarnya.
      c = clamp(c + (c - (u + d + l + r) * 0.25) * 0.35, low, high);
    } else c = clamp((c + (u + d + l + r) * k) / (1.0 + 4.0 * k), 0.0, 1.0);

    #ifdef DEPTH
    if (ao > 0.0) {
      float dim = dimAt(at - aoTexel * 0.5);
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c *= mix(1.0, dim, ao * (1.0 - 0.5 * smoothstep(0.45, 0.9, lum)));
    }
    #endif

    vec3 halo = texture2D(glowA, at).rgb * 0.45 + texture2D(glowB, at).rgb * 0.35 + texture2D(glowC, at).rgb * 0.4;
    // Silau: lensa memutih di sekitar matahari bila mataharinya memang terlihat.
    vec2 toSun = (at - sunAt.xy) * vec2(span.x / span.y, 1.0);
    float close = length(toSun);
    halo += sunColor * vSun * (exp(-close * 9.0) * 0.5 + exp(-close * 2.6) * 0.16);
    #ifdef RAYS
    // Berkas cahaya: seberapa banyak langit terbuka di antara titik ini dan matahari.
    if (sunAt.z > 0.0 && close < 0.7) {
      vec2 way = (sunAt.xy - at) * min(1.0, 0.5 / max(close, 0.001)) / 24.0;
      vec2 q = at + way * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float open = 0.0;
      for (int i = 0; i < 24; i++) {
        q += way;
        if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) open += step(0.99999, textureLod(depthMap, min(q * region, limit), 0.0).r);
      }
      open /= 24.0;
      halo += sunColor * sunAt.z * open * open * exp(-close * 2.4) * smoothstep(0.7, 0.15, close) * 0.34;
    }
    #endif
    #ifdef BEAMS
    if (beam > 0.0) halo += sunColor * texture2D(beamMap, at).r * beam * 0.34;
    #endif
    c = 1.0 - (1.0 - c) * (1.0 - min(halo * glow, 0.85));

    // Warna foto: gelap lebih dalam, terang hangat, teduh sejuk.
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.26 * grade);
    c = mix(vec3(lum), c, 1.0 + 0.1 * grade * (1.0 - smoothstep(0.35, 0.9, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)))));
    c += grade * (vec3(-0.006, 0.0, 0.012) * (1.0 - smoothstep(0.0, 0.45, lum)) + vec3(0.014, 0.006, -0.012) * smoothstep(0.45, 0.95, lum));
    vec2 edge = vUv - 0.5;
    c *= 1.0 - dot(edge, edge) * 0.16 * grade;
    gl_FragColor = vec4(c + shine, 1.0);
  }`;

/* Pembesar tajam (Catmull-Rom): garis dan tepi tetap tegas saat gambar dibesarkan ke layar. Lima contoh berfilter. */
const SHARP_UP = /* glsl */ `
  uniform sampler2D source; uniform vec2 used; uniform vec2 room; uniform vec2 screen;
  vec3 pick(vec2 p) { return texture2D(source, clamp(p, vec2(0.5), used - 0.5) / room).rgb; }
  void main() {
    vec2 at = gl_FragCoord.xy * used / screen, one = floor(at - 0.5) + 0.5, f = at - one;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
    vec2 p0 = one - 1.0, p3 = one + 2.0, p12 = one + w2 / w12;
    vec4 c = vec4(pick(p12), 1.0) * w12.x * w12.y;
    c += vec4(pick(vec2(p12.x, p0.y)), 1.0) * w12.x * w0.y + vec4(pick(vec2(p0.x, p12.y)), 1.0) * w0.x * w12.y;
    c += vec4(pick(vec2(p3.x, p12.y)), 1.0) * w3.x * w12.y + vec4(pick(vec2(p12.x, p3.y)), 1.0) * w12.x * w3.y;
    gl_FragColor = vec4(clamp(c.rgb / c.a, 0.0, 1.0), 1.0);
  }`;

export type FilmOptions = {
  rainy: boolean; night: boolean;
  /** Kuat kontras dan warna foto 0..1. */ grade: number;
  /** Contoh teduh sekitar; 0 = dimatikan. */ shadeTaps: number;
  /** Berkas cahaya matahari di sela pohon dan bangunan (laptop dengan GPU kuat). */ rays?: boolean;
  /** Berkas cahaya versi ringan (HP). */ beams?: boolean;
  /** Ruang supersampling yang disiapkan sejak awal, supaya tidak dialokasikan ulang di tengah balapan. */ room?: number;
  /** Contoh tepi per piksel (MSAA): mobil di depan hanya puluhan piksel, tanpa ini lampu, sirip, dan sayapnya pecah. */ samples?: number;
  sunDir: any; sunColor: any; sunPower: number;
};

export function createFilm(THREE: any, renderer: any, options: FilmOptions) {
  const beamed = Boolean(options.beams) && options.sunPower > 0;
  const needsDepth = options.shadeTaps > 0 || options.sunPower > 0;
  const small = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  let main: any = null, mid: any = null, shade: any = null, calm: any = null, glows: any[] = [], beams: any[] = [];
  let drawn = 0; // contoh tepi pada tekstur yang sekarang
  let room = options.room ?? 1; // ukuran tekstur adegan terhadap kanvas

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(quad);
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const region = { value: new THREE.Vector2(1, 1) }, limit = { value: new THREE.Vector2(1, 1) };
  const span = { value: new THREE.Vector2(1, 1) };
  const source = { value: null as any }, depthMap = { value: null as any };
  const pass = (uniforms: any, fragmentShader: string, vertexShader = FULL, defines: any = {}) =>
    new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, defines, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
  const aoPass = pass({ depthMap, region, limit, span, planes: { value: new THREE.Vector2(0.4, 2200) }, size: { value: new THREE.Vector2(1, 1) } }, AO_FRAGMENT, FULL, { TAPS: Math.max(1, options.shadeTaps) });
  const brightPass = pass({ source, region, limit, size: { value: new THREE.Vector2(1, 1) } }, BRIGHT_FRAGMENT);
  const softPass = pass({ source: { value: null }, size: { value: new THREE.Vector2(1, 1) } }, SOFT_FRAGMENT);
  const show = {
    source, depthMap, region, limit, span,
    aoMap: { value: null as any }, glowA: { value: null as any }, glowB: { value: null as any }, glowC: { value: null as any },
    texel: { value: new THREE.Vector2() }, aoTexel: { value: new THREE.Vector2() }, aoRegion: { value: new THREE.Vector2(1, 1) }, aoLimit: { value: new THREE.Vector2(1, 1) },
    wide: { value: new THREE.Vector2() }, ao: { value: 0 }, glow: { value: options.night ? 0.95 : 0.75 }, sharp: { value: 0.1 },
    grade: { value: options.grade },
    sunAt: { value: new THREE.Vector3() }, sunColor: { value: options.sunColor },
    beamMap: { value: null as any }, beam: { value: 0 },
    lens: { value: 0 }, lensTime: { value: 0 }, lensAspect: { value: 1 },
  };
  const calmPass = pass({ source: { value: null }, region: show.aoRegion, limit: show.aoLimit, size: aoPass.uniforms.size }, CALM_FRAGMENT);
  const showPass = pass(show, showFragment(options.rainy), SHOW_VERTEX, needsDepth ? { DEPTH: 1, ...(options.rays && options.sunPower > 0 ? { RAYS: 1 } : {}), ...(beamed ? { BEAMS: 1 } : {}) } : {});

  const beamPass = pass({ depthMap, region, limit, span, sunAt: show.sunAt }, BEAM_FRAGMENT);
  const upPass = pass({ source: { value: null }, used: { value: new THREE.Vector2(1, 1) }, room: { value: new THREE.Vector2(1, 1) }, screen: { value: new THREE.Vector2(1, 1) } }, SHARP_UP);

  const free = () => {
    main?.depthTexture?.dispose();
    [main, mid, shade, calm, ...glows, ...beams].forEach(target => target?.dispose());
    main = mid = shade = calm = null;
    glows = [];
    beams = [];
  };
  const make = (wide: number, tall: number, samples: number) => {
    free();
    const width = Math.ceil(wide * room), height = Math.ceil(tall * room);
    drawn = samples;
    main = new THREE.WebGLRenderTarget(width, height, { samples, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    // Digambar seperti ke kanvas: tone mapping dan sRGB dihitung di bahan, jadi programnya sama dan warnanya tidak berubah.
    main.texture.colorSpace = THREE.SRGBColorSpace;
    main.texture.internalFormat = 'RGBA8';
    main.isXRRenderTarget = true;
    main.scissorTest = true;
    if (needsDepth) {
      main.depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
      main.depthTexture.minFilter = main.depthTexture.magFilter = THREE.NearestFilter;
    }
    mid = small(wide, tall);
    if (options.shadeTaps) [shade, calm] = [0, 1].map(() => small(Math.ceil(wide / 2), Math.ceil(tall / 2)));
    glows = [4, 8, 16, 32].map(k => small(Math.max(2, Math.ceil(wide / k)), Math.max(2, Math.ceil(tall / k))));
    if (beamed) beams = [0, 1].map(() => small(Math.ceil(wide / 4), Math.ceil(tall / 4)));
    show.beamMap.value = beams[1]?.texture ?? glows[0].texture;
    source.value = main.texture;
    depthMap.value = main.depthTexture ?? main.texture;
    show.aoMap.value = calm?.texture ?? main.texture;
    [show.glowA.value, show.glowB.value, show.glowC.value] = glows.slice(1).map(target => target.texture);
  };
  const run = (material: any, target: any) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(stage, eye);
  };

  let warmed = false;
  const sun = new THREE.Vector3(), lastAt = new THREE.Vector3();

  return {
    lens: show.lens, lensTime: show.lensTime,
    /** Dimatikan bila GPU tidak sanggup. */
    shading: options.shadeTaps > 0,
    /** Berkas cahaya versi ringan; dimatikan bila GPU tidak sanggup. */
    beams: beamed,
    /** Boleh dikurangi bila GPU tidak sanggup. */
    samples: Math.min(options.samples ?? 0, renderer.capabilities.maxSamples),
    render(scene: any, camera: any, scale: number) {
      const canvas = renderer.domElement;
      // Ruang supersampling disiapkan sekali jalan per tingkat (1x, 1,5x, 2x, 4x), bukan tiap skala naik sedikit.
      const need = scale <= 1 ? 1 : scale <= 1.5 ? 1.5 : scale <= 2 ? 2 : 4;
      if (!main || mid.width !== canvas.width || mid.height !== canvas.height || need > room || drawn !== this.samples) {
        room = Math.max(room, need);
        make(canvas.width, canvas.height, this.samples);
      }
      const width = Math.max(2, Math.floor(canvas.width * scale)), height = Math.max(2, Math.floor(canvas.height * scale));
      main.viewport.set(0, 0, width, height);
      main.scissor.set(0, 0, width, height);
      region.value.set(width / main.width, height / main.height);
      limit.value.set((width - 0.5) / main.width, (height - 0.5) / main.height);
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);

      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      const up = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
      span.value.set(up * camera.aspect, up);
      aoPass.uniforms.planes.value.set(camera.near, camera.far);
      if (shade && this.shading) {
        const part = Math.min(1, scale);
        const w = Math.max(2, Math.floor(shade.width * part)), h = Math.max(2, Math.floor(shade.height * part));
        shade.viewport.set(0, 0, w, h);
        show.aoRegion.value.set(w / shade.width, h / shade.height);
        show.aoLimit.value.set((w - 0.5) / shade.width, (h - 0.5) / shade.height);
        aoPass.uniforms.size.value.set(w, h);
        show.aoTexel.value.set(1 / w, 1 / h);
        run(aoPass, shade);
        calmPass.uniforms.source.value = shade.texture;
        calm.viewport.set(0, 0, w, h);
        run(calmPass, calm);
      }
      brightPass.uniforms.size.value.set(glows[0].width, glows[0].height);
      run(brightPass, glows[0]);
      for (let i = 1; i < glows.length; i++) {
        softPass.uniforms.source.value = glows[i - 1].texture;
        softPass.uniforms.size.value.set(glows[i].width, glows[i].height);
        run(softPass, glows[i]);
      }

      const eyeAt = lastAt.setFromMatrixPosition(camera.matrixWorld);
      show.ao.value = this.shading ? 0.9 : 0;
      const smaller = scale < 0.985;
      show.sharp.value = smaller ? 0.17 : 0.14;
      show.texel.value.set(1 / Math.min(width, canvas.width), 1 / Math.min(height, canvas.height));
      show.wide.value.set(0, 0);
      if (scale > 1.2) show.wide.value.set(0.25 / canvas.width, 0.25 / canvas.height);
      show.lensAspect.value = camera.aspect;
      sun.copy(options.sunDir).multiplyScalar(1000).add(eyeAt).applyMatrix4(camera.matrixWorldInverse);
      const front = sun.z < -1;
      sun.applyMatrix4(camera.projectionMatrix);
      show.sunAt.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5, front ? options.sunPower : 0);
      show.beam.value = 0;
      if (beamed && !warmed) run(beamPass, beams[0]); // programnya disusun saat memuat, bukan di tengah balapan
      warmed = true;
      if (beamed && this.beams && front) {
        // Matahari jauh di luar layar tidak menghasilkan berkas: langkahnya dilewati.
        const away = Math.hypot(Math.max(0, Math.abs(sun.x) - 1) * span.value.x / span.value.y, Math.max(0, Math.abs(sun.y) - 1)) / 2;
        if (away < 0.7) {
          show.beam.value = options.sunPower;
          run(beamPass, beams[0]);
          softPass.uniforms.source.value = beams[0].texture;
          softPass.uniforms.size.value.set(beams[0].width, beams[0].height);
          run(softPass, beams[1]);
        }
      }
      if (smaller) {
        mid.viewport.set(0, 0, width, height);
        run(showPass, mid);
        upPass.uniforms.source.value = mid.texture;
        upPass.uniforms.used.value.set(width, height);
        upPass.uniforms.room.value.set(mid.width, mid.height);
        upPass.uniforms.screen.value.set(canvas.width, canvas.height);
        run(upPass, null);
      } else run(showPass, null);
      renderer.autoClear = autoClear;
    },
    dispose() {
      free();
      [aoPass, calmPass, brightPass, softPass, beamPass, showPass, upPass].forEach(material => material.dispose());
      quad.geometry.dispose();
    },
  };
}

export type Film = ReturnType<typeof createFilm>;
