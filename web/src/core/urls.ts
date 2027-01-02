// Addresses of the views (ADR-0005): building and parsing paths, changing the URL, leaving
// with unsaved changes, and route(), which re-renders through the registered router.
//
// The address bar is the source of truth for what is shown:
//   /                              summary
//   /movies?formats=DVD&page=3     a collection with its filters, order, page and page size
//   /movies/MOV-0012?…             the same list with an item open in the drawer
//   /queue?status=all&reason=…     the review queue
//   /wishlist?status=all&…         the wishlist (ADR-0022)
//   /wishlist/WSH-0003, …/new      the same list with a wish open in the drawer
//   /validate                      validation report
//   /photos                        photos: pending ones (with upload) and the rest (ADR-0007)
//   /proposals                     review requests and proposals to approve (ADR-0008)
// Parameters left out take their default value; invalid values are ignored.

import { UNSAVED } from './labels.js';
import { mediaKeys, schema } from './model.js';
import { state } from './state.js';
import { onViewerStep } from './viewer-history.js';

// Route is what an address shows (parseRoute): key identifies the main view.
export type Route =
  | { kind: 'home' | 'queue' | 'validate' | 'photos' | 'proposals' | 'phone' | 'storage' | 'taste' | 'notfound'; key: string }
  | { kind: 'collection'; media: string; id: string | null; key: string }
  | { kind: 'detail'; media: string; id: string; key: string }
  | { kind: 'wishlist'; id: string | null; key: string }; // id 'new' for a new wish

// slugOf is a media type's part of the address: its file name without .csv, with hyphens.
export const slugOf = (m: string): string => (schema().media_types[m]?.file ?? m).replace(/\.csv$/, '').replace(/_/g, '-');

export const mediaOfSlug = (s: string): string | undefined => mediaKeys().find((m) => slugOf(m) === s);

export const currentURL = (): string => location.pathname + location.search;

export const listHref = (m: string): string => `/${slugOf(m)}${state.lastQuery[m] || ''}`;

export const itemHref = (m: string, id: string): string => `/${slugOf(m)}/${id}`;

// detailHref is an item's page, read only (ADR-0054); itemHref opens its form, over its list.
export const detailHref = (m: string, id: string): string => `${itemHref(m, id)}/view`;

// OpenMode is what a click on an item of a list opens (ADR-0054): its form in the drawer, to
// edit it there, or its page, to look at it.
export type OpenMode = 'edit' | 'view';

// openHref is where a click on an item of a list goes: its page, or its form over the list as
// it is (query).
export const openHref = (m: string, id: string, mode: OpenMode, query = ''): string => (mode === 'view' ? detailHref(m, id) : itemHref(m, id) + query);

// parseRoute splits a path into what to render; key identifies the main view (the drawer is
// not part of it, so opening or closing an item does not render the list again).
export function parseRoute(pathname: string, search: string): Route {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { kind: 'home', key: '/' };
  if (parts.length === 1 && parts[0] === 'queue') return { kind: 'queue', key: '/queue' + search };
  if (parts.length === 1 && parts[0] === 'validate') return { kind: 'validate', key: '/validate' };
  if (parts.length === 1 && parts[0] === 'photos') return { kind: 'photos', key: '/photos' };
  if (parts.length === 1 && parts[0] === 'proposals') return { kind: 'proposals', key: '/proposals' };
  if (parts.length === 1 && parts[0] === 'phone') return { kind: 'phone', key: '/phone' };
  if (parts.length === 1 && parts[0] === 'storage') return { kind: 'storage', key: '/storage' };
  if (parts.length === 1 && parts[0] === 'taste') return { kind: 'taste', key: '/taste' };
  if (parts[0] === 'wishlist' && parts.length <= 2) return { kind: 'wishlist', id: parts[1] || null, key: '/wishlist' + search };
  const media = parts[0] === undefined ? undefined : mediaOfSlug(parts[0]);
  if (media && parts.length === 3 && parts[2] === 'view' && parts[1]) return { kind: 'detail', media, id: parts[1], key: `/${parts[0]}/${parts[1]}/view` };
  if (media && parts.length <= 2) {
    return { kind: 'collection', media, id: parts[1] || null, key: `/${parts[0]}${search}` };
  }
  return { kind: 'notfound', key: pathname };
}

// confirmLeave asks before discarding unsaved changes in the drawer.
export function confirmLeave(): boolean {
  return !(state.drawerGuard && state.drawerGuard()) || confirm(UNSAVED);
}

// navigate moves to url, adding a history entry unless replace is set.
export function navigate(url: string, { replace = false, histState = null }: { replace?: boolean; histState?: unknown } = {}): void {
  if (url === currentURL() && !replace) return;
  if (!confirmLeave()) return;
  state.drawerGuard = null;
  // a link followed from the photo viewer takes the place of its step (core/viewer-history.ts)
  history[replace || onViewerStep(history) ? 'replaceState' : 'pushState'](histState, '', url);
  route();
}

// setURL changes the address without rendering (the caller already updated the screen).
export function setURL(url: string, push?: boolean): void {
  if (url !== currentURL()) history[push && !onViewerStep(history) ? 'pushState' : 'replaceState'](push ? null : history.state, '', url);
  state.lastURL = currentURL();
  state.lastHistState = history.state;
  state.renderedKey = parseRoute(location.pathname, location.search).key;
}

// legacyHash turns the old #/… addresses (bookmarks from before ADR-0005) into paths.
export function legacyHash(h: string): string {
  const m = h.match(/^#\/c\/([a-z_]+)(?:\/([A-Z]{3}-\d{4}))?$/);
  const media = m?.[1];
  if (media && schema().media_types[media]) {
    return m?.[2] ? itemHref(media, m[2]) : `/${slugOf(media)}`;
  }
  if (h.startsWith('#/queue')) return '/queue';
  if (h.startsWith('#/validate')) return '/validate';
  return '/';
}

// route() renders the view for the current URL. The renderer lives in router.ts (it needs
// the views); main.ts registers it here so that modules below the views can call route().
let renderer: () => void = () => {};
export function setRenderer(fn: () => void): void { renderer = fn; }
export function route(): void { renderer(); }
