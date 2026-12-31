// Each media type's colour (ADR-0070): the n-th of the theme's kind colours (--kind-1 to
// --kind-8, set by the light and dark themes) by its place in the schema, so a new type takes
// the next; past the eighth they repeat. kindRules gives every element of a type
// ([data-media]) its colour in --type, for the outline of a missing cover, a collection's dot
// and the parts of the summary's bars; a theme that does not set them keeps --type unset, and
// those draw as it draws them.

import { mediaKeys } from './model.js';

export const KINDS = 8;

// kindVar is a media type's colour, as a CSS value; empty for a type the schema does not have.
export function kindVar(media: string): string {
  const i = mediaKeys().indexOf(media);
  return i < 0 ? '' : `var(--kind-${(i % KINDS) + 1})`;
}

// kindRules are the CSS rules that give each media type's elements their colour.
// The keys are the schema's identifiers; quotes and backslashes are escaped all the same.
export const kindRules = (): string =>
  mediaKeys().map((m) => `[data-media="${m.replace(/["\\]/g, '\\$&')}"] { --type: ${kindVar(m)}; }`).join('\n');

// applyKinds puts the rules in the page, once the schema is loaded; again, they replace the last.
export function applyKinds(doc: Document = document): void {
  let style = doc.getElementById('kinds');
  if (!style) {
    style = doc.createElement('style');
    style.id = 'kinds';
    doc.head.append(style);
  }
  style.textContent = kindRules();
}
