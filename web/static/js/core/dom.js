// Small DOM and text helpers used everywhere: el() builds elements (null children are
// skipped), toast() shows a message, list()/fold()/year()/pct()/countBy()/sameSet() work on
// CSV values and sets.

export const $ = (sel, root = document) => root.querySelector(sel);

export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v; // only used with constant strings
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
}

export const list = (v) => (v ? v.split('|') : []);

export const fold = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const year = (d) => (d || '').slice(0, 4);

export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

export function toast(msg, kind = '') {
  const t = el('div', { class: 'toast ' + kind }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'err' ? 7000 : 3500);
}

// sameSet tells whether two sets hold the same values.
export const sameSet = (a, b) => a.size === b.size && [...a].every((v) => b.has(v));

export function countBy(items, field) {
  const c = new Map();
  for (const it of items) for (const v of list(it[field])) c.set(v, (c.get(v) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]);
}
