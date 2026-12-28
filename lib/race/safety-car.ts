/* Safety car. Bukan peserta: tidak masuk klasemen dan tidak bisa dipilih pemain.
   1. Pembukaan : berdiri di depan grid dengan lampu oranye berkedip, melaju saat lampu merah pertama menyala, lalu menepi.
   2. Siaga     : parkir di area lepas lintasan dengan lampu menyala.
   3. Bertugas  : setelah tabrakan besar masuk ke depan pemimpin balapan dan memimpin rombongan sekitar setengah putaran,
                  lalu mematikan lampunya dan menepi lagi; balapan dilanjutkan. */
import { clamp, wrapAngle, type Course } from './course';

export const SAFETY_CAR = '2019_mercedes-benz_amg_gtr_safety_car.glb';
export type SafetyState = 'grid' | 'leaving' | 'parked' | 'out' | 'in';

/** Tempat parkir: jarak dari garis start dan lajur (positif = kanan) di luar aspal. */
type Spot = { s: number; lane: number; margin: number };

const PULL = 11;
const BRAKES = 7.5;
/** Laju memimpin rombongan (m/detik). */
const PACE = 50;
/** Jarak pemimpin di belakang safety car saat rombongan dianggap sudah rapat. */
const CAUGHT = 40;

/** Cari tempat parkir di sepanjang lintasan: cukup lebar antara aspal dan tembok, dan tanahnya rata dengan aspal. */
export function parkingSpots(course: Course): Spot[] {
  const spots: Spot[] = [];
  const reach = Math.ceil(11 / course.step);
  for (let i = 0; i < course.n; i += Math.max(1, Math.round(6 / course.step))) {
    for (const side of [-1, 1]) {
      const road = side < 0 ? course.roadLeft : course.roadRight;
      const wall = side < 0 ? course.wallLeft : course.wallRight;
      let edge = 0;
      let room = Infinity;
      for (let k = -reach; k <= reach; k++) {
        const j = course.wrap(i + k);
        edge = Math.max(edge, road[j]);
        room = Math.min(room, wall[j]);
      }
      const margin = room - edge;
      if (margin < 4) continue;
      const lane = side * (edge + Math.min(3, margin / 2 + 0.2));
      let low = Infinity;
      let high = -Infinity;
      for (let k = -reach; k <= reach; k += 2) for (const off of [-1.1, 0, 1.1]) {
        const at = course.s[course.wrap(i + k)];
        const rise = course.at(at, lane + off).y - course.at(at, side * (edge - 0.6)).y;
        low = Math.min(low, rise);
        high = Math.max(high, rise);
      }
      if (high - low > 0.4) continue;
      spots.push({ s: course.s[i], lane, margin });
    }
  }
  return spots;
}

