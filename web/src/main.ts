// Entry point: loads the schema and the data, wires the router and the global listeners
// (links, Back/Forward, unsaved changes, Esc), the theme selector and the top bar's More menu,
// and renders the first view.

import { applyKinds } from './core/kinds.js';
import { closeDrawer } from './components/drawer.js';
import { loadReport } from './components/status.js';
import { drawSettings, startSettings } from './components/settings.js';
import { startSync } from './components/sync.js';
import { loadAll, loadPhone, loadManifest, loadSchema } from './core/api.js';
import { $, el } from './core/dom.js';
import { UNSAVED } from './core/labels.js';
import { dataSignature } from './core/model.js';
import { state } from './core/state.js';
import { startThemes } from './core/theme.js';
import { loadTemplates } from './core/template.js';
import { legacyHash, navigate, route, setRenderer } from './core/urls.js';
import { viewerPopState } from './core/viewer-history.js';
import { renderRoute } from './router.js';
import { startNav } from './views/nav.js';
import { startRequestsWatch } from './views/proposals.js';

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

// loadingStep tells what the first load is doing, in the notice index.html shows until the
// first page is drawn (a large collection can take a while).
function loadingStep(text: string): void {
  const step = document.getElementById('loading-step');
  if (step) step.textContent = text;
}

// painted resolves once the browser has shown what is on the page, so a step's text is seen
// before the work that follows keeps the browser busy.
const painted = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

async function start(): Promise<void> {
  startThemes($<HTMLSelectElement>('#theme'));
  startNav();
  startSettings();
  try {
    loadingStep('Loading the app…');
    await Promise.all([loadSchema().then(() => applyKinds()), loadManifest(), loadTemplates(
      'views/home',
      'views/collection',
      'views/queue',
      'views/queue-entry',
      'views/photo-tools',
      'views/wishlist',
      'views/wishlist-entry',
      'views/proposals',
      'views/request-card',
      'views/operation',
      'views/request-form',
      'views/photos',
      'views/item',
      'views/validate',
      'views/storage',
      'views/taste',
      'views/detail',
      'components/photo-strip',
      'components/lightbox',
      'components/photo-picker',
      'components/sync-bar',
      'components/item-images',
      'views/phone',
    )]);
    await Promise.all([loadAll({}, (done, total) => loadingStep(`Loading the data… ${done} of ${total}`)), loadPhone()]);
    refreshed = Date.now(); // the first page needs no reload behind it
    drawSettings();
    loadingStep('Drawing the page…');
    await painted();
  } catch (err) {
    $('#view').replaceChildren(el('div', { class: 'notice err' }, 'The data could not be loaded: ' + (err instanceof Error ? err.message : String(err))));
    return;
  }
  // old #/… bookmarks
  if (location.hash.startsWith('#/')) history.replaceState(null, '', legacyHash(location.hash));

  // same-origin links are handled here so they do not reload the page; ctrl/cmd/shift/middle
  // click keep their usual meaning (new tab or window), which works because every view has
  // its own URL
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
    e.preventDefault();
    navigate(u.pathname + u.search + u.hash, { histState: a.dataset.drawer ? { drawer: true } : null });
  });
  // a select half hidden at the edge of a scrolling area (the drawer's form) would be scrolled
  // into view when the click focuses it, and Chrome closes a select's list when its area
  // scrolls: the list opened and closed at once. Focusing it first, without scrolling, keeps
  // the click from moving anything.
  document.addEventListener('mousedown', (e) => {
    const select = (e.target as Element | null)?.closest?.('select');
    if (select && document.activeElement !== select) select.focus({ preventScroll: true });
  }, true);
  window.addEventListener('popstate', () => {
    // Back closes the photo viewer and stays on the page
    if (viewerPopState(history)) return;
    if (state.drawerGuard && state.drawerGuard() && !confirm(UNSAVED)) {
      // stay: put back the entry the user tried to leave
      history.pushState(state.lastHistState, '', state.lastURL);
      return;
    }
    state.drawerGuard = null;
    route();
  });
  window.addEventListener('beforeunload', (e) => {
    if (state.drawerGuard && state.drawerGuard()) { e.preventDefault(); e.returnValue = ''; }
  });
  // reload data when coming back to the tab (another tool may have changed the files)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh();
  });
  route();
  loadReport();
  startSync();
  startRequestsWatch();
}

// refresh reloads the data (the phone, a reviewer or another tool may have changed the files)
// and draws the view again only if something changed, so the files that did not change keep
// the objects the view is drawn from. Not while the drawer is open (it would lose what is
// being edited), nor twice within REFRESH_GAP of the last one.
const REFRESH_GAP = 2000;
let refreshing = false;
let refreshed = 0;
async function refresh(): Promise<void> {
  if (refreshing || !$('#drawer').hidden || Date.now() - refreshed < REFRESH_GAP) return;
  refreshing = true;
  try {
    const before = dataSignature();
    await loadAll({ keep: true });
    if (dataSignature() !== before && $('#drawer').hidden) { state.stale = true; route(); }
    loadReport();
  } catch { /* ignore */ } finally {
    refreshing = false;
    refreshed = Date.now();
  }
}

// Every page is drawn at once from what is loaded, then the data is reloaded behind it:
// going to Review queue shows what the phone added since. A redraw for new data does not
// reload again.
setRenderer(() => {
  const redraw = state.stale;
  renderRoute();
  if (!redraw) void refresh();
});
start();
