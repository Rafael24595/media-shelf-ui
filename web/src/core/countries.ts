// Countries (media-shelf ADR-0017, ADR-0020, ADR-0021): the data keeps ISO 3166-1 alpha-2
// codes; the interface shows them by their English names and accepts the code or the name,
// in English or in Spanish, wherever the owner types one. The names come from the browser
// (Intl.DisplayNames), so there is no table of names to keep. No DOM.

import { fold, list } from './dom.js';
import { schema } from './model.js';

// SHOWN is the language of the names shown; TYPED, every language a name may be typed in.
const SHOWN = 'en';
const TYPED = ['en', 'es'];

const namers = new Map<string, Intl.DisplayNames>();

// regionName is a code's name in a language and style, or null when the browser does not
// know it.
function regionName(lang: string, style: 'long' | 'short', code: string): string | null {
  const key = `${lang}/${style}`;
  let names = namers.get(key);
  if (!names) {
    names = new Intl.DisplayNames([lang], { type: 'region', style, fallback: 'none' });
    namers.set(key, names);
  }
  try {
    return names.of(code) ?? null;
  } catch {
    return null; // not a well-formed region code
  }
}

// countryName is the English name of a code ("ES" → "Spain"); the code itself when the
// browser does not know it. The long name, except where it carries a note ("Hong Kong SAR
// China", "Myanmar (Burma)"), where the short one says it better ("Hong Kong", "Myanmar").
export function countryName(code: string): string {
  const name = regionName(SHOWN, 'long', code);
  if (!name) return code;
  return /\(| SAR /.test(name) ? regionName(SHOWN, 'short', code) ?? name : name;
}

// knownNames are the names a code may be typed by: its long and short ones, in every
// language accepted.
const knownNames = (code: string): string[] => TYPED.flatMap((lang) =>
  [regionName(lang, 'long', code), regionName(lang, 'short', code)]).filter((n): n is string => n !== null);

// countryOption is how a code is offered to choose or filter by: its name and the code, so
// either can be searched ("Spain (ES)").
export const countryOption = (code: string): string => `${countryName(code)} (${code})`;

// countryCodes are the codes of the schema's vocabulary.
export function countryCodes(): string[] {
  const v = schema().vocabularies.countries;
  return Array.isArray(v) ? v : [];
}

// countryOptions are every code of the vocabulary as countryOption, in alphabetical order of
// their names.
export function countryOptions(): string[] {
  const collator = new Intl.Collator(SHOWN);
  return countryCodes().map(countryOption).sort(collator.compare);
}

// parseCountry turns what the owner typed into a code of the vocabulary: the code in any
// case ("es"), a name, long or short, in English or Spanish, with or without accents or
// capitals ("mexico", "UK", "España"), or an option as countryOption writes it ("Spain
// (ES)"); null when it is none of them.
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

// countriesText is a countries field as the search box sees it: the codes and every name
// they may be typed by ("ES" → "ES Spain España").
export const countriesText = (value: string | undefined): string =>
  list(value).map((c) => [c, ...new Set(knownNames(c))].join(' ')).join(' ');
