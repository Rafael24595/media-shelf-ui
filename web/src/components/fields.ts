// Form controls built from the schema: a control per column type, the chip editor for free
// lists (and for countries, by name or code: ADR-0020) and the multi-select used by the list
// filters.

import type { Column } from '../core/api-types.js';
import { FUTURE_NOTE, isFuture } from '../core/dates.js';
import { checkedOf, el, fold, list, sameSet, todayISO, valueOf } from '../core/dom.js';
import { countryName, countryOptions, parseCountry } from '../core/countries.js';
import { label, valueLabel } from '../core/labels.js';
import type { ListFilter } from '../core/listview.js';
import { inVocabOrder, readVocab, schema, vocab } from '../core/model.js';
import { state } from '../core/state.js';

// multiSelect renders a dropdown button with a checkbox list (searchable when long). The list
// closes on a click outside, Escape, or when the page scrolls (it would be left floating away
// from its button).
//   modes: with two or more values ticked, choose whether rows need any or all of them
//     (filter.all), «cualquiera» or «todos»; their tooltips explain it with the ticked values;
//   selectAll: a button that ticks every option;
//   defaults: the values ticked when nothing was chosen (a Set). The list then always keeps
//     one ticked, «Restablecer» goes back to them, and the button only shows a count when
//     the choice differs. Without defaults, nothing ticked means no filter and «Limpiar»
//     unticks everything.
export function multiSelect(
  title: string, options: [value: string, count: number | ''][], filter: ListFilter, onChange: () => void, // count '': none shown
  labelFor: (value: string) => string = (v) => v,
  { modes = true, selectAll = false, defaults = null }: { modes?: boolean; selectAll?: boolean; defaults?: Set<string> | null } = {},
): HTMLElement {
  const wrap = el('div', { class: 'ms' });
  const btn = el('button', { type: 'button', class: 'ms-btn', 'aria-haspopup': 'true', 'aria-expanded': 'false' });
  const panel = el('div', { class: 'ms-panel', hidden: true });
  const search = el('input', { type: 'search', placeholder: 'Filter options…' });
  const listBox = el('div', { class: 'ms-list' });
  const isDefault = () => defaults !== null && sameSet(filter.values, defaults);
  const changed = () => { drawBtn(); drawList(); drawMode(); onChange(); };
  const drawBtn = () => {
    const n = isDefault() ? 0 : filter.values.size;
    btn.replaceChildren(...[title, n ? el('span', { class: 'ms-n' }, n) : null, el('span', { class: 'ms-caret' }, '▾')].filter((x) => x !== null));
    btn.classList.toggle('on', n > 0);
  };
  const drawList = () => {
    const q = fold(search.value.trim());
    // with defaults, the last ticked value cannot be unticked
    const last = defaults !== null && filter.values.size === 1;
    listBox.replaceChildren(...options
      .filter(([v]) => !q || fold(labelFor(v)).includes(q))
      .map(([v, n]) => el('label', { title: last && filter.values.has(v) ? 'At least one has to stay ticked' : null },
        el('input', {
          type: 'checkbox', checked: filter.values.has(v), disabled: last && filter.values.has(v),
          onchange: (e: Event) => { if (checkedOf(e)) filter.values.add(v); else filter.values.delete(v); changed(); },
        }), el('span', {}, labelFor(v)), el('span', { class: 'n' }, n))));
    if (!listBox.childNodes.length) listBox.append(el('div', { class: 'sub' }, 'No options'));
  };
  const radioName = 'ms' + Math.random().toString(36).slice(2);
  const anyRadio = el('input', { type: 'radio', name: radioName, onchange: () => { filter.all = false; onChange(); } });
  const allRadio = el('input', { type: 'radio', name: radioName, onchange: () => { filter.all = true; onChange(); } });
  const anyLabel = el('label', {}, anyRadio, 'any');
  const allLabel = el('label', {}, allRadio, 'all');
  // the choice only matters with two or more values ticked; the tooltips use them as example
  const drawMode = () => {
    const ticked = options.map(([v]) => v).filter((v) => filter.values.has(v));
    const show = modes && ticked.length >= 2;
    anyLabel.hidden = allLabel.hidden = !show;
    anyRadio.checked = !filter.all;
    allRadio.checked = filter.all;
    if (!show) return;
    const [a, b] = ticked.map(labelFor);
    anyLabel.title = `Shows the rows that have at least one of the ticked values (for example, ${a} or ${b})`;
    allLabel.title = `Shows only the rows that have every ticked value at once (for example, ${a} and ${b})`;
  };
  const mode = el('div', { class: 'ms-mode' },
    modes ? anyLabel : null,
    modes ? allLabel : null,
    selectAll ? el('button', { type: 'button', onclick: () => { for (const [v] of options) filter.values.add(v); changed(); } }, 'Select all') : null,
    defaults !== null
      ? el('button', { type: 'button', onclick: () => { filter.values.clear(); for (const v of defaults) filter.values.add(v); changed(); } }, 'Reset')
      : el('button', { type: 'button', onclick: () => { filter.values.clear(); filter.all = false; changed(); } }, 'Clear'));
  panel.append(...(options.length > 12 ? [search, listBox, mode] : [listBox, mode]));
  search.addEventListener('input', drawList);
  const close = (e?: Event) => {
    if (e?.type === 'mousedown' && wrap.contains(e.target as Node)) return;
    panel.hidden = true; btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', close);
    window.removeEventListener('scroll', close);
  };
  btn.addEventListener('click', () => {
    if (!panel.hidden) { close(); return; }
    document.querySelectorAll<HTMLElement>('.ms-panel').forEach((p) => (p.hidden = true));
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
    drawList();
    drawMode();
    if (options.length > 12) search.focus({ preventScroll: true });
    setTimeout(() => {
      document.addEventListener('mousedown', close);
      window.addEventListener('scroll', close, { passive: true });
    });
  });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); } });
  wrap.append(btn, panel);
  drawBtn();
  return wrap;
}

