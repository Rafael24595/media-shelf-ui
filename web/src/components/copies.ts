// The Copy section of the item form (media-shelf ADR-0022, ADR-0024, ADR-0025): the condition,
// missing items and kinds of edition of the edition, or of each of its copies once split;
// in video games, whose copies are their platforms, also what each copy is held in. Each copy
// can be owned again (another PS3 copy, numbered PS3 #2). Each copy has its printed title,
// the one printed on it (media-shelf ADR-0030): the field is the copy's, not the edition's.
// The rules are in core/copies.ts.

import type { Column, Fields } from '../core/api-types.js';
import {
  type Copy, addCopy, copyLabel, dropPhysical, heldOnlyDigitally, joinCopies, joinWarning, moveUnit, moveWarning, normalize, readCopies,
  recorded, removalWarning, removeCopy, splitCopy, spreadsWhole, writeCopies,
} from '../core/copies.js';
import { checkedOf, el, list, toast } from '../core/dom.js';
import { copiesBy, copiesByFormats, schema } from '../core/model.js';
import { label, valueLabel } from '../core/labels.js';
import { fieldControl } from './fields.js';

export interface CopiesEditor {
  root: HTMLElement;
  errors: HTMLElement; // where the errors of the fields it edits go
  refresh: () => void; // draws it again after the units (formats, or platforms) change
  removalWarning: (next: string[]) => string | null; // what keeping only these units would lose
}