export function createSafetyCar(THREE: any, course: Course, body: any, profile: Float64Array, options: { scale: number }) {
  const spots = parkingSpots(course);
  const { length } = course;
  /** Jarak maju dari a ke b di lintasan melingkar (0..panjang). */
  const ahead = (a: number, b: number) => (((b - a) % length) + length) % length;

  /* ---------- Lampu atap: dua lampu oranye berkedip bergantian ---------- */
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowCanvas.height = 64;
  {
    const ctx = glowCanvas.getContext('2d')!;
    const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, 'rgba(255,255,255,1)');
    fade.addColorStop(0.25, 'rgba(255,255,255,.45)');
    fade.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 64, 64);
  }
  const glowTexture = new THREE.CanvasTexture(glowCanvas);
  const lampGeometry = new THREE.BoxGeometry(0.3, 0.085, 0.215);
  const off = new THREE.Color(0x3a1c02);
  const lit = new THREE.Color(0xff8a00).multiplyScalar(2.2);
  const lamps = [-1, 1].map(side => {
    const core = new THREE.Mesh(lampGeometry, new THREE.MeshBasicMaterial({ color: off.clone(), toneMapped: false }));
    core.position.set(side * 0.355, 1.374, -0.753).multiplyScalar(options.scale);
    core.scale.setScalar(options.scale);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture, color: 0xff8a00, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    }));
    glow.position.copy(core.position);
    glow.position.y += 0.05;
    glow.scale.setScalar(1.7);
    body.group.add(core, glow);
    return { core, glow };
  });
  let blink = 0;
  const flash = (dt: number) => {
    blink += dt;
    const on = car.state !== 'in';
    lamps.forEach(({ core, glow }, side) => {
      // Tiap sisi berkilat dua kali, lalu gantian.
      const t = (blink * 1.5 + side * 0.5) % 1;
      const bright = on && (t < 0.14 || (t > 0.22 && t < 0.38));
      core.material.color.copy(bright ? lit : off);
      glow.material.opacity += ((bright ? 0.95 : 0) - glow.material.opacity) * Math.min(1, dt * 30);
    });
  };

  const car = {
    you: false as const,
    body,
    state: 'grid' as SafetyState,
    x: 0, z: 0, heading: 0, v: 0, s: 0, lane: 0, laneRate: 0, progress: 0, index: 0,
    joltYaw: 0, joltYawV: 0, joltRoll: 0, joltRollV: 0, joltPitch: 0, joltPitchV: 0,
    paint: [0.75, 0.77, 0.8] as [number, number, number] | undefined,
    lastHeading: 0, wheelAngle: 0,
    /** Meter yang sudah ditempuh memimpin rombongan yang rapat. */
    led: 0,
  };
  let goal: Spot | null = null;
  let merge = 0;

  /** Menghalangi lintasan (bukan parkir di luar aspal)? */
  const onRoad = () => car.lane > -(course.roadLeft[car.index] + 1) && car.lane < course.roadRight[car.index] + 1;
  const pickSpot = (from: number, low: number, high: number): Spot | null => {
    let best: Spot | null = null;
    let score = -Infinity;
    for (const spot of spots) {
      const distance = ahead(from, spot.s);
      if (distance < low || distance > high) continue;
      // Yang lapang dan dekat didahulukan.
      const value = Math.min(spot.margin, 8) - (distance - low) / 60;
      if (value > score) { score = value; best = spot; }
    }
    return best;
  };
  const settle = () => {
    const p = course.at(car.s, car.lane);
    Object.assign(car, { x: p.x, z: p.z, index: p.i });
    return p;
  };
  const put = (s: number, lane: number) => {
    Object.assign(car, { s: ((s % length) + length) % length, lane, laneRate: 0, v: 0, joltYaw: 0, joltYawV: 0, joltRoll: 0, joltRollV: 0, joltPitch: 0, joltPitchV: 0 });
    car.progress = car.s;
    car.heading = car.lastHeading = settle().heading;
  };

  return {
    car,
    onRoad,
    /** Kembali ke depan grid (balapan dimulai atau diulang). front = posisi mobil terdepan. */
    reset(front: number) {
      put(front + 15, 0);
      car.state = 'grid';
      car.led = 0;
      goal = null;
      merge = 0;
    },
    /** Tinggalkan grid. */
    leave() {
      if (car.state !== 'grid') return;
      car.state = 'leaving';
      goal = pickSpot(car.s, 200, 760) ?? pickSpot(car.s, 200, 1600);
    },
    /** Masuk ke depan pemimpin. leader dan watcher (mobil pemain) = jarak dari garis start. False = tidak ada tempat keluar. */
    deploy(leader: number, watcher: number) {
      if (car.state !== 'parked' && car.state !== 'leaving') return false;
      // Bila tempat parkirnya bukan di depan pemimpin, ia muncul dari tempat lain yang jauh dari pandangan pemain.
      const here = ahead(leader, car.s);
      if (car.state === 'leaving' || here < 200 || here > 900) {
        const far = (low: number) => spots.filter(spot => {
          const distance = ahead(leader, spot.s);
          const seen = Math.min(ahead(watcher, spot.s), ahead(spot.s, watcher));
          return distance > low && distance < 1100 && seen > low;
        }).sort((a, b) => ahead(leader, a.s) - ahead(leader, b.s))[0];
        const spot = far(290) ?? far(180);
        if (!spot) return false;
        put(spot.s, spot.lane);
      }
      car.state = 'out';
      car.led = 0;
      merge = 0;
      goal = null;
      return true;
    },
    /** Tugas selesai: lampu mati, menepi di tempat parkir berikutnya. */
    recall() {
      if (car.state !== 'out') return;
      const spot = pickSpot(car.s, 240, 700) ?? pickSpot(car.s, 240, 1500);
      if (!spot) return;
      goal = spot;
      car.state = 'in';
    },
    /** follower = jarak (m) mobil terdekat di belakangnya; line = lajur garis balap. */
    update(dt: number, follower: number, line: Float64Array | number[]) {
      flash(dt);
      const { index } = car;
      const room = [-(course.wallLeft[index] - 1.25), course.wallRight[index] - 1.25];
      let target = 0;
      let wanted = car.lane;
      let rate = 2.6;
      if (car.state === 'grid') target = 0;
      else if (car.state === 'parked') target = 0;
      else if (car.state === 'out') {
        merge += dt;
        // Menunggu rombongan merapat, lalu memimpin dengan laju tetap yang aman di tikungan.
        const close = clamp((90 - follower) / 50, 0, 1);
        target = Math.min(profile[index] * 0.7, 15 + (PACE - 15) * close);
        wanted = line[course.indexAt(car.s + 12 + car.v * 0.4).i];
        rate = merge < 5 ? 2 : 2.6;
        if (follower < CAUGHT) car.led += car.v * dt;
      } else if (goal) {
        const left = ahead(car.s, goal.s);
        const passed = left > length / 2;
        const distance = passed ? 0 : left;
        target = Math.min(profile[index] * 0.86, car.state === 'in' ? 58 : 64, Math.sqrt(2 * BRAKES * Math.max(0, distance - 0.5)));
        // Mulai menepi beberapa detik sebelum berhenti.
        const from = clamp(car.v * 2.6, 45, 110);
        if (distance < from) {
          wanted = goal.lane;
          rate = Math.max(2.6, Math.abs(goal.lane - car.lane) / Math.max(0.6, (distance * 0.7) / Math.max(car.v, 4)));
        } else wanted = line[course.indexAt(car.s + 12 + car.v * 0.4).i];
        if (distance < 1.2 && car.v < 2.5) {
          car.state = 'parked';
          car.v = 0;
        }
      }
      car.v = Math.max(0, car.v + clamp(target - car.v, -(BRAKES + 6) * dt, PULL * Math.max(0.25, 1 - car.v / 90) * dt));
      const desired = car.v > 0.3 ? clamp((wanted - car.lane) * 1.3, -rate, rate) * Math.min(1, car.v / 5) : 0;
      car.laneRate += (desired - car.laneRate) * Math.min(1, dt * 4);
      const lane = car.lane + car.laneRate * dt;
      car.lane = car.v > 0.3 ? clamp(lane, room[0], room[1]) : lane;
      // Didorong mobil lain: posisinya (progress) sudah digeser oleh tabrakan.
      car.progress += car.v * dt;
      car.s = car.progress = ((car.progress % length) + length) % length;
      const p = settle();
      car.heading = p.heading - Math.atan(car.laneRate / Math.max(car.v, 8));
      return p;
    },
    /** Pegas guncangan bodi dan putaran roda; distance = jarak ke kamera. */
    animate(dt: number, distance: number, limits: { far: number; detail: number; driver: number }) {
      const spring = (value: 'joltYaw' | 'joltRoll' | 'joltPitch', rate: 'joltYawV' | 'joltRollV' | 'joltPitchV', most: number) => {
        car[rate] += (-196 * car[value] - 8.4 * car[rate]) * dt;
        car[value] = clamp(car[value] + car[rate] * dt, -most, most);
      };
      spring('joltYaw', 'joltYawV', 0.28);
      spring('joltRoll', 'joltRollV', 0.2);
      spring('joltPitch', 'joltPitchV', 0.15);
      const turned = wrapAngle(car.heading - car.lastHeading);
      car.lastHeading = car.heading;
      car.wheelAngle += (clamp(Math.atan((2.75 * turned) / (Math.max(car.v, 5) * dt)), -0.36, 0.36) - car.wheelAngle) * Math.min(1, dt * 9);
      body.group.visible = distance < limits.far;
      if (!body.group.visible) return;
      const detailed = distance < limits.detail;
      if (detailed !== body.detailed) {
        body.detailed = detailed;
        for (const part of body.details) part.visible = detailed;
      }
      if (body.pilot) body.pilot.visible = distance < limits.driver;
      body.wheels.update(car.v, car.wheelAngle, body.scale, dt);
    },
    dispose() {
      lamps.forEach(({ core, glow }) => { core.material.dispose(); glow.material.dispose(); });
      lampGeometry.dispose();
      glowTexture.dispose();
    },
  };
}
