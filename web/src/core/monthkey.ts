// The summary's month bars and their key, together (ADR-0074): the key reads the year's totals
// by media type, or the month pointed at; a mouse over a bar, a tap on it (again to let it go)
// or the keyboard's focus points at one. The same on the computer and the phone. In the
// migration's year (ADR-0075, ADR-0076), a Before column ahead of the months holds what it left
// undated, capped at the chart's height and marked as cut, pointed at as a month is; the
// migration's month says from which day it is dated.

import { beforeLegend, legend, type MigrationMark, type MonthCount, type Timeline } from './timeline.js';

export interface MonthKey {
  months: MonthCount[];
  bars: HTMLElement;      // the bars' box: one child per month, in order ([data-item="month"])
  key: HTMLElement;       // the key: redrawn as pointed
  name: (media: string) => string;
  mark?: MigrationMark | null;   // where the migration falls, if in these months (its year)
  undated?: Timeline['undated']; // what it left undated, for the Before column
}

// BEFORE is the Before column, among the months' indexes.
const BEFORE = -1;

export function wireMonthKey({ months, bars, key, name, mark, undated = [] }: MonthKey): void {
  bars.classList.remove('with-before', 'picking'); // drawn again for another year
  const cells = new Map<number, HTMLElement>();
  bars.querySelectorAll<HTMLElement>(':scope > [data-item="month"]').forEach((c, i) => cells.set(i, c));
  let pinned: number | null = null;
  key.setAttribute('aria-live', 'polite');

  const read = (index: number | null) => (index === BEFORE && mark ? beforeLegend(undated, mark) : legend(months, index));
  const show = (index: number | null) => {
    const { title, total, keys } = read(index);
    const head = document.createElement('span');
    head.className = 'key-title';
    const from = mark && index === mark.index ? `, from ${mark.day}` : ''; // dated from that day only
    head.textContent = title + from + (index === null || total ? '' : ': nothing consumed');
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

  const first = cells.get(0);
  if (mark && first) {
    // the Before column: a month's cell, as the theme draws it (bar, count, label), its bar full
    // and cut, its parts clear; ahead of the months
    const before = first.cloneNode(true) as HTMLElement;
    before.dataset.item = 'before';
    before.classList.add('before-col');
    const [bar, count, label2] = [...before.children] as HTMLElement[];
    if (bar) { bar.replaceChildren(); bar.removeAttribute('style'); bar.classList.add('capped'); }
    if (count) count.textContent = String(mark.undated);
    if (label2) label2.textContent = 'Before';
    before.removeAttribute('title');
    bars.prepend(before);
    bars.classList.add('with-before');
    cells.set(BEFORE, before);
  }
  cells.forEach((cell, i) => {
    cell.tabIndex = 0;
    cell.setAttribute('role', 'button');
    const { title, total } = read(i);
    cell.setAttribute('aria-label', `${title}: ${total}`);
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
