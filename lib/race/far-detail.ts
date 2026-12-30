/* Sirkuit digambar lebih ringan tanpa beda tampilan:
 *  - semua bagian yang sebahan (tiang, papan, pagar, tanah...) digabung dan petak-petaknya dikirim sebagai satu perintah
 *    gambar (bundle): ratusan perintah terpisah dulu menghabiskan sebagian besar waktu prosesor;
 *  - bagian model yang luas dipecah per petak CELL meter, sehingga yang di belakang kamera tidak ikut digambar;
 *  - segitiga yang ukurannya di layar lebih kecil dari satu piksel dilewati. Saat memuat, segitiga tiap bagian diurutkan
 *    dari yang besar; saat balapan cukup digambar sebagian pertamanya.
 * Dipanggil sebelum createArena: bayangan matahari dan pantulan memakai petak yang sama. */
const CELL = 260;
/** Bagian dengan segitiga lebih sedikit dari ini tidak dipecah (jumlah perintah gambar dijaga). */
const LEAST = 7000;
const STEPS = 2;
const LOWEST = -5;
const BUCKETS = 18;

/** Gabungan potongan kecil dipecah per petak lebih awal, supaya yang jauh tetap bisa dilewati. */
const LEAST_JOINED = 2500;

function joinSame(THREE: any, track: any) {
  const joined = new Set<any>();
  const groups = new Map<string, any[]>();
  const home = track.matrixWorld.clone().invert();
  track.traverse((mesh: any) => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || !mesh.visible || Array.isArray(mesh.material) || mesh.children.length) return;
    const { geometry, material } = mesh, { attributes, index } = geometry;
    if (material.transparent || !material.visible || !index || index.count < 3 || geometry.groups?.length || !attributes.position || !attributes.normal || Object.keys(geometry.morphAttributes).length) return;
    // Titik milik induk yang disembunyikan tidak ikut.
    for (let node = mesh.parent; node && node !== track; node = node.parent) if (!node.visible) return;
    const shape = Object.keys(attributes).sort().map(name => name + attributes[name].itemSize).join();
    const key = `${material.uuid}|${mesh.renderOrder}|${shape}`;
    const list = groups.get(key);
    if (list) list.push(mesh); else groups.set(key, [mesh]);
  });
  const v = new THREE.Vector3(), turn = new THREE.Matrix3(), matrix = new THREE.Matrix4();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const jobs = list.map(mesh => {
      const { index, attributes } = mesh.geometry, place = new Int32Array(attributes.position.count).fill(-1), used: number[] = [];
      for (let i = 0; i < index.count; i++) { const at = index.getX(i); if (place[at] < 0) { place[at] = used.length; used.push(at); } }
      return { mesh, place, used };
    });
    const points = jobs.reduce((sum, job) => sum + job.used.length, 0), corners = jobs.reduce((sum, { mesh }) => sum + mesh.geometry.index.count - (mesh.geometry.index.count % 3), 0);
    const position = new Float32Array(points * 3), normal = new Int16Array(points * 4), order = new Uint32Array(corners);
    const rest = Object.keys(list[0].geometry.attributes).filter(name => name !== 'position' && name !== 'normal')
      .map(name => ({ name, size: list[0].geometry.attributes[name].itemSize, data: new Float32Array(points * list[0].geometry.attributes[name].itemSize) }));
    let base = 0, at = 0;
    for (const { mesh, place, used } of jobs) {
      const { attributes, index } = mesh.geometry;
      matrix.multiplyMatrices(home, mesh.matrixWorld);
      turn.getNormalMatrix(matrix);
      used.forEach((from, i) => {
        const to = base + i;
        v.fromBufferAttribute(attributes.position, from).applyMatrix4(matrix).toArray(position, to * 3);
        v.fromBufferAttribute(attributes.normal, from).applyMatrix3(turn).normalize();
        normal[to * 4] = Math.round(v.x * 32767); normal[to * 4 + 1] = Math.round(v.y * 32767); normal[to * 4 + 2] = Math.round(v.z * 32767);
        for (const { name, size, data } of rest) for (let k = 0; k < size; k++) data[to * size + k] = attributes[name].getComponent(from, k);
      });
      // Potongan yang dicerminkan: urutan sudutnya dibalik supaya sisi depannya tetap di depan.
      const flip = matrix.determinant() < 0;
      for (let i = 0; i + 2 < index.count; i += 3) {
        order[at++] = base + place[index.getX(i)];
        order[at++] = base + place[index.getX(i + (flip ? 2 : 1))];
        order[at++] = base + place[index.getX(i + (flip ? 1 : 2))];
      }
      base += used.length;
      mesh.parent.remove(mesh);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    for (const { name, size, data } of rest) geometry.setAttribute(name, new THREE.BufferAttribute(data, size));
    geometry.setIndex(new THREE.BufferAttribute(order, 1));
    const mesh = new THREE.Mesh(geometry, list[0].material);
    mesh.name = list[0].name;
    mesh.renderOrder = list[0].renderOrder;
    mesh.userData = list[0].userData;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorld.copy(track.matrixWorld);
    track.add(mesh);
    joined.add(mesh);
  }
  return joined;
}

