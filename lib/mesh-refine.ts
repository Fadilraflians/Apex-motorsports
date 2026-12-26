/**
 * Perapat jala: tepi yang lebih panjang dari `limit` dibagi dua (tepi bersama selalu dibagi sama, jadi tidak ada
 * celah). Potongan badan aslinya hanya puluhan titik; dengan jala rapat siku, lutut, dan pinggang menekuk halus.
 */
export function refine(THREE: any, source: any, limit: number) {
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
  const middle = (a: Corner, b: Corner) => a.map((value, k) => (value + b[k]) / 2);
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
