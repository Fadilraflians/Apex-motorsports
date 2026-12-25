'use client';

import { useEffect, useRef, useState } from 'react';
import { requestGyro } from './steer-picker';

/** Putaran maksimum setir layar (derajat) = kemudi penuh. */
const LOCK = 120;
/** Kemiringan HP (derajat) untuk kemudi penuh pada mode gyro. */
const GYRO_LOCK = 28;
const DEADZONE = 0.05;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Setir di layar: digeser memutar, dilepas kembali ke tengah seperti setir sungguhan. Nilai: -1 kanan .. 1 kiri. */
export function ScreenWheel({ onSteer }: { onSteer: (value: number | null) => void }) {
  const wheel = useRef<HTMLDivElement>(null);
  const state = useRef({ active: -1, start: 0, base: 0, angle: 0, frame: 0 });

  const show = (angle: number) => {
    state.current.angle = angle;
    if (wheel.current) wheel.current.style.transform = `rotate(${angle}deg)`;
  };
  const pointerAngle = (event: React.PointerEvent) => {
    const box = wheel.current!.getBoundingClientRect();
    return (Math.atan2(event.clientY - (box.top + box.height / 2), event.clientX - (box.left + box.width / 2)) * 180) / Math.PI;
  };
  useEffect(() => () => cancelAnimationFrame(state.current.frame), []);

  return (
    <div
      className="screen-wheel"
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId);
        cancelAnimationFrame(state.current.frame);
        Object.assign(state.current, { active: event.pointerId, start: pointerAngle(event), base: state.current.angle });
      }}
      onPointerMove={event => {
        if (state.current.active !== event.pointerId) return;
        let delta = pointerAngle(event) - state.current.start;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;
        const angle = clamp(state.current.base + delta, -LOCK, LOCK);
        show(angle);
        // Diputar searah jarum jam (sudut positif) = belok kanan = nilai negatif.
        onSteer(-angle / LOCK);
      }}
      onPointerUp={() => release()}
      onPointerCancel={() => release()}
      onContextMenu={event => event.preventDefault()}
      aria-label="Setir: putar untuk belok"
      role="slider"
      aria-valuemin={-LOCK}
      aria-valuemax={LOCK}
      aria-valuenow={0}
    >
      <div className="screen-wheel-body" ref={wheel}>
        <svg viewBox="0 0 200 190" aria-hidden="true">
          <defs>
            <linearGradient id="sw-leather" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#3b3c43" />
              <stop offset=".45" stopColor="#1c1d22" />
              <stop offset="1" stopColor="#0d0e12" />
            </linearGradient>
            <linearGradient id="sw-grip" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#2c2d33" />
              <stop offset=".5" stopColor="#17181c" />
              <stop offset="1" stopColor="#0a0a0d" />
            </linearGradient>
            <pattern id="sw-carbon" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="#16171b" />
              <rect width="3" height="3" fill="#24252b" />
              <rect x="3" y="3" width="3" height="3" fill="#202126" />
            </pattern>
            <linearGradient id="sw-metal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#e6e8ec" />
              <stop offset=".5" stopColor="#8a8e96" />
              <stop offset="1" stopColor="#4b4e55" />
            </linearGradient>
            <radialGradient id="sw-shine" cx="50%" cy="20%" r="70%">
              <stop offset="0" stopColor="rgba(255,255,255,.16)" />
              <stop offset="1" stopColor="rgba(255,255,255,0)" />
            </radialGradient>
          </defs>
          {/* Paddle shifter (di belakang setir) */}
          <path d="M20 62 L6 98 Q5 104 11 104 L20 104 L32 66 Z" fill="url(#sw-metal)" opacity=".9" />
          <path d="M180 62 L194 98 Q195 104 189 104 L180 104 L168 66 Z" fill="url(#sw-metal)" opacity=".9" />
          {/* Lingkar setir: atas tipis, pegangan samping tebal, bawah rata */}
          <path d="M46 44 Q100 10 154 44 C182 62 192 104 182 138 Q176 166 150 172 L50 172 Q24 166 18 138 C8 104 18 62 46 44 Z"
            fill="none" stroke="url(#sw-leather)" strokeWidth="13" strokeLinejoin="round" />
          <path d="M32 54 C12 84 9 116 18 140 Q24 162 42 170" fill="none" stroke="url(#sw-grip)" strokeWidth="21" strokeLinecap="round" />
          <path d="M168 54 C188 84 191 116 182 140 Q176 162 158 170" fill="none" stroke="url(#sw-grip)" strokeWidth="21" strokeLinecap="round" />
          {/* Jahitan kulit pada pegangan */}
          <path d="M32 54 C12 84 9 116 18 140 Q24 162 42 170" fill="none" stroke="#d7b472" strokeWidth=".9" strokeDasharray="2.2 2.4" opacity=".55" />
          <path d="M168 54 C188 84 191 116 182 140 Q176 162 158 170" fill="none" stroke="#d7b472" strokeWidth=".9" strokeDasharray="2.2 2.4" opacity=".55" />
          {/* Cekungan ibu jari */}
          <path d="M40 70 q8 -6 14 2" fill="none" stroke="#0a0a0d" strokeWidth="5" strokeLinecap="round" />
          <path d="M160 70 q-8 -6 -14 2" fill="none" stroke="#0a0a0d" strokeWidth="5" strokeLinecap="round" />
          {/* Penanda tengah (jam 12) */}
          <rect x="95" y="19" width="10" height="16" rx="2.5" fill="#e10d1c" />
          <rect x="95" y="19" width="10" height="5" rx="2" fill="rgba(255,255,255,.25)" />
          {/* Badan tengah karbon dengan jari-jari */}
          <path d="M34 88 Q34 78 46 78 L154 78 Q166 78 166 88 L166 112 Q160 150 120 158 L80 158 Q40 150 34 112 Z"
            fill="url(#sw-carbon)" stroke="#3a3b41" strokeWidth="1.2" />
          <path d="M34 88 Q34 78 46 78 L154 78 Q166 78 166 88 L166 112 Q160 150 120 158 L80 158 Q40 150 34 112 Z" fill="url(#sw-shine)" />
          <path d="M40 84 L160 84" stroke="#d7b472" strokeWidth=".8" opacity=".45" />
          {/* Lampu pindah gigi */}
          {['#2fd47a', '#2fd47a', '#2fd47a', '#ffc53d', '#ffc53d', '#ffc53d', '#ff3a4c', '#ff3a4c', '#ff3a4c'].map((color, i) => (
            <circle key={i} cx={72 + i * 7} cy={91} r={2.4} fill={color} opacity=".95" />
          ))}
          {/* Layar */}
          <rect x="74" y="98" width="52" height="30" rx="4" fill="#050608" stroke="#45464d" strokeWidth="1" />
          <text x="100" y="121" textAnchor="middle" fontSize="20" fontWeight="700" fill="#f6e5bd" fontFamily="Saira, sans-serif">A</text>
          <rect x="78" y="101" width="12" height="3" rx="1" fill="#2fd47a" opacity=".8" />
          <rect x="110" y="101" width="12" height="3" rx="1" fill="#d7b472" opacity=".8" />
          {/* Tombol warna dan kenop putar */}
          <circle cx="50" cy="98" r="6.5" fill="#d8202f" stroke="#0a0a0d" strokeWidth="1.5" />
          <circle cx="50" cy="118" r="6.5" fill="#2066d8" stroke="#0a0a0d" strokeWidth="1.5" />
          <circle cx="150" cy="98" r="6.5" fill="#f2b632" stroke="#0a0a0d" strokeWidth="1.5" />
          <circle cx="150" cy="118" r="6.5" fill="#21b066" stroke="#0a0a0d" strokeWidth="1.5" />
          {[50, 150].flatMap(x => [98, 118].map(y => <circle key={`${x}-${y}`} cx={x - 2} cy={y - 2.5} r="2" fill="rgba(255,255,255,.35)" />))}
          <circle cx="72" cy="142" r="8" fill="url(#sw-metal)" stroke="#0a0a0d" strokeWidth="1.5" />
          <circle cx="128" cy="142" r="8" fill="url(#sw-metal)" stroke="#0a0a0d" strokeWidth="1.5" />
          <path d="M72 135 v5 M128 135 v5" stroke="#0a0a0d" strokeWidth="2" strokeLinecap="round" />
          <circle cx="100" cy="146" r="6" fill="#111216" stroke="#d7b472" strokeWidth="1.2" />
          <path d="M97 148 L100 142 L103 148" fill="none" stroke="#d7b472" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );

  function release() {
    state.current.active = -1;
    // Kembali ke tengah dengan pegas, kemudi ikut berkurang halus.
    const back = () => {
      const angle = state.current.angle * 0.72;
      if (Math.abs(angle) < 1) {
        show(0);
        onSteer(null);
        return;
      }
      show(angle);
      onSteer(-angle / LOCK);
      state.current.frame = requestAnimationFrame(back);
    };
    back();
  }
}

