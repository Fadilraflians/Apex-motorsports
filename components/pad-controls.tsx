'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPad, readPad, type PadButton } from '@/lib/gamepad';

/** Controller tersambung? Browser baru melaporkannya setelah salah satu tombol ditekan. */
export function usePad() {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const check = () => setConnected(readPad() !== null);
    check();
    window.addEventListener('gamepadconnected', check);
    window.addEventListener('gamepaddisconnected', check);
    return () => {
      window.removeEventListener('gamepadconnected', check);
      window.removeEventListener('gamepaddisconnected', check);
    };
  }, []);
  return connected;
}

/** Menu dengan controller: tombol arah atau stik kiri memindahkan pilihan, X memilih, bulat kembali. */
export function usePadMenu(root: RefObject<HTMLElement | null>, open: boolean, back?: () => void) {
  const goBack = useRef(back);
  useEffect(() => { goBack.current = back; });
  useEffect(() => {
    if (!open) return;
    const pad = createPad();
    let frame = 0, last: HTMLElement | null = null, tilted = false, repeatAt = 0;
    const choices = () => Array.from(root.current?.querySelectorAll<HTMLElement>('.arena-panel button:not([disabled])') ?? []).filter(item => item.offsetParent !== null);
    const mark = (item: HTMLElement | null) => {
      last?.classList.remove('pad-focus');
      last = item;
      if (!item) return;
      item.classList.add('pad-focus');
      item.focus({ preventScroll: true });
      item.scrollIntoView({ block: 'nearest' });
    };
    /** Tombol terdekat ke arah yang ditekan. */
    const move = (dx: number, dy: number) => {
      const items = choices();
      const from = last && items.includes(last) ? last : items.find(item => item === document.activeElement);
      if (!from) { mark(items.find(item => item.classList.contains('primary')) ?? items[0] ?? null); return; }
      const a = from.getBoundingClientRect();
      let best: HTMLElement | null = null, least = Infinity;
      for (const item of items) {
        if (item === from) continue;
        const b = item.getBoundingClientRect();
        const x = b.left + b.width / 2 - a.left - a.width / 2, y = b.top + b.height / 2 - a.top - a.height / 2;
        const along = x * dx + y * dy, aside = Math.abs(x * dy) + Math.abs(y * dx);
        if (along < 4) continue;
        const cost = along + aside * 2.2;
        if (cost < least) { least = cost; best = item; }
      }
      mark(best ?? from);
    };
    const loop = () => {
      frame = requestAnimationFrame(loop);
      const state = pad.read();
      if (!state) return;
      const { hits, held } = state;
      const dx = (held.right ? 1 : 0) - (held.left ? 1 : 0) || (Math.abs(state.stickX) > 0.6 ? Math.sign(state.stickX) : 0);
      const dy = (held.down ? 1 : 0) - (held.up ? 1 : 0) || (Math.abs(state.stickY) > 0.6 ? Math.sign(state.stickY) : 0);
      const now = performance.now();
      if (dx || dy) {
        // Ditahan: pilihan terus berjalan setelah jeda pendek.
        if (!tilted || now > repeatAt) {
          repeatAt = now + (tilted ? 130 : 380);
          if (dy) move(0, dy); else move(dx, 0);
        }
      }
      tilted = Boolean(dx || dy);
      if (hits.has('cross')) {
        const items = choices();
        const item = (last && items.includes(last) ? last : null) ?? items.find(one => one === document.activeElement) ?? items.find(one => one.classList.contains('primary'));
        item?.click();
      } else if (hits.has('circle')) goBack.current?.();
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      last?.classList.remove('pad-focus');
    };
  }, [open, root]);
}

const SHAPES: Partial<Record<PadButton, string>> = {
  cross: 'M6 6l12 12M18 6L6 18', circle: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', square: 'M6 6h12v12H6z', triangle: 'M12 5l8 13.5H4z',
};
const KEYS: { buttons: (PadButton | string)[]; does: string }[] = [
  { buttons: ['R2'], does: 'Gas' },
  { buttons: ['L1', 'L2'], does: 'Rem' },
  { buttons: ['L'], does: 'Kemudi' },
  { buttons: ['R'], does: 'Lihat sekeliling' },
  { buttons: ['triangle'], does: 'Ganti kamera' },
  { buttons: ['square'], does: 'Autopilot' },
  { buttons: ['SHARE'], does: 'Kembali ke lintasan' },
  { buttons: ['OPTIONS'], does: 'Jeda' },
];

export function PadKeys({ className }: { className: string }) {
  return (
    <div className={`${className} pad-keys`} aria-label="Controller">
      {KEYS.map(({ buttons, does }) => (
        <span key={does}>
          {buttons.map(name => {
            const shape = SHAPES[name as PadButton];
            return shape
              ? <kbd key={name} className={`pad-${name}`} aria-label={name}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={shape} /></svg></kbd>
              : <kbd key={name} data-no-translate className={name.length === 1 ? 'pad-stick' : undefined}>{name}</kbd>;
          })}
          {' '}<i>{does}</i>
        </span>
      ))}
    </div>
  );
}
