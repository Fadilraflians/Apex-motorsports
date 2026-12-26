export type Track = { id: number; name: string; country: string; region: string; length: string; turns: number; laps: number; difficulty: string; weather: string; tag: string; description: string };

export const tracks: Track[] = [
  { id: 1, name: 'Circuit of the Americas', country: 'AMERIKA SERIKAT', region: 'Austin · Texas', length: '5.51 km', turns: 20, laps: 3, difficulty: 'AHLI', weather: 'CERAH', tag: 'GRAND PRIX', description: 'Lintasan Austin dengan tanjakan menuju tikungan pertama dan sektor teknis yang mengalir.' },
  { id: 2, name: 'Albert Park Circuit', country: 'AUSTRALIA', region: 'Melbourne · Victoria', length: '5.30 km', turns: 16, laps: 3, difficulty: 'AHLI', weather: 'CERAH', tag: 'SEMI-STREET', description: 'Sirkuit semi-jalan raya mengelilingi danau Albert Park, cepat dan mengalir dengan tembok yang dekat.' },
  { id: 3, name: 'Circuit de Barcelona-Catalunya', country: 'SPANYOL', region: 'Montmeló · Barcelona', length: '4.66 km', turns: 16, laps: 3, difficulty: 'AHLI', weather: 'CERAH', tag: 'GRAND PRIX', description: 'Kombinasi tikungan cepat dan teknis di lintasan Catalunya.' },
  { id: 4, name: 'Bugatti Circuit', country: 'PRANCIS', region: 'Le Mans · Pays de la Loire', length: '4.19 km', turns: 11, laps: 3, difficulty: 'PRO', weather: 'BERAWAN', tag: 'LE MANS', description: 'Lintasan permanen Le Mans dengan chicane, tikungan rapat, dan tribun besar.' },
  { id: 5, name: 'Shanghai International Circuit', country: 'TIONGKOK', region: 'Jiading · Shanghai', length: '5.45 km', turns: 16, laps: 3, difficulty: 'AHLI', weather: 'BERAWAN', tag: 'GRAND PRIX', description: 'Sirkuit Shanghai dengan tikungan siput panjang di awal lap dan lintasan lurus belakang lebih dari satu kilometer.' },
  { id: 6, name: 'Spa-Francorchamps 2022', country: 'BELGIA', region: 'Stavelot · Ardennes', length: '7.00 km', turns: 19, laps: 3, difficulty: 'LEGENDA', weather: 'BERAWAN', tag: 'ARDENNES', description: 'Tata lintasan Spa era modern dengan perubahan elevasi dan rangkaian tikungan cepat.' },
  { id: 7, name: 'Hungaroring', country: 'HUNGARIA', region: 'Mogyoród · Budapest', length: '4.38 km', turns: 14, laps: 3, difficulty: 'AHLI', weather: 'CERAH', tag: 'GRAND PRIX', description: 'Sirkuit berliku di lembah dekat Budapest dengan sedikit lintasan lurus panjang.' },
  { id: 8, name: 'Marina Bay Street Circuit', country: 'SINGAPURA', region: 'Marina Bay · Singapura', length: '5.06 km', turns: 23, laps: 3, difficulty: 'EKSTREM', weather: 'MALAM', tag: 'NIGHT RACE', description: 'Sirkuit jalan raya di tengah kota Singapura: tikungan rapat, tembok beton, dan seksi di bawah tribun The Float.' },
  { id: 9, name: 'Nürburgring GP 2022', country: 'JERMAN', region: 'Nürburg · Eifel', length: '5.15 km', turns: 17, laps: 3, difficulty: 'AHLI', weather: 'BERAWAN', tag: 'EIFEL', description: 'Model tata arena Nürburgring versi 2022, dikelilingi suasana hutan Eifel.' },
  { id: 10, name: 'Silverstone Circuit', country: 'INGGRIS', region: 'Silverstone · Northamptonshire', length: '5.89 km', turns: 18, laps: 3, difficulty: 'AHLI', weather: 'BERAWAN', tag: 'HOME OF BRITISH RACING', description: 'Sirkuit cepat Inggris dengan rangkaian Maggotts-Becketts dan lintasan lurus Hangar.' },
];

