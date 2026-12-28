/* Jejak karet: jalur yang selalu dilewati mobil menghitam oleh karet ban, paling pekat di titik pengereman dan tikungan.
 * Pita tipis di atas aspal yang mengalikan warna di bawahnya (tidak pernah menutupi garis atau marka). */
import { clamp, type Course } from './course';

const HALF = 3;
const LIFT = 0.02;
const COLUMNS = [-1, -0.5, 0, 0.5, 1];

export function createRubber(THREE: any, scene: any, course: Course, lane: Float64Array, profile: Float64Array, noise: any, wet: boolean) {
  const rows = Math.floor(course.length / 3);
  const each = course.length / rows;
  const width = COLUMNS.length;
  const position = new Float32Array((rows + 1) * width * 3);
  const track = new Float32Array((rows + 1) * width * 3);
  const index: number[] = [];
  for (let k = 0; k <= rows; k++) {
    const s = (k % rows) * each;
    const { i, u } = course.indexAt(s);
    const middle = lane[i] + (lane[course.wrap(i + 1)] - lane[i]) * u;
    // Rem: kecepatan aman turun di depan. Tikungan: beban ban ke samping.
    const ahead = profile[course.indexAt(s + 25).i];
    const braking = clamp((profile[i] - ahead) / 9, 0, 1);
    const turning = clamp(profile[i] * profile[i] * Math.abs(course.curve[i]) / 26, 0, 1);
    const load = 0.3 + 0.42 * braking + 0.25 * turning;
    COLUMNS.forEach((side, c) => {
      const v = k * width + c;
      const at = clamp(middle + side * HALF, Math.min(middle, -course.roadLeft[i] + 0.15), Math.max(middle, course.roadRight[i] - 0.15));
      const p = course.at(s, at);
      position.set([p.x, p.y + LIFT, p.z], v * 3);
      track.set([at - middle, k * each, load], v * 3);
      if (k < rows && c < width - 1) index.push(v, v + 1, v + width, v + 1, v + width + 1, v + width);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('track', new THREE.BufferAttribute(track, 3));
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({
    uniforms: { noise: { value: noise }, power: { value: wet ? 0.35 : 1 } },
    vertexShader: 'attribute vec3 track; varying vec3 vTrack; varying float vFar; void main() { vTrack = track; vec4 p = modelViewMatrix * vec4(position, 1.0); vFar = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D noise; uniform float power; varying vec3 vTrack; varying float vFar;
      void main() {
        float x = vTrack.x, s = vTrack.y;
        // Dua alur ban yang melebar, ditambah goresan panjang searah laju.
        float groove = exp(-pow((abs(x) - 0.85) / 0.75, 2.0)) * 0.7 + exp(-pow(x / 1.7, 2.0)) * 0.35;
        float streak = texture2D(noise, vec2(x * 0.43, s * 0.0041)).r * 0.55 + texture2D(noise, vec2(x * 0.19 + 0.3, s * 0.0013)).g * 0.65;
        // Bekas rem: garis pekat yang mulai dan berhenti acak.
        float skid = smoothstep(0.62, 0.8, texture2D(noise, vec2(floor(x * 5.0) * 0.137 + 0.05, s * 0.0062)).b) * smoothstep(0.62, 0.9, vTrack.z);
        float edge = 1.0 - smoothstep(0.9, 2.9, abs(x) + (streak - 0.6) * 0.9);
        float dark = clamp((groove * (0.35 + 0.8 * streak) * vTrack.z + skid * 0.25) * edge, 0.0, 0.5) * power;
        dark *= 1.0 - smoothstep(180.0, 520.0, vFar);
        gl_FragColor = vec4(vec3(1.0 - dark) * vec3(1.0, 1.0, 1.004), 1.0);
      }`,
    transparent: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 0.5;
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}
