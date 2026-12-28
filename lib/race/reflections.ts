/* Pantulan sekitar yang sungguhan untuk cat dan kaca mobil: sirkuit di sekeliling mobil pemain digambar ke kubus
   kecil, satu sisi per bingkai. Bentuknya buram dan kecil di bodi, jadi yang digambar cukup salinan sirkuit dengan
   bahan yang sangat sederhana (geometri dan tekstur dipakai bersama). */

const VERTEX = `
varying vec2 vMapUv; varying vec3 vFace; varying vec3 vAt;
uniform mat3 mapPlace;
void main() {
  vMapUv = (mapPlace * vec3(uv, 1.0)).xy;
  vFace = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vAt = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const FRAGMENT = `
varying vec2 vMapUv; varying vec3 vFace; varying vec3 vAt;
uniform sampler2D map; uniform vec3 tint; uniform float cut; uniform vec4 tone;
uniform vec3 sunDir; uniform vec3 sunLight; uniform vec3 skyLight; uniform vec3 groundLight; uniform vec3 haze;
void main() {
  vec4 t = texture2D(map, vMapUv);
  if (t.a < cut) discard;
  vec3 c = t.rgb * tint;
  float hi = max(max(c.r, c.g), c.b), lo = min(min(c.r, c.g), c.b);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 n = normalize(vFace);
  if (n.y > 0.7) {
    float green = smoothstep(0.03, 0.2, (c.g - max(c.r * 0.93, c.b)) / (hi + 0.03));
    float grey = (1.0 - smoothstep(0.2, 0.36, (hi - lo) / (hi + 0.03))) * (1.0 - smoothstep(0.42, 0.66, lum));
    c = mix(c, vec3(lum) * tone.x, grey * (1.0 - tone.w));
    c = mix(c, lum * tone.y * vec3(0.74, 1.12, 0.36), green);
  }
  vec3 light = mix(groundLight, skyLight, n.y * 0.5 + 0.5) + sunLight * max(dot(n, sunDir), 0.0);
  float far = smoothstep(80.0, 700.0, distance(vAt, cameraPosition));
  gl_FragColor = vec4(mix(c * light, haze, far), 1.0);
}`;

// Sisi samping paling terlihat di bodi; aspal di bawah jarang berubah.
const ORDER = [0, 1, 4, 5, 2, 0, 1, 4, 5, 3];
const REACH = 320;

export type MirrorLight = { sunDir: any; sun: any; sky: any; ground: any; haze: any };

/** sky = kubah langit (mode cahaya) yang ikut terpantul; toneOf = penguat warna permukaan dari lib/race/surface.ts. */
export function createReflections(THREE: any, renderer: any, track: any, sky: any, light: MirrorLight, toneOf: (material: any) => any, size: number) {
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const shared = { sunDir: { value: light.sunDir }, sunLight: { value: light.sun }, skyLight: { value: light.sky }, groundLight: { value: light.ground }, haze: { value: light.haze } };
  const made = new Map<any, any>();
  const simple = (material: any) => {
    let copy = made.get(material);
    if (!copy) {
      const { map } = material;
      if (map?.matrixAutoUpdate) map.updateMatrix();
      copy = new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: FRAGMENT, side: material.side,
        uniforms: {
          ...shared, map: { value: map ?? white }, mapPlace: { value: map?.matrix ?? new THREE.Matrix3() }, tint: { value: material.color ?? new THREE.Color(1, 1, 1) },
          cut: { value: material.alphaTest > 0 ? material.alphaTest : 0 }, tone: { value: toneOf(material) },
        },
      });
      made.set(material, copy);
    }
    return copy;
  };
  track.traverse((mesh: any) => {
    if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.geometry.attributes.normal || !mesh.geometry.attributes.uv) return;
    const materials = [mesh.material].flat();
    if (materials.some((m: any) => !m || m.transparent || m.userData?.overlay)) return;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    // Benda kecil tidak terbaca di pantulan.
    if (mesh.geometry.boundingSphere.radius * mesh.matrixWorld.getMaxScaleOnAxis() < 4) return;
    const copy = new THREE.Mesh(mesh.geometry, Array.isArray(mesh.material) ? mesh.material.map(simple) : simple(mesh.material));
    copy.matrixAutoUpdate = false;
    copy.matrixWorldAutoUpdate = false;
    copy.matrixWorld.copy(mesh.matrixWorld);
    scene.add(copy);
  });
  scene.add(sky);

  const target = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
  });
  const rig = new THREE.CubeCamera(0.6, REACH, target);
  rig.coordinateSystem = renderer.coordinateSystem;
  rig.updateCoordinateSystem();
  let turn = 0;
  const face = (index: number) => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target, index);
    renderer.render(scene, rig.children[index]);
    renderer.setRenderTarget(before);
  };
  return {
    texture: target.texture,
    /** at = posisi mobil pemain; all = semua sisi sekarang juga. */
    update(at: any, all = false) {
      rig.position.set(at.x, at.y + 1.2, at.z);
      rig.updateMatrixWorld(true);
      sky.matrixWorld.makeTranslation(at.x, at.y + 1.2, at.z);
      if (all) for (let i = 0; i < 6; i++) face(i);
      else face(ORDER[turn++ % ORDER.length]);
    },
    dispose() {
      made.forEach(material => material.dispose());
      white.dispose();
      target.dispose();
    },
  };
}
export type Reflections = ReturnType<typeof createReflections>;
