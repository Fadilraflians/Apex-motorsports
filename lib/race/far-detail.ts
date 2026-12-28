/* Sirkuit digambar lebih ringan tanpa beda tampilan:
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

export function createFarDetail(THREE: any, track: any, options: { /** Ukuran terkecil yang digambar: meter per meter jarak. */ fine: number }) {
  const parts: { mesh: any; geometry: any; centre: any; radius: number; counts: Uint32Array; shown: number }[] = [];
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
    const whole = total < LEAST;
    for (let t = 0; t < total; t++) {
      const a = list[t * 3], b = list[t * 3 + 1], c = list[t * 3 + 2];
      const key = whole ? 0 : Math.floor((x[a] + x[b] + x[c]) / 3 / CELL) * 10007 + Math.floor((z[a] + z[b] + z[c]) / 3 / CELL);
      const cell = cells.get(key);
      if (cell) cell.push(t); else cells.set(key, [t]);
    }
    // Petak yang nyaris kosong digabung.
    if (cells.size > 1) {
      const rest: number[] = [];
      cells.forEach((cell, key) => { if (cell.length < 500) { rest.push(...cell); cells.delete(key); } });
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
      parts.push({ mesh: target, geometry: part, centre, radius, counts, shown: cell.length });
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
    /** Diperiksa beberapa kali per detik. */
    update(eye: any, dt: number) {
      wait -= dt;
      if (wait > 0 && dt > 0) return;
      wait = 0.12;
      for (const part of parts) {
        const near = Math.max(0, eye.distanceTo(part.centre) - part.radius);
        const smallest = near * options.fine;
        const seen = part.radius * 2 > smallest * 1.6;
        if (part.mesh.visible !== seen) part.mesh.visible = seen;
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
