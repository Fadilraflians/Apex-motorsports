/* Karakter suara mesin tiap mobil. Loop dasarnya dari ElevenLabs (scripts/build_engine_loops.py). */

export type EngineSound = {
  /** Loop utama dan loop langsam di public/audio/engines. */
  loop: string;
  idle: 'idle-race' | 'idle-road';
  /** Nada dasar loop utama dalam Hz (diukur dari berkasnya), untuk lapisan harmonik sintetis. */
  hz: number;
  /** Nada loop utama saat putaran langsam dan saat putaran maksimum (1 = nada asli rekaman). */
  low: number;
  high: number;
  /** Nada loop langsam. */
  idlePitch: number;
  /** Penguat nada rendah (dB): makin besar makin berat. */
  bass: number;
  /** Penonjolan serak di sekitar frekuensi `tone` (Hz), sebesar `bite` (dB). */
  tone: number;
  bite: number;
  /** Batas kecerahan knalpot saat gas penuh (Hz). */
  bright: number;
  volume: number;
  /** Turbo 0..1: desis saat tekanan naik dan bunyi katup buang saat gas dilepas (0 = tanpa turbo). */
  turbo: number;
  /** Letupan dan api knalpot 0..1 saat mengerem dari putaran tinggi; hanya dipakai mobil F1 (lib/race/exhaust.ts). */
  pops: number;
  /** Seberapa tebal lapisan harmonik sintetis 0..1 (dengung mekanis yang mengikuti rpm). */
  growl: number;
  /** Mesin sintetis: rpm langsam dan garis merah mesin aslinya. */
  idleRpm?: number;
  redline?: number;
  /** Kekasaran antar-silinder 0..0.4, ketajaman ledakan (1 = normal), saturasi knalpot. */
  rough?: number;
  edge?: number;
  drive?: number;
};

/** Sifat bawaan tiap jenis loop: nada dasar terukur, turbo, letupan, dan dengung.
 *  tune = pengali low/high bila loop dibuat ulang dengan nada dasar lain, agar nada mobilnya tetap sama. */
const families: Record<string, { hz: number; turbo: number; pops: number; growl: number; tune?: number }> = {
  'classic-v12': { hz: 174, turbo: 0, pops: 0.75, growl: 0.55 },
  v12: { hz: 232, turbo: 0, pops: 0.7, growl: 0.5 },
  'flatplane-v8': { hz: 232, turbo: 0, pops: 0.65, growl: 0.45 },
  // Loop baru tanpa perpindahan gigi di dalamnya (308 Hz; loop lama 280 Hz).
  'twin-turbo-v8': { hz: 308, turbo: 0.6, pops: 0.55, growl: 0.45, tune: 280 / 308 },
  'koenigsegg-v8': { hz: 137, turbo: 0.9, pops: 0.7, growl: 0.65 },
  w16: { hz: 84, turbo: 1, pops: 0.4, growl: 0.75 },
  f1: { hz: 289, turbo: 0.45, pops: 0.6, growl: 0.35 },
};

const sound = (
  loop: string, low: number, high: number, idlePitch: number,
  bass: number, tone: number, bite: number, bright: number, volume = 1,
  idle: EngineSound['idle'] = 'idle-road',
  extra: Partial<Pick<EngineSound, 'turbo' | 'pops' | 'growl'>> = {},
): EngineSound => {
  const { tune = 1, ...family } = families[loop];
  return { loop, idle, low: low * tune, high: high * tune, idlePitch, bass, tone, bite, bright, volume, ...family, ...extra };
};

