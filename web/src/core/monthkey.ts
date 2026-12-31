// The summary's month bars and their key, together (ADR-0074): the key reads the twelve
// months' totals by media type, or the month pointed at; a mouse over a bar, a tap on it (again
// to let it go) or the keyboard's focus points at one. The same on the computer and the phone.

import { legend, type MonthCount } from './timeline.js';

export interface MonthKey {
  months: MonthCount[];
  bars: HTMLElement;      // the bars' box: one child per month, in order ([data-item="month"])
  key: HTMLElement;       // the key: redrawn as pointed
  name: (media: string) => string;
}

export function wireMonthKey({ months, bars, key, name }: MonthKey): void {
  const cells = [...bars.querySelectorAll<HTMLElement>(':scope > [data-item="month"]')];
  let pinned: number | null = null;
  key.setAttribute('aria-live', 'polite');

  const show = (index: number | null) => {
    const { title, total, keys } = legend(months, index);
    const head = document.createElement('span');
    head.className = 'key-title';
    head.textContent = title + (index === null ? '' : total ? '' : ': nothing consumed');
    const parts = keys.map(({ media, count, share }) => {
      const k = document.createElement('span');
      k.className = 'key';
      const dot = document.createElement('i');
      dot.className = 'month-seg';
      dot.dataset.media = media; // its colour (core/kinds.ts)
      k.append(dot, `${name(media)} ${count} · ${share}%`);
      return k;
    });
    key.replaceChildren(head, ...parts);
    bars.classList.toggle('picking', index !== null);
    cells.forEach((c, i) => {
      c.classList.toggle('on', i === index);
      c.setAttribute('aria-pressed', String(i === pinned));
    });
  };

  cells.forEach((cell, i) => {
    const m = months[i];
    cell.tabIndex = 0;
    cell.setAttribute('role', 'button');
    if (m) cell.setAttribute('aria-label', `${legend(months, i).title}: ${m.count}`);
    cell.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(i); });
    cell.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(pinned); });
    cell.addEventListener('focus', () => show(i));
    cell.addEventListener('blur', () => show(pinned));
    const pin = () => { pinned = pinned === i ? null : i; show(pinned); }; // again: back to the twelve months
    cell.addEventListener('click', pin);
    cell.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { pinned = null; show(null); cell.blur(); }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pin(); }
    });
  });
  show(null);
}
