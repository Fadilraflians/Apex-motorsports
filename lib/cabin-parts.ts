/* Bagian kabin buatan untuk mobil yang modelnya tidak punya: setir GT, setir jalan raya, dan dasbor. */
import { steeringAxis, type Wheel } from './driver-model';

type Shapes = { mergeGeometries: any; RoundedBoxGeometry: any };
export const loadWheelShapes = (): Promise<Shapes> => Promise.all([
  import('three/addons/utils/BufferGeometryUtils.js'),
  import('three/addons/geometries/RoundedBoxGeometry.js'),
]).then(([{ mergeGeometries }, { RoundedBoxGeometry }]) => ({ mergeGeometries, RoundedBoxGeometry }));

/** Setir buatan (satuan: setengah lebar genggam = 1), muka ke -z. */
export const virtualWheel = (THREE: any, shapes: Shapes, kind: 'gt' | 'road') => (kind === 'gt' ? raceWheel : roadWheel)(THREE, shapes);

/** Kumpulkan potongan berwarna untuk digabung menjadi satu benda. */
function painter(THREE: any) {
  const parts: any[] = [];
  const add = (geometry: any, color: number, x: number, y: number, z: number, turn = 0) => {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    if (turn) part.rotateZ(turn);
    part.translate(x, y, z);
    const tint = new THREE.Color(color).toArray();
    const colors = new Float32Array(part.attributes.position.count * 3).map((_, i) => tint[i % 3]);
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(part);
  };
  return { parts, add };
}

/** Setir mobil jalan raya: lingkar kulit dengan bawah rata, tiga jari-jari, dan bantalan segi enam. */
function roadWheel(THREE: any, { mergeGeometries, RoundedBoxGeometry }: Shapes) {
  const { parts, add } = painter(THREE);
  const LEATHER = 0x131418, GRIP = 0x1d1e23, SILVER = 0xa9adb5;
  // Lingkar: bulat, dengan sisi bawah diratakan.
  class Rim extends THREE.Curve {
    getPoint(t: number, target = new THREE.Vector3()) {
      const a = t * Math.PI * 2 - Math.PI / 2;
      const y = Math.sin(a), low = -0.84;
      return target.set(Math.cos(a), y < low ? low + (y - low) * 0.18 : y, 0);
    }
  }
  add(new THREE.TubeGeometry(new Rim(), 96, 0.098, 14, true), LEATHER, 0, 0, 0);
  // Bantalan genggam di posisi jam 9 dan 3, sedikit lebih tebal dari lingkarnya.
  for (const side of [-1, 1]) {
    class Pad extends THREE.Curve {
      getPoint(t: number, target = new THREE.Vector3()) {
        const a = -0.42 + t * 1.15;
        return target.set(side * Math.cos(a), Math.sin(a), 0);
      }
    }
    add(new THREE.TubeGeometry(new Pad(), 24, 0.112, 14, false), GRIP, 0, 0, 0);
    add(new RoundedBoxGeometry(0.62, 0.2, 0.09, 2, 0.035), LEATHER, side * 0.62, 0.02, 0.045, side * -0.06);
    add(new RoundedBoxGeometry(0.3, 0.035, 0.02, 2, 0.008), SILVER, side * 0.63, -0.075, -0.004, side * -0.06);
    for (let i = 0; i < 3; i++) add(new RoundedBoxGeometry(0.075, 0.05, 0.03, 2, 0.012), 0x33363d, side * (0.52 + i * 0.1), 0.045, -0.006);
    // Tuas gigi di balik lingkar.
    add(new RoundedBoxGeometry(0.16, 0.46, 0.03, 2, 0.014), 0x2a2c32, side * 0.74, 0.18, 0.2, side * -0.12);
  }
  const lower = new THREE.Shape();
  lower.moveTo(-0.2, -0.2); lower.lineTo(0.2, -0.2); lower.lineTo(0.13, -0.86); lower.lineTo(-0.13, -0.86); lower.closePath();
  const slot = new THREE.Path();
  slot.moveTo(-0.07, -0.42); slot.lineTo(-0.045, -0.74); slot.lineTo(0.045, -0.74); slot.lineTo(0.07, -0.42); slot.closePath();
  lower.holes.push(slot);
  add(new THREE.ExtrudeGeometry(lower, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 2 }), LEATHER, 0, 0, 0.02);
  const hexagon = (r: number) => {
    const shape = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.92); else shape.moveTo(r, 0);
    }
    shape.closePath();
    return shape;
  };
  const bevel = { bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 3 };
  add(new THREE.ExtrudeGeometry(hexagon(0.33), { depth: 0.1, ...bevel }), 0x17181d, 0, 0, -0.02);
  add(new THREE.ExtrudeGeometry(hexagon(0.13), { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 }), 0xc9a252, 0, 0, -0.085);
  // Penanda tengah di puncak lingkar.
  add(new THREE.TorusGeometry(0.103, 0.006, 6, 20).rotateY(Math.PI / 2), 0xd21f2b, 0, 1, 0);
  add(new THREE.CylinderGeometry(0.2, 0.26, 0.42, 24).rotateX(Math.PI / 2), 0x101114, 0, 0, 0.32);
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.12 }));
}

