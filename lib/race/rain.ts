/* Hujan balapan: tetes yang jatuh, cipratan di aspal, kabut air dan butiran yang dilempar ban, dan lampu hujan
 * merah di belakang mobil.
 *
 * Semua partikel "tanpa keadaan": CPU hanya menulis titik lahir, kecepatan, dan waktu lahirnya sekali; geraknya
 * dihitung di shader. Ratusan butir air per mobil jadi hampir tidak membebani game. */

type Vector = { x: number; y: number; z: number };

export type Sprayer = {
  /** Titik sentuh ban ke aspal pada koordinat mobil (x samping, z maju). */
  contacts: { x: number; z: number; front: boolean }[];
  /** Sisa partikel dari bingkai sebelumnya (partikel per detik jarang bilangan bulat). */
  owed: number; owedDrops: number;
};

const FALL = 9.5;

/* ---------- Tetes hujan di udara ---------- */
const DROP_VERTEX = /* glsl */ `
  attribute vec4 seed;
  uniform vec3 origin; uniform vec3 drift; uniform vec3 streak; uniform float pixel;
  varying float vAlpha; varying vec2 vSpot;
  const vec3 BOX = vec3(30.0, 17.0, 30.0);
  void main() {
    vec3 p = mod(seed.xyz * BOX + drift - origin, BOX) - BOX * 0.5;
    p.y += 2.5;
    float away = length(p);
    vec3 dir = normalize(streak);
    // Panjang garis = jarak tempuh tetes selama satu "jepretan" mata, relatif terhadap kamera.
    float span = clamp(length(streak) * 0.017, 0.16, 1.15) * (0.6 + 0.8 * seed.w);
    vec3 side = normalize(cross(dir, normalize(p + vec3(0.0, 0.0, 1e-4))));
    // Tetes jauh lebih tipis dari satu piksel: digambar satu piksel, tapi lebih tembus pandang.
    float thick = 0.006 * (0.7 + 0.9 * seed.w);
    float shown = max(thick, pixel * away * 0.9);
    vAlpha = min(1.0, thick / shown * 1.8) * smoothstep(0.35, 1.6, away) * (1.0 - smoothstep(9.0, 15.0, away));
    vSpot = position.xy;
    vec3 world = origin + p + dir * span * position.y + side * shown * position.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;
const DROP_FRAGMENT = /* glsl */ `
  uniform vec3 light;
  varying float vAlpha; varying vec2 vSpot;
  void main() {
    float tail = smoothstep(-0.5, 0.35, vSpot.y) * (1.0 - smoothstep(0.42, 0.5, vSpot.y));
    gl_FragColor = vec4(light, vAlpha * tail * (1.0 - abs(vSpot.x) * 1.2) * 0.8);
  }
