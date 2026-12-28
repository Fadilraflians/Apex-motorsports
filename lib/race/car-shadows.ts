/* Bayangan matahari mobil: bentuk mobil dari versi ringannya (satu geometri per mobil) digambar ke satu peta kedalaman
   yang mengikuti mobil pemain. Jauh lebih ringan daripada bayangan bawaan three.js yang menggambar model penuh. */
import { carUrl, createCar, liteUrl } from '@/lib/car-loader';

const SIZE = 2048;
/** Setengah sisi kotak bayangan (m). */
const HALF = 26;

/** Titik-titik mobil versi ringan dalam satuan model; null bila tidak bisa dimuat. */
export async function loadSilhouette(THREE: any, file: string) {
  const car = await createCar(liteUrl(carUrl(file))).catch(() => null);
  if (!car) return null;
  car.object.updateMatrixWorld(true);
  const points: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  car.object.traverse((mesh: any) => {
    if (!mesh.isMesh || mesh.material.transparent) return;
    const { position } = mesh.geometry.attributes;
    const base = points.length / 3;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      points.push(p.x, p.y, p.z);
    }
    const list = mesh.geometry.index;
    const count = list ? list.count : position.count;
    for (let i = 0; i < count; i++) index.push(base + (list ? list.getX(i) : i));
  });
  car.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(index);
  return geometry;
}

export function createCarShadows(THREE: any, renderer: any, sunDir: any, uniforms: Record<string, { value: any }>, strength: number) {
  const depth = new THREE.DepthTexture(SIZE, SIZE, THREE.UnsignedIntType);
  depth.format = THREE.DepthFormat;
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthTexture: depth, format: THREE.RedFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  renderer.initRenderTarget(target);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const light = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 260);
  const right = new THREE.Vector3(), lift = new THREE.Vector3(), centre = new THREE.Vector3();
  const casters: { mesh: any; group: any }[] = [];
  uniforms.surfCarSun.value = depth;

  return {
    /** group = induk mobil; geometry sudah dalam ruang group. */
    add(group: any, geometry: any) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      casters.push({ mesh, group });
    },
    /** at, heading: mobil pemain. */
    update(at: any, heading: number) {
      if (!casters.length) return;
      centre.set(at.x + Math.sin(heading) * 14, at.y, at.z + Math.cos(heading) * 14);
      light.position.copy(centre).addScaledVector(sunDir, 120);
      light.lookAt(centre);
      light.updateMatrix();
      const texel = (HALF * 2) / SIZE;
      right.setFromMatrixColumn(light.matrix, 0);
      lift.setFromMatrixColumn(light.matrix, 1);
      const a = light.position.dot(right), b = light.position.dot(lift);
      light.position.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(lift, Math.round(b / texel) * texel - b);
      light.updateMatrix();
      light.matrixWorld.copy(light.matrix);
      light.matrixWorldInverse.copy(light.matrixWorld).invert();
      for (const { mesh, group } of casters) {
        mesh.visible = group.visible && group.position.distanceTo(centre) < HALF * 1.5;
        if (!mesh.visible) continue;
        group.updateWorldMatrix(false, false);
        mesh.matrixWorld.copy(group.matrixWorld);
      }
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.clear(true, true, false);
      renderer.render(scene, light);
      renderer.setRenderTarget(before);
      uniforms.surfCarMatrix.value.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse);
      uniforms.surfCarShade.value = strength;
    },
    dispose() {
      casters.forEach(({ mesh }) => mesh.geometry.dispose());
      material.dispose();
      target.dispose();
      depth.dispose();
    },
  };
}
export type CarShadows = ReturnType<typeof createCarShadows>;