/** Pilihan balapan yang bisa diatur pemain di race brief. */
export const LAP_CHOICES = [1, 2, 3, 5, 8, 10] as const;
export const RACER_CHOICES = [2, 4, 6, 8, 12, 16, 20] as const;
export const WEATHERS = [
  { id: 'CERAH', label: 'Cerah' },
  { id: 'BERAWAN', label: 'Berawan' },
  { id: 'SENJA', label: 'Senja' },
  { id: 'HUJAN', label: 'Hujan' },
  { id: 'MALAM', label: 'Malam' },
] as const;
/** `rival`: tambahan skill lawan (pemain 0.97; lawan normal 0.915-0.965). */
export const DIFFICULTIES = [
  { id: 'MUDAH', label: 'Mudah', rival: -0.07, note: 'Lawan santai, cocok untuk belajar sirkuit.' },
  { id: 'NORMAL', label: 'Normal', rival: 0, note: 'Lawan seimbang.' },
  { id: 'SULIT', label: 'Sulit', rival: 0.025, note: 'Lawan hampir secepat kamu.' },
  { id: 'LEGENDA', label: 'Legenda', rival: 0.045, note: 'Lawan lebih cepat: butuh balapan sempurna.' },
] as const;
export type Difficulty = (typeof DIFFICULTIES)[number]['id'];
export const difficultyById = (id: string) => DIFFICULTIES.find(item => item.id === id) ?? DIFFICULTIES[1];

export const difficultyLevel: Record<string, number> = { PRO: 2, AHLI: 3, EKSTREM: 4, LEGENDA: 5 };

export const weatherIcon = (weather: string) =>
  weather.includes('HUJAN') ? '☂' : weather === 'CERAH' ? '☀' : weather === 'MALAM' ? '☾' : weather === 'SENJA' ? '◒' : '☁';

export const paintColors = [
  { name: 'Rosso', value: '#d1121f' },
  { name: 'Perak', value: '#c9ccd1' },
  { name: 'Biru', value: '#0f5fc4' },
  { name: 'Emas', value: '#e2a017' },
  { name: 'Hitam', value: '#15171c' },
  { name: 'Hijau', value: '#2f8f5f' },
];

const rawCars = [
  '1962_ferrari_250_gto','2012_koenigsegg_agera_r','2013_ferrari_458_spider','2014_ferrari_laferrari','2014_koenigsegg_one-1','2014_mclaren_p1_gtr_concept','2015_mclaren_650s_gt3','2016_bugatti_chiron','2016_mclaren_mp4-x','2018_ferrari_fxx-k_evo','2018_mclaren_720s_silverstone_aero_by_vorsteiner','2019_bugatti_divo','2019_bugatti_la_voiture_noire','2019_ferrari_488_pista','2019_lamborghini_sc18_alston','2019_mclaren_600lt','2019_mclaren_720s_gt3','2019_mclaren_senna','2020_bugatti_centodieci','2020_ferrari_sf90_stradale','2020_lamborghini_sian_fkp_37','2020_mclaren_senna_gtr','2021_bugatti_chiron_super_sport_300','2021_koenigsegg_jesko_absolut','2023_ferrari_sf90_xx_stradale','2023_koenigsegg_jesko_attack','2023_koenigsegg_regera_0-400-0_world_record','2025_bugatti_bolide','2025_mclaren_w1',
  '2015_ferrari_fxx_k','amg_w14_s1__www.vecarz.com','aston_martin_f1_amr23_2023','f1_2021_mclaren_mcl35m','scuderia_ferrari_f1_sf23_2023',
  '2022__mercedes-amg_one_livery_thx_1.2k',
  '1994_toyota_supra_mk_iv_bomex_fast__furious','2022_devel_sixteen','2024__peugeot_9x8_evo','mazda_lm_vision__www.vecarz.com','499p','alpine_a424','bmw_m_hybrid_v8',
  '2009_aston_martin_lmp1','2023_cadillac_v-series_r','2022_lamborghini_countach_lpi800','2017_lamborghini_terzo_millennio','lamborghini_gt_vision',
];
// Penulisan nama model yang tidak bisa ditebak dari nama file.
const spelling: Record<string, string> = {
  gto: 'GTO', gt3: 'GT3', gtr: 'GTR', fkp: 'FKP', xx: 'XX', fxx: 'FXX', mclaren: 'McLaren', laferrari: 'LaFerrari',
  sc18: 'SC18', sf90: 'SF90', 'fxx-k': 'FXX-K', 'mp4-x': 'MP4-X', '600lt': '600LT', '720s': '720S',
  '650s': '650S', 'one-1': 'One:1', '0-400-0': '0–400–0',
};
const brandName = (slug: string) =>
  slug.split('_').slice(1).map(s => spelling[s] ?? s[0].toUpperCase() + s.slice(1)).join(' ');