// ChipOptions say how a chip editor offers, shows and reads its values; by default as typed.
export interface ChipOptions {
  suggestions: string[];                   // offered while typing
  show?: (value: string) => string;        // a chip's text (its value goes in its tooltip)
  read?: (typed: string) => string | null; // the value of what was typed; null when not valid
  invalid?: string;                        // said when read gives null
}

const asTyped = (typed: string): string | null => typed.replace(/\|/g, '/') || null;

// chipEditor edits a free list as chips: Enter or a comma adds what was typed, Backspace on
// an empty box removes the last one. What cannot be read stays in the box, marked.
export function chipEditor(values: string[], opts: ChipOptions, onChange: (values: string[]) => void): HTMLElement {
  const { suggestions, show = (v: string) => v, read = asTyped, invalid = '' } = opts;
  const current = [...values];
  const wrap = el('div', { class: 'chipedit' });
  const dlId = 'dl' + Math.random().toString(36).slice(2);
  const input = el('input', { type: 'text', list: dlId, placeholder: 'Add…' });
  const dl = el('datalist', { id: dlId }, suggestions.map((s) => el('option', { value: s })));
  function draw() {
    wrap.replaceChildren(
      ...current.map((v, i) => el('span', { class: 'chip', title: show(v) === v ? null : v }, show(v), el('button', {
        type: 'button', 'aria-label': 'Remove ' + show(v),
        onclick: () => { current.splice(i, 1); onChange(current); draw(); input.focus(); },
      }, '×'))),
      input, dl);
  }
  // commit adds what was typed. typing: the box keeps the focus to type the next value, and
  // says why when what was typed cannot be read. Not on blur: the focus has moved on (to a
  // select being opened, say), and taking it back would close that select.
  function commit(typing: boolean) {
    const typed = input.value.trim();
    if (!typed) return;
    const v = read(typed);
    if (v === null) {
      input.setCustomValidity(invalid || 'Invalid value');
      if (typing) input.reportValidity();
      return;
    }
    if (!current.includes(v)) { current.push(v); onChange(current); }
    input.value = '';
    draw();
    if (typing) input.focus();
  }
  // a suggestion picked from the list is added at once; the box keeps the focus
  input.addEventListener('input', (e) => {
    input.setCustomValidity('');
    const picked = (e as InputEvent).inputType === 'insertReplacementText' || !(e as InputEvent).inputType;
    if (picked && suggestions.includes(input.value.trim())) commit(true);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(true); }
    else if (e.key === 'Backspace' && !input.value && current.length) { current.pop(); onChange(current); draw(); input.focus(); }
  });
  // leaving the box (change comes just before blur) adds what was typed, without taking the
  // focus back
  input.addEventListener('change', () => commit(false));
  input.addEventListener('blur', () => commit(false));
  draw();
  return wrap;
}

// calendarIcon is the calendar button's picture.
function calendarIcon(): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5 1.5v3M11 1.5v3"/>';
  return svg;
}


// CHOSEN_BY_TYPING are the list columns with a vocabulary edited by typing, not ticking.
const CHOSEN_BY_TYPING = new Set(['platform', 'formats', 'missing_items', 'edition_types']);

