// Countries (media-shelf ADR-0017, ADR-0020): the data keeps ISO 3166-1 alpha-2 codes; the
// interface shows them by their Spanish names and accepts either the code or the name
// wherever the owner types one. The names come from the browser (Intl.DisplayNames), so
// there is no table of names to keep. No DOM.

import { fold, list } from './dom.js';
import { schema } from './model.js';

let long: Intl.DisplayNames | null = null;
let short: Intl.DisplayNames | null = null;

// regionName is a code's name in one style, or null when the browser does not know it.
function regionName(style: 'long' | 'short', code: string): string | null {
  const names = style === 'long'
    ? (long ??= new Intl.DisplayNames(['es'], { type: 'region', fallback: 'none' }))
    : (short ??= new Intl.DisplayNames(['es'], { type: 'region', style: 'short', fallback: 'none' }));
  try {
    return names.of(code) ?? null;
  } catch {
    return null; // not a well-formed region code
  }
}

// countryName is the Spanish name of a code ("ES" → "España"); the code itself when the
// browser does not know it. The long name, except where it carries a note in brackets
// ("RAE de Hong Kong (China)"), where the short one says it better ("Hong Kong").
export function countryName(code: string): string {
  const name = regionName('long', code);
  if (!name) return code;
  return name.includes('(') ? regionName('short', code) ?? name : name;
}

// knownNames are the names a code may be typed by: its long and short ones.
const knownNames = (code: string): string[] =>
  [regionName('long', code), regionName('short', code)].filter((n): n is string => n !== null);

// countryOption is how a code is offered to choose or filter by: its name and the code, so
// either can be searched ("España (ES)").
export const countryOption = (code: string): string => `${countryName(code)} (${code})`;

// countryCodes are the codes of the schema's vocabulary.
export function countryCodes(): string[] {
  const v = schema().vocabularies.countries;
  return Array.isArray(v) ? v : [];
}

// countryOptions are every code of the vocabulary as countryOption, in Spanish alphabetical
// order of their names.
export function countryOptions(): string[] {
  const collator = new Intl.Collator('es');
  return countryCodes().map(countryOption).sort(collator.compare);
}

// parseCountry turns what the owner typed into a code of the vocabulary: the code in any
// case ("es"), the name, long or short, with or without accents ("Mexico", "EE. UU."), or an option as countryOption
// writes it ("España (ES)"); null when it is none of them.
export function parseCountry(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const codes = countryCodes();
  const option = /\(([A-Za-z]{2})\)$/.exec(t);
  const asCode = (option?.[1] ?? t).toUpperCase();
  if (codes.includes(asCode)) return asCode;
  const q = fold(t);
  return codes.find((c) => knownNames(c).some((n) => fold(n) === q)) ?? null;
}

// countriesText is a countries field as the search box sees it: the codes and their names
// ("MX|ES" → "MX México ES España").
export const countriesText = (value: string | undefined): string =>
  list(value).map((c) => `${c} ${countryName(c)}`).join(' ');
