'use client';

import { useEffect } from 'react';

/*
 * HP selalu mendatar (landscape), di menu maupun balapan. Browser web tidak bisa mengunci rotasi (iPhone sama
 * sekali tidak; Android hanya saat layar penuh), jadi saat HP dipegang tegak seluruh halaman diputar 90° lewat
 * CSS (kelas `force-landscape` di <html>). Media query CSS tetap mengukur layar tegak, maka setiap aturan @media
 * dihitung ulang memakai ukuran mendatar (lebar dan tinggi ditukar) dan diganti menjadi `all` / `not all`;
 * unit vh/vw di deklarasi juga diganti piksel ukuran mendatar.
 */

const ORIGINAL = new WeakMap<CSSMediaRule, string>();
// Deklarasi asli yang memakai unit layar (vh, vw, dvh, ...): diganti piksel ukuran mendatar saat diputar.
const DECLARATIONS = new WeakMap<CSSStyleRule, [string, string, string][]>();
const VIEWPORT_UNIT = /(-?\d*\.?\d+)(dvh|svh|lvh|vh|dvw|svw|lvw|vw|vmin|vmax)\b/g;

function toPixels(value: string, width: number, height: number) {
  return value.replace(VIEWPORT_UNIT, (_, amount: string, unit: string) => {
    const base = unit.endsWith('h') ? height : unit.endsWith('w') ? width : unit === 'vmin' ? Math.min(width, height) : Math.max(width, height);
    return `${+(parseFloat(amount) * base / 100).toFixed(2)}px`;
  });
}

function rewriteDeclarations(rule: CSSStyleRule, forced: boolean, width: number, height: number) {
  let saved = DECLARATIONS.get(rule);
  if (!saved) {
    saved = [];
    for (let i = 0; i < rule.style.length; i++) {
      const name = rule.style[i];
      const value = rule.style.getPropertyValue(name);
      VIEWPORT_UNIT.lastIndex = 0;
      if (VIEWPORT_UNIT.test(value)) saved.push([name, value, rule.style.getPropertyPriority(name)]);
    }
    DECLARATIONS.set(rule, saved);
  }
  for (const [name, value, priority] of saved) {
    const next = forced ? toPixels(value, width, height) : value;
    if (rule.style.getPropertyValue(name) !== next) rule.style.setProperty(name, next, priority);
  }
}

function matches(condition: string, width: number, height: number): boolean {
  const text = condition.trim();
  const feature = text.match(/^\(\s*([a-z-]+)\s*(?::\s*([^)]+?))?\s*\)$/i);
  if (!feature) {
    const word = text.toLowerCase().replace(/^only\s+/, '');
    if (word === 'screen' || word === 'all') return true;
    if (word === 'print') return false;
    return window.matchMedia(text).matches;
  }
  const value = feature[2] ?? '';
  switch (feature[1].toLowerCase()) {
    case 'max-width': return width <= parseFloat(value);
    case 'min-width': return width >= parseFloat(value);
    case 'max-height': return height <= parseFloat(value);
    case 'min-height': return height >= parseFloat(value);
    case 'orientation': return value.trim().toLowerCase() === 'landscape' ? width >= height : height > width;
    default: return window.matchMedia(text).matches;
  }
}

function evaluate(query: string, width: number, height: number) {
  return query.split(',').some(part => {
    let text = part.trim();
    const negate = /^not\s/i.test(text);
    if (negate) text = text.slice(4);
    const ok = text.split(/\s+and\s+/i).every(condition => matches(condition, width, height));
    return negate ? !ok : ok;
  });
}

function rewrite(rules: CSSRuleList, forced: boolean, width: number, height: number) {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSMediaRule) {
      let original = ORIGINAL.get(rule);
      if (original === undefined) {
        original = rule.media.mediaText;
        ORIGINAL.set(rule, original);
      }
      const next = forced ? (evaluate(original, width, height) ? 'all' : 'not all') : original;
      if (rule.media.mediaText !== next) rule.media.mediaText = next;
    } else if (rule instanceof CSSStyleRule) {
      rewriteDeclarations(rule, forced, width, height);
    }
    if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) rewrite((rule as CSSGroupingRule).cssRules, forced, width, height);
  }
}

/** HP (layar sentuh, sisi pendek ≤ 540 px) yang sedang dipegang tegak. */
function shouldRotate() {
  return window.matchMedia('(pointer: coarse)').matches
    && window.innerHeight > window.innerWidth
    && Math.min(window.innerWidth, window.innerHeight) <= 540;
}

/**
 * Tinggi layar tegak. Di aplikasi iPhone yang dipasang di layar utama, innerHeight sering kurang setinggi bilah
 * status sehingga ada pita hitam di ujung layar; 100lvh di sana selalu setinggi layar aplikasi yang sebenarnya.
 */
function tallSide() {
  const app = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!app) return window.innerHeight;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;top:0;left:0;width:0;height:100vh;height:100lvh;visibility:hidden;pointer-events:none';
  document.documentElement.append(probe);
  const height = probe.offsetHeight;
  probe.remove();
  return Math.max(window.innerHeight, height);
}

export default function ForceLandscape() {
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const forced = shouldRotate();
      root.classList.toggle('force-landscape', forced);
      // Ukuran tampilan mendatar: lebar = tinggi layar tegak, tinggi = lebar layar tegak.
      const width = forced ? tallSide() : window.innerWidth;
      const height = forced ? window.innerWidth : window.innerHeight;
      root.style.setProperty('--landscape-w', `${width}px`);
      root.style.setProperty('--landscape-h', `${height}px`);
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          rewrite(sheet.cssRules, forced, width, height);
        } catch {
          // Stylesheet lintas domain tidak bisa dibaca: dibiarkan.
        }
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    apply();
    // iPhone kadang baru melaporkan ukuran yang benar sesaat setelah aplikasi terbuka.
    const late = [300, 1200].map(wait => window.setTimeout(schedule, wait));

    window.addEventListener('pageshow', schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    // CSS halaman lain dimuat saat pindah menu: hitung ulang begitu stylesheet baru selesai dimuat.
    const observer = new MutationObserver(records => {
      for (const record of records) {
        record.addedNodes.forEach(node => {
          if (node instanceof HTMLLinkElement) node.addEventListener('load', schedule, { once: true });
        });
      }
      schedule();
    });
    observer.observe(document.head, { childList: true, subtree: true });

    // Android: kunci mendatar sungguhan bila diizinkan (layar penuh / aplikasi terpasang).
    const lock = () => {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      orientation?.lock?.('landscape').catch(() => {});
    };
    document.addEventListener('fullscreenchange', lock);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      late.forEach(timer => window.clearTimeout(timer));
      window.removeEventListener('pageshow', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      document.removeEventListener('fullscreenchange', lock);
      observer.disconnect();
    };
  }, []);

  return null;
}
