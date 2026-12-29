/**
 * Perapat jala: tepi yang lebih panjang dari `limit` dibagi dua (tepi bersama selalu dibagi sama, jadi tidak ada
 * celah). Potongan badan aslinya hanya puluhan titik; dengan jala rapat siku, lutut, dan pinggang menekuk halus.
 * round: titik tengah ikut melengkung menurut arah normalnya (0 = datar), supaya siluetnya tidak bersudut.
 */
export function refine(THREE: any, source: any, limit: number, round = 0) {
  const flat = source.index ? source.toNonIndexed() : source;
  const names = ['position', 'normal', 'uv'].filter(name => flat.attributes[name]);
  const sizes = names.map(name => flat.attributes[name].itemSize as number);
  const stride = sizes.reduce((sum, size) => sum + size, 0);
  type Corner = number[];
  let corners: Corner[] = [];
  for (let i = 0; i < flat.attributes.position.count; i++) {
    corners.push(names.flatMap((name, k) => Array.from({ length: sizes[k] }, (_, c) => flat.attributes[name].getComponent(i, c))));
  }
  const far = (a: Corner, b: Corner) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > limit;
  const middle = (a: Corner, b: Corner) => {
    const out = a.map((value, k) => (value + b[k]) / 2);
    if (round > 0 && sizes[1] === 3) {
      // Titik tengah diproyeksikan ke bidang singgung kedua ujung (Phong tessellation).
      const da = (out[0] - a[0]) * a[3] + (out[1] - a[1]) * a[4] + (out[2] - a[2]) * a[5];
      const db = (out[0] - b[0]) * b[3] + (out[1] - b[1]) * b[4] + (out[2] - b[2]) * b[5];
      for (let k = 0; k < 3; k++) out[k] -= round * 0.5 * (da * a[k + 3] + db * b[k + 3]);
      const length = Math.hypot(out[3], out[4], out[5]) || 1;
      for (let k = 3; k < 6; k++) out[k] /= length;
    }
    return out;
  };
  for (let pass = 0; pass < 5; pass++) {
    const next: Corner[] = [];
    let split = false;
    for (let i = 0; i < corners.length; i += 3) {
      let [a, b, c] = [corners[i], corners[i + 1], corners[i + 2]];
      const cuts = [far(a, b), far(b, c), far(c, a)];
      const count = cuts.filter(Boolean).length;
      if (!count) { next.push(a, b, c); continue; }
      split = true;
      if (count === 3) {
        const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
        next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
        continue;
      }
      // Putar supaya tepi yang dibagi berada di depan: satu tepi (ab), atau dua tepi (ab dan bc).
      while (count === 1 ? !far(a, b) : !(far(a, b) && far(b, c))) [a, b, c] = [b, c, a];
      const ab = middle(a, b);
      if (count === 1) next.push(a, ab, c, ab, b, c);
      else {
        const bc = middle(b, c);
        next.push(ab, b, bc, a, ab, bc, a, bc, c);
      }
    }
    corners = next;
    if (!split) break;
  }
  const geometry = new THREE.BufferGeometry();
  let from = 0;
  names.forEach((name, k) => {
    const values = new Float32Array(corners.length * sizes[k]);
    corners.forEach((corner, i) => { for (let c = 0; c < sizes[k]; c++) values[i * sizes[k] + c] = corner[from + c]; });
    geometry.setAttribute(name, new THREE.BufferAttribute(values, sizes[k]));
    from += sizes[k];
  });
  if (stride && geometry.attributes.normal) geometry.normalizeNormals();
  return geometry;
}
