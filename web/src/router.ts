// Renders the view for the current URL (ADR-0005). Registered with core/urls.ts by main.ts;
// everyone else calls route() from there, so no module below depends on the views.

import { hideDrawer } from './components/drawer.js';
import { $, el } from './core/dom.js';
import { state } from './core/state.js';
import { currentURL, parseRoute } from './core/urls.js';
import { renderCollection } from './views/collection.js';
import { renderHome } from './views/home.js';
import { openItem } from './views/item.js';
import { renderNav } from './views/nav.js';
import { renderPhotos } from './views/photos.js';
import { renderProposals } from './views/proposals.js';
import { renderQueue } from './views/queue.js';
import { renderValidate } from './views/validate.js';

export function renderRoute(): void {
  const r = parseRoute(location.pathname, location.search);
  state.lastURL = currentURL();
  state.lastHistState = history.state;
  const view = $('#view');
  if (r.key !== state.renderedKey || state.stale) {
    // drawing the same view again (new data) keeps the reader where they were
    const keepScroll = r.key === state.renderedKey ? window.scrollY : null;
    hideDrawer();
    state.renderedKey = r.key;
    state.stale = false;
    view.replaceChildren();
    if (r.kind === 'collection') {
      renderNav(r.media);
      renderCollection(r.media, r.id);
    } else if (r.kind === 'queue') {
      renderNav('queue');
      renderQueue();
    } else if (r.kind === 'validate') {
      renderNav('');
      renderValidate();
    } else if (r.kind === 'photos') {
      renderNav('photos');
      renderPhotos();
    } else if (r.kind === 'proposals') {
      renderNav('proposals');
      renderProposals();
    } else if (r.kind === 'home') {
      renderNav('home');
      renderHome();
    } else {
      renderNav('');
      view.append(el('h1', {}, 'Page not found'),
        el('div', { class: 'empty' }, `There is nothing at ${location.pathname}. `, el('a', { href: '/' }, 'Go to the summary')));
    }
    view.focus({ preventScroll: true });
    if (keepScroll !== null) window.scrollTo(0, keepScroll);
  }
  // the drawer follows the item in the URL
  const want = r.kind === 'collection' && r.id ? { media: r.media, id: r.id } : null;
  if (want && `${want.media}/${want.id}` !== state.drawerItem) openItem(want.media, want.id);
  else if (!want && !$('#drawer').hidden) hideDrawer();
}
