/* Mobil terdiri dari puluhan potongan kecil, dan tiap potongan satu perintah gambar: delapan mobil menghabiskan sebagian
 * besar waktu CPU tiap bingkai (penyebab utama balapan tersendat di HP dan laptop). Potongan yang tidak bergerak satu sama
 * lain digabung sekali saat memuat:
 *  - potongan berbahan sama menjadi satu;
 *  - potongan polos (tanpa tekstur) menjadi satu, dengan warna, kekasaran, dan kelogamannya disimpan di tiap titik. */

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'lightMap', 'displacementMap', 'clearcoatMap', 'transmissionMap'];

const isPlain = (m: any) =>
  m.isMeshStandardMaterial && !m.transparent && !(m.alphaTest > 0) && !m.vertexColors && !m.flatShading && !m.wireframe && !m.polygonOffset
  && !(m.clearcoat > 0) && !(m.transmission > 0) && !(m.sheen > 0) && !(m.iridescence > 0) && !m.userData.paint && !m.userData.carbon
  && m.depthWrite && m.depthTest && (!m.emissive || m.emissive.r + m.emissive.g + m.emissive.b === 0 || !m.emissiveIntensity) && MAPS.every(name => !m[name]);

export type Joiner = ReturnType<typeof createJoiner>;

/** patch = penambal bahan mobil (lib/race/surface.ts) untuk bahan polos gabungan. */
export function createJoiner(THREE: any, patch: (material: any) => any) {
  const geometries: any[] = [];
  const plains = new Map<string, any>();
  const plainFor = (source: any) => {
    const key = `${source.side}-${source.envMapIntensity}-${source.fog}`;
    if (!plains.has(key)) {
      const material = new THREE.MeshStandardMaterial({ name: 'gabungan', vertexColors: true, side: source.side, envMapIntensity: source.envMapIntensity, fog: source.fog });
      material.userData.finish = true;
      plains.set(key, { key, material: patch(material), original: material });
    }
    return plains.get(key);
  };

  const bake = (frame: any, meshes: any[], plain: boolean) => {
    const inverse = new THREE.Matrix4().copy(frame.matrixWorld).invert();
    const matrix = new THREE.Matrix4(), turn = new THREE.Matrix3(), v = new THREE.Vector3();
    const names = plain ? [] : Object.keys(meshes[0].geometry.attributes).filter(name => name !== 'position' && name !== 'normal');
    // Hanya titik yang benar-benar dipakai yang disalin: potongan sering berbagi satu daftar titik besar.
    const jobs = meshes.map(mesh => {
      const { geometry } = mesh, count = geometry.attributes.position.count, index = geometry.index?.array ?? null;
      const from = geometry.drawRange.start, total = Math.min(index ? index.length : count, from + geometry.drawRange.count) - from;
      const place = new Int32Array(count).fill(-1), used: number[] = [];
      for (let i = from; i < from + total; i++) {
        const at = index ? index[i] : i;
        if (place[at] < 0) { place[at] = used.length; used.push(at); }
      }
      return { mesh, geometry, index, from, total: total - (total % 3), place, used };
    });
    const points = jobs.reduce((sum, job) => sum + job.used.length, 0), corners = jobs.reduce((sum, job) => sum + job.total, 0);
    if (!corners) return null;
    const position = new Float32Array(points * 3), normal = new Int16Array(points * 4);
    const color = plain ? new Float32Array(points * 3) : null, finish = plain ? new Uint8Array(points * 4) : null;
    const rest = names.map(name => ({ name, size: meshes[0].geometry.attributes[name].itemSize, data: new Float32Array(points * meshes[0].geometry.attributes[name].itemSize) }));
    const list = points > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
    let base = 0, at = 0;
    for (const { mesh, geometry, index, from, total, place, used } of jobs) {
      matrix.multiplyMatrices(inverse, mesh.matrixWorld);
      turn.getNormalMatrix(matrix);
      const { position: p, normal: n } = geometry.attributes;
      used.forEach((source, i) => {
        const to = base + i;
        v.fromBufferAttribute(p, source).applyMatrix4(matrix);
        position[to * 3] = v.x; position[to * 3 + 1] = v.y; position[to * 3 + 2] = v.z;
        v.fromBufferAttribute(n, source).applyMatrix3(turn).normalize();
        normal[to * 4] = Math.round(v.x * 32767); normal[to * 4 + 1] = Math.round(v.y * 32767); normal[to * 4 + 2] = Math.round(v.z * 32767);
      });
      for (const { name, size, data } of rest) {
        const attribute = geometry.attributes[name];
        for (let k = 0; k < size; k++) used.forEach((source, i) => { data[(base + i) * size + k] = attribute.getComponent(source, k); });
      }
      if (color && finish) {
        const { color: tint, roughness, metalness } = mesh.material;
        for (let to = base; to < base + used.length; to++) {
          color[to * 3] = tint.r; color[to * 3 + 1] = tint.g; color[to * 3 + 2] = tint.b;
          finish[to * 4] = Math.round(roughness * 255); finish[to * 4 + 1] = Math.round(metalness * 255);
        }
      }
      // Potongan yang dicerminkan: urutan sudutnya dibalik supaya sisi depannya tetap di depan.
      const flip = matrix.determinant() < 0;
      for (let i = 0; i < total; i += 3) {
        const corner = (k: number) => base + place[index ? index[from + i + k] : from + i + k];
        list[at++] = corner(0); list[at++] = corner(flip ? 2 : 1); list[at++] = corner(flip ? 1 : 2);
      }
      base += used.length;
    }
    const joined = new THREE.BufferGeometry();
    joined.setAttribute('position', new THREE.BufferAttribute(position, 3));
    joined.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    if (color) joined.setAttribute('color', new THREE.BufferAttribute(color, 3));
    if (finish) joined.setAttribute('finish', new THREE.BufferAttribute(finish, 4, true));
    for (const { name, size, data } of rest) joined.setAttribute(name, new THREE.BufferAttribute(data, size));
    joined.setIndex(new THREE.BufferAttribute(list, 1));
    joined.computeBoundingSphere();
    geometries.push(joined);
    return joined;
  };

  return {
    /** Gabungkan `parts` (tidak boleh saling bergerak) menjadi anak `frame`. `mark` memisahkan kelompok yang disembunyikan
     *  bersama. Mengembalikan gabungannya beserta tandanya; potongan yang tidak bisa digabung tetap di tempatnya. */
    join(frame: any, parts: any[], mark: (part: any) => boolean = () => false) {
      frame.updateWorldMatrix(true, true);
      const groups = new Map<string, { parts: any[]; plain: any; marked: boolean }>();
      for (const part of parts) {
        const { geometry, material } = part;
        if (!part.isMesh || part.isSkinnedMesh || part.isInstancedMesh || !part.visible || part.children.length || Array.isArray(material) || !material) continue;
        // Anyaman karbon dihitung dari letak titik di potongannya sendiri.
        if (material.userData?.carbon || !geometry?.attributes?.position || !geometry.attributes.normal || Object.keys(geometry.morphAttributes ?? {}).length) continue;
        const plain = isPlain(material) ? plainFor(material) : null;
        const marked = mark(part);
        const shape = plain ? '' : Object.keys(geometry.attributes).sort().map(name => name + geometry.attributes[name].itemSize).join();
        const key = `${plain ? plain.key : material.uuid}|${marked}|${part.renderOrder}|${shape}`;
        const group = groups.get(key);
        if (group) group.parts.push(part); else groups.set(key, { parts: [part], plain, marked });
      }
      const made: { mesh: any; marked: boolean }[] = [];
      groups.forEach(({ parts: same, plain, marked }) => {
        if (same.length < 2) return;
        const geometry = bake(frame, same, !!plain);
        const [first] = same;
        if (geometry) {
          const mesh = new THREE.Mesh(geometry, plain ? plain.material : first.material);
          mesh.name = first.name;
          mesh.renderOrder = first.renderOrder;
          mesh.castShadow = first.castShadow;
          mesh.matrixAutoUpdate = false;
          frame.add(mesh);
          made.push({ mesh, marked });
        }
        same.forEach(part => part.removeFromParent());
      });
      return made;
    },
    dispose() {
      geometries.forEach(geometry => geometry.dispose());
      plains.forEach(({ material, original }) => { material.dispose(); original.dispose(); });
    },
  };
}