// fieldControl is the control that edits a column's value; set receives the new value.
export function fieldControl(media: string, col: Column, value: string | undefined, set: (value: string) => void): HTMLElement {
  const v = vocab(col, media);
  if (col.type === 'id') return el('div', { class: 'mono', style: 'padding-top:6px' }, value || '(assigned on save)');
  // when it was added: set by the server, never changed (ADR-0063)
  if (col.name === 'created') return el('div', { class: 'mono', style: 'padding-top:6px' }, value || '(set on save)');
  // when it was last consumed: typed to the year, the month or the day, picked in the
  // browser's calendar, or today at a click; marked consumed without one, the server dates it
  // on saving (ADR-0063). Not a date input, which takes whole days only: 2026 stays possible.
  // Never in the future: the calendar offers none, and one typed is said at once (ADR-0077).
  if (col.name === 'consumed_on') {
    const note = el('span', { class: 'field-note err', 'aria-live': 'polite' });
    const check = (v: string) => {
      const future = isFuture(v.trim(), todayISO());
      note.textContent = future ? FUTURE_NOTE : '';
      input.setAttribute('aria-invalid', String(future));
    };
    const input = el('input', { type: 'text', value: value || '', inputmode: 'numeric', placeholder: 'YYYY, YYYY-MM or YYYY-MM-DD', oninput: (e: Event) => { set(valueOf(e)); check(valueOf(e)); } }) as HTMLInputElement;
    const fill = (day: string) => { input.value = day; set(day); check(day); };
    // the calendar is a date input of its own, out of sight, opened by its button; up to today
    const picker = el('input', { type: 'date', class: 'picker', tabindex: '-1', 'aria-hidden': 'true', onchange: (e: Event) => { if (valueOf(e)) fill(valueOf(e)); } }) as HTMLInputElement;
    const calendar = el('button', { type: 'button', class: 'icon', title: 'Pick a day', 'aria-label': 'Pick a day', onclick: () => {
      picker.max = todayISO(); // today, as the calendar opens: the page may have been open since yesterday
      picker.value = /^\d{4}-\d{2}-\d{2}$/.test(input.value) && !isFuture(input.value, picker.max) ? input.value : picker.max;
      try { picker.showPicker(); } catch { picker.focus(); }
    } }, calendarIcon());
    const today = el('button', { type: 'button', onclick: () => fill(todayISO()) }, 'Today');
    check(value || '');
    return el('div', { class: 'date-field' }, input, el('span', { class: 'picker-box' }, calendar, picker), today, note);
  }
  if (col.type === 'boolean') {
    // an optional one writes true or nothing, which counts as false: a favourite (media-shelf ADR-0028)
    const off = col.required ? 'false' : '';
    return el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: value === 'true', onchange: (e: Event) => set(checkedOf(e) ? 'true' : off) }), 'Yes');
  }
  if (col.name === 'condition') {
    const scale = (schema().vocabularies.condition_scale ?? {}) as Record<string, string>;
    return el('select', { onchange: (e: Event) => set(valueOf(e)) }, el('option', { value: '' }, '—'),
      ['5', '4', '3', '2', '1'].map((k) => el('option', { value: k, selected: value === k }, `${k} · ${scale[k]}`)));
  }
  if (col.name === 'rating') {
    return el('select', { onchange: (e: Event) => set(valueOf(e)) }, el('option', { value: '' }, '—'),
      Array.from({ length: 10 }, (_, i) => String(10 - i)).map((k) => el('option', { value: k, selected: value === k }, k)));
  }
  if (col.type === 'enum' && v) {
    return el('select', { onchange: (e: Event) => set(valueOf(e)) }, col.required ? null : el('option', { value: '' }, '—'),
      v.map((k) => el('option', { value: k, selected: value === k }, k)));
  }
  // the platform, the formats and the missing items are typed and chosen from their
  // vocabulary (ADR-0031): the platforms are too many to tick, the others follow for
  // consistency
  if (col.type === 'list' && v && CHOSEN_BY_TYPING.has(col.name)) {
    const show = (k: string) => valueLabel(col.name, k);
    return chipEditor(list(value), {
      suggestions: v.map(show), show, read: (typed) => readVocab(v, typed, show),
      invalid: `${label(media, col.name)}: not in the list; type part of a name and choose it`,
    }, (arr) => set(inVocabOrder(v, arr).join('|')));
  }
  if (col.type === 'list' && v) {
    const cur = new Set(list(value));
    return el('div', { class: 'checks' }, v.map((k) => el('label', {},
      el('input', { type: 'checkbox', checked: cur.has(k), onchange: (e: Event) => { if (checkedOf(e)) cur.add(k); else cur.delete(k); set(v.filter((x) => cur.has(x)).join('|')); } }),
      valueLabel(col.name, k))));
  }
  if (col.name === 'countries') {
    return chipEditor(list(value), {
      suggestions: countryOptions(), show: countryName, read: parseCountry,
      invalid: 'Not a known country: type its name or its ISO code (ES, MX, US…)',
    }, (arr) => set(arr.join('|')));
  }
  if (col.type === 'list') {
    const all = new Set<string>();
    for (const it of state.data[media]?.items ?? []) for (const x of list(it[col.name])) all.add(x);
    return chipEditor(list(value), { suggestions: [...all].sort() }, (arr) => set(arr.join('|')));
  }
  if (col.name === 'synopsis' || col.name === 'notes') {
    return el('textarea', { oninput: (e: Event) => set(valueOf(e)) }, value || '');
  }
  return el('input', {
    type: 'text', value: value || '', oninput: (e: Event) => set(valueOf(e)),
    placeholder: col.type === 'date' ? 'YYYY or YYYY-MM-DD' : col.type === 'isbn' ? 'Digits only' : '',
  });
}