const carOverrides: Record<string, { name: string; year: string; brand: string; category: string }> = {
  '2015_ferrari_fxx_k': { name: 'Ferrari FXX K', year: '2015', brand: 'FERRARI', category: 'TRACK' },
  'amg_w14_s1__www.vecarz.com': { name: 'Mercedes-AMG W14', year: '2023', brand: 'MERCEDES-AMG', category: 'TRACK' },
  'aston_martin_f1_amr23_2023': { name: 'Aston Martin AMR23', year: '2023', brand: 'ASTON MARTIN', category: 'TRACK' },
  'f1_2021_mclaren_mcl35m': { name: 'McLaren MCL35M', year: '2021', brand: 'MCLAREN', category: 'TRACK' },
  'scuderia_ferrari_f1_sf23_2023': { name: 'Ferrari SF-23', year: '2023', brand: 'FERRARI', category: 'TRACK' },
  '2022__mercedes-amg_one_livery_thx_1.2k': { name: 'Mercedes-AMG ONE', year: '2022', brand: 'MERCEDES-AMG', category: 'HYPERCAR' },
  '1994_toyota_supra_mk_iv_bomex_fast__furious': { name: 'Toyota Supra MK IV', year: '1994', brand: 'TOYOTA', category: 'CLASSIC' },
  '2022_devel_sixteen': { name: 'Devel Sixteen', year: '2022', brand: 'DEVEL', category: 'HYPERCAR' },
  '2024__peugeot_9x8_evo': { name: 'Peugeot 9X8 Evo', year: '2024', brand: 'PEUGEOT', category: 'TRACK' },
  'mazda_lm_vision__www.vecarz.com': { name: 'Mazda LM55 Vision GT', year: '2021', brand: 'MAZDA', category: 'TRACK' },
  '499p': { name: 'Ferrari 499P', year: '2023', brand: 'FERRARI', category: 'TRACK' },
  'alpine_a424': { name: 'Alpine A424', year: '2024', brand: 'ALPINE', category: 'TRACK' },
  'bmw_m_hybrid_v8': { name: 'BMW M Hybrid V8', year: '2023', brand: 'BMW', category: 'TRACK' },
  '2009_aston_martin_lmp1': { name: 'Lola-Aston Martin B09/60', year: '2009', brand: 'ASTON MARTIN', category: 'TRACK' },
  '2023_cadillac_v-series_r': { name: 'Cadillac V-Series.R', year: '2023', brand: 'CADILLAC', category: 'TRACK' },
  '2022_lamborghini_countach_lpi800': { name: 'Lamborghini Countach LPI 800-4', year: '2022', brand: 'LAMBORGHINI', category: 'HYPERCAR' },
  '2017_lamborghini_terzo_millennio': { name: 'Lamborghini Terzo Millennio', year: '2017', brand: 'LAMBORGHINI', category: 'HYPERCAR' },
  'lamborghini_gt_vision': { name: 'Lamborghini V12 Vision GT', year: '2019', brand: 'LAMBORGHINI', category: 'TRACK' },
};
// Naikkan angka versi setiap kali isi public/thumbs berubah, agar foto lama di browser tidak dipakai.
export const thumbUrl = (slug: string) => `/thumbs/${slug}.webp?v=2`;
export const cars = rawCars.map((slug, i) => ({
  slug,
  file: `${slug}.glb`,
  thumb: thumbUrl(slug),
  name: carOverrides[slug]?.name ?? brandName(slug),
  year: carOverrides[slug]?.year ?? slug.slice(0, 4),
  brand: carOverrides[slug]?.brand ?? slug.split('_')[1].toUpperCase(),
  category: carOverrides[slug]?.category ?? (/gt3|gtr|bolide|attack|fxx|mp4-x/i.test(slug) ? 'TRACK' : i === 0 ? 'CLASSIC' : 'HYPERCAR'),
  // Nilai permainan, bukan data pabrikan.
  stats: { speed: 84 + (i % 15), acceleration: 77 + (i % 20), handling: 72 + (i % 22) },
}));

export const categories = ['SEMUA', 'HYPERCAR', 'TRACK', 'CLASSIC'];
export const brands = ['SEMUA', ...Array.from(new Set(cars.map(car => car.brand))).sort()];
