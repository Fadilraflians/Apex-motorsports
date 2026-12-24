/* Tampilan aerodinamika di garasi, dua mode:
 * - pressure: peta tekanan berwarna pada bodi dan garis aliran berwarna menurut kecepatan udara;
 * - smoke: cat asli mobil dengan garis asap putih seperti terowongan angin sungguhan (asap rapat di atas atap,
 *   bergolak di belakang mobil).
 * Ini visualisasi, bukan simulasi CFD: bentuk mobil diukur sekali dari tiga arah (atas, kiri, kanan) di GPU,
 * lalu garis aliran dibuat naik sebelum moncong, menempel di atas bodi, dan turun pelan di belakang (wake).
 * Arah depan mobil = +z (sama seperti di balapan); udara mengalir dari +z ke -z. */

const TURBO = `
vec3 turbo(float x) {
  const vec4 kr = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kg = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kb = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kr2 = vec2(-152.94239396, 59.28637943);
  const vec2 kg2 = vec2(4.27729857, 2.82956604);
  const vec2 kb2 = vec2(-89.90310912, 27.34824973);
  x = clamp(x, 0.0, 1.0) * 0.86 + 0.07;
  vec4 v4 = vec4(1.0, x, x * x, x * x * x);
  vec2 v2 = v4.zw * v4.z;
  return vec3(dot(v4, kr) + dot(v2, kr2), dot(v4, kg) + dot(v2, kg2), dot(v4, kb) + dot(v2, kb2));
}`;

export type Aero = {
  update: (dt: number) => void;
  /** Warnai objek yang baru ditambahkan ke mobil (mis. driver) dengan peta tekanan. */
  paint: (root: any) => void;
  dispose: () => void;
};

const NZ = 200;

export type AeroMode = 'pressure' | 'smoke';