/** Setir GT (satuan: setengah lebar genggam = 1) untuk mobil yang modelnya tidak punya setir; muka ke -z.
 * Rangka karbon dengan lubang jari, dua gagang yang menyambung ke rangka, tombol, dan layar. */
function raceWheel(THREE: any, { mergeGeometries, RoundedBoxGeometry }: Shapes) {
  const { parts, add } = painter(THREE);
  const outline = (points: number[][], round: number, path: any) => {
    const at = (i: number) => new THREE.Vector2(...points[(i + points.length) % points.length]);
    points.forEach((_, i) => {
      const p = at(i), before = at(i - 1).sub(p), after = at(i + 1).sub(p);
      const r = Math.min(round, before.length() / 2, after.length() / 2);
      const from = p.clone().add(before.setLength(r)), to = p.clone().add(after.setLength(r));
      if (i) path.lineTo(from.x, from.y); else path.moveTo(from.x, from.y);
      path.quadraticCurveTo(p.x, p.y, to.x, to.y);
    });
    path.closePath();
    return path;
  };
  // Rangka: atas dan bawah rata, sisi melebar di gagang; lubang jari di kiri-kanan.
  const frame = outline([[-0.72, 0.56], [0.72, 0.56], [1.1, 0.44], [1.14, -0.36], [0.92, -0.6], [-0.92, -0.6], [-1.14, -0.36], [-1.1, 0.44]], 0.2, new THREE.Shape());
  for (const side of [-1, 1]) {
    frame.holes.push(outline([[0.68, 0.3], [0.86, 0.26], [0.88, -0.28], [0.7, -0.36]].map(([x, y]) => [side * x, y]), 0.07, new THREE.Path()));
  }
  add(new THREE.ExtrudeGeometry(frame, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2, curveSegments: 4 }), 0x17181c, 0, 0, -0.04);
  add(new RoundedBoxGeometry(1.16, 0.62, 0.1, 2, 0.04), 0x0c0d10, 0, 0.13, -0.09);
  for (const side of [-1, 1]) {
    // Gagang karet membungkus sisi rangka dari atas sampai bawah.
    add(new THREE.CapsuleGeometry(0.125, 0.62, 5, 14), 0x08080a, side * 1.0, 0, 0, side * 0.03);
    [0xd21f2b, 0x2f7de0, 0xe8b423].forEach((color, i) => add(new THREE.SphereGeometry(0.045, 10, 8), color, side * 0.52, 0.34 - i * 0.2, -0.14));
    add(new THREE.CylinderGeometry(0.075, 0.085, 0.07, 18).rotateX(Math.PI / 2), 0x8b9099, side * 0.34, -0.4, -0.1);
    add(new THREE.BoxGeometry(0.02, 0.07, 0.02), 0xf2f3f5, side * 0.34, -0.375, -0.14);
    // Tuas gigi di balik rangka.
    add(new RoundedBoxGeometry(0.34, 0.2, 0.03, 2, 0.014), 0x2a2c32, side * 0.86, 0.12, 0.13);
  }
  add(new THREE.CylinderGeometry(0.06, 0.07, 0.07, 18).rotateX(Math.PI / 2), 0xd7a23a, 0, -0.42, -0.1);
  for (let i = 0; i < 11; i++) add(new THREE.SphereGeometry(0.02, 8, 6), i < 4 ? 0x33d06a : i < 8 ? 0xe03030 : 0x3a6cff, (i - 5) * 0.075, 0.405, -0.14);
  add(new THREE.CylinderGeometry(0.16, 0.2, 0.34, 18).rotateX(Math.PI / 2), 0x101114, 0, 0, 0.2);
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  const wheel = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.2 }));

  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#04080c'; ctx.fillRect(0, 0, 256, 128);
  const bar = ctx.createLinearGradient(12, 0, 244, 0);
  bar.addColorStop(0, '#2fd37a'); bar.addColorStop(0.6, '#f0c33c'); bar.addColorStop(1, '#ea3b3b');
  ctx.fillStyle = bar; ctx.fillRect(12, 10, 232, 12);
  ctx.textAlign = 'center';
  const cell = (label: string, value: string, x: number, y: number, color: string) => {
    ctx.strokeStyle = '#1f3440'; ctx.strokeRect(x - 36, y - 22, 72, 42);
    ctx.fillStyle = '#7f97a5'; ctx.font = '600 11px sans-serif'; ctx.fillText(label, x, y - 9);
    ctx.fillStyle = color; ctx.font = '700 20px sans-serif'; ctx.fillText(value, x, y + 13);
  };
  cell('TC', '3', 48, 54, '#5ec8ff'); cell('ABS', '2', 48, 102, '#ffd257');
  cell('BB', '56.4', 208, 54, '#ffffff'); cell('MAP', '1', 208, 102, '#6be39a');
  ctx.fillStyle = '#f0560a'; ctx.font = 'italic 800 26px sans-serif'; ctx.fillText('RACE', 128, 72);
  ctx.fillStyle = '#dfe8ee'; ctx.font = '600 13px sans-serif'; ctx.fillText('APEX', 128, 94);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.42).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map }));
  screen.position.set(0, 0.14, -0.1425);
  wheel.add(screen);
  return wheel;
}