// copiesEditor edits draft.condition, draft.missing_items, draft.edition_types and
// draft.printed_title, and in video games draft.formats; columns are the media type's,
// formatVocabulary its formats.
export function copiesEditor(media: string, draft: Fields, columns: Column[], formatVocabulary: string[]): CopiesEditor {
  const col = (name: string) => columns.find((c) => c.name === name)!;
  const byFormats = copiesByFormats(media);
  const unitField = copiesBy(media);
  const unitNoun = label(media, unitField);
  const units = () => list(draft[unitField]);
  // a new copy is held in what the row is held in, while it says one thing for all
  const defaultFormats = () => (byFormats || draft.formats?.includes(':') ? [] : list(draft.formats));
  let copies: Copy[] = readCopies(units(), draft, byFormats);
  const root = el('div', { class: 'copies' });
  const errors = el('div', { class: 'fielderr' });
  const spread = spreadsWhole(draft, byFormats, units());

  const save = () => Object.assign(draft, writeCopies(units(), copies, byFormats, formatVocabulary));
  // a copy held only digitally has no condition or missing pieces (media-shelf ADR-0029): the
  // fields are not offered, and what it had goes when it becomes one
  const digitalFormats = (schema().vocabularies.digital_formats ?? []) as string[];
  const digital = (c: Copy) => heldOnlyDigitally(c, byFormats, digitalFormats, defaultFormats());
  const dropOnDigital = () => {
    if (dropPhysical(copies, digital)) toast('Condition and missing items removed: a digital copy has none');
  };
  const change = (next: Copy[]) => { copies = next; dropOnDigital(); save(); draw(); };
  const row = (name: string, control: HTMLElement) => [el('label', { class: 'k' }, name), el('div', {}, control)];
  const checks = (values: string[], on: (v: string) => boolean, toggle: (v: string, e: Event) => void) =>
    el('div', { class: 'checks' }, values.map((v) => el('label', {},
      el('input', { type: 'checkbox', checked: on(v), onchange: (e: Event) => toggle(v, e) }), v)));
  // heldIn: what a game's copy is held in (Physical, Code in box, Digital)
  const heldIn = (c: Copy) => row(label(media, 'formats'), checks(formatVocabulary, (f) => c.formats.includes(f), (f, e) => {
    const was = digital(c);
    c.formats = checkedOf(e) ? [...c.formats, f] : c.formats.filter((x) => x !== f);
    dropOnDigital();
    save();
    if (digital(c) !== was) draw(); // its condition and missing items come or go
  }));
  // each copy's title (media-shelf ADR-0030), first in it; with several copies whose titles
  // differ, a note above them says the item goes by its original title
  const titleNote = el('div', { class: 'title-note' });
  const sameTitles = () => new Set(copies.map((c) => c.title)).size <= 1;
  function drawTitleNote(): void {
    titleNote.replaceChildren(...(copies.length < 2 || sameTitles() ? [] : [
      el('p', { class: 'sub copy-notice' }, `The copies have different titles: the item is shown by its ${label(media, 'original_title').toLowerCase()}.`)]));
  }
  const copyTitle = (c: Copy) => {
    const input = el('input', { type: 'text', class: 'title-input', value: c.title, 'aria-required': 'true', oninput: (e: Event) => {
      c.title = (e.target as HTMLInputElement).value;
      save();
      drawTitleNote();
    } }) as HTMLInputElement;
    return [el('label', { class: 'k' }, label(media, 'printed_title'), el('span', { class: 'req' }, ' *')), el('div', {}, input)];
  };
  const fields = (c: Copy) => [
    ...copyTitle(c),
    ...(byFormats ? [] : heldIn(c)),
    ...row(label(media, 'edition_types'), fieldControl(media, col('edition_types'), c.kinds.join('|'), (v) => { c.kinds = list(v); save(); })),
    ...(digital(c) ? [] : [
      ...row('Condition', fieldControl(media, col('condition'), c.condition, (v) => { c.condition = v; save(); })),
      ...row('Missing', fieldControl(media, col('missing_items'), c.missing.join('|'), (v) => { c.missing = list(v); save(); })),
    ]),
  ];
  const heading = (title: string, action: HTMLElement | null) =>
    el('div', { class: 'form-section' }, el('h3', {}, title), el('span', { class: 'spacer' }), action);
  const button = (text: string, onclick: () => void) => el('button', { type: 'button', onclick }, text);
  const notice = () => (spread ? [el('p', { class: 'sub copy-notice' },
    'The condition and missing items were noted for the whole edition: each copy shows them until you set its own.')] : []);
  const ORDINALS = ['', '', 'second', 'third', 'fourth', 'fifth'];
  const ordinal = (n: number) => `${ORDINALS[n] ?? `copy ${n}`}${ORDINALS[n] ? ' copy' : ''}`;
  const sub = (c: Copy) => el('span', { class: 'sub' }, ` · ${[copyLabel(c), ...c.kinds.map((k) => valueLabel('edition_types', k))].join(' · ')}`);
  const another = (i: number) => button(`Another ${copies[i]!.units.join(' + ')} copy`, () => {
    change(addCopy(units(), copies, i));
    toast(byFormats ? 'Give the new copy its condition, edition or missing items: a copy with nothing noted is not kept'
      : 'Note the new copy\'s condition, edition and missing items');
  });
  const remove = (i: number) => button('Remove this copy', () => {
    const c = copies[i]!;
    if (recorded(c) && !confirm(`Remove ${copyLabel(c)}? What it records is lost:\n${[c.condition && `condition ${c.condition}`, ...c.missing, ...c.kinds].filter(Boolean).join(', ')}`)) return;
    change(removeCopy(units(), copies, i));
  });
  // a numbered copy repeats its units: they are shown, not chosen
  const repeated = (c: Copy) => row(unitNoun, el('div', { class: 'repeats' }, c.units.join(' + '), el('span', { class: 'sub' }, ` · ${ordinal(c.n ?? 1)}`)));
  const unkept = (c: Copy) => (byFormats && (c.n ?? 1) > 1 && !recorded(c)
    ? [el('p', { class: 'sub copy-notice' }, 'Give this copy a condition, an edition or missing items, or it is not kept.')] : []);

  function draw(): void {
    const us = units();
    drawTitleNote();
    if (copies.length === 1) {
      const only = copies[0]!;
      root.replaceChildren(
        heading('Copy', us.length > 1 ? button('Split into copies', () => {
          change(splitCopy(us, only));
          toast('Check the condition, the missing items and the edition of each copy');
        }) : null),
        el('div', { class: 'copy' },
          // another copy of a single platform or format; an edition of several, not split, has none
          us.length === 1
            ? el('div', { class: 'copy-title with-action' }, us[0]!, el('span', { class: 'sub' }), another(0))
            : el('div', { class: 'copy-title' }, us.length ? us.join(' + ') : `No ${unitNoun.toLowerCase()} yet`),
          el('div', { class: 'form' }, ...fields(only))),
        errors);
      return;
    }
    root.replaceChildren(
      heading(`Copies (${copies.length})`, button('Join into one copy', () => {
        const warning = joinWarning(copies);
        if (warning && !confirm(warning)) return;
        change([joinCopies(us, copies)]);
        toast('Joined: the worst condition and every missing item were kept');
      })),
      ...notice(),
      titleNote,
      ...copies.map((c, i) => el('div', { class: 'copy' },
        el('div', { class: 'copy-title with-action' }, `Copy ${i + 1}`, sub(c), (c.n ?? 1) > 1 ? remove(i) : another(i)),
        ...unkept(c),
        el('div', { class: 'form' },
          ...((c.n ?? 1) > 1 ? repeated(c) : row(unitNoun, checks(us, (u) => c.units.includes(u), (u, e) => {
            const to = checkedOf(e) ? i : null;
            const warning = moveWarning(copies, u, to);
            if (warning && !confirm(warning)) { (e.target as HTMLInputElement).checked = !checkedOf(e); return; }
            change(moveUnit(us, copies, u, to, defaultFormats()));
          }))),
          ...fields(c)))),
      errors);
  }

  // after the units change: copies lose the units removed, and new units join the only copy,
  // or become copies of their own once split
  function refresh(): void {
    const us = units();
    copies = copies.length === 1 ? [{ ...copies[0]!, units: us }] : normalize(us, copies, defaultFormats());
    dropOnDigital();
    save();
    draw();
  }

  draw();
  return { root, errors, refresh, removalWarning: (next) => removalWarning(copies, next) };
}
