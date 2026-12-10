// The copies of an edition without the DOM (media-shelf ADR-0022): a copy is a group of the
// row's formats owned together (one box, or a single format), with its condition and missing
// items. Without prefixes, condition and missing_items apply to the edition as a whole; with
// several copies every value carries its copy, the copy's formats joined by "+":
// condition "DVD:3|Blu-ray+4K UHD:5", missing_items "Blu-ray+4K UHD:slipcover".

import { list } from './dom.js';

export interface Copy {
  formats: string[];
  condition: string;
  missing: string[];
}

// withoutCopy is a value of condition or missing_items without its copy prefix.
export const withoutCopy = (value: string): string => {
  const at = value.indexOf(':');
  return at < 0 ? value : value.slice(at + 1);
};

// inOrder keeps the formats of the row that are in fs, in the row's order.
const inOrder = (formats: string[], fs: string[]): string[] => formats.filter((f) => fs.includes(f));

// readCopies reads a row's copies. Without prefixes there is one copy holding every format; a
// format named by no prefix is a copy of its own. Formats no longer in the row are dropped.
export function readCopies(formats: string[], condition: string | undefined, missing: string | undefined): Copy[] {
  const conds = list(condition), miss = list(missing);
  if (![...conds, ...miss].some((v) => v.includes(':'))) {
    return [{ formats: [...formats], condition: conds[0] ?? '', missing: miss }];
  }
  const byKey = new Map<string, Copy>();
  const copyOf = (value: string): Copy => {
    const key = value.slice(0, value.indexOf(':'));
    let c = byKey.get(key);
    if (!c) byKey.set(key, (c = { formats: key.split('+'), condition: '', missing: [] }));
    return c;
  };
  for (const v of conds) if (v.includes(':')) copyOf(v).condition = withoutCopy(v);
  for (const v of miss) if (v.includes(':')) copyOf(v).missing.push(withoutCopy(v));
  return normalize(formats, [...byKey.values()]);
}

// normalize keeps each format of the row in one copy: formats no longer in the row leave
// their copy, a format in two copies stays in the first, empty copies go, and formats in no
// copy become copies of their own. Copies are ordered by their first format.
export function normalize(formats: string[], copies: Copy[]): Copy[] {
  const taken = new Set<string>();
  const out: Copy[] = [];
  for (const c of copies) {
    const fs = inOrder(formats, c.formats).filter((f) => !taken.has(f));
    fs.forEach((f) => taken.add(f));
    if (fs.length) out.push({ ...c, formats: fs });
  }
  for (const f of formats) if (!taken.has(f)) out.push({ formats: [f], condition: '', missing: [] });
  if (!out.length) out.push({ formats: [], condition: '', missing: [] });
  return out.sort((a, b) => formats.indexOf(a.formats[0] ?? '') - formats.indexOf(b.formats[0] ?? ''));
}

// writeCopies gives the condition and missing_items of the copies: unprefixed for one copy,
// prefixed for several. A copy with nothing recorded is not written, so its formats read back
// as copies of their own.
export function writeCopies(formats: string[], copies: Copy[]): { condition: string; missing_items: string } {
  const cs = normalize(formats, copies);
  if (cs.length === 1) return { condition: cs[0]!.condition, missing_items: cs[0]!.missing.join('|') };
  const key = (c: Copy) => c.formats.join('+');
  return {
    condition: cs.filter((c) => c.condition).map((c) => `${key(c)}:${c.condition}`).join('|'),
    missing_items: cs.flatMap((c) => c.missing.map((m) => `${key(c)}:${m}`)).join('|'),
  };
}

// splitCopy makes each format a copy of its own: each keeps the condition, and the missing
// items stay with the first one, to be moved where they belong.
export function splitCopy(formats: string[], copy: Copy): Copy[] {
  return formats.map((f, i) => ({ formats: [f], condition: copy.condition, missing: i === 0 ? [...copy.missing] : [] }));
}

// joinCopies makes one copy of every format, with the worst condition and every missing item.
export function joinCopies(formats: string[], copies: Copy[]): Copy {
  const conds = copies.map((c) => c.condition).filter(Boolean).sort();
  return { formats: [...formats], condition: conds[0] ?? '', missing: [...new Set(copies.flatMap((c) => c.missing))] };
}

// moveFormat puts a format in the copy at index to, taking it from the copy that had it;
// with to null the format becomes a copy of its own.
export function moveFormat(formats: string[], copies: Copy[], format: string, to: number | null): Copy[] {
  const out = copies.map((c, i) => ({ ...c, formats: i === to ? [...c.formats, format] : c.formats.filter((f) => f !== format) }));
  if (to === null) out.push({ formats: [format], condition: '', missing: [] });
  return normalize(formats, out);
}

// recorded tells whether a copy has a condition or missing items.
const recorded = (c: Copy): boolean => Boolean(c.condition) || c.missing.length > 0;

// describe is a copy and what it records, for the warnings.
const describe = (c: Copy): string =>
  `- ${c.formats.join(' + ')}: ` +
  [c.condition ? `condition ${c.condition}` : 'no condition', ...(c.missing.length ? [`missing ${c.missing.join(', ')}`] : [])].join(', ');

// joinWarning is what joining the copies would lose, to confirm first, or null when nothing
// would: every copy with the same condition and nothing missing.
export function joinWarning(copies: Copy[]): string | null {
  const conds = new Set(copies.map((c) => c.condition));
  if (conds.size <= 1 && copies.every((c) => !c.missing.length)) return null;
  return [`Join the copies into one? Each copy's own condition and missing items are lost:`,
    ...copies.map(describe),
    'The edition keeps the worst condition and every missing item.'].join('\n');
}

// moveWarning is what moving a format into the copy at index to would lose, or null: moving
// the last format of a copy that records something makes that copy, and its data, go.
export function moveWarning(copies: Copy[], format: string, to: number | null): string | null {
  const from = copies.findIndex((c) => c.formats.includes(format));
  const source = copies[from];
  if (to === null || to === from || !source || source.formats.length > 1 || !recorded(source)) return null;
  return [`Move ${format} to copy ${to + 1}? Copy ${from + 1} is left without formats and is lost:`, describe(source)].join('\n');
}

// removalWarning is what keeping only the formats next would lose, or null: the copies whose
// formats are all removed, when they record something. With one copy nothing is lost: it keeps
// its condition and missing items for the formats left.
export function removalWarning(copies: Copy[], next: string[]): string | null {
  if (copies.length < 2) return null;
  const gone = copies.filter((c) => recorded(c) && c.formats.every((f) => !next.includes(f)));
  if (!gone.length) return null;
  const removed = [...new Set(gone.flatMap((c) => c.formats))];
  return [`Remove ${removed.join(', ')}? ${gone.length === 1 ? 'Its copy is lost' : 'Their copies are lost'}, with what ${gone.length === 1 ? 'it records' : 'they record'}:`,
    ...gone.map(describe)].join('\n');
}
