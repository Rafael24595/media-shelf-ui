// The Copy section of the item form (media-shelf ADR-0022): the condition and the missing
// items of the edition, or of each of its copies once split. The rules are in core/copies.ts.

import type { Column, Fields } from '../core/api-types.js';
import { type Copy, joinCopies, joinWarning, moveFormat, moveWarning, normalize, readCopies, removalWarning, splitCopy, writeCopies } from '../core/copies.js';
import { checkedOf, el, list, toast } from '../core/dom.js';
import { fieldControl } from './fields.js';

export interface CopiesEditor {
  root: HTMLElement;
  errors: HTMLElement; // where the errors of condition and missing_items go
  refresh: () => void; // draws it again after the formats change
  removalWarning: (next: string[]) => string | null; // what keeping only these formats would lose
}

// copiesEditor edits draft.condition and draft.missing_items; columns are the media type's.
export function copiesEditor(media: string, draft: Fields, columns: Column[]): CopiesEditor {
  const col = (name: string) => columns.find((c) => c.name === name)!;
  const formats = () => list(draft.formats);
  let copies: Copy[] = readCopies(formats(), draft.condition, draft.missing_items);
  const root = el('div', { class: 'copies' });
  const errors = el('div', { class: 'fielderr' });

  const save = () => Object.assign(draft, writeCopies(formats(), copies));
  const change = (next: Copy[]) => { copies = next; save(); draw(); };
  const row = (name: string, control: HTMLElement) => [el('label', { class: 'k' }, name), el('div', {}, control)];
  const fields = (c: Copy) => [
    ...row('Condition', fieldControl(media, col('condition'), c.condition, (v) => { c.condition = v; save(); })),
    ...row('Missing', fieldControl(media, col('missing_items'), c.missing.join('|'), (v) => { c.missing = list(v); save(); })),
  ];
  const heading = (title: string, action: HTMLElement | null) =>
    el('div', { class: 'form-section' }, el('h3', {}, title), el('span', { class: 'spacer' }), action);
  const button = (text: string, onclick: () => void) => el('button', { type: 'button', onclick }, text);

  function draw(): void {
    const fs = formats();
    if (copies.length === 1) {
      const only = copies[0]!;
      root.replaceChildren(
        heading('Copy', fs.length > 1 ? button('Split into copies', () => {
          change(splitCopy(fs, only));
          toast('Check the condition and the missing items of each copy');
        }) : null),
        el('div', { class: 'copy' },
          el('div', { class: 'copy-title' }, fs.length ? fs.join(' + ') : 'No format yet'),
          el('div', { class: 'form' }, ...fields(only))),
        errors);
      return;
    }
    root.replaceChildren(
      heading(`Copies (${copies.length})`, button('Join into one copy', () => {
        const warning = joinWarning(copies);
        if (warning && !confirm(warning)) return;
        change([joinCopies(fs, copies)]);
        toast('Joined: the worst condition and every missing item were kept');
      })),
      ...copies.map((c, i) => el('div', { class: 'copy' },
        el('div', { class: 'copy-title' }, `Copy ${i + 1}`, el('span', { class: 'sub' }, ` · ${c.formats.join(' + ')}`)),
        el('div', { class: 'form' },
          ...row('Formats', el('div', { class: 'checks' }, fs.map((f) => el('label', {},
            el('input', { type: 'checkbox', checked: c.formats.includes(f), onchange: (e: Event) => {
              const to = checkedOf(e) ? i : null;
              const warning = moveWarning(copies, f, to);
              if (warning && !confirm(warning)) { (e.target as HTMLInputElement).checked = !checkedOf(e); return; }
              change(moveFormat(fs, copies, f, to));
            } }),
            f)))),
          ...fields(c)))),
      errors);
  }

  // after the formats change: copies lose the formats removed, and new formats join the only
  // copy, or become copies of their own once split
  function refresh(): void {
    const fs = formats();
    copies = copies.length === 1 ? [{ ...copies[0]!, formats: fs }] : normalize(fs, copies);
    save();
    draw();
  }

  draw();
  return { root, errors, refresh, removalWarning: (next) => removalWarning(copies, next) };
}
