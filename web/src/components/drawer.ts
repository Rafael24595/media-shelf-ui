// The side drawer used by every form: open, hide, and close (going back in history when it
// was opened from a list; asking before discarding unsaved changes).

import { $, el, type Child } from '../core/dom.js';
import { state } from '../core/state.js';
import { confirmLeave, parseRoute, route, slugOf } from '../core/urls.js';

export function openDrawer(title: string, bodyNodes: Child | Child[], footerNodes: Child | Child[]): void {
  const d = $('#drawer');
  d.replaceChildren(
    el('header', {}, el('h2', {}, title), el('button', { 'aria-label': 'Close', onclick: () => closeDrawer() }, '✕')),
    el('div', { class: 'body' }, bodyNodes),
    el('footer', {}, footerNodes));
  d.hidden = false;
  $('#drawer-backdrop').hidden = false;
}

// hideDrawer closes the drawer without touching the URL or asking.
export function hideDrawer(): void {
  const d = $('#drawer');
  d.hidden = true;
  $('#drawer-backdrop').hidden = true;
  state.drawerItem = null;
  state.drawerGuard = null;
}

// closeDrawer is the user closing the drawer (✕, Cancelar, Esc, backdrop, after saving). An
// item opened from the list goes back in history, so Back and ✕ end in the same place;
// otherwise the item id is dropped from the URL. force skips the unsaved-changes question.
export function closeDrawer({ force = false }: { force?: boolean } = {}): void {
  if ($('#drawer').hidden) return;
  if (!force && !confirmLeave()) return;
  state.drawerGuard = null;
  const r = parseRoute(location.pathname, location.search);
  if ((r.kind === 'collection' || r.kind === 'wishlist') && r.id) {
    if (history.state?.drawer) { history.back(); return; } // popstate -> route()
    history.replaceState(null, '', `/${r.kind === 'collection' ? slugOf(r.media) : 'wishlist'}${location.search}`);
  }
  hideDrawer();
  route(); // renders again only if the data changed (state.stale)
}
$('#drawer-backdrop').addEventListener('click', () => closeDrawer());
