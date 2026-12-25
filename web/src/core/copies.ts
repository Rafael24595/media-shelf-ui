// The copies of an edition without the DOM (media-shelf ADR-0022, ADR-0024). A copy is a group
// of what the owner holds together, named by the values of the media type's copies_by column:
// its formats (a DVD, a Blu-ray+4K UHD box), or in video games its platforms (PS3, a PS4+PS5
// box). Each copy has its condition, missing items and kinds of edition (collectors,
// steelbook…), and in video games what it is held in (formats: Physical, Code in box, Digital).
//
// Without prefixes, condition and missing_items apply to the edition as a whole. With several
// copies every value carries its copy, the copy's values joined by "+":
//   condition "DVD:3|Blu-ray+4K UHD:5", missing_items "Blu-ray+4K UHD:slipcover",
//   edition_types "PS3:collectors|Blu-ray:steelbook", formats "PS3:Physical|PS4:Digital".
// edition_types unprefixed are the whole edition's, so every copy's; a game's formats are
// prefixed only when its copies differ.
//
// A second copy of the same values is numbered, in the prefixes only (ADR-0025): two PS3
// copies are "PS3" and "PS3#2", condition "PS3:5|PS3#2:4"; the platform column keeps "PS3".
//
// printed_title is the title printed on every copy, or, when they differ, each copy's own,
// prefixed (ADR-0030): "Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express". A title has colons
// of its own, so a value is prefixed only when the text before its first colon is a copy of
// the row (titleCopy).

import { list } from './dom.js';

export interface Copy {
  units: string[];   // the values naming the copy: formats, or platforms
  n?: number;        // its number among the copies of the same units, from 2; absent for the first
  condition: string;
  missing: string[];
  kinds: string[];   // its kinds of edition (edition_types); [] for a standard one
  formats: string[]; // what it is held in, where formats do not name the copies; [] where they do
  title: string;     // the title printed on it (printed_title, ADR-0030)
}

// CopyFields are the fields of a row the copies are written in.
export interface CopyFields {
  condition?: string;
  missing_items?: string;
  edition_types?: string;
  formats?: string; // read and written only where formats do not name the copies
  printed_title?: string;
}

// withoutCopy is a value of condition, missing_items, edition_types or a game's formats without
// its copy prefix.
export const withoutCopy = (value: string): string => {
  const at = value.indexOf(':');
  return at < 0 ? value : value.slice(at + 1);
};

const prefixOf = (value: string): string => value.slice(0, value.indexOf(':'));

// numberOf is a copy's number: 1 for the first copy of its units.
const numberOf = (c: Copy): number => c.n ?? 1;

// copyName is a copy as written in a prefix: "Blu-ray+4K UHD", "PS3#2".
export const copyName = (c: Copy): string => c.units.join('+') + (numberOf(c) > 1 ? `#${numberOf(c)}` : '');

// copyLabel is a copy as shown: "Blu-ray + 4K UHD", "PS3 #2".
export const copyLabel = (c: Copy): string => c.units.join(' + ') + (numberOf(c) > 1 ? ` #${numberOf(c)}` : '');

// parseName reads a copy as written in a prefix into its units and its number.
const parseName = (name: string): { units: string[]; n: number } => {
  const [base = '', num] = name.split('#');
  return { units: base.split('+'), n: num ? Number(num) || 1 : 1 };
};
const prefixed = (value: string | undefined): boolean => list(value).some((v) => v.includes(':'));

// titleCopy is the copy a value of printed_title is prefixed with, or null when it is a title
// of its own: the text before its first colon names a copy only when its values are all
// units of the row (format and platform names never hold a colon), so "Gladiator: El
// gladiador" is a title.
export function titleCopy(value: string, units: string[]): string | null {
  const at = value.indexOf(':');
  if (at <= 0) return null;
  const key = value.slice(0, at);
  const [base = '', num, more] = key.split('#');
  if (more !== undefined || (num !== undefined && !/^[2-9]\d*$|^[1-9]\d+$/.test(num))) return null;
  return base.split('+').every((u) => units.includes(u)) ? key : null;
}
// titlesPerCopy tells whether an printed_title gives each copy its own title.
export const titlesPerCopy = (title: string | undefined, units: string[]): boolean =>
  (title ?? '').split('|').some((v) => titleCopy(v, units) !== null);
