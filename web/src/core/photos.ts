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
  ['review', 'Review'], ['pending', 'Pending'], ['pending/processed', 'Cataloged'], ['review/processed', 'Review closed'],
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
  if (/not a JPEG/.test(reason)) return 'not a JPEG, PNG, WebP or GIF image';
  if (/larger than/.test(reason)) return 'larger than 25 MB';
  return reason;
}

// wrapIndex moves through n items in a circle: one before the first is the last.
export const wrapIndex = (i: number, n: number): number => (i + n) % n;

type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
type Size = { width: number; height: number };
type Point = { x: number; y: number };

// pictureArea is where a picture shown with object-fit: contain inside box is drawn. box is
// the element's rectangle; the picture leaves padX on each side and padBottom below it.
function pictureArea(box: Box, natural: Size, padX: number, padBottom: number): Box {
  const scale = Math.min((box.width - 2 * padX) / natural.width, (box.height - padBottom) / natural.height);
  const width = natural.width * scale, height = natural.height * scale;
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - padBottom - height) / 2, width, height };
}

// zoomPoint is where a click falls on a picture shown with object-fit: contain inside box,
// as fractions of its width and height (0 to 1); clicks beside it fall on its edge.
export function zoomPoint(box: Box, natural: Size, click: Point, padX = 56, padBottom = 16): Point {
  const a = pictureArea(box, natural, padX, padBottom);
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return { x: clamp((click.x - a.left) / a.width), y: clamp((click.y - a.top) / a.height) };
}

// zoomable tells whether zooming in shows more of the picture: whether fitted it is drawn
// smaller than its own size. A picture smaller than the window is fitted at more than its
// size, and zooming would make it smaller.
export function zoomable(box: Box, natural: Size, padX = 56, padBottom = 16): boolean {
  if (!natural.width || !natural.height) return false; // not loaded yet
  return pictureArea(box, natural, padX, padBottom).width < natural.width - 1;
}

// onPicture tells whether a click on the element falls on the picture itself, not on the
// dark space around it (where a click closes the viewer).
export function onPicture(box: Box, natural: Size, click: Point, padX = 56, padBottom = 16): boolean {
  if (!natural.width || !natural.height) return true; // not loaded yet: the whole element
  const a = pictureArea(box, natural, padX, padBottom);
  return click.x >= a.left && click.x <= a.left + a.width && click.y >= a.top && click.y <= a.top + a.height;
}
