/* Api knalpot saat mengerem: letupan bensin yang terbakar di ujung pipa, khusus mobil F1.
 * Satu InstancedBufferGeometry untuk semua mobil (sekali gambar), tanpa alokasi saat balapan, dan shadernya
 * ikut dikompilasi saat memuat sehingga letupan pertama tidak membuat game tersendat. */

type Pipe = [x: number, y: number, z: number];
type Exhaust = {
  /** Ujung pipa dalam ruang mobil: tengah mobil di 0, roda di y = 0, panjang mobil 4, depan = +z, kiri = +x. */
  pipes: Pipe[];
  /** Besar api (1 = satu pipa biasa) dan arah ke atas (0 = lurus ke belakang). */
  size: number;
  lift: number;
};

const exhaust = (pipes: Pipe[], size = 1, lift = 0.06): Exhaust => ({ pipes, size, lift });

/** Hanya mobil Formula 1 yang menyemburkan api dan percikan. Letak pipanya diukur dari model tiap mobil. */
const exhausts: Record<string, Exhaust> = {
  'amg_w14_s1': exhaust([[0, 0.4, -1.88]], 1.35),
  'aston_martin_f1_amr23_2023': exhaust([[0, 0.41, -1.87]], 1.35),
  'f1_2021_mclaren_mcl35m': exhaust([[0, 0.43, -1.62]], 1.35),
  'scuderia_ferrari_f1_sf23_2023': exhaust([[0, 0.335, -1.8]], 1.35),
};

const keyOf = (file: string) => file.replace(/\.glb$/, '');
export const exhaustFor = (file: string): Exhaust | null => exhausts[keyOf(file)] ?? null;
/** Mobil F1: letupan dan api knalpot saat mengerem, serta percikan dari dasar mobil yang menggesek aspal. */
export const isFormula = (file: string) => keyOf(file) in exhausts;

const VERTEX = /* glsl */ `
  attribute float kind;
  attribute vec3 from;
  attribute vec3 way;
  attribute vec4 flame; // tenaga 0..1, benih acak, besar, tinggi aspal
  varying vec2 at;
  varying float vKind;
  varying float vPower;
  varying float vSeed;
  void main() {
    at = position.xy;
    vKind = kind;
    vPower = flame.x;
    vSeed = flame.y;
    float size = flame.z;
    vec3 place;
    if (kind < 0.5) {
      // Lidah api: bidang memanjang searah semburan, selalu menghadap mata.
      vec3 eye = normalize(cameraPosition - from);
      vec3 side = cross(way, eye);
      side = length(side) > 0.02 ? normalize(side) : vec3(1.0, 0.0, 0.0);
      float reach = (0.25 + 0.65 * flame.x) * size;
      place = from + way * (at.y * reach) + side * at.x * 0.17 * (0.65 + 0.5 * flame.x) * size;
    } else if (kind < 1.5) {
      // Bola api di mulut pipa, menghadap mata.
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      place = from + way * 0.1 * size + (right * at.x + up * at.y) * 0.27 * (0.45 + 0.75 * flame.x) * size;
    } else {
      // Pantulan cahaya api di aspal.
      place = vec3(from.x + way.x * 0.4 + at.x * 1.15, flame.w + 0.035, from.z + way.z * 0.4 + at.y * 1.15);
    }
    gl_Position = flame.x > 0.0 ? projectionMatrix * viewMatrix * vec4(place, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float time;
  varying vec2 at;
  varying float vKind;
  varying float vPower;
  varying float vSeed;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }
  // Panas 0..1 ke warna api: merah tua, jingga, kuning, putih.
  vec3 fire(float heat) {
    return vec3(1.0, 0.36, 0.05) * smoothstep(0.02, 0.4, heat) + vec3(0.1, 0.42, 0.1) * smoothstep(0.35, 0.75, heat) + vec3(0.0, 0.2, 0.6) * smoothstep(0.7, 1.0, heat);
  }
  void main() {
    vec3 color;
    if (vKind < 0.5) {
      float t = at.y;
      float n = noise(vec2(at.x * 1.6 + vSeed * 31.0, t * 3.2 - time * 17.0)) * 0.65 + noise(vec2(at.x * 4.0 - vSeed * 17.0, t * 7.0 - time * 29.0)) * 0.35;
      float width = mix(0.38, 1.0, smoothstep(0.0, 0.32, t)) * pow(max(0.0, 1.0 - t), 0.55);
      float d = abs(at.x + (n - 0.5) * 0.7 * t) / max(width, 0.02);
      float body = smoothstep(1.0, 0.15, d) * (1.0 - smoothstep(0.35 + 0.5 * n, 0.98, t));
      color = fire(body * (1.15 - 0.6 * t) * (0.6 + 0.7 * n));
      // pangkal api yang terbakar sempurna: biru
      color = mix(color, vec3(0.16, 0.34, 1.0) * body, (1.0 - smoothstep(0.02, 0.24, t)) * 0.75);
    } else if (vKind < 1.5) {
      float r = length(at);
      float a = atan(at.y, at.x);
      float n = noise(vec2(a * 1.6 + vSeed * 23.0, r * 3.0 - time * 13.0));
      float ball = smoothstep(0.62 + 0.38 * n, 0.05, r);
      color = fire(ball * (0.62 + 0.55 * n)) * 0.9 + vec3(1.0, 0.35, 0.08) * exp(-r * r * 5.0) * 0.22 * (1.0 - smoothstep(0.75, 1.0, r));
    } else {
      float r = length(at);
      color = vec3(1.0, 0.42, 0.1) * exp(-r * r * 4.5) * (1.0 - smoothstep(0.7, 1.0, r)) * 0.3;
    }
    gl_FragColor = vec4(color * min(1.0, vPower * 1.6), 1.0);
  }
`;

