// The images of an item (ADR-0015) without the DOM: their addresses and how cover candidates
// are described. The component is components/images.ts.

import type { CoverCandidate, CoverGroup, ErrorResponse, Image } from './api-types.js';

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
  if (group.error) return `no se pudo consultar: ${group.error}`;
  return shown ? '' : 'sin resultados';
}

// noCandidates explains a lookup that offers nothing to choose, or "" when it does.
export function noCandidates(groups: CoverGroup[]): string {
  if (!groups.length) return 'No hay ninguna fuente de portadas configurada para este tipo.';
  if (groups.some((g) => g.candidates.length)) return '';
  const failed = groups.filter((g) => g.error).map((g) => `${g.source}: ${g.error}`);
  return failed.length ? `No se ha encontrado ninguna portada (${failed.join('; ')})` : 'No se ha encontrado ninguna portada';
}

// lookupMessage explains a failed cover lookup (every source failed) in Spanish.
export function lookupMessage(status: number, body: Partial<ErrorResponse>): string {
  if (status === 502) return `No se pudo consultar ninguna fuente: ${body.message || body.error}`;
  if (status === 404) return 'No hay carpeta de imágenes configurada (images_dir).';
  return body.message || body.error || `Error ${status}`;
}

// imageCount is the heading of the section: "Imágenes (3)", or just "Imágenes".
export const imageCount = (images: unknown[]): string => (images.length ? `Imágenes (${images.length})` : 'Imágenes');

// thumbURL is the address of an item's cover thumbnail (ADR-0017); the version makes a new
// cover a new address, so the browser can keep each one for good.
export const thumbURL = (id: string, version: string): string => `/api/thumbs/${encodeURIComponent(id)}?v=${encodeURIComponent(version)}`;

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
