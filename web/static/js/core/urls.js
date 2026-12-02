// Addresses of the views (ADR-0005): building and parsing paths, changing the URL, leaving
// with unsaved changes, and route(), which re-renders through the registered router.

import { UNSAVED } from './labels.js';
import { mediaKeys } from './model.js';
import { state } from './state.js';

export const slugOf = (m) => state.schema.media_types[m].file.replace(/\.csv$/, '').replace(/_/g, '-');

export const mediaOfSlug = (s) => mediaKeys().find((m) => slugOf(m) === s);

export const currentURL = () => location.pathname + location.search;

export const listHref = (m) => `/${slugOf(m)}${state.lastQuery[m] || ''}`;

export const itemHref = (m, id) => `/${slugOf(m)}/${id}`;

// parseRoute splits a path into what to render; key identifies the main view (the drawer is
// not part of it, so opening or closing an item does not render the list again).
export function parseRoute(pathname, search) {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { kind: 'home', key: '/' };
  if (parts.length === 1 && parts[0] === 'queue') return { kind: 'queue', key: '/queue' + search };
  if (parts.length === 1 && parts[0] === 'validate') return { kind: 'validate', key: '/validate' };
  if (parts.length === 1 && parts[0] === 'photos') return { kind: 'photos', key: '/photos' };
  if (parts.length === 1 && parts[0] === 'proposals') return { kind: 'proposals', key: '/proposals' };
  const media = mediaOfSlug(parts[0]);
  if (media && parts.length <= 2) {
    return { kind: 'collection', media, id: parts[1] || null, key: `/${parts[0]}${search}` };
  }
  return { kind: 'notfound', key: pathname };
}

// confirmLeave asks before discarding unsaved changes in the drawer.
export function confirmLeave() {
  return !(state.drawerGuard && state.drawerGuard()) || confirm(UNSAVED);
}

// navigate moves to url, adding a history entry unless replace is set.
export function navigate(url, { replace = false, histState = null } = {}) {
  if (url === currentURL() && !replace) return;
  if (!confirmLeave()) return;
  state.drawerGuard = null;
  history[replace ? 'replaceState' : 'pushState'](histState, '', url);
  route();
}

// setURL changes the address without rendering (the caller already updated the screen).
export function setURL(url, push) {
  if (url !== currentURL()) history[push ? 'pushState' : 'replaceState'](push ? null : history.state, '', url);
  state.lastURL = currentURL();
  state.lastHistState = history.state;
  state.renderedKey = parseRoute(location.pathname, location.search).key;
}

// legacyHash turns the old #/… addresses (bookmarks from before ADR-0005) into paths.
export function legacyHash(h) {
  let m;
  if ((m = h.match(/^#\/c\/([a-z_]+)(?:\/([A-Z]{3}-\d{4}))?$/)) && state.schema.media_types[m[1]]) {
    return m[2] ? itemHref(m[1], m[2]) : `/${slugOf(m[1])}`;
  }
  if (h.startsWith('#/queue')) return '/queue';
  if (h.startsWith('#/validate')) return '/validate';
  return '/';
}

// route() renders the view for the current URL. The renderer lives in router.js (it needs
// the views); main.js registers it here so that modules below the views can call route().
let renderer = () => {};
export function setRenderer(fn) { renderer = fn; }
export function route() { renderer(); }
