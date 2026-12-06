// Photos without the DOM (ADR-0006, ADR-0007): the folders and what is in them, the catalog
// requests still open, the reasons an upload was refused, and where a click on a picture
// falls when zooming. components/photos.ts and views/photos.ts draw them.

import type { Request } from './api-types.js';
import { versionQuery } from './images.js';
import { state } from './state.js';

export const photoURL = (name: string): string => `/api/photos/${encodeURIComponent(name)}`;

// photoThumbURL is where the reduced version of a photo is served (ADR-0019), with its
// modification time so a changed photo gets a new address.
export const photoThumbURL = (name: string): string =>
  `/api/photos/${encodeURIComponent(name)}/thumb${versionQuery(state.photos?.byName.get(name)?.modified)}`;

// Shown is how the full-screen viewer shows a picture: its reduced version at once, then the
// picture itself once loaded (ADR-0019).
export interface Shown {
  thumb: string;
  full: string;
}

// photoShown is how the viewer shows a photo.
export const photoShown = (name: string): Shown => ({ thumb: photoThumbURL(name), full: photoURL(name) });

export const PHOTO_FOLDERS: [folder: string, title: string][] = [
  ['review', 'Revisión'], ['pending', 'Pendientes'], ['pending/processed', 'Catalogadas'], ['review/processed', 'Revisión cerrada'],
];

// photosIn lists the names of the photos in a folder.
export const photosIn = (folder: string): string[] => (state.photos?.list || []).filter((p) => p.folder === folder).map((p) => p.name);

// photoExists tells whether a photo is in the photos folder.
export const photoExists = (name: string): boolean => Boolean(state.photos?.byName.has(name));

// chosenPhotos are the photos offered that were not left out, in their order.
export const chosenPhotos = (names: string[], leftOut: Set<string>): string[] => names.filter((n) => !leftOut.has(n));

// openCatalogRequests are the catalog requests not finished yet.
export const openCatalogRequests = (): Request[] =>
  (state.requests?.list || []).filter((r) => r.kind === 'catalog' && ['pending', 'in_progress', 'proposed'].includes(r.status));

// skipReason explains, for the owner, why the server did not save an uploaded file.
export function skipReason(reason: string): string {
  if (/not a JPEG/.test(reason)) return 'no es una imagen JPEG, PNG, WebP o GIF';
  if (/larger than/.test(reason)) return 'pesa más de 25 MB';
  return reason;
}

// wrapIndex moves through n items in a circle: one before the first is the last.
export const wrapIndex = (i: number, n: number): number => (i + n) % n;

// zoomPoint is where a click falls on a picture shown with object-fit: contain inside box,
// as fractions of its width and height (0 to 1). box is the element's rectangle; the picture
// leaves padX on each side and padBottom below it.
export function zoomPoint(
  box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, natural: { width: number; height: number }, click: { x: number; y: number },
  padX = 56, padBottom = 16,
): { x: number; y: number } {
  const scale = Math.min((box.width - 2 * padX) / natural.width, (box.height - padBottom) / natural.height);
  const w = natural.width * scale, h = natural.height * scale;
  const left = box.left + (box.width - w) / 2, top = box.top + (box.height - padBottom - h) / 2;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return { x: clamp((click.x - left) / w), y: clamp((click.y - top) / h) };
}