`;

/* ---------- Cipratan tetes di aspal ---------- */
const SPLASH_VERTEX = /* glsl */ `
  attribute vec4 seed;
  uniform vec3 origin; uniform vec3 ground; uniform vec3 normalUp; uniform float time;
  varying float vAge; varying float vAlpha; varying vec2 vSpot;
  const float AREA = 26.0;
  void main() {
    float beat = time * (3.2 + 2.2 * seed.w) + seed.z * 17.0;
    float turn = floor(beat);
    vAge = fract(beat);
    vec2 place = fract(seed.xy + vec2(turn * 0.7548777, turn * 0.5698403));
    vec2 p = mod(place * AREA - origin.xz, AREA) - AREA * 0.5;
    float away = length(p);
    vec3 at = vec3(origin.x + p.x, 0.0, origin.z + p.y);
    // Ketinggian aspal di titik itu, dari bidang jalan di bawah mobil.
    at.y = ground.y - ((at.x - ground.x) * normalUp.x + (at.z - ground.z) * normalUp.z) / max(0.2, normalUp.y);
    float size = 0.035 + 0.05 * seed.w;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    float grow = 0.45 + vAge * 0.9;
    vec3 world = at + right * position.x * size * 1.7 * grow + vec3(0.0, (position.y + 0.5) * size * 1.5 * (1.0 - vAge * vAge * 0.7), 0.0);
    vAlpha = (1.0 - vAge) * (1.0 - smoothstep(7.0, 13.0, away)) * smoothstep(0.6, 1.6, away);
    vSpot = position.xy;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;
const SPLASH_FRAGMENT = /* glsl */ `
  uniform vec3 light;
  varying float vAge; varying float vAlpha; varying vec2 vSpot;
  void main() {
    // Percik kecil: inti terang di dasar, menipis ke atas, dengan dua titik air terlempar ke samping.
    vec2 q = vec2(vSpot.x * 2.0, vSpot.y + 0.5);
    float stem = exp(-q.x * q.x * (9.0 + q.y * 16.0)) * (1.0 - q.y) * (1.0 - q.y);
    float beads = exp(-60.0 * dot(vec2(abs(q.x) - 0.3 - vAge * 0.45, q.y - 0.28 - vAge * 0.4), vec2(abs(q.x) - 0.3 - vAge * 0.45, q.y - 0.28 - vAge * 0.4)));
    float a = max(stem, beads * 0.6) * vAlpha;
    if (a < 0.02) discard;
    gl_FragColor = vec4(light, a * 0.6);
  }
`;

/* ---------- Kabut air dan butiran dari ban ---------- */
const SPRAY_PARS = /* glsl */ `
  attribute vec4 start;    // xyz lahir, w waktu lahir
  attribute vec4 motion;   // xyz kecepatan, w umur
  attribute vec4 traits;   // x ukuran, y acak, z kepekatan, w tinggi aspal
  uniform float time;
`;
const MIST_VERTEX = /* glsl */ `
  ${SPRAY_PARS}
  varying float vAlpha; varying vec2 vSpot; varying vec2 vTurn; varying float vSeed; varying float vRise; varying float vFloor;
  void main() {
    float age = time - start.w;
    float u = age / motion.w;
    if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // Udara menahan butiran halus: cepat melambat, lalu melayang dan turun pelan.
    float slow = (1.0 - exp(-2.1 * age)) / 2.1;
    vec3 world = start.xyz + motion.xyz * slow;
    world.y -= 0.45 * age * age;
    // Udara di belakang mobil bergulung: tiap gumpal berputar kecil dengan irama sendiri.
    float roll = traits.y * 40.0 + age * (5.0 + 4.0 * fract(traits.y * 13.0));
    world += vec3(cos(roll), 0.55 * sin(roll), sin(roll * 0.8)) * min(age, 0.8) * 0.42;
    float size = traits.x * (0.36 + 2.5 * sqrt(u));
    world.y = max(world.y, traits.w + size * 0.2);
    vec4 view = viewMatrix * vec4(world, 1.0);
    float away = -view.z;
    float angle = traits.y * 6.2832 + (traits.y - 0.5) * age * 2.4;
    vTurn = vec2(cos(angle), sin(angle));
    vSpot = position.xy * 2.0;
    vSeed = traits.y;
    vRise = position.y + 0.5;
    // Tinggi titik ini di atas aspal: kabut melebur ke jalan, tidak terpotong lurus.
    vFloor = (world.y - traits.w + position.y * size) / (0.12 + size * 0.3);
    // Tidak menutup pandangan: kabut tepat di depan kamera dibuat bening.
    vAlpha = traits.z * smoothstep(0.0, 0.1, u) * (1.0 - u) * (1.0 - u) * mix(0.3, 1.0, smoothstep(1.4, 4.0, away)) * smoothstep(0.5, 1.6, away);
    view.xy += position.xy * size;
    gl_Position = projectionMatrix * view;
  }
`;
const MIST_FRAGMENT = /* glsl */ `
  uniform vec3 mist; uniform sampler2D noise;
  varying float vAlpha; varying vec2 vSpot; varying vec2 vTurn; varying float vSeed; varying float vRise; varying float vFloor;
  void main() {
    float body = 1.0 - dot(vSpot, vSpot);
    if (body < 0.0 || vAlpha < 0.004 || vFloor < 0.0) discard;
    vec2 q = mat2(vTurn.x, vTurn.y, -vTurn.y, vTurn.x) * vSpot;
    vec4 n = texture2D(noise, q * vec2(0.1, 0.19) + vSeed * 7.31);
    // Tepi dikikis noise: serpihan air yang robek tertiup angin, bukan bola asap.
    float torn = body * 1.1 + (n.g * 0.62 + n.b * 0.45 - 0.56) * 2.1 * (1.0 - body * 0.35) - 0.1;
    float a = vAlpha * smoothstep(0.0, 1.0, torn) * smoothstep(0.0, 0.35, body) * smoothstep(0.0, 1.0, vFloor);
    if (a < 0.004) discard;
    gl_FragColor = vec4(mist * (0.86 + 0.2 * vRise + 0.1 * torn), min(a, 0.85));
  }
`;
const BEAD_VERTEX = /* glsl */ `
  ${SPRAY_PARS}
  uniform vec3 eyeVelocity; uniform float pixel;
  varying float vAlpha; varying vec2 vSpot;
  void main() {
    float age = time - start.w;
    float u = age / motion.w;
    if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float slow = (1.0 - exp(-0.8 * age)) / 0.8;
    vec3 world = start.xyz + motion.xyz * slow;
    world.y -= 4.9 * age * age;
    if (world.y < traits.w) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 speed = motion.xyz * exp(-0.8 * age) - vec3(0.0, 9.8 * age, 0.0) - eyeVelocity;
    vec3 toEye = world - cameraPosition;
    float away = length(toEye);
    float pace = length(speed);
    vec3 dir = speed / max(pace, 1e-3);
    vec3 side = normalize(cross(dir, toEye / max(away, 1e-3)) + 1e-5);
    float thick = max(traits.x, pixel * away);
    float span = traits.x * 2.0 + min(pace * 0.0055, 0.2);
    world += dir * span * position.y + side * thick * position.x;
    vSpot = position.xy * 2.0;
    vAlpha = traits.z * min(1.0, traits.x / thick * 1.4) * (1.0 - u * u) * smoothstep(0.7, 2.6, away);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;
const BEAD_FRAGMENT = /* glsl */ `
  uniform vec3 light;
  varying float vAlpha; varying vec2 vSpot;
  void main() {
    float r = dot(vSpot, vSpot);
    if (r > 1.0) discard;
    gl_FragColor = vec4(light, vAlpha * (1.0 - r));
  }
`;

/* ---------- Tetes di kaca depan (kamera pengemudi) ---------- */
const HASH = /* glsl */ `
  vec3 lensHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
`;
const GLASS_VERTEX = /* glsl */ `
  varying vec2 vPane;
  void main() { vPane = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const GLASS_FRAGMENT = /* glsl */ `
  uniform vec3 light; uniform float time; uniform float climb;
  varying vec2 vPane;
  ${HASH}
  // Warna dan kepekatan satu lapis tetes. Tetes membalik pemandangan: langit terang di bawah, aspal gelap di atas.
  vec2 layer(vec2 uv, float cells, float share, float run) {
    vec2 g = uv * cells;
    float lane = floor(g.x);
    g.y -= climb * run * (0.4 + lensHash(vec2(lane, cells)).x);
    vec2 id = vec2(lane, floor(g.y));
    vec3 h = lensHash(id + cells);
    if (h.z > share) return vec2(0.0);
    vec3 k = lensHash(id + 61.7);
    float life = fract(time * (0.12 + 0.2 * k.x) + k.y);
    float r = (0.12 + 0.2 * k.z) * smoothstep(0.0, 0.04, life) * (1.0 - smoothstep(0.6, 1.0, life));
    vec2 d = fract(g) - 0.5 - (h.xy - 0.5) * 0.4;
    // Angin menarik tetes jadi lonjong ke atas.
    d.y *= d.y < 0.0 ? 0.5 + 0.4 * (1.0 - run) : 1.0;
    float away = length(d) / max(r, 1e-3);
    if (away > 1.0) return vec2(0.0);
    float rim = smoothstep(0.35, 0.95, away);
    float sky = smoothstep(0.35, -0.75, d.y / r);
    float glint = 1.0 - smoothstep(0.05, 0.3, length(d / r - vec2(-0.25, 0.4)));
    return vec2(mix(0.22, 1.0, sky) + glint * 0.5, (0.14 + 0.46 * rim + glint * 0.5) * (1.0 - smoothstep(0.86, 1.0, away)));
  }
  void main() {
    vec2 uv = vec2(vPane.x * 2.9, vPane.y * 1.45);
    vec2 a = layer(uv, 36.0, 0.4, 0.3), b = layer(uv + 3.7, 20.0, 0.26, 1.0), c = layer(uv + 8.3, 62.0, 0.42, 0.0);
    vec2 drop = a.y > b.y ? a : b;
    if (c.y > drop.y) drop = c;
    // Di mobil tanpa atap tidak ada bingkai kaca: tetes menipis ke tepi.
    vec2 edge = smoothstep(0.0, 0.22, vPane) * smoothstep(0.0, 0.22, 1.0 - vPane);
    drop.y *= edge.x * edge.y;
    if (drop.y < 0.01) discard;
    gl_FragColor = vec4(light * drop.x, drop.y);
  }
`;

/* ---------- Lampu hujan ---------- */
const LAMP_VERTEX = /* glsl */ `
  varying vec2 vSpot; varying float vFloor;
  attribute float floorPart;
  void main() {
    vSpot = uv * 2.0 - 1.0; vFloor = floorPart;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const LAMP_FRAGMENT = /* glsl */ `
  uniform float glow;
  varying vec2 vSpot; varying float vFloor;
  void main() {
    float d = dot(vSpot, vSpot);
    float lamp = exp(-d * 5.0) * 0.55 + exp(-d * 42.0) * 1.3;
    float smear = exp(-vSpot.x * vSpot.x * 7.0) * smoothstep(-1.0, 0.75, vSpot.y) * (1.0 - smoothstep(0.75, 1.0, vSpot.y)) * 0.2 * (0.72 + 0.28 * sin(vSpot.y * 31.0 + sin(vSpot.x * 9.0) * 1.6));
    float a = mix(lamp * (1.0 - smoothstep(0.7, 1.0, d)), smear, vFloor) * glow;
    gl_FragColor = vec4(vec3(1.0, 0.09, 0.05) * a + vec3(1.0, 0.6, 0.5) * a * a * 0.35 * (1.0 - vFloor), 1.0);
  }
`;

export function createRain(THREE: any, scene: any, noise: any, sky: { r: number; g: number; b: number }) {
  const time = { value: 0 };
  const pixel = { value: 0.002 };
  const light = { value: new THREE.Color().setRGB(Math.min(1, sky.r * 1.45), Math.min(1, sky.g * 1.45), Math.min(1, sky.b * 1.47)) };
  const mist = { value: new THREE.Color().setRGB(sky.r * 1.16, sky.g * 1.16, sky.b * 1.17) };
  const origin = { value: new THREE.Vector3() };
  const drift = { value: new THREE.Vector3() };
  const streak = { value: new THREE.Vector3(0, -FALL, 0) };
  const eyeVelocity = { value: new THREE.Vector3() };
  const ground = { value: new THREE.Vector3() };
  const normalUp = { value: new THREE.Vector3(0, 1, 0) };
  const owned: any[] = [];

  const quad = (count: number) => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = count;
    return geometry;
  };
  const add = (geometry: any, material: any, order: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    owned.push(geometry, material);
    return mesh;
  };
  const shader = (vertexShader: string, fragmentShader: string, uniforms: any) =>
    new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const seeds = (count: number) => new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => Math.random()), 4);

  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const DROPS = coarse ? 1500 : 3000, SPLASHES = coarse ? 260 : 480;
  const drops = quad(DROPS);
  drops.setAttribute('seed', seeds(DROPS));
  add(drops, shader(DROP_VERTEX, DROP_FRAGMENT, { origin, drift, streak, pixel, light }), 9);
  const splashes = quad(SPLASHES);
  splashes.setAttribute('seed', seeds(SPLASHES));
  const splashMesh = add(splashes, shader(SPLASH_VERTEX, SPLASH_FRAGMENT, { origin, ground, normalUp, time, light }), 6);

  /* Kolam partikel ban: ditulis melingkar, hanya bagian yang baru yang dikirim ke GPU. */
  const pool = (capacity: number, vertex: string, fragment: string, uniforms: any, order: number) => {
    const geometry = quad(capacity);
    const parts = ['start', 'motion', 'traits'].map(name => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    });
    for (let i = 0; i < capacity; i++) { parts[0].array[i * 4 + 3] = -99; parts[1].array[i * 4 + 3] = 1; }
    add(geometry, shader(vertex, fragment, uniforms), order);
    let next = 0, from = 0, fresh = 0;
    return {
      emit(x: number, y: number, z: number, born: number, vx: number, vy: number, vz: number, life: number, size: number, alpha: number, floor: number) {
        const o = next * 4;
        const [a, b, c] = parts.map(part => part.array as Float32Array);
        a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = born;
        b[o] = vx; b[o + 1] = vy; b[o + 2] = vz; b[o + 3] = life;
        c[o] = size; c[o + 1] = Math.random(); c[o + 2] = alpha; c[o + 3] = floor;
        next = (next + 1) % capacity;
        fresh = Math.min(capacity, fresh + 1);
      },
      upload() {
        if (!fresh) return;
        for (const part of parts) {
          part.clearUpdateRanges();
          const first = Math.min(fresh, capacity - from);
          part.addUpdateRange(from * 4, first * 4);
          if (fresh > first) part.addUpdateRange(0, (fresh - first) * 4);
          part.needsUpdate = true;
        }
        from = next;
        fresh = 0;
      },
      clear() {
        const births = parts[0].array as Float32Array;
        for (let i = 3; i < births.length; i += 4) births[i] = -99;
        parts[0].clearUpdateRanges();
        parts[0].needsUpdate = true;
        from = next;
        fresh = 0;
      },
    };
  };
  const mists = pool(coarse ? 900 : 1900, MIST_VERTEX, MIST_FRAGMENT, { time, mist, noise: { value: noise } }, 7);
  const beads = pool(coarse ? 700 : 1600, BEAD_VERTEX, BEAD_FRAGMENT, { time, light, eyeVelocity, pixel }, 8);

  const glow = { value: 1 };
  const lampMaterial = new THREE.ShaderMaterial({
    vertexShader: LAMP_VERTEX, fragmentShader: LAMP_FRAGMENT, uniforms: { glow }, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
  });
  owned.push(lampMaterial);

  const climb = { value: 0 };
  let glass: any = null;

  const last = new THREE.Vector3();
  let started = false;
  const random = (low: number, high: number) => low + Math.random() * (high - low);

  return {
    /** Lampu hujan merah di belakang mobil, dengan pantulan memanjang di aspal basah. */
    lamp(group: any, length: number, height: number) {
      const y = Math.min(0.62, height * 0.42), z = -length / 2 - 0.03, r = 0.34;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([
        -r, y - r, z, r, y - r, z, r, y + r, z, -r, y + r, z,
        -0.42, 0.05, z - 3.4, 0.42, 0.05, z - 3.4, 0.42, 0.05, z + 0.5, -0.42, 0.05, z + 0.5,
      ], 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
      geometry.setAttribute('floorPart', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1], 1));
      geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
      const mesh = new THREE.Mesh(geometry, lampMaterial);
      mesh.renderOrder = 5;
      group.add(mesh);
      owned.push(geometry);
    },

    /** Bidang miring di balik kaca depan, tepat di hadapan mata driver; kabin dan setir tetap menutupinya. */
    windscreen(group: any, eye: Vector) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([
        2.5, eye.y - 0.5, eye.z + 2.4, -2.5, eye.y - 0.5, eye.z + 2.4, -2.1, eye.y + 0.95, eye.z + 0.95, 2.1, eye.y + 0.95, eye.z + 0.95,
      ].map((value, i) => (i % 3 === 0 ? value + eye.x : value)), 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      const material = shader(GLASS_VERTEX, GLASS_FRAGMENT, { light, time, climb });
      glass = new THREE.Mesh(geometry, material);
      glass.renderOrder = 12;
      glass.frustumCulled = false;
      group.add(glass);
      owned.push(geometry, material);
    },

    /**
     * Air yang dilempar satu mobil selama bingkai ini. at = posisi mobil, heading = arah, v = laju (m/s),
     * distance = jarak ke kamera; mobil jauh cukup sedikit partikel yang lebih besar.
     */
    spray(car: Sprayer, at: Vector, heading: number, v: number, distance: number, dt: number) {
      const speed = Math.abs(v);
      if (speed < 5 || distance > 260 || dt <= 0) return;
      const force = Math.min(1, (speed - 5) / 50);
      const far = distance > 70;
      const sin = Math.sin(heading), cos = Math.cos(heading), way = Math.sign(v);
      car.owed += dt * (40 + 150 * force) * (far ? 0.34 : distance < 12 ? 2.3 : 1);
      car.owedDrops += far ? 0 : dt * (90 + 620 * force) * (distance < 25 ? 1 : 0.25);
      const place = (front: number) => {
        const wheels = car.contacts;
        // Ban belakang melempar air paling banyak (ban depan sudah membuka jalan).
        let pick = wheels[Math.floor(Math.random() * wheels.length)];
        if (pick.front && Math.random() > front) pick = wheels.find(w => !w.front && Math.sign(w.x) === Math.sign(pick.x)) ?? pick;
        const back = random(0, 1) * dt;
        const x = pick.x + random(-0.13, 0.13), z = pick.z - 0.22;
        return {
          side: Math.sign(pick.x), front: pick.front, born: time.value - back,
          x: at.x + x * cos + z * sin - sin * v * back, z: at.z - x * sin + z * cos - cos * v * back,
        };
      };
      for (; car.owed >= 1; car.owed--) {
        const p = place(0.3);
        // Tiga lapis ekor air: semburan pekat dari ban, pusaran yang terseret di belakang bodi, dan kabut halus
        // yang tertinggal lama di lintasan.
        const kind = Math.random();
        const jet = kind < (far ? 0.12 : 0.42), wake = !jet && kind < (far ? 0.35 : 0.76);
        const carry = (jet ? random(0.62, 0.92) : wake ? random(0.7, 0.98) : random(0.25, 0.6)) * speed * way;
        const out = (wake ? random(-1.1, 1.5) : random(-0.5, 2.2)) * p.side * (0.4 + force);
        const lift = random(0.8, wake ? 4.6 : 3.6) * (0.35 + 0.75 * force) * (p.front ? 0.5 : 1) * (jet ? 1.2 : 1);
        // Pusaran lahir di belakang bodi, menyebar selebar mobil.
        const back = wake ? random(0.5, 1.3) : 0, across = wake ? random(-0.5, 0.2) * p.side : 0;
        mists.emit(
          p.x - sin * back * way + cos * across, at.y + (wake ? random(0.15, 0.6) : 0.1), p.z - cos * back * way - sin * across, p.born,
          sin * carry + cos * out, lift, cos * carry - sin * out,
          jet ? random(0.35, 0.7) : wake ? random(0.5, 1.1) : random(0.9, 2.1),
          (jet ? random(0.36, 0.68) : wake ? random(0.6, 1.1) : random(0.95, 1.8)) * (0.65 + 0.55 * force) * (far ? 1.6 : 1),
          (jet ? random(0.6, 0.95) : wake ? random(0.36, 0.66) : random(0.17, 0.36)) * (0.42 + 0.58 * force), at.y,
        );
      }
      for (; car.owedDrops >= 1; car.owedDrops--) {
        const p = place(0.4);
        const carry = random(0.25, 0.95) * speed * way;
        const out = (p.front ? random(0.6, 5.5) : random(-1, 3)) * p.side * (0.4 + 0.8 * force);
        beads.emit(
          p.x, at.y + 0.06, p.z, p.born,
          sin * carry + cos * out, random(0.8, p.front ? 3.4 : 6) * (0.4 + 0.7 * force), cos * carry - sin * out,
          random(0.25, 0.7), random(0.006, 0.02), random(0.3, 0.75), at.y,
        );
      }
    },

    /** road = titik di bidang jalan (mobil pemain) dan arah tegaknya; viewport = tinggi gambar dalam piksel. */
    update(dt: number, camera: any, viewport: number, road: { position: Vector; up: Vector }, driver: { inside: boolean; speed: number }) {
      time.value += dt;
      // Makin kencang, makin cepat tetes terdorong naik di kaca.
      climb.value += dt * Math.min(9, driver.speed * 0.16);
      if (glass) glass.visible = driver.inside;
      pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, viewport);
      const eye = camera.position;
      if (started && dt > 0) {
        const jump = last.distanceTo(eye);
        // Kamera berpindah adegan: jangan dianggap laju.
        if (jump < 6) {
          const k = Math.min(1, dt * 9);
          eyeVelocity.value.x += ((eye.x - last.x) / dt - eyeVelocity.value.x) * k;
          eyeVelocity.value.y += ((eye.y - last.y) / dt - eyeVelocity.value.y) * k;
          eyeVelocity.value.z += ((eye.z - last.z) / dt - eyeVelocity.value.z) * k;
        }
      }
      started = true;
      last.copy(eye);
      origin.value.copy(eye);
      const gust = 1.6 + Math.sin(time.value * 0.7) * 0.8 + Math.sin(time.value * 1.9) * 0.4;
      drift.value.x = (drift.value.x + gust * dt) % 30;
      drift.value.y = (drift.value.y - FALL * dt) % 17;
      drift.value.z = (drift.value.z + gust * 0.4 * dt) % 30;
      streak.value.set(gust, -FALL, gust * 0.4).sub(eyeVelocity.value);
      ground.value.set(road.position.x, road.position.y + 0.02, road.position.z);
      normalUp.value.set(road.up.x, road.up.y, road.up.z);
      splashMesh.visible = eye.y - road.position.y < 9;
      // Lampu hujan berkedip seperti di balapan sungguhan (±4 kali per detik).
      glow.value = Math.sin(time.value * 25) > -0.25 ? 1 : 0.16;
      mists.upload();
      beads.upload();
    },
    clear() {
      mists.clear();
      beads.clear();
      started = false;
    },
    dispose() {
      owned.forEach(item => item.dispose());
    },
  };
}

export type Rain = ReturnType<typeof createRain>;

/* ---------- Tetes air di kaca kamera ---------- */
/** Dipakai langkah terakhir penggambaran: menggeser titik ambil gambar di balik tiap tetes (pembiasan). */
export const LENS = /* glsl */ `
  uniform float lens; uniform float lensTime; uniform float lensAspect;
${HASH}
  // xy = geser, z = kilap tepi
  vec3 lensLayer(vec2 uv, float cells, float share, float slide) {
    vec2 g = uv * cells;
    g.y += slide * lensTime;
    vec2 id = floor(g);
    vec3 h = lensHash(id + cells);
    if (h.z > share) return vec3(0.0);
    vec3 k = lensHash(id + 61.7);
    float life = fract(lensTime * (0.09 + 0.16 * k.x) + k.y);
    float r = (0.1 + 0.2 * k.z) * smoothstep(0.0, 0.05, life) * (1.0 - smoothstep(0.55, 1.0, life));
    vec2 d = fract(g) - 0.5 - (h.xy - 0.5) * 0.45;
    d.y *= 0.82;
    float away = length(d);
    float inside = 1.0 - smoothstep(r * 0.5, r, away);
    return vec3(d * inside * 1.9 / cells, inside * smoothstep(r * 0.25, r * 0.9, away) * clamp(-d.y / r * 1.5, -0.25, 1.0));
  }
`;
