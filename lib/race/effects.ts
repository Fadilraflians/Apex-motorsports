/* Efek benturan: percikan api, asap/debu, dan serpihan bodi.
 * Semua partikel memakai kolam berukuran tetap yang dibuat sekali saat memuat (tanpa alokasi saat balapan),
 * dan materialnya ikut dikompilasi di awal, sehingga benturan pertama tidak membuat game tersendat. */

type Pool = {
  points: any;
  /** posisi, kecepatan, umur sisa, umur penuh, ukuran awal, tinggi tanah */
  px: Float32Array; py: Float32Array; pz: Float32Array;
  vx: Float32Array; vy: Float32Array; vz: Float32Array;
  life: Float32Array; total: Float32Array; size0: Float32Array; ground: Float32Array;
  r: Float32Array; g: Float32Array; b: Float32Array;
  position: Float32Array; alpha: Float32Array; size: Float32Array; tint: Float32Array;
  attributes: any[];
  next: number;
  active: number;
  capacity: number;
};

const VERTEX = /* glsl */ `
  attribute float alpha;
  attribute float size;
  attribute vec3 tint;
  uniform float scale;
  varying float vAlpha;
  varying vec3 vTint;
  varying vec4 vShard;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = alpha > 0.0 ? min(160.0, size * scale / max(0.1, -view.z)) : 0.0;
    vAlpha = alpha;
    vTint = tint;
    // Untuk serpihan: bentuk acak (xy), putaran (z), dan jarak ke kamera (w).
    float seed = fract(float(gl_VertexID) * 0.61803);
    vShard = vec4(seed, fract(seed * 17.3), seed * 40.0 + (position.x + position.y * 2.0 + position.z) * 3.2, -view.z);
  }
`;

// Percikan: inti putih panas dengan pendar lembut (dijumlahkan ke warna layar).
const SPARK = /* glsl */ `
  varying float vAlpha;
  varying vec3 vTint;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = dot(c, c) * 4.0;
    if (d > 1.0) discard;
    float glow = exp(-d * 5.0);
    float core = exp(-d * 30.0);
    gl_FragColor = vec4((vTint * glow + vec3(core)) * vAlpha, 1.0);
  }
`;

// Asap/debu: bulatan lembut setengah tembus.
const SMOKE = /* glsl */ `
  varying float vAlpha;
  varying vec3 vTint;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = dot(c, c) * 4.0;
    if (d > 1.0) discard;
    gl_FragColor = vec4(vTint, vAlpha * (1.0 - d) * (1.0 - d));
  }
`;

// Serpihan: pecahan karbon tak beraturan yang berguling di udara; kilapnya berubah menurut kemiringannya.
const DEBRIS = /* glsl */ `
  varying float vAlpha;
  varying vec3 vTint;
  varying vec4 vShard;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float s = sin(vShard.z), k = cos(vShard.z);
    c = mat2(k, s, -s, k) * c;
    // Keping pipih yang berguling: lebarnya menyempit saat miring terhadap mata.
    float tilt = sin(vShard.z * 1.7 + vShard.x * 9.0);
    c.y /= 0.22 + 0.78 * abs(tilt);
    float edge = max(dot(c, vec2(0.92, 0.38)) - 0.1 - 0.2 * vShard.x, dot(c, vec2(-0.55, 0.83)) - 0.1 - 0.18 * vShard.y);
    edge = max(edge, max(dot(c, vec2(-0.7, -0.71)) - 0.13 - 0.15 * vShard.y, dot(c, vec2(0.45, -0.89)) - 0.2 - 0.15 * vShard.x));
    if (edge > 0.0 || vShard.w < 0.9) discard;
    gl_FragColor = vec4(vTint * (0.8 + 0.7 * tilt * tilt) + pow(abs(tilt), 12.0) * 0.22, vAlpha);
  }
`;

