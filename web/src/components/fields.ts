// Form controls built from the schema: a control per column type, the chip editor for free
// lists and the multi-select used by the list filters.

import type { Column } from '../core/api-types.js';
import { checkedOf, el, fold, list, sameSet, valueOf } from '../core/dom.js';
import { MISSING_LABELS } from '../core/labels.js';
import type { ListFilter } from '../core/listview.js';
import { schema, vocab } from '../core/model.js';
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
  const search = el('input', { type: 'search', placeholder: 'Filtrar opciones…' });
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
      .map(([v, n]) => el('label', { title: last && filter.values.has(v) ? 'Tiene que quedar al menos uno marcado' : null },
        el('input', {
          type: 'checkbox', checked: filter.values.has(v), disabled: last && filter.values.has(v),
          onchange: (e: Event) => { if (checkedOf(e)) filter.values.add(v); else filter.values.delete(v); changed(); },
        }), el('span', {}, labelFor(v)), el('span', { class: 'n' }, n))));
    if (!listBox.childNodes.length) listBox.append(el('div', { class: 'sub' }, 'Sin opciones'));
  };
  const radioName = 'ms' + Math.random().toString(36).slice(2);
  const anyRadio = el('input', { type: 'radio', name: radioName, onchange: () => { filter.all = false; onChange(); } });
  const allRadio = el('input', { type: 'radio', name: radioName, onchange: () => { filter.all = true; onChange(); } });
  const anyLabel = el('label', {}, anyRadio, 'cualquiera');
  const allLabel = el('label', {}, allRadio, 'todos');
  // the choice only matters with two or more values ticked; the tooltips use them as example
  const drawMode = () => {
    const ticked = options.map(([v]) => v).filter((v) => filter.values.has(v));
    const show = modes && ticked.length >= 2;
    anyLabel.hidden = allLabel.hidden = !show;
    anyRadio.checked = !filter.all;
    allRadio.checked = filter.all;
    if (!show) return;
    const [a, b] = ticked.map(labelFor);
    anyLabel.title = `Muestra las filas que tienen al menos uno de los valores marcados (por ejemplo, ${a} o ${b})`;
    allLabel.title = `Muestra solo las filas que tienen todos los valores marcados a la vez (por ejemplo, ${a} y ${b})`;
  };
  const mode = el('div', { class: 'ms-mode' },
    modes ? anyLabel : null,
    modes ? allLabel : null,
    selectAll ? el('button', { type: 'button', onclick: () => { for (const [v] of options) filter.values.add(v); changed(); } }, 'Marcar todas') : null,
    defaults !== null
      ? el('button', { type: 'button', onclick: () => { filter.values.clear(); for (const v of defaults) filter.values.add(v); changed(); } }, 'Restablecer')
      : el('button', { type: 'button', onclick: () => { filter.values.clear(); filter.all = false; changed(); } }, 'Limpiar'));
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

export function chipEditor(values: string[], suggestions: string[], onChange: (values: string[]) => void): HTMLElement {
  let current = [...values];
  const wrap = el('div', { class: 'chipedit' });
  const dlId = 'dl' + Math.random().toString(36).slice(2);
  const input = el('input', { type: 'text', list: dlId, placeholder: 'Añadir…' });
  const dl = el('datalist', { id: dlId }, suggestions.map((s) => el('option', { value: s })));
  function draw() {
    wrap.replaceChildren(
      ...current.map((v, i) => el('span', { class: 'chip' }, v, el('button', {
        type: 'button', 'aria-label': 'Quitar ' + v,
        onclick: () => { current.splice(i, 1); onChange(current); draw(); input.focus(); },
      }, '×'))),
      input, dl);
  }
  function commit() {
    const v = input.value.trim().replace(/\|/g, '/');
    if (v && !current.includes(v)) { current.push(v); onChange(current); }
    input.value = '';
    draw();
    input.focus();
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
    else if (e.key === 'Backspace' && !input.value && current.length) { current.pop(); onChange(current); draw(); input.focus(); }
  });
  input.addEventListener('change', () => { if (suggestions.includes(input.value.trim())) commit(); });
  input.addEventListener('blur', () => { if (input.value.trim()) commit(); });
  draw();
  return wrap;
}

// fieldControl is the control that edits a column's value; set receives the new value.
export function fieldControl(media: string, col: Column, value: string | undefined, set: (value: string) => void): HTMLElement {
  const v = vocab(col, media);
  if (col.type === 'id') return el('div', { class: 'mono', style: 'padding-top:6px' }, value || '(se asigna al guardar)');
  if (col.type === 'boolean') {
    return el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: value === 'true', onchange: (e: Event) => set(String(checkedOf(e))) }), 'Sí');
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
  if (col.type === 'list' && v) {
    const cur = new Set(list(value));
    return el('div', { class: 'checks' }, v.map((k) => el('label', {},
      el('input', { type: 'checkbox', checked: cur.has(k), onchange: (e: Event) => { if (checkedOf(e)) cur.add(k); else cur.delete(k); set(v.filter((x) => cur.has(x)).join('|')); } }),
      col.name === 'missing_items' ? MISSING_LABELS[k] || k : k)));
  }
  if (col.type === 'list') {
    const all = new Set<string>();
    for (const it of state.data[media]?.items ?? []) for (const x of list(it[col.name])) all.add(x);
    return chipEditor(list(value), [...all].sort(), (arr) => set(arr.join('|')));
  }
  if (col.name === 'synopsis' || col.name === 'notes') {
    return el('textarea', { oninput: (e: Event) => set(valueOf(e)) }, value || '');
  }
  return el('input', {
    type: 'text', value: value || '', oninput: (e: Event) => set(valueOf(e)),
    placeholder: col.type === 'date' ? 'AAAA o AAAA-MM-DD' : col.type === 'isbn' ? 'Solo dígitos' : '',
  });
}
