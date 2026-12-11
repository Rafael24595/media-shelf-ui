// The phone's review pages without the DOM (ADR-0035): which queue entries and requests are
// listed, in what order, and the lines that name them.

import type { Item, Photo, Request } from '../core/api-types.js';
import { MEDIA_SINGULAR, REASON_LABELS, REQ_KIND, REQ_STATUS, STATUS_LABELS, plural } from '../core/labels.js';
import { LOCALE, splitRequests } from '../core/proposals.js';

// QUEUE_ORDERS are the orders of the queue's list; the first is the default, the computer's:
// the order of the file, which is the order the entries were added in.
export const QUEUE_ORDERS: { key: string; name: string }[] = [
  { key: 'id', name: 'Id' },
  { key: 'newest', name: 'Last added' },
  { key: 'reason', name: 'Reason' },
];

// queueOrdered puts the entries in an order of QUEUE_ORDERS; an unknown one is the default.
export function queueOrdered(items: Item[], key: string): Item[] {
  const byId = (a: Item, b: Item): number => a.id.localeCompare(b.id);
  switch (key) {
    case 'newest':
      return [...items].sort((a, b) => byId(b, a));
    case 'reason': {
      const name = (e: Item): string => REASON_LABELS[e.reason || ''] || e.reason || '';
      return [...items].sort((a, b) => name(a).localeCompare(name(b)) || byId(a, b));
    }
    default:
      return [...items].sort(byId);
  }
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

// REQUEST_SHOWS are the groups of requests the list can be narrowed to; the first is the
// default, the computer's: the ones that still need something, then the history.
export const REQUEST_SHOWS: { key: string; name: string }[] = [
  { key: 'all', name: 'All' },
  { key: 'ready', name: 'Ready' },
  { key: 'waiting', name: 'Waiting' },
  { key: 'history', name: 'History' },
];

// REQUEST_ORDERS are the orders of the requests; the first is the default, the computer's.
export const REQUEST_ORDERS: { key: string; name: string }[] = [
  { key: 'newest', name: 'Newest first' },
  { key: 'oldest', name: 'Oldest first' },
];

// RequestFilter is how the list of requests is narrowed and ordered, as the address says it.
export interface RequestFilter {
  show: string;  // a key of REQUEST_SHOWS
  kind: string;  // '' for any
  order: string; // a key of REQUEST_ORDERS
}

// requestsShown are the requests listed, in groups with their headings: those that still need
// something, then the history (split as on the computer), or the one group asked for.
export function requestsShown(requests: Request[], f: RequestFilter = { show: 'all', kind: '', order: 'newest' }): { title: string; list: Request[] }[] {
  const dir = f.order === 'oldest' ? 1 : -1;
  const sorted = [...requests].filter((r) => !f.kind || r.kind === f.kind).sort((a, b) => dir * a.id.localeCompare(b.id));
  const { open, closed } = splitRequests(sorted);
  switch (f.show) {
    case 'ready':
      return [{ title: 'Ready to decide', list: open.filter((r) => r.status === 'proposed' && !r.problem) }];
    case 'waiting':
      return [{ title: 'Waiting for the reviewer', list: open.filter((r) => ['pending', 'in_progress'].includes(r.status) && !r.problem) }];
    case 'history':
      return [{ title: 'History', list: closed }];
    default:
      return [{ title: 'Open', list: open }, { title: 'History', list: closed }];
  }
}

// readyCount is how many proposals wait to be decided.
export const readyCount = (requests: Request[]): number => requests.filter((r) => r.status === 'proposed' && !r.problem).length;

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
