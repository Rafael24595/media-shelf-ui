// Small DOM and text helpers used everywhere: $() finds an element of the page, el() builds
// elements (null children are skipped), toast() shows a message, list()/fold()/year()/pct()/
// countBy()/sameSet() work on CSV values and sets.

// $ is the element sel names inside root, which must be there (the page's frame: #view,
// #drawer, a slot just drawn). A missing one is a bug and throws; to ask whether something is
// there, use root.querySelector.
export function $<E extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): E {
  const found = root.querySelector<E>(sel);
  if (!found) throw new Error(`no element matches ${sel}`);
  return found;
}

// Child is what el() accepts as a child: a node, text or a number; null, undefined and false
// are skipped, so parts can be left out with a condition. Children may also come in lists.
export type Child = Node | string | number | null | undefined | false;

// Attrs are el()'s attributes: class, html (constant strings only), on<event> listeners, and
// any other attribute (true: present and empty; null, undefined, false: absent).
export type Attrs = Record<string, unknown>;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'html') n.innerHTML = String(v); // only used with constant strings
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
}

// valueOf and checkedOf read the control an input or change event came from.
export const valueOf = (e: Event): string => (e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
export const checkedOf = (e: Event): boolean => (e.target as HTMLInputElement).checked;

// list splits a CSV list value ("a|b") into its values.
export const list = (v: string | null | undefined): string[] => (v ? v.split('|') : []);

// fold is a text without accents or case, to compare and search.
export const fold = (s: string | null | undefined): string => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const year = (d: string | undefined): string => (d || '').slice(0, 4);

// todayISO is today, YYYY-MM-DD, by the local clock.
export const todayISO = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const pct = (a: number, b: number): number => (b ? Math.round((a / b) * 100) : 0);

// redrawInPlace runs redraw, which replaces what the regions hold, keeping the reader's place:
// the scroll, and the focus on the same control of the same card (found again by the card's
// id and the control's tag and text). Without it, removing the focused control lets the
// browser move the page (Chrome jumps to where the focus goes back to).
export function redrawInPlace(regions: Element[], redraw: () => void): void {
  const y = window.scrollY;
  const active = document.activeElement;
  const inside = active instanceof HTMLElement && regions.some((r) => r.contains(active)) ? active : null;
  const card = inside?.closest<HTMLElement>('[id]');
  const same = (e: Element) => e.tagName === inside?.tagName && e.textContent?.trim() === inside.textContent?.trim();
  inside?.blur();
  redraw();
  const again = inside && card ? document.getElementById(card.id) : null;
  const target = inside?.isConnected ? inside : again && [...again.querySelectorAll(inside?.tagName ?? '*')].find(same);
  if (target instanceof HTMLElement) target.focus({ preventScroll: true });
  window.scrollTo(0, y);
}

// ToastAction is a button in a toast, such as Undo (ADR-0066): it runs once, and the toast goes.
export interface ToastAction { label: string; run: () => unknown }

// toastLife is how long a toast stays, in ms: an error, or one with an action, longer, to read
// it or to get to the button.
export const toastLife = (kind: '' | 'ok' | 'err', action?: ToastAction): number => (action ? 8000 : kind === 'err' ? 7000 : 3500);

export function toast(msg: string, kind: '' | 'ok' | 'err' = '', action?: ToastAction): void {
  const t = el('div', { class: 'toast ' + kind }, msg);
  if (action) {
    t.classList.add('with-action');
    t.append(el('button', { type: 'button', class: 'toast-action', onclick: () => { t.remove(); void action.run(); } }, action.label));
  }
  $('#toasts').append(t);
  setTimeout(() => t.remove(), toastLife(kind, action));
}

// sameSet tells whether two sets hold the same values.
export const sameSet = <T>(a: Set<T>, b: Set<T>): boolean => a.size === b.size && [...a].every((v) => b.has(v));

// countBy counts the values of a list column over items, most frequent first.
export function countBy(items: Record<string, string>[], field: string): [string, number][] {
  const c = new Map<string, number>();
  for (const it of items) for (const v of list(it[field])) c.set(v, (c.get(v) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]);
}
