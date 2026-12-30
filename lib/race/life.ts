/* Kehidupan di sekitar lintasan: penonton di tribun, bendera yang berkibar, helikopter siaran TV, dan burung.
 * Tempat duduk penonton diukur sekali dari model sirkuitnya (public/tracks/3d/crowd-<id>.bin). Semua penonton digambar
 * dalam satu panggilan: satu bidang per orang yang menghadap kamera, gerakannya dihitung kartu grafis. */
import type { Course } from './course';

/** Gambar bendera di public/flags.webp: 15 kolom x 14 baris. Urutan: AS, Australia, Spanyol, Prancis, Tiongkok, Belgia, Hungaria, Singapura, Jerman, Inggris. */
const HOST: Record<number, number> = { 1: 198, 2: 10, 3: 59, 4: 64, 5: 38, 6: 17, 7: 83, 8: 164, 9: 72, 10: 68 };
/** Pendukung dari negara lain: Italia, Jerman, Inggris, Belanda, Spanyol, Brasil, Prancis, Finlandia, Jepang, Meksiko, Kanada. */
const GUESTS = [92, 92, 72, 68, 136, 59, 26, 64, 63, 96, 122, 33];

const RECORD = 8;
/** Tinggi dan lebar satu bidang penonton (m). */
const TALL = 2, WIDE = 1;
const POSES = 8;

export type LifeKit = { crowd: ArrayBuffer | null; flags: any; merge: (geometries: any[]) => any };

/** Dimuat bersama sirkuitnya. Gagal memuat = balapan tetap jalan tanpa penonton. */
export async function loadLife(THREE: any, trackId: number, signal?: AbortSignal): Promise<LifeKit> {
  const [crowd, flags, { mergeGeometries }] = await Promise.all([
    fetch(`/tracks/3d/crowd-${trackId}.bin?v=2`, { signal }).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
    new THREE.TextureLoader().loadAsync('/flags.webp?v=1').catch(() => null),
    import('three/addons/utils/BufferGeometryUtils.js'),
  ]);
  return { crowd, flags, merge: mergeGeometries };
}