export function createEffects(THREE: any, scene: any) {
  const scale = { value: 600 };
  const pools: Pool[] = [];

  const makePool = (capacity: number, fragment: string, additive: boolean): Pool => {
    const position = new Float32Array(capacity * 3);
    const alpha = new Float32Array(capacity);
    const size = new Float32Array(capacity);
    const tint = new Float32Array(capacity * 3);
    const geometry = new THREE.BufferGeometry();
    const attributes = [
      new THREE.BufferAttribute(position, 3),
      new THREE.BufferAttribute(alpha, 1),
      new THREE.BufferAttribute(size, 1),
      new THREE.BufferAttribute(tint, 3),
    ];
    attributes.forEach(attribute => attribute.setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('position', attributes[0]);
    geometry.setAttribute('alpha', attributes[1]);
    geometry.setAttribute('size', attributes[2]);
    geometry.setAttribute('tint', attributes[3]);
    const material = new THREE.ShaderMaterial({
      uniforms: { scale },
      vertexShader: VERTEX,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = additive ? 4 : 3;
    // Tetap "terlihat" sejak awal (semua partikel tak tampak) agar shader dikompilasi saat memuat.
    geometry.setDrawRange(0, capacity);
    scene.add(points);
    const pool: Pool = {
      points, position, alpha, size, tint, attributes, next: 0, active: 0, capacity,
      px: new Float32Array(capacity), py: new Float32Array(capacity), pz: new Float32Array(capacity),
      vx: new Float32Array(capacity), vy: new Float32Array(capacity), vz: new Float32Array(capacity),
      life: new Float32Array(capacity), total: new Float32Array(capacity), size0: new Float32Array(capacity),
      ground: new Float32Array(capacity),
      r: new Float32Array(capacity), g: new Float32Array(capacity), b: new Float32Array(capacity),
    };
    pools.push(pool);
    return pool;
  };

  const sparks = makePool(900, SPARK, true);
  const smoke = makePool(160, SMOKE, false);
  const debris = makePool(160, DEBRIS, false);

  // Jejak tiap percikan: garis pendek dari kepala ke belakang searah geraknya (seperti percikan logam asli).
  const streakPositions = new Float32Array(sparks.capacity * 6);
  const streakColors = new Float32Array(sparks.capacity * 6);
  const streakGeometry = new THREE.BufferGeometry();
  const streakPosition = new THREE.BufferAttribute(streakPositions, 3).setUsage(THREE.DynamicDrawUsage);
  const streakColor = new THREE.BufferAttribute(streakColors, 3).setUsage(THREE.DynamicDrawUsage);
  streakGeometry.setAttribute('position', streakPosition);
  streakGeometry.setAttribute('color', streakColor);
  const streaks = new THREE.LineSegments(streakGeometry, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  streaks.frustumCulled = false;
  streaks.renderOrder = 4;
  scene.add(streaks);
  const writeStreak = (i: number, alpha: number) => {
    const o = i * 6;
    const x = sparks.px[i], y = sparks.py[i], z = sparks.pz[i];
    // panjang jejak sebanding kecepatan, dibatasi agar tidak menjadi garis panjang
    const speed = Math.hypot(sparks.vx[i], sparks.vy[i], sparks.vz[i]);
    const k = speed > 0.01 ? Math.min(0.045, 1.1 / speed) : 0;
    streakPositions[o] = x; streakPositions[o + 1] = y; streakPositions[o + 2] = z;
    streakPositions[o + 3] = x - sparks.vx[i] * k; streakPositions[o + 4] = y - sparks.vy[i] * k; streakPositions[o + 5] = z - sparks.vz[i] * k;
    const r = sparks.tint[i * 3] * alpha, g = sparks.tint[i * 3 + 1] * alpha, b = sparks.tint[i * 3 + 2] * alpha;
    streakColors[o] = r; streakColors[o + 1] = g; streakColors[o + 2] = b;
    streakColors[o + 3] = r * 0.12; streakColors[o + 4] = g * 0.08; streakColors[o + 5] = b * 0.05;
  };
  const clearStreak = (i: number) => streakColors.fill(0, i * 6, i * 6 + 6);

  const emit = (
    pool: Pool, x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, size: number, r: number, g: number, b: number, ground: number,
  ) => {
    const i = pool.next;
    pool.next = (i + 1) % pool.capacity;
    if (pool.life[i] <= 0) pool.active++;
    pool.px[i] = x; pool.py[i] = y; pool.pz[i] = z;
    pool.vx[i] = vx; pool.vy[i] = vy; pool.vz[i] = vz;
    pool.life[i] = life; pool.total[i] = life; pool.size0[i] = size; pool.ground[i] = ground;
    pool.r[i] = r; pool.g[i] = g; pool.b[i] = b;
  };

  const random = (low: number, high: number) => low + Math.random() * (high - low);

  return {
    /**
     * Percikan api dari gesekan logam/serat karbon ke dinding atau mobil lain.
     * (x, y, z) titik kontak, (nx, nz) arah menjauh dari permukaan, (vx, vz) kecepatan mobil, amount 0..1.
     */
    sparks(x: number, y: number, z: number, nx: number, nz: number, vx: number, vz: number, amount: number, ground = y - 0.35) {
      const count = Math.round(6 + amount * 64);
      for (let k = 0; k < count; k++) {
        const out = random(1.5, 8) * (0.5 + amount);
        const carry = random(0.3, 0.9);
        const hot = Math.random();
        emit(
          sparks, x + random(-0.35, 0.35), y + random(-0.2, 0.25), z + random(-0.35, 0.35),
          vx * carry + nx * out + random(-3, 3), random(0.8, 5.5) * (0.6 + amount), vz * carry + nz * out + random(-3, 3),
          random(0.22, 0.7), random(0.13, 0.24),
          1, 0.55 + hot * 0.35, 0.15 + hot * 0.2, ground,
        );
      }
      // Kilatan singkat di titik benturan
      if (amount > 0.2) emit(sparks, x, y + 0.1, z, vx * 0.5, 0.3, vz * 0.5, 0.1, 1.2 + amount * 2.2, 1, 0.78, 0.5, ground);
    },
    /**
     * Percikan titanium dari dasar mobil Formula yang menggesek aspal: ekor panjang yang tertinggal di belakang mobil.
     * (x, y, z) titik gesekan, (sin, cos) arah mobil, v = laju (m/s), count = jumlah percikan bingkai ini.
     */
    skid(x: number, y: number, z: number, sin: number, cos: number, v: number, count: number) {
      for (let k = 0; k < count; k++) {
        const across = random(-0.24, 0.24), back = random(0, 0.6);
        const carry = v * random(0.45, 0.92), out = across * random(3, 13) + random(-1, 1);
        const hot = Math.random();
        emit(
          sparks, x + cos * across - sin * back, y + random(0.02, 0.07), z - sin * across - cos * back,
          sin * carry + cos * out, random(0.4, 1) * random(1, 6.5), cos * carry - sin * out,
          random(0.25, 0.85), random(0.05, 0.13),
          1, 0.6 + hot * 0.35, 0.2 + hot * 0.3, y + 0.01,
        );
      }
    },
    /** Asap ban/debu beton dari benturan. */
    smoke(x: number, y: number, z: number, vx: number, vz: number, amount: number, ground = y - 0.4) {
      const count = Math.round(2 + amount * 10);
      for (let k = 0; k < count; k++) {
        const shade = random(0.5, 0.72);
        emit(
          smoke, x + random(-0.6, 0.6), y + random(0, 0.5), z + random(-0.6, 0.6),
          vx * 0.25 + random(-1.2, 1.2), random(0.4, 1.6), vz * 0.25 + random(-1.2, 1.2),
          random(0.9, 1.8), random(0.9, 1.6) * (0.7 + amount * 0.8),
          shade, shade * 0.97, shade * 0.93, ground,
        );
      }
    },
    /**
     * Tanah yang terlempar ban di luar lintasan: debu dan batu kecil di kerikil, tanah dan rumput di rumput.
     * (x, y, z) titik ban, (vx, vz) kecepatan mobil, wet = tanah basah (lumpur, tanpa debu).
     */
    dirt(x: number, y: number, z: number, vx: number, vz: number, gravel: boolean, wet: boolean, amount: number) {
      if (!wet) {
        const shade = random(0.82, 1.08), tan = gravel ? [0.62, 0.53, 0.39] : [0.4, 0.36, 0.25];
        emit(
          smoke, x + random(-0.25, 0.25), y + 0.12, z + random(-0.25, 0.25),
          vx * 0.3 + random(-1.1, 1.1), random(0.5, 1.5), vz * 0.3 + random(-1.1, 1.1),
          random(0.8, 1.7), random(0.7, 1.25) * (0.55 + amount * (gravel ? 0.9 : 0.5)),
          tan[0] * shade, tan[1] * shade, tan[2] * shade, y,
        );
      }
      const count = Math.round(random(0.6, 2.4) * (0.5 + amount));
      for (let k = 0; k < count; k++) {
        const shade = random(0.6, 1.15), blade = !gravel && Math.random() < 0.6;
        const [r, g, b] = gravel ? [0.4, 0.34, 0.25] : blade ? [0.09, 0.17, 0.035] : [0.13, 0.085, 0.045];
        emit(
          debris, x + random(-0.2, 0.2), y + random(0.02, 0.15), z + random(-0.2, 0.2),
          vx * random(0.35, 0.85) + random(-2.2, 2.2), random(1.2, 5) * (0.5 + amount), vz * random(0.35, 0.85) + random(-2.2, 2.2),
          random(0.5, 1.1), random(0.035, gravel ? 0.09 : 0.12), r * shade, g * shade, b * shade, y,
        );
      }
    },
    /** Serpihan bodi yang terlempar dan memantul di aspal. color = warna serat karbon/cat. */
    debris(x: number, y: number, z: number, vx: number, vz: number, amount: number, ground = y - 0.4, color?: [number, number, number]) {
      const count = Math.round(amount * 18);
      for (let k = 0; k < count; k++) {
        const paint = color && Math.random() < 0.45;
        const shade = random(0.05, 0.16);
        emit(
          debris, x + random(-0.4, 0.4), y + random(0, 0.4), z + random(-0.4, 0.4),
          vx * random(0.3, 0.8) + random(-4, 4), random(1.5, 6), vz * random(0.3, 0.8) + random(-4, 4),
          random(1.2, 2.4), random(0.07, 0.16),
          paint ? color![0] : shade, paint ? color![1] : shade, paint ? color![2] : shade * 1.15, ground,
        );
      }
    },
    /** Gerakkan semua partikel; dipanggil sekali per bingkai. */
    update(dt: number, camera: any, viewportHeight: number) {
      scale.value = viewportHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
      for (const pool of pools) {
        if (pool.active <= 0) continue;
        const isSpark = pool === sparks;
        const isSmoke = pool === smoke;
        const gravity = isSmoke ? -0.6 : isSpark ? 9.8 : 13;
        const drag = Math.exp(-dt * (isSmoke ? 1.8 : isSpark ? 1.2 : 0.6));
        let active = 0;
        for (let i = 0; i < pool.capacity; i++) {
          if (pool.life[i] <= 0) continue;
          pool.life[i] -= dt;
          if (pool.life[i] <= 0) {
            pool.alpha[i] = 0;
            if (isSpark) clearStreak(i);
            continue;
          }
          active++;
          pool.vx[i] *= drag;
          pool.vz[i] *= drag;
          pool.vy[i] = pool.vy[i] * drag - gravity * dt;
          pool.px[i] += pool.vx[i] * dt;
          pool.py[i] += pool.vy[i] * dt;
          pool.pz[i] += pool.vz[i] * dt;
          if (pool.py[i] < pool.ground[i]) {
            // memantul pelan di aspal, lalu tergelincir
            pool.py[i] = pool.ground[i];
            pool.vy[i] = Math.abs(pool.vy[i]) * (isSpark ? 0.35 : 0.25);
            pool.vx[i] *= 0.6;
            pool.vz[i] *= 0.6;
          }
          const age = pool.life[i] / pool.total[i]; // 1 baru .. 0 habis
          pool.position[i * 3] = pool.px[i];
          pool.position[i * 3 + 1] = pool.py[i];
          pool.position[i * 3 + 2] = pool.pz[i];
          if (isSpark) {
            // putih-kuning panas lalu mendingin ke jingga-merah
            pool.alpha[i] = Math.min(1, age * 1.6);
            pool.size[i] = pool.size0[i] * (0.5 + age * 0.5);
            pool.tint[i * 3] = pool.r[i];
            pool.tint[i * 3 + 1] = pool.g[i] * (0.35 + age * 0.65);
            pool.tint[i * 3 + 2] = pool.b[i] * age;
            writeStreak(i, pool.alpha[i]);
          } else if (isSmoke) {
            pool.alpha[i] = 0.42 * Math.min(1, (1 - age) * 6) * age;
            pool.size[i] = pool.size0[i] * (1 + (1 - age) * 2.6);
            pool.tint[i * 3] = pool.r[i];
            pool.tint[i * 3 + 1] = pool.g[i];
            pool.tint[i * 3 + 2] = pool.b[i];
          } else {
            pool.alpha[i] = Math.min(1, age * 4);
            pool.size[i] = pool.size0[i];
            pool.tint[i * 3] = pool.r[i];
            pool.tint[i * 3 + 1] = pool.g[i];
            pool.tint[i * 3 + 2] = pool.b[i];
          }
        }
        pool.active = active;
        pool.attributes.forEach(attribute => (attribute.needsUpdate = true));
        if (isSpark) {
          streakPosition.needsUpdate = true;
          streakColor.needsUpdate = true;
        }
      }
    },
    /** Hapus semua partikel (mulai ulang balapan). */
    clear() {
      for (const pool of pools) {
        pool.life.fill(0);
        pool.alpha.fill(0);
        pool.active = 0;
        pool.attributes.forEach(attribute => (attribute.needsUpdate = true));
      }
      streakColors.fill(0);
      streakColor.needsUpdate = true;
    },
  };
}

export type Effects = ReturnType<typeof createEffects>;
