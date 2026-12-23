'use client';

import { type Track } from '@/lib/game-data';
import { layouts } from '@/lib/track-layouts';

const cache = new Map<number, { path: string; x: number; y: number }>();

/** Denah lintasan asli, diskalakan ke kotak 100 x 100 (utara di atas). */
function outline(trackId: number) {
  let result = cache.get(trackId);
  if (result) return result;
  const { points, rotation = 0 } = layouts[trackId];
  // Putar (tanpa mencerminkan) agar denah tampil seperti peta resmi sirkuit.
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  const rawX = points.filter((_, i) => i % 3 === 0);
  const rawZ = points.filter((_, i) => i % 3 === 1);
  const xs = rawX.map((x, i) => c * x - s * rawZ[i]);
  const zs = rawX.map((x, i) => s * x + c * rawZ[i]);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = 92 / Math.max(maxX - minX, maxZ - minZ);
  const map = (i: number) => [50 + (xs[i] - (minX + maxX) / 2) * scale, 50 + (zs[i] - (minZ + maxZ) / 2) * scale];
  let path = '';
  for (let i = 0; i < xs.length; i += 2) {
    const [x, y] = map(i);
    path += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  const [x, y] = map(0);
  result = { path: `${path}Z`, x, y };
  cache.set(trackId, result);
  return result;
}

export function TrackMap({ trackId, animate = false }: { trackId: number; animate?: boolean }) {
  const { path, x, y } = outline(trackId);
  return (
    <svg className="track-map" viewBox="0 0 100 100" aria-hidden="true">
      <path className="map-glow" d={path} />
      <path className="map-line" d={path} pathLength={100} />
      <circle className="map-start" cx={x} cy={y} r="2.4" />
      {animate && (
        // key memaksa animasi diulang dari awal saat sirkuit berganti
        <circle key={trackId} className="map-runner" r="2">
          <animateMotion dur="9s" repeatCount="indefinite" path={path} />
        </circle>
      )}
    </svg>
  );
}

/** Foto sirkuit (public/tracks/*.jpg; foto asli Wikimedia Commons, kredit di README). */
export function TrackPhoto({ track }: { track: Track }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="track-photo" src={trackPhotoUrl(track.id)} alt="" decoding="async" />;
}

const trackPhotos: Record<number, string> = {
  1: '/tracks/circuit-of-the-americas.jpg',
  2: '/tracks/albert-park.jpg?v=4',
  3: '/tracks/barcelona-catalunya.jpg',
  4: '/tracks/bugatti-circuit.jpg',
  5: '/tracks/spa-francorchamps-2009.jpg',
  6: '/tracks/spa-francorchamps-2022.jpg',
  7: '/tracks/hungaroring.jpg',
  8: '/tracks/marina-bay.jpg',
  9: '/tracks/nurburgring-gp-2022.jpg',
  10: '/tracks/silverstone.jpg',
};

export const trackPhotoUrl = (trackId: number) => trackPhotos[trackId] ?? `/tracks/${trackId}.webp`;
