// The images of an item (ADR-0015) without the DOM: their addresses and how cover candidates
// are described. The component is components/images.ts.

import type { CoverCandidate, CoverGroup, CoverSearch, ErrorResponse, Image } from './api-types.js';

// imageURL is where an image of an item is served; the modification time makes a changed
// cover (same name, new file) a new address, so the browser does not show the old one.
export function imageURL(media: string, id: string, image: Pick<Image, 'name'> & Partial<Image>): string {
  return imageAddress(media, id, image, '');
}

// imageThumbURL is where the reduced version of an item's image is served (ADR-0019): the
// grids show it, and the full-screen viewer until the image itself has loaded.
export function imageThumbURL(media: string, id: string, image: Pick<Image, 'name'> & Partial<Image>): string {
  return imageAddress(media, id, image, '/thumb');
}

function imageAddress(media: string, id: string, image: Pick<Image, 'name'> & Partial<Image>, suffix: string): string {
  return `/api/items/${encodeURIComponent(media)}/${encodeURIComponent(id)}/images/${encodeURIComponent(image.name)}${suffix}${versionQuery(image.modified)}`;
}

// versionQuery is ?v=<modification time>, so a changed file gets a new address ('' when
// unknown).
export const versionQuery = (modified: string | undefined): string => (modified ? `?v=${Date.parse(modified) || 0}` : '');

// previewURL is a candidate's image as passed on by the server (the small one when there is).
export const previewURL = (candidate: CoverCandidate): string => `/api/covers/preview?url=${encodeURIComponent(candidate.thumb || candidate.url)}`;

// candidateNote is the line under a candidate: the language of its text and its size, when
// the source says (the source itself heads its group).
export function candidateNote(candidate: CoverCandidate): string {
  const parts: string[] = [];
  if (candidate.language) parts.push(candidate.language.toUpperCase());
  if (candidate.width && candidate.height) parts.push(`${candidate.width}×${candidate.height}`);
  return parts.join(' · ');
}

// groupTitle heads the candidates of a source: "TMDB (12)", or just its name.
export const groupTitle = (group: CoverGroup, shown = group.candidates.length): string => (shown ? `${group.source} (${shown})` : group.source);

// groupNote says why a source has nothing to offer ("" when it has).
export function groupNote(group: CoverGroup, shown = group.candidates.length): string {
  if (group.error) return `could not be queried: ${group.error}`;
  return shown ? '' : 'no results';
}

// noCandidates explains a lookup that offers nothing to choose, or "" when it does.
export function noCandidates(groups: CoverGroup[]): string {
  if (!groups.length) return 'No cover source is configured for this media type.';
  if (groups.some((g) => g.candidates.length)) return '';
  const failed = groups.filter((g) => g.error).map((g) => `${g.source}: ${g.error}`);
  return failed.length ? `No cover found (${failed.join('; ')})` : 'No cover found';
}

// lookupMessage explains a failed cover lookup (every source failed).
export function lookupMessage(status: number, body: Partial<ErrorResponse>): string {
  if (status === 502) return `No source could be queried: ${body.message || body.error}`;
  if (status === 404) return 'No images folder is configured (images_dir).';
  return body.message || body.error || `Error ${status}`;
}

// imageCount is the heading of the section: "Images (3)", or just "Images".
export const imageCount = (images: unknown[]): string => (images.length ? `Images (${images.length})` : 'Images');

// thumbURL is the address of an item's cover thumbnail (ADR-0017); the version makes a new
// cover a new address, so the browser can keep each one for good.
export const thumbURL = (id: string, version: string): string => `/api/thumbs/${encodeURIComponent(id)}?v=${encodeURIComponent(version)}`;

// listThumbURL is the small one, for the phone's list and its copy offline (ADR-0059).
export const listThumbURL = (id: string, version: string): string => `/api/thumbs/${encodeURIComponent(id)}/small?v=${encodeURIComponent(version)}`;

// PREVIEW_GAP is the space between the title and its cover preview, and the margin kept from
// the window's edges.
export const PREVIEW_GAP = 12;

// previewPlace returns where a w×h preview goes for an anchor (its bounding rectangle) in a
// viewport of vw×vh: to the right of the anchor when it fits, otherwise to its left, level
// with it, and always inside the viewport.
export function previewPlace(anchor: Pick<DOMRect, 'left' | 'right' | 'top'>, w: number, h: number, vw: number, vh: number): { left: number; top: number } {
  let left = anchor.right + PREVIEW_GAP;
  if (left + w > vw - PREVIEW_GAP) left = anchor.left - PREVIEW_GAP - w;
  left = Math.max(PREVIEW_GAP, Math.min(left, vw - PREVIEW_GAP - w));
  const top = Math.max(PREVIEW_GAP, Math.min(anchor.top, vh - PREVIEW_GAP - h));
  return { left, top };
}

// SearchItem is what a web search for a cover needs of an item.
export interface SearchItem { printed_title?: string; original_title?: string; release_date?: string }

// coverQuery is what a web search for an item's cover asks (ADR-0046): its title as owned,
// quoted, its year, and "cover". Not its format nor its platform: naming them left out good
// results more often than it picked the right edition.
export function coverQuery(item: SearchItem): string {
  const title = (item.printed_title || item.original_title || '').trim();
  const year = /^\d{4}/.exec(item.release_date ?? '')?.[0] ?? '';
  return [title ? `"${title}"` : '', year, 'cover'].filter(Boolean).join(' ');
}

// coverSearchURL is the configured search's address (covers.search.url) with the query in
// place of {query}.
export const coverSearchURL = (template: string, item: SearchItem): string =>
  template.split('{query}').join(encodeURIComponent(coverQuery(item)));

// SEARCH_WINDOW is the size of the cover search's window when the configuration gives none:
// a share of the screen, so it fits a laptop as well as a large monitor.
export const SEARCH_WINDOW = { width: '40%', height: '100%' };

// windowLength is a configured length in pixels, from pixels (800) or a share of the screen
// ("40%" of available), no larger than the screen.
export function windowLength(size: number | string, available: number): number {
  const px = typeof size === 'string' ? Math.round(available * (parseFloat(size) / 100)) : size;
  return Math.max(1, Math.min(px, available));
}

// Screen is what placing the window needs of the screen (window.screen).
export interface Screen { availLeft?: number; availTop?: number; availWidth: number; availHeight: number }

// searchWindowFeatures are window.open's features for the cover search's window: its size
// (the configured one, else SEARCH_WINDOW), worked out on the screen the browser is on, against
// its left edge: the drawer opens on the right, so the window leaves it in view to drop the
// image on.
export function searchWindowFeatures(search: CoverSearch, screen: Screen): string {
  const width = windowLength(search.width || SEARCH_WINDOW.width, screen.availWidth);
  const height = windowLength(search.height || SEARCH_WINDOW.height, screen.availHeight);
  const left = screen.availLeft ?? 0;
  const top = screen.availTop ?? 0;
  return `popup,width=${width},height=${height},left=${left},top=${top}`;
}
