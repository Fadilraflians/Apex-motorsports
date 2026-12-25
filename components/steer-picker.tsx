'use client';

import type { SteerMode } from './game-state';

/** Izin sensor gerak: iPhone/iPad meminta izin lewat ketukan pengguna; perangkat lain langsung boleh. */
export async function requestGyro(): Promise<boolean> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return false;
  const ask = (window.DeviceOrientationEvent as any).requestPermission;
  if (typeof ask !== 'function') return true;
  try {
    return (await ask.call(window.DeviceOrientationEvent)) === 'granted';
  } catch {
    return false;
  }
}

/* Gambar tiap cara mengemudi: layar HP mendatar dengan kontrolnya. */
function ButtonsArt() {
  return (
    <svg viewBox="0 0 120 72" aria-hidden="true">
      <rect className="phone" x="4" y="10" width="112" height="54" rx="10" />
      <rect className="screen" x="12" y="16" width="96" height="42" rx="5" />
      <path className="road" d="M50 58 L57 22 H63 L70 58 Z" />
      <circle className="pad" cx="26" cy="47" r="7" />
      <circle className="pad" cx="43" cy="47" r="7" />
      <path className="glyph" d="M28.5 43.5 L23.5 47 L28.5 50.5 Z M40.5 43.5 L45.5 47 L40.5 50.5 Z" />
      <circle className="pad gas" cx="94" cy="45" r="8" />
      <circle className="pad brake" cx="77" cy="49" r="6" />
      <path className="tap" d="M43 33 v6 M38 35 l2.5 3.5 M48 35 l-2.5 3.5" />
    </svg>
  );
}

function WheelArt() {
  return (
    <svg viewBox="0 0 120 72" aria-hidden="true">
      <rect className="phone" x="4" y="10" width="112" height="54" rx="10" />
      <rect className="screen" x="12" y="16" width="96" height="42" rx="5" />
      <path className="road" d="M50 58 L57 22 H63 L70 58 Z" />
      <g className="spin">
        <circle className="rim" cx="32" cy="41" r="12" />
        <path className="spoke" d="M20.5 41 H27 M37 41 H43.5 M32 46 V52.5" />
        <circle className="hub" cx="32" cy="41" r="4" />
        <path className="mark" d="M32 29 v3.5" />
      </g>
      <path className="arrow" d="M14 28 q-3 13 3 24 M50 28 q3 13 -3 24" />
      <circle className="pad gas" cx="94" cy="45" r="8" />
      <circle className="pad brake" cx="77" cy="49" r="6" />
    </svg>
  );
}

function GyroArt() {
  return (
    <svg viewBox="0 0 120 72" aria-hidden="true">
      <path className="arrow" d="M18 16 q42 -18 84 0" />
      <path className="arrow-head" d="M98 11 l5 5 -7 2" />
      <path className="arrow-head" d="M22 11 l-5 5 7 2" />
      <g className="tilt">
        <rect className="phone" x="12" y="20" width="96" height="46" rx="9" />
        <rect className="screen" x="19" y="25" width="82" height="36" rx="4" />
        <path className="road" d="M50 61 L57 29 H63 L70 61 Z" />
        <circle className="pad gas" cx="90" cy="50" r="7" />
        <circle className="pad brake" cx="75" cy="53" r="5" />
      </g>
    </svg>
  );
}

const OPTIONS: { id: SteerMode; label: string; note: string; Art: () => React.ReactElement }[] = [
  { id: 'tombol', label: 'Tombol', note: 'Ketuk ◀ ▶ untuk belok', Art: ButtonsArt },
  { id: 'setir', label: 'Setir', note: 'Putar setir di layar', Art: WheelArt },
  { id: 'gyro', label: 'Gyro', note: 'Miringkan HP seperti setir', Art: GyroArt },
];

export default function SteerPicker({ value, onChange, compact = false }: { value: SteerMode; onChange: (mode: SteerMode) => void; compact?: boolean }) {
  const choose = async (mode: SteerMode) => {
    // Gyro: izin sensor harus diminta langsung dari ketukan ini (iPhone).
    if (mode === 'gyro') await requestGyro();
    onChange(mode);
  };
  return (
    <div className={`steer-picker ${compact ? 'compact' : ''}`} role="radiogroup" aria-label="Cara mengemudi">
      {OPTIONS.map(({ id, label, note, Art }) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} className={`steer-card ${id}`} onClick={() => void choose(id)}>
          <Art />
          <b>{label}</b>
          <small>{note}</small>
        </button>
      ))}
    </div>
  );
}
