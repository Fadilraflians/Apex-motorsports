/* Kaca spion yang sungguh melihat ke belakang (kamera POV): satu kamera di buritan mobil pemain menggambar jalan di
   belakang ke tekstur kecil, lalu tiap kaca memperlihatkan bagiannya masing-masing, terbalik kiri-kanan seperti cermin. */
import { MIRRORS, type MirrorShape } from './mirror-data';

/** Setengah bidang pandang kamera belakang (tangen): cukup untuk ketiga kaca. */
const WIDE = 0.4, TALL = 0.16, TILT = 0.04;
/** Bagian yang dilihat kaca samping dan kaca tengah: arah pusat dan setengah lebarnya (tangen). */
const SIDE = { aim: 0.17, half: 0.2 }, CENTRE = { aim: 0, half: 0.3 };

const VERTEX = `
attribute float rim; varying vec2 vUv; varying float vRim;
void main() { vUv = uv; vRim = rim; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Warna di tekstur sudah jadi (tone mapping dan sRGB), jadi langsung ditulis. Tepi kaca sedikit gelap, kacanya agak kebiruan.
const FRAGMENT = `
uniform sampler2D view; varying vec2 vUv; varying float vRim;
void main() {
  vec3 c = texture2D(view, clamp(vUv, 0.002, 0.998)).rgb * vec3(0.93, 0.97, 1.0);
  gl_FragColor = vec4(c * (1.0 - 0.75 * smoothstep(0.93, 1.0, vRim)), 1.0);
}`;

const OUTLINE = 36;
// Kotak bersudut tumpul untuk spion yang dipasang di atap.
const ROUNDED = Array.from({ length: OUTLINE }, (_, k) => {
  const a = (k / OUTLINE) * Math.PI * 2;
  return (Math.abs(Math.cos(a)) ** 6 + Math.abs(Math.sin(a)) ** 6) ** (-1 / 6);
});

export type MirrorOptions = {
  /** Berkas mobil pemain. */ file: string;
  /** Satuan grup per satuan data (panjang mobil / 4). */ unit: number;
  /** Lebar tekstur. */ width: number;
  /** Mata pengemudi (ruang grup). */ eye: any;
  /** Mesh kabin, untuk mencari atap tempat spion digantung. */ solid: any[];
  /** Disembunyikan dari kaca: rumput 3D dan sejenisnya. */ hide: () => any[];
};

/** Tanpa spion di model dan tanpa atap untuk menggantungnya: null. */
export function createMirrors(THREE: any, renderer: any, scene: any, group: any, options: MirrorOptions) {
  const data = MIRRORS[options.file];
  if (!data) return null;
  const { unit, eye } = options;
  const target = new THREE.WebGLRenderTarget(options.width, Math.round((options.width * TALL) / WIDE), {
    generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  // Digambar seperti ke kanvas, jadi memakai program shader yang sama dengan adegan utama.
  target.texture.colorSpace = THREE.SRGBColorSpace;
  target.texture.internalFormat = 'RGBA8';
  target.isXRRenderTarget = true;
  const material = new THREE.ShaderMaterial({
    uniforms: { view: { value: target.texture } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, toneMapped: false,
  });
  const frame = new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.45, metalness: 0.3 });
  const glasses = new THREE.Group();
  glasses.name = 'mirrors';
  glasses.visible = false;
  group.add(glasses);
  const made: any[] = [];
  /** Tangen arah ke tepi luar kaca samping yang terdekat dengan pandangan lurus ke depan. */
  let reach = 0;

  /** Kaca di ruang grup: pusat, arah hadap, lebar, tinggi, dan jari-jari tepinya terhadap setengah ukuran. */
  const glass = (at: any, facing: any, width: number, height: number, outline: number[], part: typeof SIDE) => {
    const across = new THREE.Vector3(-facing.z, 0, facing.x).normalize();
    const up = new THREE.Vector3().crossVectors(across, facing);
    if (up.y < 0) up.negate();
    const position: number[] = [], uv: number[] = [], rim: number[] = [], index: number[] = [];
    const put = (u: number, v: number, edge: number) => {
      const x = (u * width) / 2, y = (v * height) / 2;
      position.push(at.x + across.x * x + up.x * y, at.y + across.y * x + up.y * y, at.z + across.z * x + up.z * y);
      // Sumbu mendatar kaca mengarah ke kiri mobil, dan di gambar kamera belakang kiri mobil ada di kanan: hasilnya terbalik seperti cermin.
      uv.push(0.5 + (part.aim + u * part.half) / (2 * WIDE), 0.5 + ((v * part.half * height) / width) / (2 * TALL));
      rim.push(edge);
    };
    put(0, 0, 0);
    outline.forEach((r, k) => {
      const a = (k / outline.length) * Math.PI * 2;
      put(Math.cos(a) * r, Math.sin(a) * r, 1);
      index.push(0, k + 1, ((k + 1) % outline.length) + 1);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1));
    geometry.setIndex(index);
    made.push(geometry);
    glasses.add(new THREE.Mesh(geometry, material));
    return { across, up };
  };
  /** flip = kaca kanan, cerminan kaca kiri. */
  const measured = (shape: MirrorShape, flip: boolean, part: typeof SIDE) => {
    const [x, y, z, nx, ny, nz, width, height, bulge, edge] = shape;
    const side = flip ? -1 : 1;
    const facing = new THREE.Vector3(nx * side, ny, nz).normalize();
    // Sedikit di depan kaca aslinya, melewati lengkungnya.
    const at = new THREE.Vector3(x * side, y, z).addScaledVector(facing, bulge + 0.0015).multiplyScalar(unit);
    const radius = Array.from(edge, letter => (letter.charCodeAt(0) - 48) / 50);
    const outline = flip ? radius.map((_, k) => radius[(OUTLINE / 2 - k + OUTLINE) % OUTLINE]) : radius;
    glass(at, facing, width * unit, height * unit, outline, { aim: part.aim * side, half: part.half });
  };
  if (data.side) {
    const [x, , z, , , , width] = data.side;
    reach = (x * unit + width * unit * 0.5 - eye.x) / Math.max(0.01, z * unit - width * unit * 0.2 - eye.z);
    measured(data.side, false, SIDE);
    measured(data.side, true, SIDE);
  }
  if (data.centre) measured(data.centre, false, CENTRE);
  if (data.hang) {
    const at = new THREE.Vector3(...data.hang).multiplyScalar(unit);
    // Turun sampai tidak tertutup atap atau tiang, dilihat dari mata pengemudi.
    group.updateMatrixWorld(true);
    const start = group.localToWorld(eye.clone());
    const hidden = (x: number, y: number) => {
      const way = group.localToWorld(at.clone().add(new THREE.Vector3(x * unit, y * unit, 0))).sub(start);
      return new THREE.Raycaster(start, way.clone().normalize(), 0.05, way.length() + 0.03 * unit).intersectObjects(options.solid, false).length > 0;
    };
    for (let i = 0; i < 16 && [-0.09, 0, 0.09].some(x => hidden(x, 0.032) || hidden(x, -0.02)); i++) at.y -= 0.01 * unit;
    const facing = eye.clone().sub(at).normalize().multiplyScalar(0.5).add(new THREE.Vector3(0, 0, -0.5)).normalize();
    const width = 0.17 * unit, height = 0.042 * unit;
    const { across, up } = glass(at, facing, width, height, ROUNDED, CENTRE);
    const box = new THREE.BoxGeometry(width * 1.07, height * 1.2, 0.014 * unit);
    const housing = new THREE.Mesh(box, frame);
    housing.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, new THREE.Vector3().crossVectors(across, up)));
    housing.position.copy(at).addScaledVector(facing, -0.009 * unit);
    glasses.add(housing);
    made.push(box);
    // Tangkai sampai ke atap.
    const from = group.localToWorld(at.clone());
    const roof = new THREE.Raycaster(from, new THREE.Vector3(0, 1, 0).transformDirection(group.matrixWorld), 0.01, 0.5 * unit)
      .intersectObjects(options.solid, false)[0]?.distance ?? 0.06 * unit;
    const rod = new THREE.CylinderGeometry(0.005 * unit, 0.005 * unit, roof, 8);
    const stalk = new THREE.Mesh(rod, frame);
    stalk.position.copy(housing.position);
    stalk.position.y += roof / 2;
    glasses.add(stalk);
    made.push(rod);
  }

  const camera = new THREE.PerspectiveCamera((Math.atan(TALL) * 360) / Math.PI, WIDE / TALL, 0.3, 2200);
  const local = new THREE.Vector3(), ahead = new THREE.Vector3();
  const tail = unit * 2; // buritan mobil
  let on = false;
  return {
    get on() { return on; },
    /** 0 bila kacanya terlalu ke samping untuk dimuat di layar. */
    reach: reach < 1.75 ? reach : 0,
    show(value: boolean) { on = glasses.visible = value; },
    /** Dipanggil sesudah adegan utama digambar: letak semua benda sudah dihitung, tidak diulang di sini. */
    render() {
      group.localToWorld(local.set(0, 1.05, -tail));
      group.localToWorld(ahead.set(0, 1.05 - TILT * 10, -tail - 10));
      camera.position.copy(local);
      camera.up.set(0, 1, 0).applyQuaternion(group.quaternion);
      camera.lookAt(ahead);
      camera.updateMatrixWorld();
      const away = [group, ...options.hide()].filter((object: any) => object?.visible);
      away.forEach((object: any) => { object.visible = false; });
      const before = renderer.getRenderTarget(), auto = scene.matrixWorldAutoUpdate;
      scene.matrixWorldAutoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(before);
      scene.matrixWorldAutoUpdate = auto;
      away.forEach((object: any) => { object.visible = true; });
    },
    dispose() {
      target.dispose();
      material.dispose();
      frame.dispose();
      made.forEach(geometry => geometry.dispose());
    },
  };
}
export type Mirrors = NonNullable<ReturnType<typeof createMirrors>>;
