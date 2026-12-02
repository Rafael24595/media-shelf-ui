// Photos without the DOM (ADR-0006, ADR-0007): the folders and what is in them, the catalog
// requests still open, the reasons an upload was refused, and where a click on a picture
// falls when zooming. components/photos.js and views/photos.js draw them.

import { state } from './state.js';

export const photoURL = (name) => `/api/photos/${encodeURIComponent(name)}`;

export const PHOTO_FOLDERS = [
  ['review', 'Revisión'], ['pending', 'Pendientes'], ['pending/processed', 'Catalogadas'], ['review/processed', 'Revisión cerrada'],
];

// photosIn lists the names of the photos in a folder.
export const photosIn = (folder) => (state.photos?.list || []).filter((p) => p.folder === folder).map((p) => p.name);

// photoExists tells whether a photo is in the photos folder.
export const photoExists = (name) => Boolean(state.photos?.byName.has(name));

// chosenPhotos are the photos offered that were not left out, in their order.
export const chosenPhotos = (names, leftOut) => names.filter((n) => !leftOut.has(n));

// openCatalogRequests are the catalog requests not finished yet.
export const openCatalogRequests = () =>
  (state.requests?.list || []).filter((r) => r.kind === 'catalog' && ['pending', 'in_progress', 'proposed'].includes(r.status));

// skipReason explains, for the owner, why the server did not save an uploaded file.
export function skipReason(reason) {
  if (/not a JPEG/.test(reason)) return 'no es una imagen JPEG, PNG, WebP o GIF';
  if (/larger than/.test(reason)) return 'pesa más de 25 MB';
  return reason;
}

// wrapIndex moves through n items in a circle: one before the first is the last.
export const wrapIndex = (i, n) => (i + n) % n;

// zoomPoint is where a click falls on a picture shown with object-fit: contain inside box,
// as fractions of its width and height (0 to 1). box is the element's rectangle; the picture
// leaves padX on each side and padBottom below it.
export function zoomPoint(box, natural, click, padX = 56, padBottom = 16) {
  const scale = Math.min((box.width - 2 * padX) / natural.width, (box.height - padBottom) / natural.height);
  const w = natural.width * scale, h = natural.height * scale;
  const left = box.left + (box.width - w) / 2, top = box.top + (box.height - padBottom - h) / 2;
  const clamp = (x) => Math.min(1, Math.max(0, x));
  return { x: clamp((click.x - left) / w), y: clamp((click.y - top) / h) };
}
