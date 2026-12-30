/* Controller PS4/PS5/Xbox lewat Gamepad API. Browser baru memperlihatkan controller setelah salah satu tombolnya ditekan. */

export const PAD_BUTTONS = ['cross', 'circle', 'square', 'triangle', 'l1', 'r1', 'l2', 'r2', 'share', 'options', 'up', 'down', 'left', 'right'] as const;
export type PadButton = (typeof PAD_BUTTONS)[number];
export type PadState = {
  /** Gas (R2) dan rem (L1 penuh, L2 bertahap), 0..1. */ gas: number; brake: number;
  /** Kemudi stik kiri: -1 kanan .. 1 kiri, sama dengan setir layar. */ steer: number;
  /** Stik kanan: kanan dan bawah positif. */ lookX: number; lookY: number;
  /** Stik kiri mentah, untuk menu. */ stickX: number; stickY: number;
  held: Record<PadButton, boolean>;
};

/** Susunan tombol baku (Chrome, Edge, Safari). */
const STANDARD: Record<PadButton, number> = { cross: 0, circle: 1, square: 2, triangle: 3, l1: 4, r1: 5, l2: 6, r2: 7, share: 8, options: 9, up: 12, down: 13, left: 14, right: 15 };
/** Susunan asli controller PlayStation bila browser tidak menerjemahkannya (Firefox di Windows). */
const RAW: Record<PadButton, number> = { cross: 1, circle: 2, square: 0, triangle: 3, l1: 4, r1: 5, l2: 6, r2: 7, share: 8, options: 9, up: -1, down: -1, left: -1, right: -1 };

const DEAD = 0.1;
/** Daerah mati di tengah dibuang, sisanya dilengkungkan: geseran kecil halus, geseran penuh tetap penuh. */
const stick = (value: number, curve: number) => {
  const size = Math.min(1, Math.max(0, (Math.abs(value) - DEAD) / (0.97 - DEAD)));
  return Math.sign(value) * size ** curve;
};
const trigger = (value: number) => Math.min(1, Math.max(0, (value - 0.04) / 0.92));

const current = (): Gamepad | null => {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
  let best: Gamepad | null = null;
  try {
    for (const pad of navigator.getGamepads()) {
      if (!pad?.connected || pad.buttons.length < 10 || pad.axes.length < 2) continue;
      if (!best || pad.timestamp > best.timestamp) best = pad;
    }
  } catch { /* diblokir kebijakan browser */ }
  return best;
};

export function readPad(): PadState | null {
  const pad = current();
  if (!pad) return null;
  const axis = (i: number) => pad.axes[i] ?? 0;
  const standard = pad.mapping === 'standard' || !/054c|dualshock|dualsense|wireless controller/i.test(pad.id);
  const map = standard ? STANDARD : RAW;
  const held = {} as Record<PadButton, boolean>;
  for (const name of PAD_BUTTONS) held[name] = pad.buttons[map[name]]?.pressed ?? false;
  let l2 = pad.buttons[map.l2]?.value ?? 0, r2 = pad.buttons[map.r2]?.value ?? 0;
  if (!standard) {
    // Tuas berupa sumbu -1..1 yang terbaca 0 sebelum pertama kali disentuh: hanya dipakai selagi tombolnya tertekan.
    if (pad.axes.length > 4) {
      l2 = held.l2 ? (axis(3) + 1) / 2 : 0;
      r2 = held.r2 ? (axis(4) + 1) / 2 : 0;
    }
    // Tombol arah berupa satu sumbu: atas -1, lalu searah jarum jam tiap 2/7; di luar itu dilepas.
    const hat = pad.axes[9];
    if (hat !== undefined && hat <= 1.01) {
      const turn = Math.round(((hat + 1) * 7) / 2);
      held.up = turn === 7 || turn === 0 || turn === 1;
      held.right = turn >= 1 && turn <= 3;
      held.down = turn >= 3 && turn <= 5;
      held.left = turn >= 5 && turn <= 7;
    }
  }
  const lookY = standard ? axis(3) : axis(5);
  return {
    gas: trigger(r2), brake: held.l1 ? 1 : trigger(l2), steer: -stick(axis(0), 1.5) || 0,
    lookX: stick(axis(2), 1.2), lookY: stick(lookY, 1.2), stickX: axis(0), stickY: axis(1), held,
  };
}

/** Pembaca dengan ingatan: `hits` hanya berisi tombol yang baru saja ditekan. */
export function createPad() {
  let before: Record<PadButton, boolean> | null = null;
  return {
    read(): (PadState & { hits: Set<PadButton> }) | null {
      const state = readPad();
      const hits = new Set<PadButton>();
      // Bacaan pertama hanya dicatat: tombol yang masih ditahan dari layar sebelumnya tidak dianggap baru.
      if (state && before) for (const name of PAD_BUTTONS) if (state.held[name] && !before[name]) hits.add(name);
      before = state ? state.held : null;
      return state && { ...state, hits };
    },
  };
}

/** Getar controller; tidak semua browser mendukung. strong = motor berat, weak = motor halus (0..1). */
export function rumble(strong: number, weak: number, ms: number) {
  const motor = (current() as any)?.vibrationActuator;
  if (!motor?.playEffect) return;
  try {
    motor.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) })?.catch?.(() => {});
  } catch { /* tidak didukung */ }
}