const sounds: Record<string, EngineSound> = {
  // Ferrari V12 klasik 3.0 (Colombo)
  '1962_ferrari_250_gto': sound('classic-v12', 0.5, 1.5, 1.1, 4, 620, 3, 5200),
  // Ferrari V12 6.3 hybrid: jeritan tinggi sampai 9.000+ rpm
  '2014_ferrari_laferrari': sound('v12', 0.48, 1.62, 1.15, 1, 1250, 4, 9000, 1, 'idle-road', { pops: 0.5 }),
  '2015_ferrari_fxx_k': sound('v12', 0.52, 1.72, 1.2, 0, 1500, 5, 10500, 1.05, 'idle-race', { pops: 0.8 }),
  '2018_ferrari_fxx-k_evo': sound('v12', 0.5, 1.78, 1.25, 0, 1700, 6, 11500, 1.05, 'idle-race', { pops: 0.85 }),
  // Lamborghini V12 6.5: lebih berat dan serak, letupan keras
  '2019_lamborghini_sc18_alston': sound('v12', 0.4, 1.42, 1, 5, 820, 6, 8000, 1.05, 'idle-road', { pops: 1, growl: 0.7 }),
  '2020_lamborghini_sian_fkp_37': sound('v12', 0.43, 1.5, 1.05, 4, 950, 5, 8800, 1.05, 'idle-road', { pops: 0.95, growl: 0.65 }),
  // Ferrari V8 flat-plane: 458 tanpa turbo paling melengking; 488 dan SF90 memakai turbo
  '2013_ferrari_458_spider': sound('flatplane-v8', 0.48, 1.72, 1.2, 0, 1400, 4, 10000),
  '2019_ferrari_488_pista': sound('flatplane-v8', 0.44, 1.5, 1.1, 2, 1050, 3, 8000, 1, 'idle-road', { turbo: 0.6 }),
  '2020_ferrari_sf90_stradale': sound('flatplane-v8', 0.42, 1.42, 1.15, 2, 1200, 2, 7400, 1, 'idle-road', { turbo: 0.55, pops: 0.45 }),
  '2023_ferrari_sf90_xx_stradale': sound('flatplane-v8', 0.46, 1.56, 1.2, 1, 1300, 4, 9000, 1.05, 'idle-road', { turbo: 0.6 }),
  // McLaren V8 twin-turbo: dalam dan bulat, desis turbo tipis (bukan siulan tinggi)
  '2014_mclaren_p1_gtr_concept': sound('twin-turbo-v8', 0.4, 1.28, 1.1, 3, 820, 3, 7600, 1, 'idle-race', { pops: 0.65 }),
  '2015_mclaren_650s_gt3': sound('twin-turbo-v8', 0.36, 1.12, 1, 4, 700, 3, 7200, 1.05, 'idle-race', { pops: 0.7 }),
  '2018_mclaren_720s_silverstone_aero_by_vorsteiner': sound('twin-turbo-v8', 0.35, 1.16, 1, 3, 780, 2, 6400),
  '2019_mclaren_600lt': sound('twin-turbo-v8', 0.38, 1.2, 1.05, 3, 900, 3, 7000, 1, 'idle-road', { pops: 0.65 }),
  '2019_mclaren_720s_gt3': sound('twin-turbo-v8', 0.37, 1.18, 1.05, 4, 800, 3, 7600, 1.05, 'idle-race', { pops: 0.7 }),
  '2019_mclaren_senna': sound('twin-turbo-v8', 0.39, 1.24, 1.08, 3, 880, 3, 7400),
  '2020_mclaren_senna_gtr': sound('twin-turbo-v8', 0.41, 1.32, 1.15, 3, 950, 4, 8200, 1.05, 'idle-race', { pops: 0.75 }),
  '2025_mclaren_w1': sound('twin-turbo-v8', 0.4, 1.36, 1.12, 2, 1050, 3, 7800),
  // Koenigsegg V8 twin-turbo 5.0: berat; Jesko memakai poros datar sehingga lebih tinggi
  '2012_koenigsegg_agera_r': sound('koenigsegg-v8', 0.55, 1.9, 0.95, 4, 700, 3, 7000),
  '2014_koenigsegg_one-1': sound('koenigsegg-v8', 0.58, 2, 1, 4, 820, 4, 7800),
  '2023_koenigsegg_regera_0-400-0_world_record': sound('koenigsegg-v8', 0.5, 1.78, 0.9, 5, 600, 2, 6400),
  '2021_koenigsegg_jesko_absolut': sound('koenigsegg-v8', 0.62, 2.2, 1.05, 3, 950, 4, 8600),
  '2023_koenigsegg_jesko_attack': sound('koenigsegg-v8', 0.64, 2.28, 1.1, 3, 1100, 5, 9400, 1.05, 'idle-road', { pops: 0.85 }),
  // Bugatti W16 8.0 quad-turbo: gemuruh rendah, desis turbo yang besar
  '2016_bugatti_chiron': sound('w16', 0.75, 2.3, 0.8, 5, 420, 3, 5600, 1.1),
  '2019_bugatti_divo': sound('w16', 0.78, 2.42, 0.84, 5, 500, 4, 6000, 1.1),
  '2019_bugatti_la_voiture_noire': sound('w16', 0.72, 2.22, 0.78, 6, 380, 2, 5000, 1.1),
  '2020_bugatti_centodieci': sound('w16', 0.8, 2.5, 0.86, 4, 560, 4, 6400, 1.1),
  '2021_bugatti_chiron_super_sport_300': sound('w16', 0.77, 2.55, 0.82, 5, 470, 5, 6600, 1.12),
  '2025_bugatti_bolide': sound('w16', 0.85, 2.8, 0.95, 4, 720, 7, 8400, 1.15, 'idle-race', { pops: 0.55 }),
  // Formula 1 V6 turbo hybrid sampai 12.000+ rpm
  'amg_w14_s1__www.vecarz.com': sound('f1', 0.52, 1.62, 1.3, 0, 1500, 4, 11000, 1, 'idle-race'),
  'aston_martin_f1_amr23_2023': sound('f1', 0.5, 1.57, 1.27, 1, 1350, 4, 10400, 1, 'idle-race'),
  'f1_2021_mclaren_mcl35m': sound('f1', 0.54, 1.67, 1.33, 0, 1650, 5, 11600, 1, 'idle-race'),
  'scuderia_ferrari_f1_sf23_2023': sound('f1', 0.51, 1.72, 1.35, 1, 1900, 6, 12000, 1, 'idle-race'),
  // Mercedes-AMG ONE: mesin F1 V6 1.6 turbo-hybrid di mobil jalan raya, sampai 11.000 rpm
  '2022__mercedes-amg_one_livery_thx_1.2k': sound('f1', 0.5, 1.6, 1.25, 2, 1400, 5, 10500, 1.05, 'idle-race', { turbo: 0.65, pops: 0.5, growl: 0.45 }),
  // Mobil konsep: lebih halus dan elektrik
  '2016_mclaren_mp4-x': sound('f1', 0.6, 1.85, 1.45, -2, 2200, 3, 9000, 0.95, 'idle-race', { pops: 0.35, turbo: 0.2, growl: 0.2 }),
  // Toyota 2JZ-GTE enam silinder segaris twin-turbo: desis turbo besar dan letupan knalpot
  '1994_toyota_supra_mk_iv_bomex_fast__furious': sound('twin-turbo-v8', 0.38, 1.25, 1.05, 2, 1000, 4, 7200, 1, 'idle-road', { turbo: 0.95, pops: 0.85, growl: 0.4 }),
  // Devel Sixteen V16 12.3 quad-turbo: gemuruh paling rendah dan berat
  '2022_devel_sixteen': sound('w16', 0.7, 2.2, 0.76, 6, 380, 3, 5200, 1.15, 'idle-road', { pops: 0.6 }),
  // Prototipe Le Mans hybrid: V6 twin-turbo (Peugeot, Ferrari), V6 turbo (Alpine)
  '2024__peugeot_9x8_evo': sound('f1', 0.46, 1.45, 1.2, 2, 1150, 4, 9000, 1.05, 'idle-race', { turbo: 0.6, pops: 0.4, growl: 0.45 }),
  '499p': sound('f1', 0.48, 1.5, 1.22, 2, 1250, 5, 9500, 1.05, 'idle-race', { turbo: 0.55, pops: 0.5, growl: 0.45 }),
  'alpine_a424': sound('f1', 0.45, 1.42, 1.18, 3, 1050, 4, 8600, 1.05, 'idle-race', { turbo: 0.7, pops: 0.45, growl: 0.5 }),
  // BMW P66/3 V8 4.0 twin-turbo hybrid: dentuman V8 rata-silang yang dalam
  'bmw_m_hybrid_v8': sound('twin-turbo-v8', 0.4, 1.3, 1.1, 4, 850, 4, 8000, 1.05, 'idle-race', { pops: 0.75 }),
  // Aston Martin V12 6.0 (Lola B09/60): raungan V12 balap yang berat
  '2009_aston_martin_lmp1': sound('v12', 0.42, 1.45, 1.05, 4, 800, 5, 8000, 1.05, 'idle-race', { pops: 0.85, growl: 0.65 }),
  // Cadillac V8 5.5 tanpa turbo: dentuman V8 Amerika yang keras
  '2023_cadillac_v-series_r': sound('flatplane-v8', 0.46, 1.62, 1.15, 3, 1100, 5, 9000, 1.1, 'idle-race', { pops: 0.8, growl: 0.6 }),
  // Lamborghini V12 6.5 hybrid dan konsep
  '2022_lamborghini_countach_lpi800': sound('v12', 0.43, 1.5, 1.05, 4, 950, 5, 8800, 1.05, 'idle-road', { pops: 0.95, growl: 0.65 }),
  'lamborghini_gt_vision': sound('v12', 0.5, 1.75, 1.2, 2, 1600, 6, 11000, 1.1, 'idle-race', { pops: 0.9 }),
  // Terzo Millennio: konsep listrik, dengung halus
  '2017_lamborghini_terzo_millennio': sound('f1', 0.62, 1.9, 1.5, -2, 2400, 2, 9000, 0.9, 'idle-race', { pops: 0, turbo: 0.1, growl: 0.15 }),
  // Mazda konsep balap: jeritan tinggi ala mesin rotari
  'mazda_lm_vision__www.vecarz.com': sound('f1', 0.55, 1.8, 1.35, 1, 1800, 6, 11500, 1.05, 'idle-race', { pops: 0.6, turbo: 0.1 }),
};

