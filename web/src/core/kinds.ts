// Each media type's colour (ADR-0070): the schema names it (color, media-shelf ADR-0033) and
// the light and dark themes draw each name (--kind-petrol, --kind-ochre…). kindRules gives
// every element of a type ([data-media]) its colour in --type, for the outline of a missing
// cover, a collection's dot and the parts of the summary's bars. A type whose colour the UI
// does not draw, and every type in a theme that sets none, keeps --type unset: those draw as
// the theme draws them.

import { mediaKeys, schema } from './model.js';

// COLORS are the names the themes draw: the colors vocabulary of media-shelf ADR-0033.
export const COLORS = ['petrol', 'ochre', 'terracotta', 'plum', 'slate', 'olive', 'rose', 'sand'];

// kindVar is a media type's colour, as a CSS value; empty when it has none the UI draws.
export function kindVar(media: string): string {
  const color = schema().media_types[media]?.color ?? '';
  return COLORS.includes(color) ? `var(--kind-${color})` : '';
}

// kindRules are the CSS rules that give each media type's elements their colour. The keys are
// the schema's identifiers; quotes and backslashes are escaped all the same.
export const kindRules = (): string =>
  mediaKeys().filter((m) => kindVar(m))
    .map((m) => `[data-media="${m.replace(/["\\]/g, '\\$&')}"] { --type: ${kindVar(m)}; }`).join('\n');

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
