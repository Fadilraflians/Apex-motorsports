/* Lembar bendera untuk pilihan negara driver: public/flags.webp.
   Sumber: paket npm flag-icons (MIT, (c) Panayiotis Lipiridis), folder flags/4x3.
   Jalankan: node scripts/build_flags.mjs <folder flags/4x3>
   Urutan bendera mengikuti LIST di lib/countries.ts, 15 kolom per baris. */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const folder = process.argv[2];
const COLUMNS = 15;
const WIDTH = 80;
const HEIGHT = 60;

const source = fs.readFileSync(new URL('../lib/countries.ts', import.meta.url), 'utf8');
const list = [...source.matchAll(/\b([A-Z]{3}):([A-Z]{2})\b/g)].map(match => match[2].toLowerCase());
const rows = Math.ceil(list.length / COLUMNS);

const tiles = await Promise.all(list.map(async (iso, index) => ({
  input: await sharp(path.join(folder, `${iso}.svg`), { density: 72 }).resize(WIDTH, HEIGHT, { fit: 'fill' }).png().toBuffer(),
  left: (index % COLUMNS) * WIDTH,
  top: Math.floor(index / COLUMNS) * HEIGHT,
})));

const output = path.join(import.meta.dirname, '..', 'public', 'flags.webp');
await sharp({ create: { width: COLUMNS * WIDTH, height: rows * HEIGHT, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(tiles)
  .webp({ quality: 86, effort: 6 })
  .toFile(output);
console.log(`${list.length} bendera, ${rows} baris, ${(fs.statSync(output).size / 1024).toFixed(0)} KB`);
