/* Lima pilihan driver. Semua memakai model "Mobil Sport/driver" (public/models/race-driver-seated.glb)
   dengan livery berbeda (scripts/build_driver_variants.py) dan postur berbeda; driver putri memakai
   kuncir rambut yang keluar dari bawah helm. Nama dan nomor adalah tokoh fiksi permainan. */

export type Driver = {
  id: string;
  name: string;
  /** Nama singkat untuk HUD dan hasil balapan. */
  short: string;
  gender: 'putra' | 'putri';
  nation: string;
  number: number;
  livery: string;
  style: string;
  bio: string;
  /** Warna utama baju, aksen, dan sarung tangan (sama dengan build_driver_variants.py). */
  suit: string;
  accent: string;
  glove: string;
  /** Warna rambut kuncir (hanya driver putri). */
  hair?: string;
  /** Skala lebar bahu dan tinggi badan terhadap model asli. */
  build: { width: number; height: number };
  /** null: tekstur asli model. */
  textures: string | null;
};

export const drivers: Driver[] = [
  {
    id: 'rosso', name: 'Marco Valen', short: 'M. Valen', gender: 'putra', nation: 'ITA', number: 16,
    livery: 'Rosso Corsa', style: 'Agresif di pengereman',
    bio: 'Juara karting Eropa yang dikenal berani menyalip di ujung pengereman.',
    suit: '#d0121f', accent: '#f4f4f4', glove: '#1b2c6b', build: { width: 1, height: 1 }, textures: null,
  },
  {
    id: 'azzurro', name: 'Sienna Hart', short: 'S. Hart', gender: 'putri', nation: 'GBR', number: 7,
    livery: 'Azzurro', style: 'Mulus dan konsisten',
    bio: 'Pembalap putri dengan catatan lap paling konsisten di grid, tenang di bawah tekanan.',
    suit: '#2f6fe6', accent: '#f4f4f4', glove: '#0c1a3c', hair: '#c99a55', build: { width: 0.9, height: 0.95 }, textures: 'azzurro',
  },
  {
    id: 'merah-putih', name: 'Arya Pratama', short: 'A. Pratama', gender: 'putra', nation: 'INA', number: 21,
    livery: 'Merah Putih', style: 'Raja tikungan cepat',
    bio: 'Bintang muda dari Sentul yang paling kuat di tikungan berkecepatan tinggi.',
    suit: '#f1f1f3', accent: '#d3122c', glove: '#d3122c', build: { width: 1, height: 1 }, textures: 'merah-putih',
  },
  {
    id: 'magenta', name: 'Mei Lin', short: 'M. Lin', gender: 'putri', nation: 'SGP', number: 88,
    livery: 'Magenta Night', style: 'Spesialis balapan malam',
    bio: 'Tumbuh di sirkuit jalan raya; tajam di tembok sempit dan lintasan malam.',
    suit: '#d81b72', accent: '#ffd9ea', glove: '#1a1016', hair: '#17110e', build: { width: 0.88, height: 0.93 }, textures: 'magenta',
  },
  {
    id: 'smeraldo', name: 'Daniel Okafor', short: 'D. Okafor', gender: 'putra', nation: 'NGA', number: 9,
    livery: 'Smeraldo & Oro', style: 'Ahli strategi ban',
    bio: 'Insinyur yang menjadi pembalap: hemat ban dan kuat di lap-lap terakhir.',
    suit: '#0f7048', accent: '#d7b472', glove: '#0b2a1d', build: { width: 1.04, height: 1.02 }, textures: 'smeraldo',
  },
];

export const defaultDriver = drivers[0];
export const driverById = (id: string | null | undefined) => drivers.find(driver => driver.id === id) ?? defaultDriver;