export function createFarDetail(THREE: any, track: any) {
  const joined = joinSame(THREE, track);
  type Part = { mesh: any; geometry: any; centre: any; radius: number; counts: Uint32Array; shown: number; seen: boolean; start: number };
  const parts: Part[] = [];
  const bundled = new Set<Part>();
  const meshes: any[] = [];
  track.traverse((mesh: any) => {
    if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.geometry.index && mesh.geometry.attributes.position && !mesh.geometry.groups?.length && mesh.geometry.index.count >= 3) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    const { geometry, matrixWorld } = mesh;
    const at = geometry.attributes.position, list = geometry.index.array, total = Math.floor(list.length / 3);
    const n = at.count, e = matrixWorld.elements;
    const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = at.getX(i), b = at.getY(i), c = at.getZ(i);
      x[i] = e[0] * a + e[4] * b + e[8] * c + e[12];
      y[i] = e[1] * a + e[5] * b + e[9] * c + e[13];
      z[i] = e[2] * a + e[6] * b + e[10] * c + e[14];
    }
    /* Petak: menurut titik tengah segitiga. */
    const cells = new Map<number, number[]>();
    const whole = total < (joined.has(mesh) ? LEAST_JOINED : LEAST);
    for (let t = 0; t < total; t++) {
      const a = list[t * 3], b = list[t * 3 + 1], c = list[t * 3 + 2];
      const key = whole ? 0 : Math.floor((x[a] + x[b] + x[c]) / 3 / CELL) * 10007 + Math.floor((z[a] + z[b] + z[c]) / 3 / CELL);
      const cell = cells.get(key);
      if (cell) cell.push(t); else cells.set(key, [t]);
    }
    // Petak yang nyaris kosong digabung.
    if (cells.size > 1) {
      const rest: number[] = [];
      cells.forEach((cell, key) => { if (cell.length < (joined.has(mesh) ? 250 : 500)) { rest.push(...cell); cells.delete(key); } });
      if (rest.length) cells.set(NaN, rest);
    }
    const edge = (i: number, j: number) => (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2 + (z[i] - z[j]) ** 2;
    let first = true;
    for (const cell of cells.values()) {
      const bucket = new Uint8Array(cell.length), counts = new Uint32Array(BUCKETS + 1);
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      cell.forEach((t, q) => {
        const a = list[t * 3], b = list[t * 3 + 1], c = list[t * 3 + 2];
        for (const v of [a, b, c]) {
          x0 = Math.min(x0, x[v]); x1 = Math.max(x1, x[v]); y0 = Math.min(y0, y[v]); y1 = Math.max(y1, y[v]); z0 = Math.min(z0, z[v]); z1 = Math.max(z1, z[v]);
        }
        // Ember 0 = sisi terpanjangnya paling panjang.
        const size = Math.log2(Math.max(edge(a, b), edge(b, c), edge(c, a), 1e-9)) * 0.5;
        bucket[q] = BUCKETS - 1 - Math.max(0, Math.min(BUCKETS - 1, Math.floor((size - LOWEST) * STEPS)));
        counts[bucket[q] + 1]++;
      });
      for (let k = 0; k < BUCKETS; k++) counts[k + 1] += counts[k];
      const next = counts.slice(), sorted = new (list.constructor as Uint32ArrayConstructor)(cell.length * 3);
      cell.forEach((t, q) => {
        const to = next[bucket[q]]++ * 3;
        sorted[to] = list[t * 3]; sorted[to + 1] = list[t * 3 + 1]; sorted[to + 2] = list[t * 3 + 2];
      });
      const part = new THREE.BufferGeometry();
      for (const name of Object.keys(geometry.attributes)) part.setAttribute(name, geometry.attributes[name]);
      part.setIndex(new THREE.BufferAttribute(sorted, 1));
      const centre = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      const radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2;
      part.boundingSphere = new THREE.Sphere(centre.clone(), radius).applyMatrix4(matrixWorld.clone().invert());
      const target = first ? mesh : new THREE.Mesh(part, mesh.material);
      parts.push({ mesh: target, geometry: part, centre, radius, counts, shown: cell.length, seen: true, start: 0 });
      if (first) mesh.geometry = part;
      else {
        const copy = target;
        copy.name = mesh.name;
        copy.renderOrder = mesh.renderOrder;
        copy.userData = mesh.userData;
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(mesh.matrix);
        copy.matrixWorld.copy(matrixWorld);
        copy.castShadow = copy.receiveShadow = false;
        mesh.parent.add(copy);
      }
      first = false;
    }
  }
  let wait = 0;
  return {
    parts: parts.length,
    /**
     * Petak sebahan dijadikan satu perintah gambar. Dipanggil setelah bahan, bayangan, pantulan, dan rumput disiapkan
     * (semuanya memakai petak aslinya). Bahan bening tetap digambar sendiri-sendiri karena urutannya penting.
     */
    bundle(renderer: any) {
      const gl = renderer.getContext(), many = renderer.extensions.has('WEBGL_multi_draw') ? renderer.extensions.get('WEBGL_multi_draw') : null;
      const groups = new Map<string, Part[]>(), buffers = new Map<any, number>();
      for (const part of parts) {
        const { material, renderOrder } = part.mesh;
        if (material.transparent || !material.visible) continue;
        const buffer = part.geometry.attributes.position;
        if (!buffers.has(buffer)) buffers.set(buffer, buffers.size);
        const key = `${material.uuid}|${renderOrder}|${buffers.get(buffer)}`;
        const list = groups.get(key);
        if (list) list.push(part); else groups.set(key, [part]);
      }
      const frustum = new THREE.Frustum(), view = new THREE.Matrix4(), last = new THREE.Matrix4(), ball = new THREE.Sphere();
      last.elements[0] = NaN;
      groups.forEach(list => {
        if (list.length < 2) return;
        const total = list.reduce((sum, part) => sum + part.geometry.index.count, 0);
        const order = list[0].geometry.attributes.position.count > 65535 ? new Uint32Array(total) : new Uint16Array(total);
        let at = 0;
        for (const part of list) {
          part.start = at;
          order.set(part.geometry.index.array, at);
          at += part.geometry.index.count;
          bundled.add(part);
          // Geometrinya masih dipakai bayangan dan pantulan; petaknya sendiri tidak digambar lagi.
          part.mesh.visible = false;
          part.mesh.layers.disableAll();
        }
        const geometry = new THREE.BufferGeometry();
        for (const name of Object.keys(list[0].geometry.attributes)) geometry.setAttribute(name, list[0].geometry.attributes[name]);
        geometry.setIndex(new THREE.BufferAttribute(order, 1));
        const { mesh: first } = list[0];
        const mesh = new THREE.Mesh(geometry, first.material);
        mesh.name = first.name;
        mesh.renderOrder = first.renderOrder;
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(first.matrix);
        mesh.matrixWorld.copy(first.matrixWorld);
        mesh.frustumCulled = false;
        const wide = order.BYTES_PER_ELEMENT, type = wide === 4 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        const starts = new Int32Array(list.length), counts = new Int32Array(list.length);
        let shown = 0;
        mesh.onBeforeRender = (_: any, __: any, camera: any) => {
          view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          if (!view.equals(last)) { frustum.setFromProjectionMatrix(view); last.copy(view); }
          shown = 0;
          for (const part of list) {
            if (!part.seen || !part.shown) continue;
            ball.center.copy(part.centre);
            ball.radius = part.radius;
            if (!frustum.intersectsSphere(ball)) continue;
            starts[shown] = part.start * wide;
            counts[shown++] = part.shown * 3;
          }
          // Petak pertama digambar three.js (sekaligus menyiapkan bahan dan titiknya), sisanya menyusul di bawah.
          geometry.setDrawRange(shown ? starts[0] / wide : 0, shown ? counts[0] : 0);
        };
        mesh.onAfterRender = () => {
          if (shown < 2) return;
          if (many) many.multiDrawElementsWEBGL(gl.TRIANGLES, counts, 1, type, starts, 1, shown - 1);
          else for (let i = 1; i < shown; i++) gl.drawElements(gl.TRIANGLES, counts[i], type, starts[i]);
        };
        first.parent.add(mesh);
      });
    },
    /** Diperiksa beberapa kali per detik. fine: ukuran terkecil yang digambar, meter per meter jarak. */
    update(eye: any, dt: number, fine: number) {
      wait -= dt;
      if (wait > 0 && dt > 0) return;
      wait = 0.12;
      for (const part of parts) {
        const near = Math.max(0, eye.distanceTo(part.centre) - part.radius);
        const smallest = near * fine;
        const seen = part.radius * 2 > smallest * 1.6;
        part.seen = seen;
        if (!bundled.has(part) && part.mesh.visible !== seen) part.mesh.visible = seen;
        if (!seen) continue;
        const k = smallest <= 0 ? BUCKETS : BUCKETS - Math.max(0, Math.min(BUCKETS - 1, Math.floor((Math.log2(smallest) - LOWEST) * STEPS)));
        const count = part.counts[k];
        if (count === part.shown) continue;
        part.shown = count;
        part.geometry.setDrawRange(0, count * 3);
      }
    },
  };
}
