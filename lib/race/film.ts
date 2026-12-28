/* Kamera film: gambar arena diolah sekali lagi sebelum tampil, seperti hasil kamera siaran sungguhan.
 *
 *  - teduh sekitar (SSAO): celah, kolong mobil, dan kaki tembok menggelap;
 *  - buram gerak: sekeliling yang melesat cepat sedikit memanjang, mobil tetap tajam;
 *  - pendar cahaya terang dan silau matahari yang tertutup bila ada benda di depannya;
 *  - penajam (terutama saat resolusi diturunkan), kontras dan warna seperti foto, tepi gambar sedikit redup, butiran halus.
 *
 * Adegan digambar ke tekstur dengan warna dan tone mapping yang persis sama dengan gambar langsung ke kanvas. Alfa 0 di
 * tekstur itu menandai mobil (lihat patchCar di surface.ts). Skala resolusi dinamis hanya mengecilkan area yang dipakai. */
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
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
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
  uniform mat4 before; uniform float shutter; uniform float ao; uniform float glow; uniform float sharp; uniform float time; uniform float grade;
  uniform vec3 sunAt; uniform vec3 sunColor; uniform vec2 span; uniform vec2 planes;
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
    vec4 here = take(at);
    vec3 c = here.rgb;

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
    } else c = clamp((c + (u + d + l + r) * k) / (1.0 + 4.0 * k), 0.0, 1.0);

    #ifdef DEPTH
    float z = texture2D(depthMap, min(at * region, limit)).r;
    if (shutter > 0.0) {
      vec4 was = before * vec4(vec3(at, z) * 2.0 - 1.0, 1.0);
      vec2 move = (at - (was.xy / was.w * 0.5 + 0.5)) * shutter * smoothstep(0.35, 0.95, here.a);
      // Yang sangat dekat (dasbor, setir, lengan driver) bergerak bersama kamera.
      move *= smoothstep(1.3, 2.2, planes.x * planes.y / (planes.y - z * (planes.y - planes.x)));
      float size = length(move * vec2(span.x / span.y, 1.0));
      move *= min(1.0, 0.018 / max(size, 1e-5));
      if (size > 0.0012) {
        float shake = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
        vec4 sum = vec4(c, 1.0);
        for (int i = 0; i < 6; i++) {
          vec4 s = take(clamp(at + move * ((float(i) + 0.5 + shake * 0.8) / 6.0 - 0.5), 0.0, 1.0));
          sum += vec4(s.rgb, 1.0) * smoothstep(0.35, 0.95, s.a);
        }
        c = mix(c, sum.rgb / sum.a, smoothstep(0.0012, 0.004, size));
      }
    }
    if (ao > 0.0) {
      float dim = (dimAt(at + aoTexel) + dimAt(at - aoTexel) + dimAt(at + vec2(aoTexel.x, -aoTexel.y)) + dimAt(at + vec2(-aoTexel.x, aoTexel.y))) * 0.25;
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c *= mix(1.0, dim, ao * (1.0 - 0.5 * smoothstep(0.45, 0.9, lum)));
    }
    #endif

    vec3 halo = texture2D(glowA, at).rgb * 0.45 + texture2D(glowB, at).rgb * 0.35 + texture2D(glowC, at).rgb * 0.4;
    // Silau: lensa memutih di sekitar matahari bila mataharinya memang terlihat.
    vec2 toSun = (at - sunAt.xy) * vec2(span.x / span.y, 1.0);
    float close = length(toSun);
    halo += sunColor * vSun * (exp(-close * 9.0) * 0.5 + exp(-close * 2.6) * 0.16);
    c = 1.0 - (1.0 - c) * (1.0 - min(halo * glow, 0.85));

    // Warna foto: gelap lebih dalam, terang hangat, teduh sejuk.
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.26 * grade);
    c = mix(vec3(lum), c, 1.0 + 0.1 * grade * (1.0 - smoothstep(0.35, 0.9, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)))));
    c += grade * (vec3(-0.006, 0.0, 0.012) * (1.0 - smoothstep(0.0, 0.45, lum)) + vec3(0.014, 0.006, -0.012) * smoothstep(0.45, 0.95, lum));
    vec2 edge = vUv - 0.5;
    c *= 1.0 - dot(edge, edge) * 0.42 * grade;
    float grain = fract(sin(dot(gl_FragCoord.xy + fract(time) * 91.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    c += grain * 0.016 * (1.0 - lum * 0.6);
    gl_FragColor = vec4(c + shine, 1.0);
  }`;

export type FilmOptions = {
  rainy: boolean; night: boolean;
  /** Kuat kontras dan warna foto 0..1. */ grade: number;
  /** Titik MSAA (0 = tanpa). */ samples: number;
  /** Contoh teduh sekitar; 0 = dimatikan. */ shadeTaps: number;
  blur: boolean;
  sunDir: any; sunColor: any; sunPower: number;
};

export function createFilm(THREE: any, renderer: any, options: FilmOptions) {
  const canvasSize = new THREE.Vector2();
  const needsDepth = options.shadeTaps > 0 || options.blur || options.sunPower > 0;
  const small = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  let main: any = null, shade: any = null, glows: any[] = [];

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
    planes: aoPass.uniforms.planes, source, depthMap, region, limit, span,
    aoMap: { value: null as any }, glowA: { value: null as any }, glowB: { value: null as any }, glowC: { value: null as any },
    texel: { value: new THREE.Vector2() }, aoTexel: { value: new THREE.Vector2() }, aoRegion: { value: new THREE.Vector2(1, 1) }, aoLimit: { value: new THREE.Vector2(1, 1) },
    before: { value: new THREE.Matrix4() }, shutter: { value: 0 }, ao: { value: 0 }, glow: { value: options.night ? 0.95 : 0.75 }, sharp: { value: 0.1 },
    time: { value: 0 }, grade: { value: options.grade },
    sunAt: { value: new THREE.Vector3() }, sunColor: { value: options.sunColor },
    lens: { value: 0 }, lensTime: { value: 0 }, lensAspect: { value: 1 },
  };
  const showPass = pass(show, showFragment(options.rainy), SHOW_VERTEX, needsDepth ? { DEPTH: 1 } : {});

  let samples = options.samples;
  const free = () => {
    main?.depthTexture?.dispose();
    [main, shade, ...glows].forEach(target => target?.dispose());
    main = shade = null;
    glows = [];
  };
  const make = (width: number, height: number) => {
    free();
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
    if (options.shadeTaps) shade = small(Math.ceil(width / 2), Math.ceil(height / 2));
    glows = [4, 8, 16, 32].map(k => small(Math.max(2, Math.ceil(width / k)), Math.max(2, Math.ceil(height / k))));
    source.value = main.texture;
    depthMap.value = main.depthTexture ?? main.texture;
    show.aoMap.value = shade?.texture ?? main.texture;
    [show.glowA.value, show.glowB.value, show.glowC.value] = glows.slice(1).map(target => target.texture);
  };
  const run = (material: any, target: any) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(stage, eye);
  };

  const now = new THREE.Matrix4(), last = new THREE.Matrix4(), back = new THREE.Matrix4();
  const sun = new THREE.Vector3();
  const lastAt = new THREE.Vector3();
  let known = false;

  return {
    lens: show.lens, lensTime: show.lensTime,
    /** GPU kewalahan: lepaskan MSAA, tepi benda cukup dihaluskan di olahan akhir. */
    plain() { if (samples) { samples = 0; free(); } },
    /** Dimatikan bila GPU tidak sanggup. */
    shading: options.shadeTaps > 0,
    blurring: options.blur,
    warm(width: number, height: number) { if (!main || main.width !== width || main.height !== height) make(width, height); },
    render(scene: any, camera: any, scale: number, dt: number) {
      const canvas = renderer.domElement;
      if (!main || main.width !== canvas.width || main.height !== canvas.height) make(canvas.width, canvas.height);
      const width = Math.max(2, Math.floor(main.width * scale)), height = Math.max(2, Math.floor(main.height * scale));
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
        const w = Math.max(2, Math.floor(shade.width * scale)), h = Math.max(2, Math.floor(shade.height * scale));
        shade.viewport.set(0, 0, w, h);
        show.aoRegion.value.set(w / shade.width, h / shade.height);
        show.aoLimit.value.set((w - 0.5) / shade.width, (h - 0.5) / shade.height);
        aoPass.uniforms.size.value.set(w, h);
        show.aoTexel.value.set(1 / w, 1 / h);
        run(aoPass, shade);
      }
      brightPass.uniforms.size.value.set(glows[0].width, glows[0].height);
      run(brightPass, glows[0]);
      for (let i = 1; i < glows.length; i++) {
        softPass.uniforms.source.value = glows[i - 1].texture;
        softPass.uniforms.size.value.set(glows[i].width, glows[i].height);
        run(softPass, glows[i]);
      }

      // Gerak kamera sejak bingkai lalu. Kamera yang berpindah tempat (ganti sudut, kembali ke lintasan) tidak diburamkan.
      now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      back.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      show.before.value.multiplyMatrices(last, back);
      const at = sun.setFromMatrixPosition(camera.matrixWorld);
      const jumped = !known || dt <= 0 || at.distanceTo(lastAt) > 130 * dt + 0.5;
      show.shutter.value = options.blur && this.blurring && !jumped ? Math.min(1, (1 / 150) / Math.max(dt, 1 / 240)) : 0;
      lastAt.copy(at);
      last.copy(now);
      known = true;

      show.ao.value = this.shading ? 0.9 : 0;
      show.sharp.value = 0.07 + 0.1 * Math.min(1, (1 - scale) / 0.4);
      show.texel.value.set(1 / width, 1 / height);
      show.time.value = (show.time.value + dt) % 64;
      show.lensAspect.value = camera.aspect;
      sun.copy(options.sunDir).multiplyScalar(1000).add(lastAt).applyMatrix4(camera.matrixWorldInverse);
      const front = sun.z < -1;
      sun.applyMatrix4(camera.projectionMatrix);
      show.sunAt.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5, front ? options.sunPower : 0);
      run(showPass, null);
      renderer.autoClear = autoClear;
    },
    dispose() {
      free();
      [aoPass, brightPass, softPass, showPass].forEach(material => material.dispose());
      quad.geometry.dispose();
    },
  };
}

export type Film = ReturnType<typeof createFilm>;