/** Delapan sikap penonton. Merah = baju, hijau = kulit, biru = celana dan rambut: warnanya diisi di shader. */
function drawPeople(THREE: any, rain: boolean) {
  const W = 128, H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W * POSES;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.lineCap = ctx.lineJoin = 'round';
  const tone = (channel: 0 | 1 | 2, value: number) => `rgb(${[0, 1, 2].map(i => (i === channel ? value : 0)).join(',')})`;
  const shaded = (channel: 0 | 1 | 2, x0: number, x1: number, low: number, high: number) => {
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, tone(channel, low));
    g.addColorStop(0.4, tone(channel, high));
    g.addColorStop(1, tone(channel, Math.round(low * 0.85)));
    return g;
  };
  const limb = (points: number[][], width: number, style: any) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const arm = (shoulder: number[], elbow: number[], hand: number[]) => {
    limb([shoulder, elbow], 14, tone(0, 170));
    limb([elbow, hand], 10, tone(1, 205));
    ctx.fillStyle = tone(1, 225);
    ctx.beginPath();
    ctx.arc(hand[0], hand[1], 6.5, 0, 7);
    ctx.fill();
  };
  const body = (top: number, bottom: number) => {
    ctx.fillStyle = shaded(0, 40, 88, 150, 245);
    ctx.beginPath();
    ctx.moveTo(56, top);
    ctx.quadraticCurveTo(41, top + 2, 41, top + 18);
    ctx.lineTo(45, bottom);
    ctx.lineTo(83, bottom);
    ctx.lineTo(87, top + 18);
    ctx.quadraticCurveTo(87, top + 2, 72, top);
    ctx.fill();
  };
  const head = (y: number) => {
    limb([[64, y + 10], [64, y + 22]], 11, tone(1, 150));
    ctx.fillStyle = shaded(1, 50, 78, 175, 250);
    ctx.beginPath();
    ctx.ellipse(64, y, 12.5, 15.5, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = tone(2, 110);
    ctx.beginPath();
    ctx.ellipse(64, y - 5, 13.8, 13, 0, Math.PI, Math.PI * 2);
    ctx.fill();
  };
  const legs = () => {
    limb([[55, 138], [54, 190], [53, 246]], 17, tone(2, 170));
    limb([[73, 138], [75, 190], [76, 246]], 17, tone(2, 215));
  };
  const lap = () => {
    // Duduk: paha ke arah kamera, betis ke bawah.
    limb([[53, 196], [48, 208], [49, 246]], 18, tone(2, 175));
    limb([[75, 196], [80, 208], [79, 246]], 18, tone(2, 215));
  };
  const at = (pose: number, paint: () => void) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(pose * W, 0, W, H);
    ctx.clip();
    ctx.translate(pose * W, 0);
    paint();
    ctx.restore();
  };
  // 0 duduk, 1 duduk bertepuk tangan
  at(0, () => { body(118, 202); lap(); arm([45, 134], [40, 172], [55, 196]); arm([83, 134], [89, 172], [74, 197]); head(97); });
  at(1, () => { body(118, 202); lap(); arm([45, 134], [40, 166], [60, 148]); arm([83, 134], [88, 166], [68, 147]); head(97); });
  // 2 berdiri santai, 3 bersorak dengan kedua tangan, 4 memotret, 5 melambai
  at(2, () => { legs(); body(60, 146); arm([45, 76], [40, 112], [44, 146]); arm([83, 76], [89, 112], [85, 146]); head(38); });
  at(3, () => { legs(); body(60, 146); arm([46, 74], [30, 46], [34, 12]); arm([82, 74], [98, 46], [94, 12]); head(40); });
  at(4, () => {
    legs(); body(60, 146);
    arm([45, 76], [38, 88], [56, 50]); arm([83, 76], [91, 88], [72, 50]);
    head(38);
    ctx.fillStyle = tone(2, 60);
    ctx.fillRect(53, 32, 22, 14);
  });
  at(5, () => { legs(); body(60, 146); arm([45, 76], [40, 112], [46, 144]); arm([82, 74], [102, 52], [108, 16]); head(39); });
  // 6 berdiri di bawah payung, 7 jas hujan bertudung
  at(6, () => {
    legs(); body(74, 150); arm([45, 90], [40, 118], [58, 108]); head(54);
    limb([[60, 108], [62, 20]], 3, tone(2, 200));
    ctx.fillStyle = shaded(0, 4, 124, 130, 255);
    ctx.beginPath();
    ctx.moveTo(3, 40);
    ctx.quadraticCurveTo(12, 4, 64, 3);
    ctx.quadraticCurveTo(116, 4, 125, 40);
    [104, 84, 64, 44, 24, 3].forEach((x, i) => ctx.quadraticCurveTo(x + 10, 31, x, i === 5 ? 40 : 39));
    ctx.fill();
  });
  at(7, () => {
    legs();
    ctx.fillStyle = shaded(0, 34, 94, 140, 250);
    ctx.beginPath();
    ctx.moveTo(64, 18);
    ctx.quadraticCurveTo(44, 20, 45, 52);
    ctx.lineTo(34, 190);
    ctx.lineTo(94, 190);
    ctx.lineTo(83, 52);
    ctx.quadraticCurveTo(84, 20, 64, 18);
    ctx.fill();
    ctx.fillStyle = shaded(1, 52, 76, 170, 235);
    ctx.beginPath();
    ctx.ellipse(64, 41, 10, 13, 0, 0, 7);
    ctx.fill();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  texture.userData = { rain };
  return texture;
}

const CROWD_HEAD = `
attribute vec4 spot; attribute float seed;
uniform float lifeTime, lifeReach, lifeRain, lifeFlash; uniform vec3 lifeStar;
varying vec3 vShirt, vSkin, vCloth; varying vec2 vPerson; varying float vFlash;
float lifeHash( float n ) { return fract( sin( n * 91.3458 ) * 47453.5453 ); }
vec3 lifeShirt( float k ) {
  if ( k < 0.17 ) return vec3( 0.62, 0.62, 0.6 );
  if ( k < 0.31 ) return vec3( 0.025, 0.027, 0.032 );
  if ( k < 0.45 ) return vec3( 0.42, 0.018, 0.02 );
  if ( k < 0.55 ) return vec3( 0.022, 0.04, 0.13 );
  if ( k < 0.65 ) return vec3( 0.72, 0.19, 0.012 );
  if ( k < 0.74 ) return vec3( 0.06, 0.18, 0.42 );
  if ( k < 0.81 ) return vec3( 0.2, 0.21, 0.22 );
  if ( k < 0.87 ) return vec3( 0.66, 0.47, 0.03 );
  if ( k < 0.93 ) return vec3( 0.012, 0.13, 0.085 );
  return vec3( 0.3, 0.1, 0.16 );
}
`;

export function createLife(THREE: any, scene: any, course: Course, kit: LifeKit, options: { most: number; reach: number; flags: number; rain: boolean; night: boolean; dusk: boolean; smooth: boolean }) {
  const parts: any[] = [];
  const far = { value: options.reach };
  const time = { value: 0 }, star = { value: new THREE.Vector3(0, -999, 0) };
  let seed = course.trackId * 97 + 5;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  /* ---------- Penonton ---------- */
  const people = kit.crowd ? Math.min(options.most, Math.floor(kit.crowd.byteLength / RECORD)) : 0;
  const seats = new Float32Array(people * 4);
  if (people) {
    const view = new DataView(kit.crowd!);
    const seeds = new Float32Array(people);
    // Letaknya disimpan dalam 16 bit (rentang 4096 m): sirkuit yang jauh dari titik nol dikembalikan ke dekat lintasannya.
    const middle = (list: ArrayLike<number>) => list[Math.floor(course.n / 2)];
    const unwrap = (v: number, near: number) => v + 4096 * Math.round((near - v) / 4096);
    const midX = middle(course.x), midZ = middle(course.z);
    for (let i = 0; i < people; i++) {
      seats[i * 4] = unwrap(view.getInt16(i * RECORD, true) / 16, midX);
      seats[i * 4 + 1] = view.getInt16(i * RECORD + 2, true) / 50;
      seats[i * 4 + 2] = unwrap(view.getInt16(i * RECORD + 4, true) / 16, midZ);
      seats[i * 4 + 3] = (view.getUint8(i * RECORD + 6) / 255) * Math.PI * 2;
      seeds[i] = random();
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('spot', new THREE.InstancedBufferAttribute(seats, 4));
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 1));
    geometry.instanceCount = people;
    const picture = drawPeople(THREE, options.rain);
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: options.smooth });
    const flash = options.night ? 1 : options.dusk ? 0.5 : 0.12;
    material.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, { lifeTime: time, lifeStar: star, lifePeople: { value: picture }, lifeReach: far, lifeRain: { value: options.rain ? 1 : 0 }, lifeFlash: { value: flash } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${CROWD_HEAD}`)
        .replace('#include <beginnormal_vertex>', `
  vec3 toEye = cameraPosition - spot.xyz;
  float eyeAway = length( toEye );
  vec2 face = normalize( toEye.xz + vec2( 1e-4 ) );
  vec3 objectNormal = normalize( vec3( face.x, 0.75, face.y ) );`)
        .replace('#include <begin_vertex>', `
  float a = lifeHash( seed ), b = lifeHash( seed + 1.7 ), c = lifeHash( seed + 3.1 );
  // Makin dekat mobil pemain, makin ramai; di tempat lain sesekali ada gelombang sorak yang merambat di tribun.
  float near = smoothstep( 190.0, 45.0, distance( spot.xyz, lifeStar ) );
  float swell = smoothstep( 0.86, 1.0, sin( lifeTime * 0.7 - ( spot.x + spot.z ) * 0.045 ) );
  float thrill = max( near, swell * 0.8 ) * ( 1.0 - 0.6 * lifeRain );
  float lively = step( a, 0.1 + 0.72 * thrill );
  float beat = lifeTime * ( 6.0 + 4.0 * b ) + c * 40.0;
  float stand = step( 0.62 - 0.4 * thrill, b );
  float pose = stand > 0.5
    ? ( lively > 0.5 ? ( c < 0.6 ? ( sin( beat * 0.5 ) > -0.35 ? 3.0 : 5.0 ) : 5.0 ) : ( c < 0.3 ? 4.0 : 2.0 ) )
    : ( lively > 0.5 && sin( beat * 2.0 ) > 0.0 ? 1.0 : 0.0 );
  if ( lifeRain > 0.5 ) pose = c < 0.42 ? 6.0 : c < 0.85 ? 7.0 : pose;
  float size = ( 0.92 + 0.14 * a ) * step( eyeAway, lifeReach );
  float hop = stand * lively * abs( sin( beat * 0.5 ) ) * 0.13 * thrill;
  float lean = ( sin( lifeTime * ( 1.1 + b ) + c * 30.0 ) * 0.03 + stand * lively * sin( beat * 0.5 ) * 0.05 ) * position.y;
  float turn = c > 0.5 ? 1.0 : -1.0;
  vec3 transformed = spot.xyz;
  transformed.xz += vec2( face.y, -face.x ) * ( position.x * turn * ${WIDE.toFixed(1)} + lean * 2.0 ) * size;
  transformed.y += ( position.y * ${TALL.toFixed(1)} + hop ) * size;
  vPerson = vec2( ( pose + 0.5 + position.x * 0.98 ) / ${POSES.toFixed(1)}, position.y );
  // Sebagian penonton memakai warna blok pendukungnya.
  float block = lifeHash( floor( spot.x / 13.0 ) * 7.0 + floor( spot.z / 13.0 ) );
  vShirt = lifeShirt( b < 0.34 ? block : fract( a * 7.0 + c ) );
  if ( lifeRain > 0.5 && pose > 6.5 ) vShirt = c < 0.6 ? vec3( 0.42, 0.45, 0.48 ) : c < 0.72 ? vec3( 0.62, 0.46, 0.04 ) : vec3( 0.05, 0.13, 0.32 );
  vShirt *= 0.8 + 0.4 * c;
  vSkin = mix( vec3( 0.58, 0.32, 0.2 ), vec3( 0.12, 0.052, 0.03 ), a * a );
  vCloth = b < 0.5 ? vec3( 0.03, 0.045, 0.085 ) : b < 0.8 ? vec3( 0.022, 0.02, 0.02 ) : vec3( 0.2, 0.16, 0.11 );
  float blink = lifeHash( floor( lifeTime * 9.0 + a * 50.0 ) * 0.137 + seed * 13.0 );
  vFlash = step( 1.0 - 0.0016 * lifeFlash, blink );`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D lifePeople; varying vec3 vShirt, vSkin, vCloth; varying vec2 vPerson; varying float vFlash;`)
        .replace('#include <map_fragment>', `
  vec4 person = texture2D( lifePeople, vPerson );
  float burst = vFlash * smoothstep( 0.16, 0.0, length( ( vec2( fract( vPerson.x * ${POSES.toFixed(1)} ), vPerson.y ) - vec2( 0.5, 0.82 ) ) * vec2( 1.0, 2.0 ) ) );
  ${options.smooth ? `float cover = clamp( ( person.a - 0.42 ) / max( fwidth( person.a ), 0.001 ) + 0.5, 0.0, 1.0 );
  if ( max( cover, burst ) < 0.02 ) discard;
  diffuseColor.a = max( cover, burst );` : 'if ( max( person.a, burst ) < 0.4 ) discard;'}
  person.rgb /= max( person.a, 0.2 );
  diffuseColor.rgb = vShirt * person.r + vSkin * person.g + vCloth * person.b;`)
        .replace('#include <opaque_fragment>', `outgoingLight += vec3( 6.0 ) * burst;
#include <opaque_fragment>`);
    };
    material.addEventListener('dispose', () => picture.dispose());
    const crowd = new THREE.Mesh(geometry, material);
    crowd.frustumCulled = false;
    crowd.matrixAutoUpdate = false;
    crowd.renderOrder = 0.4;
    scene.add(crowd);
    parts.push(crowd);
  }

  /* ---------- Bendera pendukung ---------- */
  if (people && kit.flags && options.flags) {
    const { flags } = kit;
    flags.colorSpace = THREE.SRGBColorSpace;
    flags.anisotropy = 4;
    const across = 10, down = 3;
    const cloth = new THREE.PlaneGeometry(1, 1, across, down).translate(0.5, 0, 0).toNonIndexed();
    const pole = new THREE.CylinderGeometry(0.014, 0.018, 1, 5, 1, true).toNonIndexed();
    const position = [...cloth.attributes.position.array, ...pole.attributes.position.array];
    const normal = [...cloth.attributes.normal.array, ...pole.attributes.normal.array];
    const uv = [...cloth.attributes.uv.array, ...pole.attributes.uv.array];
    const stick = [...new Array(cloth.attributes.position.count).fill(0), ...new Array(pole.attributes.position.count).fill(1)];
    cloth.dispose();
    pole.dispose();
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('stick', new THREE.Float32BufferAttribute(stick, 1));
    const count = Math.min(options.flags, people);
    const spots = new Float32Array(count * 4), looks = new Float32Array(count * 4);
    const wind = random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const from = i * 4; // penonton sudah diacak, jadi yang pertama tersebar rata
      spots.set([seats[from], seats[from + 1], seats[from + 2], wind + (random() - 0.5) * 0.7], from);
      const flag = random() < 0.5 ? HOST[course.trackId] ?? 92 : GUESTS[Math.floor(random() * GUESTS.length)];
      looks.set([flag % 15, Math.floor(flag / 15), 0.75 + random() * 0.55, random()], from);
    }
    geometry.setAttribute('spot', new THREE.InstancedBufferAttribute(spots, 4));
    geometry.setAttribute('looks', new THREE.InstancedBufferAttribute(looks, 4));
    geometry.instanceCount = count;
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, { lifeTime: time, lifeFlags: { value: flags }, lifeReach: far });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 spot, looks; attribute float stick; uniform float lifeTime, lifeReach; varying vec3 vFlagAt;`)
        .replace('#include <beginnormal_vertex>', `
  float gust = lifeTime * ( 7.0 + 2.0 * looks.w ) + looks.w * 60.0;
  float ripple = uv.x * 6.5 - gust + uv.y * 0.9;
  float slope = cos( ripple ) * 0.8 * smoothstep( 0.0, 0.25, uv.x );
  vec2 along = vec2( sin( spot.w ), cos( spot.w ) );
  vec3 across = vec3( along.y, 0.0, -along.x );
  vec3 objectNormal = stick > 0.5 ? normal : normalize( across - vec3( along.x, 0.0, along.y ) * slope );`)
        .replace('#include <begin_vertex>', `
  float sway = sin( lifeTime * ( 1.6 + looks.w ) + looks.w * 40.0 );
  float grown = step( distance( cameraPosition, spot.xyz ), lifeReach );
  vec3 transformed;
  if ( stick > 0.5 ) transformed = vec3( position.x, 1.9 + position.y * 1.9, position.z );
  else {
    float reach = position.x * 1.5 * looks.z;
    transformed = vec3( along.x, 0.0, along.y ) * reach * 0.94 + across * sin( ripple ) * 0.13 * smoothstep( 0.0, 0.3, position.x ) * looks.z;
    transformed.y = 2.85 - 0.5 * looks.z + position.y * looks.z - position.x * position.x * 0.16;
  }
  transformed.xz += vec2( sway, cos( lifeTime * 1.3 + looks.w * 20.0 ) ) * 0.13 * ( transformed.y - 1.0 );
  transformed = spot.xyz + transformed * grown;
  vFlagAt = vec3( ( looks.x + 0.02 + uv.x * 0.96 ) / 15.0, 1.0 - ( looks.y + 0.02 + ( 1.0 - uv.y ) * 0.96 ) / 14.0, stick );`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D lifeFlags; varying vec3 vFlagAt;`)
        .replace('#include <map_fragment>', 'diffuseColor.rgb = vFlagAt.z > 0.5 ? vec3( 0.35 ) : texture2D( lifeFlags, vFlagAt.xy ).rgb * 0.85;');
    };
    material.addEventListener('dispose', () => flags.dispose());
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    parts.push(mesh);
  }

  /* ---------- Helikopter siaran TV ---------- */
  const heli = new THREE.Group();
  const paint = (hex: number) => new THREE.MeshLambertMaterial({ color: hex });
  const white = paint(0xd8dbe0), dark = paint(0x101318), red = paint(0xb01018);
  const shapes = new Map<any, any[]>();
  const part = (geometry: any, material: any, x: number, y: number, z: number) => {
    const list = shapes.get(material) ?? [];
    list.push(geometry.translate(x, y, z));
    shapes.set(material, list);
  };
  // Satu bahan = satu gambar.
  const assemble = (parent: any) => {
    shapes.forEach((list, material) => {
      parent.add(new THREE.Mesh(kit.merge(list), material));
      list.forEach(geometry => geometry.dispose());
    });
    shapes.clear();
  };
  part(new THREE.SphereGeometry(1, 20, 14).scale(1.05, 1.15, 2.3), white, 0, 0, 0);
  part(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62).rotateX(Math.PI * 0.5).scale(0.98, 1.02, 1.5), dark, 0, 0.16, 0.93);
  part(new THREE.CylinderGeometry(0.36, 0.14, 5.2, 10).rotateX(-Math.PI / 2), white, 0, 0.35, -4.2);
  part(new THREE.BoxGeometry(0.08, 1.5, 0.75), red, 0, 0.85, -6.6);
  part(new THREE.BoxGeometry(1.7, 0.06, 0.45), red, 0, 0.4, -5.9);
  part(new THREE.CylinderGeometry(0.3, 0.45, 0.7, 10), dark, 0, 1.3, -0.2);
  part(new THREE.SphereGeometry(0.34, 12, 10), dark, 0, -1.2, 1.7);
  for (const side of [-1, 1]) {
    part(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 6).rotateX(Math.PI / 2), dark, side * 1.05, -1.65, 0.1);
    for (const z of [-0.8, 0.9]) part(new THREE.CylinderGeometry(0.045, 0.045, 1.1, 6).rotateZ(side * 0.6), dark, side * 0.78, -1.2, z);
  }
  assemble(heli);
  const rotor = new THREE.Group(), tail = new THREE.Group();
  rotor.position.set(0, 1.72, -0.2);
  tail.position.set(0.18, 0.95, -6.7);
  heli.add(rotor, tail);
  for (let k = 0; k < 4; k++) part(new THREE.BoxGeometry(5.2, 0.03, 0.26).translate(2.6, 0, 0).rotateY((k * Math.PI) / 2), dark, 0, 0, 0);
  assemble(rotor);
  for (let k = 0; k < 2; k++) part(new THREE.BoxGeometry(0.03, 1.7, 0.16).rotateX((k * Math.PI) / 2), dark, 0, 0, 0);
  assemble(tail);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2010, toneMapped: false }));
  beacon.position.set(0, -1.2, -0.6);
  heli.add(beacon);
  heli.rotation.order = 'YXZ';
  scene.add(heli);
  parts.push(heli);

  /* ---------- Burung ---------- */
  const flock = options.rain || options.night ? 0 : 18;
  let birds: any = null;
  const nest = { value: new THREE.Vector3() };
  if (flock) {
    const geometry = new THREE.InstancedBufferGeometry();
    // Badan dan dua sayap; sayapnya mengepak di shader (makin ke ujung makin jauh).
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.32, -0.06, 0, -0.1, 0.06, 0, -0.1, 0.06, 0, -0.1, -0.06, 0, -0.1, 0, 0, -0.36,
      0.03, 0, 0.12, 0.03, 0, -0.1, 0.62, 0, -0.08, -0.03, 0, 0.12, -0.62, 0, -0.08, -0.03, 0, -0.1,
    ], 3));
    const spots = new Float32Array(flock * 4);
    for (let i = 0; i < flock; i++) spots.set([(random() - 0.5) * 26, (random() - 0.5) * 9, (random() - 0.5) * 26 + (i % 2) * 60, random()], i * 4);
    geometry.setAttribute('spot', new THREE.InstancedBufferAttribute(spots, 4));
    geometry.instanceCount = flock;
    const material = new THREE.MeshBasicMaterial({ color: 0x15171a, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader: any) => {
      Object.assign(shader.uniforms, { lifeTime: time, lifeNest: nest });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 spot; uniform float lifeTime; uniform vec3 lifeNest;')
        .replace('#include <begin_vertex>', `
  float ring = lifeTime * 0.22 + spot.w * 0.5, glide = smoothstep( -0.2, 0.5, sin( lifeTime * 0.6 + spot.w * 20.0 ) );
  vec3 transformed = position * 1.25;
  transformed.y += abs( position.x ) * ( 0.15 + sin( lifeTime * 11.0 + spot.w * 50.0 ) * 0.75 * glide );
  float r = 48.0 + spot.x, cs = cos( ring ), sn = sin( ring );
  transformed = vec3( transformed.x * cs - transformed.z * sn, transformed.y, transformed.x * sn + transformed.z * cs );
  transformed += lifeNest + vec3( cs * r + spot.z * 0.4, spot.y + sin( lifeTime * 0.5 + spot.w * 9.0 ) * 2.0, sn * r );`);
    };
    birds = new THREE.Mesh(geometry, material);
    birds.frustumCulled = false;
    scene.add(birds);
    parts.push(birds);
  }

  let heading = 0, placed = false;
  const goal = new THREE.Vector3();
  return {
    /** Semua bendanya: penonton, bendera, helikopter, burung. */
    /** Jarak penonton dan bendera terlihat (m). */
    far,
    parts,
    /** Jumlah penonton yang digambar. */
    people,
    /** at = mobil pemain, s = posisinya di lintasan (m), v = lajunya (m/s). */
    update(dt: number, at: any, s: number, v: number) {
      time.value += dt;
      star.value.copy(at);
      // Terbang di atas lintasan sedikit di depan pemain, jadi tidak pernah menembus gedung atau bukit.
      const ahead = course.at(s + 150 + Math.sin(time.value * 0.11) * 55, Math.sin(time.value * 0.17) * 16);
      goal.set(ahead.x, ahead.y + 46 + Math.sin(time.value * 0.23) * 7, ahead.z);
      const jump = !placed || heli.position.distanceTo(goal) > 260;
      const fromX = heli.position.x, fromZ = heli.position.z;
      heli.position.lerp(goal, jump ? 1 : 1 - Math.exp(-dt * 0.9));
      placed = true;
      const moved = Math.hypot(heli.position.x - fromX, heli.position.z - fromZ);
      const aim = jump || moved < dt * 4 ? ahead.heading : Math.atan2(heli.position.x - fromX, heli.position.z - fromZ);
      const swing = Math.atan2(Math.sin(aim - heading), Math.cos(aim - heading));
      heading += jump ? swing : swing * (1 - Math.exp(-dt * 1.4));
      heli.rotation.set(0.05 + Math.min(0.2, Math.abs(v) * 0.003), heading, -Math.max(-0.3, Math.min(0.3, swing * 0.5)));
      rotor.rotation.y += dt * 38;
      tail.rotation.x += dt * 60;
      beacon.visible = (time.value * 1.1) % 1 < 0.12;
      if (birds) {
        const sky = course.at(s + 190, 0);
        if (jump) nest.value.set(sky.x, sky.y + 34, sky.z);
        // Kawanan burung berputar di tempatnya, lalu pindah ke depan setelah jauh tertinggal.
        else if (Math.hypot(nest.value.x - at.x, nest.value.z - at.z) > 330) nest.value.set(sky.x, sky.y + 30 + ((s * 0.37) % 18), sky.z);
      }
    },
  };
}