/** Kemiringan perangkat untuk kemudi: memperhitungkan arah layar (potret, landscape kiri/kanan). */
function tiltOf(event: DeviceOrientationEvent) {
  // Halaman diputar CSS saat HP tegak (force-landscape): HP dipegang mendatar seperti orientasi 90°.
  const rotated = typeof document !== 'undefined' && document.documentElement.classList.contains('force-landscape');
  const angle = rotated ? 90 : typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle : ((window as any).orientation ?? 0);
  const beta = event.beta ?? 0;
  const gamma = event.gamma ?? 0;
  if (angle === 90) return -beta;
  if (angle === 270 || angle === -90) return beta;
  return -gamma;
}

/** Gyro: memiringkan HP seperti memegang setir. Ketuk penunjuk untuk menjadikan posisi sekarang sebagai tengah. */
export function GyroSteer({ onSteer, active }: { onSteer: (value: number | null) => void; active: boolean }) {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [supported, setSupported] = useState(true);
  const center = useRef(0);
  const last = useRef(0);
  const needle = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!('DeviceOrientationEvent' in window)) {
      setSupported(false);
      return;
    }
    // iPhone perlu izin dari ketukan; perangkat lain langsung jalan.
    setAllowed(typeof (window.DeviceOrientationEvent as any).requestPermission === 'function' ? null : true);
  }, []);

  useEffect(() => {
    if (!allowed || !active) {
      onSteer(null);
      return;
    }
    let seen = false;
    const listen = (event: DeviceOrientationEvent) => {
      if (event.beta === null && event.gamma === null) return;
      seen = true;
      const tilt = tiltOf(event);
      last.current = tilt;
      let value = clamp((tilt - center.current) / GYRO_LOCK, -1, 1);
      value = Math.abs(value) < DEADZONE ? 0 : value;
      onSteer(value);
      if (needle.current) needle.current.style.transform = `rotate(${-value * 40}deg)`;
    };
    window.addEventListener('deviceorientation', listen);
    const check = window.setTimeout(() => { if (!seen) setSupported(false); }, 2500);
    return () => {
      window.removeEventListener('deviceorientation', listen);
      window.clearTimeout(check);
      onSteer(null);
    };
  }, [allowed, active, onSteer]);

  if (!supported) return <p className="gyro-steer missing">Gyro tidak tersedia di perangkat ini</p>;
  if (!allowed) {
    return (
      <button className="gyro-steer ask" onClick={async () => setAllowed(await requestGyro())}>
        Aktifkan gyro
      </button>
    );
  }
  return (
    <button className="gyro-steer" aria-label="Gyro aktif. Ketuk untuk menengahkan" onClick={() => { center.current = last.current; }}>
      <div className="gyro-steer-phone" ref={needle} aria-hidden="true"><i /></div>
      <small>Ketuk = tengah</small>
    </button>
  );
}
