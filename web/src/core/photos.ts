// Photos without the DOM (ADR-0006, ADR-0007): the folders and what is in them, the catalog
// requests still open, the reasons an upload was refused, and where a click on a picture
// falls when zooming. components/photos.ts and views/photos.ts draw them.

import type { Request } from './api-types.js';
import { versionQuery } from './images.js';
import { state } from './state.js';
import { formatBytes } from './trash.js';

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
  lowBelow?: number; // a cover: below this size of its longest side, it is low resolution (ADR-0039)
}

// photoShown is how the viewer shows a photo.
export const photoShown = (name: string): Shown => ({ thumb: photoThumbURL(name), full: photoURL(name) });

export const PHOTO_FOLDERS: [folder: string, title: string][] = [
  ['review', 'Review'], ['pending', 'Pending'], ['pending/processed', 'Cataloged'], ['review/processed', 'Review closed'],
];

// photosIn lists the names of the photos in a folder.
export const photosIn = (folder: string): string[] => (state.photos?.list || []).filter((p) => p.folder === folder).map((p) => p.name);

// reviewClashes are the photos in review/ whose name a photo in review/processed/ has too:
// the server keeps them there, as their content differs (ADR-0079)
export function reviewClashes(): string[] {
  const closed = new Set(photosIn('review/processed'));
  return photosIn('review').filter((n) => closed.has(n));
}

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

// Fit is how the viewer fits a picture inside its element: padX on each side and padBottom
// below it, and whether a picture smaller than the room is enlarged to fill it (the reduced
// version shown while the picture loads) or kept at its own size (the picture itself, so its
// resolution can be judged).
export interface Fit {
  enlarge?: boolean;
  padX?: number;
  padBottom?: number;
}

// pictureArea is where a picture fitted inside box is drawn (object-fit: contain, or
// scale-down when it is not enlarged). box is the element's rectangle.
function pictureArea(box: Box, natural: Size, { enlarge = true, padX = 56, padBottom = 16 }: Fit = {}): Box {
  const fill = Math.min((box.width - 2 * padX) / natural.width, (box.height - padBottom) / natural.height);
  const scale = enlarge ? fill : Math.min(fill, 1);
  const width = natural.width * scale, height = natural.height * scale;
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - padBottom - height) / 2, width, height };
}

// zoomPoint is where a click falls on a fitted picture, as fractions of its width and height
// (0 to 1); clicks beside it fall on its edge.
export function zoomPoint(box: Box, natural: Size, click: Point, fit: Fit = {}): Point {
  const a = pictureArea(box, natural, fit);
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return { x: clamp((click.x - a.left) / a.width), y: clamp((click.y - a.top) / a.height) };
}

// zoomable tells whether zooming in shows more of the picture: whether fitted it is drawn
// smaller than its own size. A picture that fits at its own size has nothing more to show,
// and one enlarged to fit would be made smaller.
export function zoomable(box: Box, natural: Size, fit: Fit = {}): boolean {
  if (!natural.width || !natural.height) return false; // not loaded yet
  return pictureArea(box, natural, fit).width < natural.width - 1;
}

// onPicture tells whether a click on the element falls on the picture itself, not on the
// dark space around it (where a click closes the viewer).
export function onPicture(box: Box, natural: Size, click: Point, fit: Fit = {}): boolean {
  if (!natural.width || !natural.height) return true; // not loaded yet: the whole element
  const a = pictureArea(box, natural, fit);
  return click.x >= a.left && click.x <= a.left + a.width && click.y >= a.top && click.y <= a.top + a.height;
}

// PictureSize is what the viewer tells of the picture shown: its size in pixels and how many
// bytes its file has (0 while unknown).
export interface PictureSize { width: number; height: number; bytes: number }

// pictureSize tells it as the viewer's bar does: "1400 × 2100 px · 245 KB", and, for a cover
// whose longest side is below lowBelow, low: the same rule as the Cover filter (ADR-0039).
export function pictureSize(p: PictureSize, lowBelow = 0): { text: string; low: boolean } {
  if (!p.width) return { text: '', low: false };
  const parts = [`${p.width} × ${p.height} px`];
  if (p.bytes) parts.push(formatBytes(p.bytes));
  const low = lowBelow > 0 && Math.max(p.width, p.height) < lowBelow;
  if (low) parts.push('low resolution');
  return { text: parts.join(' · '), low };
}
