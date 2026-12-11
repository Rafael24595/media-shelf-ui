// The phone's review pages without the DOM (ADR-0035): which queue entries and requests are
// listed, in what order, and the lines that name them.

import type { Item, Photo, Request } from '../core/api-types.js';
import { MEDIA_SINGULAR, REASON_LABELS, REQ_KIND, REQ_STATUS, STATUS_LABELS, plural } from '../core/labels.js';
import { LOCALE, splitRequests } from '../core/proposals.js';

// queueShown are the entries listed: the open ones, or all of them with the open first; the
// newest first.
export function queueShown(items: Item[], all: boolean): Item[] {
  const rows = all ? items : items.filter((e) => e.status === 'open');
  const rank = (e: Item): number => (e.status === 'open' ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || b.id.localeCompare(a.id));
}

// firstLine is the first line of a text, cut at max characters.
export function firstLine(text: string, max = 90): string {
  const line = text.split('\n')[0]!.trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

// entryTitle is what an entry is about: its description, else its question.
export const entryTitle = (e: Item): string => firstLine(e.description || e.question || '') || e.id;

// entrySub is the line under it: id, reason, type, status when not open, and its photos.
export function entrySub(e: Item, photos: number): string {
  return [
    e.id, REASON_LABELS[e.reason || ''] || e.reason, MEDIA_SINGULAR[e.media_type || ''] || e.media_type,
    e.status !== 'open' ? STATUS_LABELS[e.status || ''] || e.status : '', photos ? plural(photos, 'photo', 'photos') : '',
  ].filter(Boolean).join(' · ');
}

// entryValue is how a field of an entry reads.
export function entryValue(field: string, value: string): string {
  if (!value) return '—';
  if (field === 'reason') return REASON_LABELS[value] || value;
  if (field === 'status') return STATUS_LABELS[value] || value;
  if (field === 'media_type') return MEDIA_SINGULAR[value] || value;
  return value;
}

// requestsShown are the requests listed: the ones that still need something, then the
// history, each newest first.
export function requestsShown(requests: Request[]): { open: Request[]; closed: Request[] } {
  const newest = (a: Request, b: Request): number => (b.created || '').localeCompare(a.created || '') || b.id.localeCompare(a.id);
  const { open, closed } = splitRequests(requests);
  return { open: [...open].sort(newest), closed: [...closed].sort(newest) };
}

// requestTitle is what a request is about: the proposal's summary, else its note, else its kind.
export const requestTitle = (r: Request): string =>
  firstLine(r.proposal?.summary || r.note || '') || `${REQ_KIND[r.kind] || r.kind} request`;

// requestSub is the line under it: id, kind and when it was made (its status is a chip).
export function requestSub(r: Request): string {
  const created = r.created ? new Date(r.created) : null;
  const when = created && !Number.isNaN(created.getTime()) ? created.toLocaleDateString(LOCALE) : '';
  return [r.id, REQ_KIND[r.kind] || r.kind, when].filter(Boolean).join(' · ');
}

// requestHead is the line under a request's title on its own page: its kind, when and where
// it was made.
export function requestHead(r: Request): string {
  const created = r.created ? new Date(r.created) : null;
  const when = created && !Number.isNaN(created.getTime()) ? created.toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' }) : '';
  return [`${REQ_KIND[r.kind] || r.kind} request`, when, r.created_by ? `from ${r.created_by}` : ''].filter(Boolean).join(' · ');
}

// requestStatus is the word of a request's chip.
export const requestStatus = (r: Request): string => (r.problem ? 'Unreadable' : REQ_STATUS[r.status] || r.status);

// newestFirst are the names of the photos in a folder, the last changed first.
export function newestFirst(photos: Photo[], folder: string): string[] {
  return photos.filter((p) => p.folder === folder)
    .sort((a, b) => (b.modified || '').localeCompare(a.modified || '') || b.name.localeCompare(a.name))
    .map((p) => p.name);
}