type Body = { position: { x: number; y: number; z: number }; rotation: any; visible: boolean };

/** `units` = meter per satuan ruang mobil, untuk tiap mobil. */
export function createFlames(THREE: any, scene: any, files: string[], units: number[]) {
  const found = files.map(exhaustFor);
  const capacity = Math.max(1, found.reduce((sum, item) => sum + (item?.pipes.length ?? 0), 0));
  const geometry = new THREE.InstancedBufferGeometry();
  // Tiga bidang per pipa: lidah api (y 0..1), bola api, dan pantulan di aspal.
  const corners: number[] = [];
  const kinds: number[] = [];
  const index: number[] = [];
  for (let kind = 0; kind < 3; kind++) {
    const low = kind ? -1 : 0;
    corners.push(-1, low, 0, 1, low, 0, 1, 1, 0, -1, 1, 0);
    kinds.push(kind, kind, kind, kind);
    const o = kind * 4;
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  geometry.setAttribute('kind', new THREE.Float32BufferAttribute(kinds, 1));
  const instanced = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
  const from = instanced(3), way = instanced(3), flame = instanced(4);
  geometry.setAttribute('from', from);
  geometry.setAttribute('way', way);
  geometry.setAttribute('flame', flame);
  geometry.instanceCount = 1;
  const time = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { time }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  scene.add(mesh);

  // Keadaan api tiap mobil: tenaga awal, umur sisa, umur penuh, benih acak.
  const state = files.map(() => ({ power: 0, life: 0, total: 1, seed: 0 }));
  const turn = new THREE.Matrix4();
  const point = new THREE.Vector3();
  let burning = false;

  return {
    /** Letupan baru di knalpot mobil ke-`slot`; strength 0..1. */
    fire(slot: number, strength: number) {
      if (!found[slot]) return;
      const car = state[slot];
      const left = car.life > 0 ? car.power * (car.life / car.total) : 0;
      if (left > strength) return;
      car.power = strength;
      car.total = car.life = 0.07 + 0.11 * strength + Math.random() * 0.05;
      car.seed = Math.random();
      burning = true;
    },
    update(dt: number, bodies: Body[]) {
      if (!burning) return;
      time.value = (time.value + dt) % 60;
      let count = 0;
      burning = false;
      for (let slot = 0; slot < state.length; slot++) {
        const car = state[slot];
        const item = found[slot];
        if (car.life <= 0 || !item) continue;
        const power = car.power * Math.pow(car.life / car.total, 0.7);
        car.life -= dt;
        burning = true;
        const body = bodies[slot];
        const unit = units[slot];
        if (!body.visible) continue;
        turn.makeRotationFromEuler(body.rotation).setPosition(body.position.x, body.position.y, body.position.z);
        for (let k = 0; k < item.pipes.length; k++) {
          const [x, y, z] = item.pipes[k];
          // Tiap pipa meletup sedikit berbeda.
          const own = 0.72 + 0.28 * Math.sin(car.seed * 40 + k * 2.4);
          point.set(x * unit, y * unit, z * unit).applyMatrix4(turn).toArray(from.array, count * 3);
          point.set(0, item.lift, -1).normalize().transformDirection(turn).toArray(way.array, count * 3);
          const o = count * 4;
          flame.array[o] = power * own;
          flame.array[o + 1] = (car.seed + k * 0.37) % 1;
          flame.array[o + 2] = item.size;
          flame.array[o + 3] = body.position.y;
          count++;
        }
      }
      if (!count) flame.array.fill(0, 0, 4);
      geometry.instanceCount = Math.max(1, count);
      from.needsUpdate = way.needsUpdate = flame.needsUpdate = true;
    },
    clear() {
      for (const car of state) car.life = 0;
      burning = false;
      flame.array.fill(0, 0, 4);
      geometry.instanceCount = 1;
      flame.needsUpdate = true;
    },
  };
}