/**
 * Dasbor untuk kabin yang modelnya kosong: bilah karbon dari dinding ke dinding dan rumah kolom setir yang
 * menghubungkannya ke setir. Koordinat ruang kursi (titik asal = pusat setir), jadi setir tidak melayang.
 */
export function cabinDash(THREE: any, wheel: Wheel) {
  const { y, z, half } = wheel.dash!;
  const [cx, cy, cz] = wheel.c;
  const group = new THREE.Group();
  const carbon = new THREE.MeshStandardMaterial({ color: 0x101116, roughness: 0.5, metalness: 0.25 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2b2d34, roughness: 0.35, metalness: 0.6 });
  // Penampang samping (arah maju, tinggi): bibir membulat di sisi driver, landai ke depan.
  const profile = new THREE.Shape();
  profile.moveTo(0, -0.012);
  profile.quadraticCurveTo(0.002, 0, 0.022, 0.001);
  profile.lineTo(0.15, -0.012);
  profile.quadraticCurveTo(0.175, -0.018, 0.17, -0.04);
  profile.lineTo(0.06, -0.085);
  profile.quadraticCurveTo(0.03, -0.09, 0.022, -0.07);
  profile.closePath();
  const beam = new THREE.ExtrudeGeometry(profile, { depth: half * 2, bevelEnabled: false, steps: 12, curveSegments: 6 });
  // Bidang gambar (x, y) = (maju, naik), kedalaman = lebar kabin.
  beam.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)));
  beam.translate(half - cx, y - cy, z - cz);
  // Tengahnya sedikit naik (tudung panel), ujungnya melengkung turun mengikuti dinding kabin.
  const p = beam.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const across = Math.abs(p.getX(i) + cx) / half;
    p.setY(i, p.getY(i) + 0.012 * (1 - Math.min(1, across / 0.4) ** 2) - 0.02 * Math.max(0, across - 0.4) ** 2);
    p.setZ(i, p.getZ(i) - 0.05 * across * across);
  }
  beam.computeVertexNormals();
  group.add(new THREE.Mesh(beam, carbon));
  // Rumah kolom: kerucut dari dasbor ke belakang setir, searah poros setir.
  const axis = steeringAxis(THREE, wheel.tilt);
  const length = (z + 0.05 - cz) / axis.z;
  const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.034, length, 20), carbon);
  shroud.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), axis);
  shroud.position.copy(axis).multiplyScalar(length / 2 + 0.02);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.004, 8, 24), trim);
  collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  collar.position.copy(axis).multiplyScalar(0.034);
  group.add(shroud, collar);
  return group;
}