export function createAero(THREE: any, renderer: any, scene: any, car: any, mode: AeroMode = 'pressure'): Aero {
  car.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(car);
  const size = box.getSize(new THREE.Vector3());
  const H = size.y;
  const W = size.x / 2;
  const cx = (box.min.x + box.max.x) / 2;
  const zFront = box.max.z + size.z * 0.5;
  const zRear = box.min.z - size.z * 0.85;
  const dz = (zFront - zRear) / (NZ - 1);
  const zAt = (k: number) => zFront - k * dz;
  const binZ = (z: number) => Math.round((zFront - z) / dz);

  /* ---------- Ukur bentuk mobil dari atas dan samping ---------- */
  const NX = 64;
  const NY = 48;
  const xMin = box.min.x - 0.1;
  const xStep = (size.x + 0.2) / (NX - 1);
  const yStep = H / (NY - 1);
  const top = new Float32Array(NX * NZ).fill(-Infinity);
  const sidePos = new Float32Array(NY * NZ).fill(-Infinity);
  const sideNeg = new Float32Array(NY * NZ).fill(Infinity);

  const measure = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: 'varying vec3 w; void main(){ gl_FragColor = vec4(w, 1.0); }',
  });
  const RES = 384;
  let hits = 0;
  try {
    const target = new THREE.WebGLRenderTarget(RES, RES, { type: THREE.FloatType, format: THREE.RGBAFormat });
    const pixels = new Float32Array(RES * RES * 4);
    const saved = new Map<any, any>();
    car.traverse((object: any) => {
      if (object.isMesh) {
        saved.set(object, object.material);
        object.material = measure;
      }
    });
    const clearColor = new THREE.Color();
    renderer.getClearColor(clearColor);
    const clearAlpha = renderer.getClearAlpha();
    const previousTarget = renderer.getRenderTarget();
    const half = Math.max(size.x, size.y, size.z) / 2 + 0.2;
    const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, 40);
    const center = box.getCenter(new THREE.Vector3());
    const shoot = (from: any, up: any) => {
      camera.position.copy(center).add(from);
      camera.up.copy(up);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(car, camera);
      renderer.readRenderTargetPixels(target, 0, 0, RES, RES, pixels);
      return pixels;
    };
    const each = (data: Float32Array, use: (x: number, y: number, z: number) => void) => {
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0.5) use(data[i], data[i + 1], data[i + 2]);
    };
    each(shoot(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, 0, 1)), (x, y, z) => {
      const ix = Math.round((x - xMin) / xStep);
      const k = binZ(z);
      if (ix < 0 || ix >= NX || k < 0 || k >= NZ) return;
      hits++;
      if (y > top[ix * NZ + k]) top[ix * NZ + k] = y;
    });
    const side = (sign: number, grid: Float32Array, better: (a: number, b: number) => boolean) =>
      each(shoot(new THREE.Vector3(sign * 10, 0, 0), new THREE.Vector3(0, 1, 0)), (x, y, z) => {
        const iy = Math.round((y - box.min.y) / yStep);
        const k = binZ(z);
        if (iy < 0 || iy >= NY || k < 0 || k >= NZ) return;
        if (better(x, grid[iy * NZ + k])) grid[iy * NZ + k] = x;
      });
    side(1, sidePos, (a, b) => a > b);
    side(-1, sideNeg, (a, b) => a < b);
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(clearColor, clearAlpha);
    saved.forEach((material, mesh) => (mesh.material = material));
    target.dispose();
  } catch {
    hits = 0;
  }
  measure.dispose();

  // Cadangan bila GPU tidak bisa membaca hasil ukur: bentuk mobil didekati dengan kubah halus.
  if (hits < 50) {
    for (let ix = 0; ix < NX; ix++) {
      const x = (xMin + ix * xStep - cx) / W;
      for (let k = 0; k < NZ; k++) {
        const z = (zAt(k) - (box.min.z + box.max.z) / 2) / (size.z / 2);
        if (Math.abs(x) > 1 || Math.abs(z) > 1) continue;
        top[ix * NZ + k] = box.min.y + H * Math.sqrt(1 - z * z) * (1 - 0.3 * x * x);
      }
    }
    for (let iy = 0; iy < NY; iy++) {
      for (let k = 0; k < NZ; k++) {
        const z = (zAt(k) - (box.min.z + box.max.z) / 2) / (size.z / 2);
        if (Math.abs(z) > 1) continue;
        sidePos[iy * NZ + k] = cx + W * Math.sqrt(1 - z * z);
        sideNeg[iy * NZ + k] = cx - W * Math.sqrt(1 - z * z);
      }
    }
  }

  /* ---------- Garis aliran ---------- */
  // Udara mulai menyingkir sebelum menabrak (naik cepat di depan moncong) dan kembali pelan di belakang mobil.
  const envelope = (raw: Float32Array, base: number) => {
    const out = new Float32Array(NZ);
    for (let k = 0; k < NZ; k++) {
      let value = base;
      for (let j = 0; j < NZ; j++) {
        if (raw[j] === -Infinity) continue;
        const distance = Math.abs(k - j) * dz;
        const reach = raw[j] - distance * (j > k ? 0.62 : 0.2);
        if (reach > value) value = reach;
      }
      out[k] = value;
    }
    for (let pass = 0; pass < 3; pass++) {
      const copy = out.slice();
      for (let k = 0; k < NZ; k++) {
        let sum = 0;
        let count = 0;
        for (let j = Math.max(0, k - 3); j <= Math.min(NZ - 1, k + 3); j++) { sum += copy[j]; count++; }
        out[k] = sum / count;
      }
    }
    return out;
  };

  type Line = { points: number[][]; heat: Float32Array; wake?: Float32Array };
  const lines: Line[] = [];
  const speedFor = (offset: Float32Array, base: number, scale: number) => {
    const heat = new Float32Array(NZ);
    for (let k = 0; k < NZ; k++) {
      const lift = (offset[k] - base) / scale;
      const rise = k < NZ - 1 ? (offset[k + 1] - offset[k]) / dz : 0;
      let value = 0.42 + 0.95 * lift - 1.9 * Math.max(0, rise);
      const z = zAt(k);
      if (z < box.min.z) value = value * 0.55 + 0.42 * 0.45 * (1 - Math.exp(-(box.min.z - z) / (size.z * 0.4)));
      heat[k] = Math.min(0.98, Math.max(0.02, value));
    }
    return heat;
  };
  const topAt = (x: number, clear: number) => {
    const ix = Math.round((x - xMin) / xStep);
    const raw = new Float32Array(NZ).fill(-Infinity);
    for (let k = 0; k < NZ; k++) {
      let high = -Infinity;
      for (let j = Math.max(0, ix - 1); j <= Math.min(NX - 1, ix + 1); j++) high = Math.max(high, top[j * NZ + k]);
      if (high > -Infinity) raw[k] = high + clear;
    }
    return raw;
  };

  if (mode === 'pressure') {
    // Atas: dua lapis, lapis bawah menempel di bodi, lapis atas melengkung lebih tinggi di atas kaca dan atap.
    const layers = [
      { lanes: 11, spread: 0.82, base: 0.3, clear: 0.035 },
      { lanes: 7, spread: 0.6, base: 0.55, clear: 0.16 },
    ];
    for (const layer of layers) {
      for (let lane = 0; lane < layer.lanes; lane++) {
        const x = cx + (lane / (layer.lanes - 1) - 0.5) * 2 * W * layer.spread;
        const base = box.min.y + layer.base * H;
        const y = envelope(topAt(x, layer.clear * H), base);
        lines.push({ points: Array.from(y, (value, k) => [x, value, zAt(k)]), heat: speedFor(y, base, H * 0.7) });
      }
    }
    // Samping: udara di setinggi pintu menyingkir ke kiri dan kanan mengikuti bodi dan roda.
    for (const level of [0.16, 0.3, 0.44, 0.58]) {
      const iy = Math.round((level * H) / yStep);
      for (const sign of [1, -1]) {
        const raw = new Float32Array(NZ).fill(-Infinity);
        for (let k = 0; k < NZ; k++) {
          let edge = -Infinity;
          for (let j = Math.max(0, iy - 1); j <= Math.min(NY - 1, iy + 1); j++) {
            const value = sign > 0 ? sidePos[j * NZ + k] - cx : cx - sideNeg[j * NZ + k];
            if (Number.isFinite(value)) edge = Math.max(edge, value);
          }
          if (edge > -Infinity) raw[k] = edge + 0.05 * W;
        }
        const base = W * 0.55;
        const out = envelope(raw, base);
        const y = box.min.y + level * H;
        lines.push({ points: Array.from(out, (value, k) => [cx + sign * value, y, zAt(k)]), heat: speedFor(out, base, W * 0.6) });
      }
    }
  } else {
    // Asap: beberapa "sisir" asap sejajar di sekitar garis tengah mobil. Asap yang lebih rendah dari atap
    // terdorong naik dan menumpuk rapat di atas bodi (udara cepat), asap di atasnya ikut melengkung sedikit.
    let roof = box.min.y;
    for (let i = 0; i < top.length; i++) if (top[i] > roof) roof = top[i];
    const count = 12;
    for (const plane of [-0.42, -0.14, 0.14, 0.42]) {
      const x = cx + plane * W;
      const shape = envelope(topAt(x, 0), box.min.y);
      for (let i = 0; i < count; i++) {
        const base = box.min.y + (0.1 + i * 0.13) * H;
        const clear = (0.035 + i * 0.06) * H;
        const y = new Float32Array(NZ);
        const wake = new Float32Array(NZ);
        for (let k = 0; k < NZ; k++) {
          const ride = shape[k] + clear;
          const lift = Math.max(0, shape[k] - box.min.y);
          const above = Math.max(0, base - roof);
          y[k] = Math.max(base + lift * 0.4 * Math.exp(-above / (0.55 * H)), ride);
          const z = zAt(k);
          wake[k] = z < box.min.z ? Math.min(1, (box.min.z - z) / (size.z * 0.35)) : 0;
        }
        lines.push({ points: Array.from(y, (value, k) => [x, value, zAt(k)]), heat: new Float32Array(NZ), wake });
      }
    }
  }

  const group = new THREE.Group();
  const smoke = mode === 'smoke';
  const lineMaterial = smoke
    ? new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 }, reveal: { value: 0 } },
      vertexShader: `
        attribute float phase; attribute float wake;
        uniform float time;
        varying float vU; varying float vPhase; varying float vFacing; varying float vWake;
        void main() {
          vU = uv.x; vPhase = phase; vWake = wake;
          // Golakan asap di belakang mobil: makin jauh makin bergelombang.
          vec3 p = position;
          float t = time * 2.2 + phase * 31.0;
          p.y += wake * (sin(uv.x * 90.0 - t) * 0.045 + sin(uv.x * 37.0 - t * 0.6) * 0.06);
          p.x += wake * sin(uv.x * 53.0 - t * 0.8) * 0.05;
          vec4 view = modelViewMatrix * vec4(p, 1.0);
          vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-view.xyz)));
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform float time; uniform float reveal;
        varying float vU; varying float vPhase; varying float vFacing; varying float vWake;
        void main() {
          if (vU > reveal) discard;
          // Tepi tabung memudar: garis tampak seperti pita asap lembut, bukan pipa.
          float soft = smoothstep(0.05, 0.85, vFacing);
          float puff = 0.62 + 0.38 * sin(vU * 46.0 - time * 3.4 + vPhase * 12.0);
          float ends = smoothstep(0.0, 0.1, vU) * smoothstep(1.0, 0.7, vU);
          float thin = 1.0 - 0.45 * vWake;
          gl_FragColor = vec4(vec3(0.93, 0.95, 0.98), soft * puff * ends * thin * 0.62);
        }`,
    })
    : new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, reveal: { value: 0 } },
      vertexShader: `
        attribute float heat; attribute float phase;
        varying float vHeat; varying float vU; varying float vPhase;
        void main() { vHeat = heat; vU = uv.x; vPhase = phase; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `${TURBO}
        uniform float time; uniform float reveal;
        varying float vHeat; varying float vU; varying float vPhase;
        void main() {
          if (vU > reveal) discard;
          float p = fract(vU * 7.0 - time * 0.55 + vPhase);
          float streak = smoothstep(0.0, 0.75, p) * smoothstep(1.0, 0.9, p);
          float ends = smoothstep(0.0, 0.08, vU) * smoothstep(1.0, 0.82, vU);
          vec3 color = turbo(vHeat);
          gl_FragColor = vec4(color * (0.35 + 1.25 * streak), (0.3 + 0.7 * streak) * ends);
        }`,
    });
  const radius = Math.max(size.x, size.z) * (smoke ? 0.0055 : 0.0024);
  const TUBE = NZ * 2;
  const RADIAL = smoke ? 6 : 5;
  lines.forEach((line, index) => {
    const curve = new THREE.CatmullRomCurve3(line.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const geometry = new THREE.TubeGeometry(curve, TUBE, radius, RADIAL, false);
    const rings = TUBE + 1;
    const per = RADIAL + 1;
    const heat = new Float32Array(rings * per);
    const wake = new Float32Array(rings * per);
    const phase = new Float32Array(rings * per).fill((index * 0.37) % 1);
    for (let i = 0; i < rings; i++) {
      const k = Math.min(NZ - 1, Math.round((i / TUBE) * (NZ - 1)));
      heat.fill(line.heat[k], i * per, i * per + per);
      wake.fill(line.wake?.[k] ?? 0, i * per, i * per + per);
    }
    geometry.setAttribute('heat', new THREE.BufferAttribute(heat, 1));
    geometry.setAttribute('wake', new THREE.BufferAttribute(wake, 1));
    geometry.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    const mesh = new THREE.Mesh(geometry, lineMaterial);
    mesh.renderOrder = 2;
    group.add(mesh);
  });

  // Lantai terowongan angin: kisi tipis.
  const grid = new THREE.GridHelper(12, 48, smoke ? 0xd8dee8 : 0x37c6ff, smoke ? 0xd8dee8 : 0x37c6ff);
  grid.material.transparent = true;
  grid.material.opacity = 0;
  grid.material.depthWrite = false;
  grid.position.y = box.min.y - 0.02;
  group.add(grid);
  scene.add(group);

  /* ---------- Peta tekanan di bodi (mode pressure) ---------- */
  const pressure = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { fade: { value: 0 } },
    vertexShader: `
      varying vec3 vNormal; varying vec3 vView;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `${TURBO}
      uniform float fade;
      varying vec3 vNormal; varying vec3 vView;
      void main() {
        vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        // Menghadap angin (depan) = tekanan tinggi; permukaan atas dan samping yang dilalui udara cepat = rendah.
        float p = clamp(0.4 + 0.62 * n.z - 0.34 * max(n.y, 0.0) - 0.12 * abs(n.x), 0.0, 1.0);
        vec3 color = turbo(p);
        float band = 1.0 - 0.22 * smoothstep(0.42, 0.5, abs(fract(p * 9.0) - 0.5));
        float light = 0.5 + 0.5 * max(dot(n, normalize(vec3(0.35, 0.85, 0.4))), 0.0);
        float rim = pow(1.0 - abs(dot(n, normalize(vView))), 3.0);
        vec3 dark = vec3(0.04, 0.05, 0.08);
        gl_FragColor = vec4(mix(dark, color * light * band + rim * 0.35, fade), 1.0);
      }`,
  });
  const originals = new Map<any, any>();
  const paint = (root: any) => {
    if (smoke) return;
    root.traverse((object: any) => {
      if (!object.isMesh || originals.has(object)) return;
      originals.set(object, object.material);
      object.material = pressure;
    });
  };
  paint(car);

  let time = 0;
  return {
    update(dt) {
      time += dt;
      lineMaterial.uniforms.time.value = time;
      lineMaterial.uniforms.reveal.value = Math.min(1.001, time / (smoke ? 2.2 : 1.4));
      pressure.uniforms.fade.value = Math.min(1, time / 0.6);
      grid.material.opacity = Math.min(smoke ? 0.07 : 0.1, time / 6);
    },
    paint,
    dispose() {
      originals.forEach((material, mesh) => (mesh.material = material));
      originals.clear();
      scene.remove(group);
      group.traverse((object: any) => object.geometry?.dispose());
      grid.material.dispose();
      lineMaterial.dispose();
      pressure.dispose();
    },
  };
}
