'use client';

/* Memasang bahasa pilihan ke seluruh halaman: teks dan atribut (aria-label, title, placeholder, alt) yang
   berbahasa Indonesia diganti dari kamus lib/i18n.ts. Teks yang kemudian diubah React (HUD, daftar, menu)
   ikut diterjemahkan lewat MutationObserver; teks asli disimpan sehingga kembali ke bahasa Indonesia
   tanpa memuat ulang. Hanya nilai teks yang diubah (bukan simpul DOM), jadi React tetap aman. */
import { useEffect } from 'react';
import { translate, type Language } from '@/lib/i18n';
import { useGame } from './game-state';

const ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt'] as const;
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE']);

type Memo = { original: string; shown: string };
// Teks asli per simpul, bertahan saat bahasa diganti (kembali ke Indonesia memakai teks asli ini).
const texts = new WeakMap<Text, Memo>();
const attrs = new WeakMap<Element, Map<string, Memo>>();
let originalTitle = '';

export default function LanguageSync() {
  const { language } = useGame();

  useEffect(() => {
    document.documentElement.lang = language;
    const missing = (window as any).__untranslated as Set<string> | undefined;

    const apply = (lang: Language, value: string) => {
      const out = translate(lang, value);
      if (out === null && missing && /[a-z]{3}/i.test(value)) missing.add(value.trim());
      return out ?? value;
    };
    const skipped = (node: Node) => {
      const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
      return !element || SKIP.has(element.tagName) || element.closest('[data-no-translate]') !== null;
    };

    const text = (node: Text) => {
      if (skipped(node)) return;
      const value = node.nodeValue ?? '';
      let memo = texts.get(node);
      // Nilai baru dari React (bukan hasil terjemahan kita): simpan sebagai teks asli.
      if (!memo || value !== memo.shown) memo = { original: value, shown: value };
      const shown = language === 'id' ? memo.original : apply(language, memo.original);
      memo.shown = shown;
      texts.set(node, memo);
      if (node.nodeValue !== shown) node.nodeValue = shown;
    };
    const attribute = (element: Element, name: string) => {
      if (skipped(element)) return;
      const value = element.getAttribute(name);
      if (value === null) return;
      let map = attrs.get(element);
      if (!map) attrs.set(element, (map = new Map()));
      let memo = map.get(name);
      if (!memo || value !== memo.shown) memo = { original: value, shown: value };
      const shown = language === 'id' ? memo.original : apply(language, memo.original);
      memo.shown = shown;
      map.set(name, memo);
      if (value !== shown) element.setAttribute(name, shown);
    };
    const walk = (root: Node) => {
      if (root.nodeType === 3) return text(root as Text);
      if (root.nodeType !== 1 && root.nodeType !== 11) return;
      if (root.nodeType === 1) {
        const element = root as Element;
        if (SKIP.has(element.tagName)) return;
        for (const name of ATTRIBUTES) if (element.hasAttribute(name)) attribute(element, name);
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let node = walker.nextNode();
      while (node) {
        if (node.nodeType === 3) text(node as Text);
        else for (const name of ATTRIBUTES) if ((node as Element).hasAttribute(name)) attribute(node as Element, name);
        node = walker.nextNode();
      }
    };

    walk(document.body);
    if (!originalTitle || document.title !== translate('en', originalTitle)) originalTitle = document.title;
    document.title = language === 'id' ? originalTitle : apply(language, originalTitle);
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'characterData') text(record.target as Text);
        else if (record.type === 'attributes' && record.attributeName) attribute(record.target as Element, record.attributeName);
        else record.addedNodes.forEach(walk);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRIBUTES] });
    return () => observer.disconnect();
  }, [language]);

  return null;
}