// copyTitles are the titles a row's copies carry, without their prefixes, each once, in the
// order written; sharedTitle the one title every copy carries, or '' when they differ.
export function copyTitles(title: string | undefined, units: string[]): string[] {
  const out: string[] = [];
  for (const v of (title ?? '').split('|')) {
    const t = titleCopy(v, units) === null ? v : v.slice(v.indexOf(':') + 1);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}
export const sharedTitle = (title: string | undefined, units: string[]): string => (titlesPerCopy(title, units) ? '' : title ?? '');

// heldIn are the formats a row is held in, whatever its copies: a game's "PS3:Physical|PS4:Digital"
// is Physical and Digital.
export const heldIn = (formats: string | undefined): string[] =>
  [...new Set(list(formats).flatMap((v) => withoutCopy(v).split('+')).filter(Boolean))];

// copyFree is a list field's values without their copies, for filters and counts: a missing
// item whatever its copy, a game's format whatever its platform.
export function copyFree(field: string, value: string | undefined): string[] {
  if (field === 'formats') return heldIn(value);
  if (field === 'missing_items' || field === 'edition_types') return [...new Set(list(value).map(withoutCopy))];
  return list(value);
}

// perCopy tells whether a row records something per copy; spreadsWhole, whether it also has a
// condition or missing items for the whole edition, which reading its copies gives to each.
export function perCopy(f: CopyFields, byFormats: boolean, units: string[] = []): boolean {
  return prefixed(f.condition) || prefixed(f.missing_items) || prefixed(f.edition_types) || (!byFormats && prefixed(f.formats))
    || titlesPerCopy(f.printed_title, units);
}
export function spreadsWhole(f: CopyFields, byFormats: boolean, units: string[] = []): boolean {
  return perCopy(f, byFormats, units) && !prefixed(f.condition) && !prefixed(f.missing_items) && Boolean(f.condition || f.missing_items);
}

// inOrder keeps the units of the row that are in us, in the row's order.
const inOrder = (units: string[], us: string[]): string[] => units.filter((u) => us.includes(u));

const blank = (units: string[], formats: string[], kinds: string[] = [], title = ''): Copy => ({ units, condition: '', missing: [], kinds: [...kinds], formats: [...formats], title });

// readCopies reads a row's copies. With nothing per copy there is one copy holding every unit;
// a unit named by no prefix is a copy of its own; units no longer in the row are dropped. A
// condition or missing items for the whole edition beside values per copy (an older row given
// kinds per copy) go to every copy, the missing items to the first: the owner checks them.
// Kinds of edition for the whole edition are every copy's, and so is one title for them all.
export function readCopies(units: string[], f: CopyFields, byFormats: boolean): Copy[] {
  const conds = list(f.condition), miss = list(f.missing_items), kinds = list(f.edition_types);
  const wholeKinds = prefixed(f.edition_types) ? [] : kinds;
  const formats = byFormats ? [] : list(f.formats);
  const wholeFormats = byFormats || prefixed(f.formats) ? [] : formats;
  const titles = titlesPerCopy(f.printed_title, units) ? (f.printed_title ?? '').split('|') : [];
  const wholeTitle = titles.length ? '' : f.printed_title ?? '';
  if (!perCopy(f, byFormats, units)) {
    return [{ units: [...units], condition: conds[0] ?? '', missing: miss, kinds, formats: wholeFormats, title: wholeTitle }];
  }
  const byKey = new Map<string, Copy>();
  const copyOf = (value: string): Copy => {
    const key = prefixOf(value);
    let c = byKey.get(key);
    if (!c) {
      const { units: us, n } = parseName(key);
      c = blank(us, wholeFormats, wholeKinds, wholeTitle);
      if (n > 1) c.n = n;
      byKey.set(key, c);
    }
    return c;
  };
  for (const v of formats) if (v.includes(':')) copyOf(v).formats = withoutCopy(v).split('+');
  for (const v of conds) if (v.includes(':')) copyOf(v).condition = withoutCopy(v);
  for (const v of miss) if (v.includes(':')) copyOf(v).missing.push(withoutCopy(v));
  for (const v of kinds) if (v.includes(':')) copyOf(v).kinds.push(withoutCopy(v));
  for (const v of titles) {
    const key = titleCopy(v, units);
    if (key !== null) copyOf(v).title = v.slice(key.length + 1);
  }
  const copies = normalize(units, [...byKey.values()], wholeFormats, wholeKinds, wholeTitle);
  if (spreadsWhole(f, byFormats, units)) {
    copies.forEach((c, i) => {
      c.condition = c.condition || (conds[0] ?? '');
      if (i === 0) c.missing = [...miss];
    });
  }
  return copies;
}

// normalize keeps each unit of the row in one copy: units no longer in the row leave their
// copy, a unit in two copies stays in the first, empty copies go, and units in no copy become
// copies of their own, held in formats. A numbered copy repeats units another copy holds: it
// keeps those still in the row, and copies of the same units are numbered again from 2.
// Copies are ordered by their first unit, a numbered copy after the one it repeats.
export function normalize(units: string[], copies: Copy[], formats: string[] = [], kinds: string[] = [], title = ''): Copy[] {
  const taken = new Set<string>();
  const out: Copy[] = [];
  const repeats: Copy[] = [];
  for (const c of copies) {
    if (numberOf(c) > 1) {
      const us = inOrder(units, c.units);
      if (us.length) repeats.push({ ...c, units: us });
      continue;
    }
    const us = inOrder(units, c.units).filter((u) => !taken.has(u));
    us.forEach((u) => taken.add(u));
    if (us.length) out.push({ ...c, units: us });
  }
  for (const u of units) if (!taken.has(u)) out.push(blank([u], formats, kinds, title));
  if (!out.length) out.push(blank([], formats, kinds, title));
  const next = new Map<string, number>(); // units -> the number of their next repeat
  for (const c of repeats) {
    const key = c.units.join('+');
    const n = next.get(key) ?? 2;
    next.set(key, n + 1);
    out.push({ ...c, n });
  }
  const at = (c: Copy) => units.indexOf(c.units[0] ?? '');
  const same = (a: Copy, b: Copy) => a.units.join('+') === b.units.join('+');
  // a copy's repeats right after it; copies sharing only a first unit keep their order
  return out.sort((a, b) => at(a) - at(b) || (same(a, b) ? numberOf(a) - numberOf(b) : 0));
}

// addCopy adds another copy of the units of the copy at index i, numbered after the last of
// them, with nothing recorded but, in video games, what that copy is held in, and its title.
export function addCopy(units: string[], copies: Copy[], i: number): Copy[] {
  const source = copies[i];
  if (!source) return copies;
  const same = copies.filter((c) => c.units.join('+') === source.units.join('+'));
  const n = Math.max(...same.map(numberOf)) + 1;
  return normalize(units, [...copies, { ...blank([...source.units], source.formats, [], source.title), n }]);
}

// removeCopy takes away the copy at index i; the copies of the same units after it are
// numbered again.
export function removeCopy(units: string[], copies: Copy[], i: number): Copy[] {
  return normalize(units, copies.filter((_, j) => j !== i));
}

// numbered tells whether a row has a numbered copy (PS3#2).
export const numbered = (copies: Copy[]): boolean => copies.some((c) => numberOf(c) > 1);

// writeCopies gives the fields of the copies: unprefixed for one copy, prefixed for several.
// A copy with nothing recorded is not written, so its units read back as copies of their own.
// A game's formats are written once, unprefixed, when every copy has the same; formatOrder is
// the vocabulary, for the order inside a copy.
// printed_title is written once when every copy carries the same title, and per copy, every
// copy with its own, when they do not (ADR-0030).
export function writeCopies(units: string[], copies: Copy[], byFormats: boolean, formatOrder: string[] = []): Required<Pick<CopyFields, 'condition' | 'missing_items' | 'edition_types' | 'printed_title'>> & Pick<CopyFields, 'formats'> {
  const cs = normalize(units, copies);
  const ordered = (fs: string[]) => [...fs].sort((a, b) => formatOrder.indexOf(a) - formatOrder.indexOf(b));
  const key = copyName;
  const out: ReturnType<typeof writeCopies> = cs.length === 1
    ? { condition: cs[0]!.condition, missing_items: cs[0]!.missing.join('|'), edition_types: cs[0]!.kinds.join('|'), printed_title: cs[0]!.title }
    : {
      printed_title: writeTitles(cs),
      condition: cs.filter((c) => c.condition).map((c) => `${key(c)}:${c.condition}`).join('|'),
      missing_items: cs.flatMap((c) => c.missing.map((m) => `${key(c)}:${m}`)).join('|'),
      // the same kinds on every copy are the whole edition's, unless a numbered copy needs
      // its prefix to be kept
      edition_types: new Set(cs.map((c) => c.kinds.join('|'))).size === 1 && !numbered(cs)
        ? cs[0]!.kinds.join('|')
        : cs.flatMap((c) => c.kinds.map((k) => `${key(c)}:${k}`)).join('|'),
    };
  if (!byFormats) {
    const each = cs.map((c) => ordered(c.formats).join('|'));
    // a numbered copy is known only by its prefixes, so with one the formats go per copy and
    // keep it even when it records nothing else (ADR-0025)
    out.formats = new Set(each).size === 1 && !numbered(cs)
      ? each[0]!
      : cs.filter((c) => c.formats.length).map((c) => `${key(c)}:${ordered(c.formats).join('+')}`).join('|');
  }
  return out;
}

// writeTitles is printed_title for several copies: once when they all carry the same title,
// else every copy's own; a copy given none carries the first copy's that has one.
function writeTitles(cs: Copy[]): string {
  const fallback = cs.find((c) => c.title)?.title ?? '';
  const titles = cs.map((c) => c.title || fallback);
  return new Set(titles).size <= 1 ? fallback : cs.map((c, i) => `${copyName(c)}:${titles[i]}`).join('|');
}

// splitCopy makes each unit a copy of its own: each keeps the condition, the kinds of edition
// and what it is held in, and the missing items stay with the first one, to be moved where
// they belong.
export function splitCopy(units: string[], copy: Copy): Copy[] {
  return units.map((u, i) => ({ units: [u], condition: copy.condition, missing: i === 0 ? [...copy.missing] : [], kinds: [...copy.kinds], formats: [...copy.formats], title: copy.title }));
}

// joinCopies makes one copy of every unit, with the worst condition, every missing item,
// every kind of edition and every format, and the first copy's title.
export function joinCopies(units: string[], copies: Copy[]): Copy {
  const conds = copies.map((c) => c.condition).filter(Boolean).sort();
  const all = (pick: (c: Copy) => string[]) => [...new Set(copies.flatMap(pick))];
  return { units: [...units], condition: conds[0] ?? '', missing: all((c) => c.missing), kinds: all((c) => c.kinds), formats: all((c) => c.formats), title: copies[0]?.title ?? '' };
}

// moveUnit puts a unit in the copy at index to, taking it from the copy that had it; with to
// null the unit becomes a copy of its own, held in formats.
// Numbered copies keep their units: they repeat another copy.
export function moveUnit(units: string[], copies: Copy[], unit: string, to: number | null, formats: string[] = []): Copy[] {
  const from = copies.find((c) => numberOf(c) === 1 && c.units.includes(unit));
  const out = copies.map((c, i) => (numberOf(c) > 1 ? c : { ...c, units: i === to ? [...c.units, unit] : c.units.filter((u) => u !== unit) }));
  if (to === null) out.push(blank([unit], formats, [], from?.title ?? ''));
  return normalize(units, out, formats, [], from?.title ?? '');
}

// recorded tells whether a copy has a condition, missing items or kinds of edition.
export const recorded = (c: Copy): boolean => Boolean(c.condition) || c.missing.length > 0 || c.kinds.length > 0;

// describe is a copy and what it records, for the warnings.
const describe = (c: Copy, titled = false): string =>
  `- ${copyLabel(c)}: ` +
  [...(titled ? [`“${c.title}”`] : []), c.condition ? `condition ${c.condition}` : 'no condition',
    ...(c.missing.length ? [`missing ${c.missing.join(', ')}`] : []),
    ...(c.kinds.length ? [`edition ${c.kinds.join(', ')}`] : [])].join(', ');

// joinWarning is what joining the copies would lose, to confirm first, or null when nothing
// would: every copy with the same condition and kinds of edition, and nothing missing.
export function joinWarning(copies: Copy[]): string | null {
  const conds = new Set(copies.map((c) => c.condition));
  const kinds = new Set(copies.map((c) => [...c.kinds].sort().join('|')));
  const titles = new Set(copies.map((c) => c.title));
  if (conds.size <= 1 && kinds.size <= 1 && titles.size <= 1 && copies.every((c) => !c.missing.length)) return null;
  return [`Join the copies into one? Each copy's own ${titles.size > 1 ? 'title, ' : ''}condition, missing items and kinds of edition are lost:`,
    ...copies.map((c) => describe(c, titles.size > 1)),
    `The edition keeps ${titles.size > 1 ? 'the first copy\'s title, ' : ''}the worst condition, every missing item and every kind of edition.`].join('\n');
}

// moveWarning is what moving a unit into the copy at index to would lose, or null: moving the
// last unit of a copy that records something makes that copy, and its data, go.
export function moveWarning(copies: Copy[], unit: string, to: number | null): string | null {
  const from = copies.findIndex((c) => numberOf(c) === 1 && c.units.includes(unit));
  const source = copies[from];
  if (to === null || to === from || !source || source.units.length > 1 || !recorded(source)) return null;
  return [`Move ${unit} to copy ${to + 1}? Copy ${from + 1} is left empty and is lost:`, describe(source)].join('\n');
}

// removalWarning is what keeping only the units next would lose, or null: the copies whose
// units are all removed, when they record something. With one copy nothing is lost: it keeps
// what it records for the units left.
export function removalWarning(copies: Copy[], next: string[]): string | null {
  if (copies.length < 2) return null;
  const gone = copies.filter((c) => recorded(c) && c.units.every((u) => !next.includes(u)));
  if (!gone.length) return null;
  const removed = [...new Set(gone.flatMap((c) => c.units))];
  return [`Remove ${removed.join(', ')}? ${gone.length === 1 ? 'Its copy is lost' : 'Their copies are lost'}, with what ${gone.length === 1 ? 'it records' : 'they record'}:`,
    ...gone.map((c) => describe(c))].join('\n');
}

// heldOnlyDigitally tells whether a copy is held only in digital formats, so it has no
// condition and no missing pieces (media-shelf ADR-0029): where formats name the copies, by
// its own; in video games, by the formats of the copy, or else the row's (rowFormats, every
// copy's when unprefixed). A copy held in nothing yet is not judged.
export function heldOnlyDigitally(c: Copy, byFormats: boolean, digital: string[], rowFormats: string[]): boolean {
  const held = byFormats ? c.units : c.formats.length ? c.formats : rowFormats;
  return held.length > 0 && held.every((f) => digital.includes(f));
}

// dropPhysical empties the condition and missing pieces of the copies isDigital tells, and
// answers how many it changed.
export function dropPhysical(copies: Copy[], isDigital: (c: Copy) => boolean): number {
  let changed = 0;
  for (const c of copies) {
    if (!isDigital(c) || (!c.condition && !c.missing.length)) continue;
    c.condition = '';
    c.missing = [];
    changed++;
  }
  return changed;
}

// lacksCondition tells whether a row has a copy that should have a condition and has none:
// every copy not held only digitally (media-shelf ADR-0029), a row held in nothing yet among
// them. units are the row's formats or platforms, as byFormats says; digital the digital
// formats.
export function lacksCondition(units: string[], f: CopyFields, byFormats: boolean, digital: string[]): boolean {
  const rowFormats = byFormats || f.formats?.includes(':') ? [] : list(f.formats);
  return readCopies(units, f, byFormats).some((c) => !c.condition && !heldOnlyDigitally(c, byFormats, digital, rowFormats));
}
