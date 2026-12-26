import { FLAG_COLUMNS, FLAG_ROWS, flagPlace } from '@/lib/countries';

/** Bendera negara dari public/flags.webp (scripts/build_flags.mjs). Tinggi mengikuti `size` (em). */
export default function Flag({ code, size = 1 }: { code: string; size?: number }) {
  const place = flagPlace(code);
  if (place < 0) return null;
  return (
    <i
      className="flag"
      aria-hidden="true"
      style={{
        width: `${(size * 4) / 3}em`, height: `${size}em`,
        backgroundSize: `${FLAG_COLUMNS * 100}% ${FLAG_ROWS * 100}%`,
        backgroundPosition: `${((place % FLAG_COLUMNS) / (FLAG_COLUMNS - 1)) * 100}% ${(Math.floor(place / FLAG_COLUMNS) / (FLAG_ROWS - 1)) * 100}%`,
      }}
    />
  );
}
