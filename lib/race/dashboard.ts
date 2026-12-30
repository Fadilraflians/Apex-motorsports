/* Panel instrumen yang menyala di kabin (kamera POV): putaran mesin, kecepatan, gigi, waktu, dan lampu-lampu.
   Mobil jalan raya: di dasbor, terlihat lewat bukaan atas setir. Mobil balap bersetir potong: di tengah setir dan ikut
   berputar bersamanya. Letaknya dicari dari bentuk kabin yang sebenarnya, jadi tidak perlu diukur per mobil. */
import { steeringAxis, type Wheel } from '@/lib/driver-model';

export type Readout = {
  speed: number; gear: string; rpm: number; lapTime: number; lap: number; laps: number; position: number; total: number;
  /** Lampu peringatan. */
  abs: boolean; slip: boolean; brake: boolean; headlights: boolean;
};

const W = 640, H = 200;
const LEDS = 17;
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

function paint(ctx: CanvasRenderingContext2D, r: Readout, blink: boolean) {
  const text = (value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', weight = 700) => {
    ctx.font = `${weight} ${size}px "Arial Narrow", Arial, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  };
  ctx.fillStyle = '#05070b';
  ctx.fillRect(0, 0, W, H);

  // Lampu pindah gigi: hijau, merah, biru; semuanya berkedip saat mesin sudah di batas putaran.
  const limit = r.rpm > 0.955;
  const lit = Math.round(Math.max(0, (r.rpm - 0.45) / 0.5) * LEDS);
  for (let i = 0; i < LEDS; i++) {
    const on = limit ? blink : i < lit;
    const color = i < 5 ? '#2bff62' : i < 10 ? '#ff2a22' : '#4a7dff';
    const x = 36 + i * ((W - 72) / (LEDS - 1));
    if (on) {
      const glow = ctx.createRadialGradient(x, 20, 2, x, 20, 19);
      glow.addColorStop(0, color);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 19, 0, 38, 40);
    }
    // Persegi rapat, bukan titik: tetap terbaca di layar HP yang kecil.
    ctx.fillStyle = on ? color : '#171c25';
    ctx.fillRect(x - 13, 11, 26, 18);
  }

  // Pita putaran mesin 0..9 (x1000).
  const left = 14, wide = W - 28;
  for (let i = 0; i < 54; i++) {
    const at = i / 54;
    const on = at < r.rpm;
    ctx.fillStyle = at > 0.84 ? (on ? '#ff3b30' : '#3a1210') : on ? '#e9f2ff' : '#1b2432';
    ctx.fillRect(left + at * wide, 38, wide / 54 - 2.5, 20);
  }
  for (let k = 1; k <= 8; k++) text(String(k), left + (k / 9) * wide, 73, 15, k >= 8 ? '#ff6a5e' : '#93a4bb');

  text(String(Math.round(r.speed)), 196, 146, 88, '#ffffff');
  text('KM/H', 196, 166, 16, '#7f92ab');
  text(r.gear, 352, 164, 116, limit && blink ? '#ff3b30' : '#ffffff');
  text(clock(r.lapTime), W - 118, 112, 42, '#6dffa0');
  text(`P${r.position}/${r.total}`, W - 176, 156, 38, '#ffd34a');
  text(`L${Math.min(r.lap, r.laps)}/${r.laps}`, W - 66, 156, 38, '#9fd0ff');

  // Baris lampu: rem, ABS, traksi, lampu depan, suhu, dan bensin.
  const lamp = (label: string, x: number, w: number, on: boolean, color: string) => {
    ctx.fillStyle = on ? color : '#121821';
    ctx.fillRect(x, 174, w, 22);
    text(label, x + w / 2, 191, 16, on ? '#05070b' : '#4c5b70');
  };
  lamp('BRAKE', 14, 80, r.brake, '#ff3b30');
  lamp('ABS', 102, 58, r.abs, '#ffb020');
  lamp('TC', 168, 50, r.slip && blink, '#ffb020');
  lamp('LIGHT', W - 252, 72, r.headlights, '#35e07a');
  text('92°C', W - 140, 191, 18, '#9fd0ff');
  text('FUEL', W - 100, 191, 15, '#7f92ab', 'left');
  ctx.fillStyle = '#35e07a';
  for (let i = 0; i < 4; i++) ctx.fillRect(W - 58 + i * 11, 178, 8, 14);
}

/**
 * group = grup mobil pemain; eye = mata driver (ruang grup); spin = poros setir yang berputar, bila ada;
 * solid = mesh kabin tanpa driver dan setir. unit = satuan grup per satuan kursi.
 */
export function createDashboard(THREE: any, group: any, eye: any, wheel: Wheel, spin: any, solid: any[], unit: number) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  // Kanvas di memori biasa: kanvas GPU membuat kartu grafis menunggu tiap kali gambarnya dikirim ke tekstur (sentakan 60 ms,
  // belasan kali per detik, hanya di kamera pengemudi).
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  // Angka tetap tajam walau layarnya tampak kecil.
  material.onBeforeCompile = (shader: any) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vMapUv, -0.7);');
  };
  const frame = new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.4, metalness: 0.4 });
  const panel = new THREE.Group();
  panel.name = 'dashboard';

  const axis = steeringAxis(THREE, wheel.tilt);
  const up = new THREE.Vector3(0, axis.z, -axis.y);
  const centre = new THREE.Vector3(...wheel.c).multiplyScalar(unit);
  const half = (wheel.half ?? Math.abs(wheel.grip[1][0] - wheel.grip[0][0]) / 2 + 0.015) * unit;
  const top = (wheel.top ?? half / unit) * unit;
  // Setir balap (atasnya terpotong) membawa layarnya sendiri.
  const onWheel = wheel.virtual === 'gt' || top < half * 0.78;
  const ray = new THREE.Raycaster();
  const world = (v: any) => group.localToWorld(v.clone());
  /** Jarak dari mata ke benda pertama ke arah titik itu (ruang grup). */
  const reach = (point: any, list: any[], far: number) => {
    const from = world(eye);
    ray.set(from, world(point).sub(from).normalize());
    ray.near = 0.02;
    ray.far = far;
    return ray.intersectObjects(list, false)[0]?.distance ?? null;
  };
  group.updateMatrixWorld(true);
  let width: number;
  if (onWheel) {
    width = Math.min(half * 1.05, 0.14 * unit);
    const point = centre.clone().addScaledVector(up, top * 0.12);
    const parts: any[] = [];
    spin?.traverse((part: any) => { if (part.isMesh) parts.push(part); });
    const whole = eye.distanceTo(point);
    // Permukaan setir paling menonjol di belakang layar.
    let hit = whole;
    for (const [x, y] of [[0, 0], [-0.4, 0.3], [0.4, 0.3], [-0.4, -0.3], [0.4, -0.3]]) {
      const d = parts.length ? reach(point.clone().addScaledVector(up, y * width * 0.45).setX(point.x + x * width), parts, whole + 0.1) : null;
      if (d !== null && d > whole - 0.09 * unit) hit = Math.min(hit, d);
    }
    if (!parts.length) hit = whole - 0.03 * unit;
    panel.position.copy(eye).lerp(point, (hit - 0.006 * unit) / whole);
    panel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().negate());
  } else {
    const point = centre.clone().addScaledVector(up, top * 0.6);
    const near = eye.distanceTo(point);
    let hit = Infinity;
    for (const [x, y] of [[-0.5, 0], [-0.25, 0], [0, 0], [0.25, 0], [0.5, 0], [-0.4, 0.2], [0, 0.2], [0.4, 0.2], [0, -0.2]]) {
      const d = reach(point.clone().addScaledVector(up, y * top).setX(point.x + x * half), solid, near + 0.6 * unit);
      if (d !== null && d > near + 0.02 * unit) hit = Math.min(hit, d);
    }
    if (hit === Infinity) hit = near + 0.17 * unit;
    hit = Math.min(Math.max(hit - 0.012 * unit, near + 0.03 * unit), near + 0.3 * unit);
    width = half * 1.3 * (hit / near);
    panel.position.copy(eye).lerp(point, hit / near);
    const toEye = eye.clone().sub(panel.position).setX(0).normalize();
    panel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), toEye);
  }
  // Mata berada di belakang mobil (z kecil) dan melihat ke +z: layar diputar menghadapnya.
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(panel.quaternion);
  const screenUp = new THREE.Vector3(0, 1, 0).addScaledVector(facing, -facing.y).normalize();
  panel.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(screenUp, facing), screenUp, facing));

  const height = (width * H) / W;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(width * 1.05, height * 1.1, 0.006 * unit), frame);
  edge.position.z = -0.0035 * unit;
  panel.add(edge, screen);
  panel.visible = false;
  group.add(panel);
  if (onWheel && spin) spin.attach(panel);

  let tick = 0;
  return {
    onWheel,
    show(on: boolean) { panel.visible = on; },
    update(readout: Readout) {
      tick++;
      paint(ctx, readout, tick % 4 < 2);
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
      material.dispose();
      frame.dispose();
      screen.geometry.dispose();
      edge.geometry.dispose();
    },
  };
}
export type Dashboard = ReturnType<typeof createDashboard>;