/* Mesin asli tiap mobil untuk mesin sintetis: [rpm langsam, garis merah, kekasaran, ketajaman, saturasi].
 * Kekasaran tinggi = gemuruh bergetar (V8 besar, mesin balap); ketajaman tinggi = jeritan terang (V12, F1). */
const real: Record<string, [number, number, number, number, number]> = {
  '1962_ferrari_250_gto': [950, 7500, 0.24, 1.05, 1.7],
  '2014_ferrari_laferrari': [1000, 9250, 0.16, 1.25, 1.6],
  '2015_ferrari_fxx_k': [1100, 9200, 0.2, 1.3, 1.8],
  '2018_ferrari_fxx-k_evo': [1100, 9500, 0.22, 1.35, 1.9],
  '2019_lamborghini_sc18_alston': [950, 8500, 0.3, 1.15, 2.1],
  '2020_lamborghini_sian_fkp_37': [950, 8500, 0.28, 1.15, 2],
  '2013_ferrari_458_spider': [1000, 9000, 0.18, 1.3, 1.7],
  '2019_ferrari_488_pista': [1000, 8000, 0.22, 1.1, 1.8],
  '2020_ferrari_sf90_stradale': [1000, 8000, 0.18, 1.05, 1.6],
  '2023_ferrari_sf90_xx_stradale': [1050, 8250, 0.22, 1.15, 1.8],
  '2014_mclaren_p1_gtr_concept': [1000, 8500, 0.26, 1.05, 2],
  '2015_mclaren_650s_gt3': [1100, 7800, 0.32, 1, 2.2],
  '2018_mclaren_720s_silverstone_aero_by_vorsteiner': [950, 8200, 0.22, 1, 1.8],
  '2019_mclaren_600lt': [950, 8100, 0.26, 1.05, 1.9],
  '2019_mclaren_720s_gt3': [1100, 8000, 0.34, 1, 2.3],
  '2019_mclaren_senna': [950, 8250, 0.26, 1.05, 2],
  '2020_mclaren_senna_gtr': [1100, 8500, 0.34, 1.1, 2.3],
  '2025_mclaren_w1': [1000, 9200, 0.22, 1.2, 1.9],
  '2012_koenigsegg_agera_r': [900, 7250, 0.3, 0.95, 2.1],
  '2014_koenigsegg_one-1': [900, 7500, 0.3, 1, 2.1],
  '2023_koenigsegg_regera_0-400-0_world_record': [850, 8250, 0.26, 0.95, 1.9],
  '2021_koenigsegg_jesko_absolut': [950, 8500, 0.26, 1.15, 2],
  '2023_koenigsegg_jesko_attack': [1000, 8500, 0.32, 1.2, 2.2],
  '2016_bugatti_chiron': [750, 6700, 0.2, 0.85, 1.8],
  '2019_bugatti_divo': [750, 6800, 0.22, 0.9, 1.9],
  '2019_bugatti_la_voiture_noire': [700, 6700, 0.2, 0.82, 1.8],
  '2020_bugatti_centodieci': [750, 6900, 0.24, 0.9, 1.9],
  '2021_bugatti_chiron_super_sport_300': [750, 7100, 0.24, 0.92, 2],
  '2025_bugatti_bolide': [900, 7400, 0.32, 1.05, 2.3],
  'amg_w14_s1__www.vecarz.com': [4000, 13000, 0.2, 1.3, 2],
  'aston_martin_f1_amr23_2023': [4000, 12800, 0.2, 1.3, 2],
  'f1_2021_mclaren_mcl35m': [4000, 13000, 0.22, 1.35, 2.1],
  'scuderia_ferrari_f1_sf23_2023': [4000, 13200, 0.22, 1.4, 2.1],
  '2022__mercedes-amg_one_livery_thx_1.2k': [1300, 11000, 0.2, 1.25, 1.9],
  '2016_mclaren_mp4-x': [1500, 10000, 0.1, 1.2, 1.4],
  '1994_toyota_supra_mk_iv_bomex_fast__furious': [850, 7000, 0.16, 1.15, 1.9],
  '2022_devel_sixteen': [800, 6900, 0.3, 0.9, 2.2],
  '2024__peugeot_9x8_evo': [3000, 9000, 0.22, 1.2, 2],
  '499p': [3000, 9000, 0.24, 1.25, 2.1],
  'alpine_a424': [3000, 8500, 0.26, 1.15, 2.1],
  'mazda_lm_vision__www.vecarz.com': [2500, 10000, 0.12, 1.4, 2.2],
  'bmw_m_hybrid_v8': [2500, 8500, 0.32, 1.1, 2.2],
  '2009_aston_martin_lmp1': [1100, 8000, 0.3, 1.15, 2.1],
  '2023_cadillac_v-series_r': [1500, 9000, 0.32, 1.15, 2.3],
  '2022_lamborghini_countach_lpi800': [950, 8500, 0.28, 1.15, 2],
  'lamborghini_gt_vision': [1100, 9500, 0.24, 1.35, 2],
  '2017_lamborghini_terzo_millennio': [1500, 12000, 0.05, 1.2, 1.2],
};

export const engineSoundFor = (file: string): EngineSound => {
  const key = file.replace(/\.glb$/, '');
  const base = sounds[key] ?? sounds['2019_mclaren_720s_gt3'];
  const spec = real[key];
  return spec ? { ...base, idleRpm: spec[0], redline: spec[1], rough: spec[2], edge: spec[3], drive: spec[4] } : base;
};
