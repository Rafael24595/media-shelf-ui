// The phone's page (ADR-0033, ADR-0035): loads the schema and the data the phone may read, and
// draws Look up, a record, the Summary (ADR-0069) and its Taste (ADR-0082), Review (the queue, an entry, the proposals,
// a request) or Photos from the address. Served by the phone's listener for every page address; the desktop's entry
// point is main.ts.

import { applyKinds } from '../core/kinds.js';
import { loadMedia, loadPhotos, loadQueue, loadRequests, loadManifest, loadSchema, loadThumbs, loadWishlist } from '../core/api.js';
import { $, el } from '../core/dom.js';
import { mediaKeys } from '../core/model.js';
import { loadTemplates } from '../core/template.js';
import { showOffline, startCopy } from './copy.js';
import { renderEntry } from './entry.js';
import { offerInstall } from './install.js';
import { renderLookUp } from './look-up.js';
import { renderPhotos } from './photos.js';
import { renderRecord } from './record.js';
import { renderRequest } from './request.js';
import { renderReview } from './review.js';
import { setUpScheme } from './scheme.js';
import { renderSummary } from './summary.js';
import { profile, renderTaste } from './taste.js';
import { readyCount } from './review-show.js';
import { opensInPage } from './show.js';
import { queueFile } from '../core/model.js';
import { state } from '../core/state.js';

const view = $('#view');

// draw draws the page of the address, scrolled to scroll (the top unless coming back).
function draw(scroll = 0): void {
  const parts = location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  view.replaceChildren();
  let heading = 'media-shelf';
  let tab = 'look-up';
  let back = false;
  if (parts[0] === 'summary' && parts.length === 1) {
    tab = 'summary';
    heading = 'Summary';
    renderSummary(view);
  } else if (parts[0] === 'summary' && parts[1] === 'taste' && parts.length === 2) {
    tab = 'summary';
    back = true;
    heading = 'Taste profile';
    renderTaste(view);
  } else if (parts[0] === 'photos') {
    tab = 'photos';
    heading = 'Photos';
    renderPhotos(view);
  } else if ((parts[0] === 'review' || parts[0] === 'proposals') && parts.length === 1) {
    tab = 'review';
    heading = 'Review';
    renderReview(view, parts[0] === 'review' ? 'queue' : 'proposals');
  } else if ((parts[0] === 'review' || parts[0] === 'proposal') && parts.length === 2) {
    tab = 'review';
    back = true;
    const id = parts[1]!;
    heading = (parts[0] === 'review' ? renderEntry(view, id) : renderRequest(view, id)) ?? id;
    if (!view.children.length) view.append(el('p', { class: 'hint' }, `${id} is not in the data.`));
  } else if ((parts[0] === 'item' && parts.length === 3) || (parts[0] === 'wish' && parts.length === 2)) {
    const [media, id] = parts[0] === 'wish' ? ['wish', parts[1]!] : [parts[1]!, parts[2]!];
    back = true;
    heading = renderRecord(view, media, id) ?? id;
    if (!view.children.length) view.append(el('p', { class: 'hint' }, `${id} is not in the data.`));
  } else {
    renderLookUp(view);
  }
  $('#title').textContent = heading;
  $('#back').hidden = !back;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.tabs a')) a.classList.toggle('on', a.dataset.tab === tab);
  drawCount();
  showOffline(view); // what needs the server, closed while the copy answers (ADR-0058)
  view.scrollTop = scroll; // the page is drawn whole: its height is known
}

// drawCount says on the Review tab how many proposals wait to be decided on the computer.
function drawCount(): void {
  const ready = readyCount(state.requests?.list || []);
  $('#review-count').textContent = ready ? String(ready) : '';
}

// The review pages and Photos show what changes on the computer: opening one asks again for
// the queue, the requests and the photos, and draws it again if it is still the page shown.
const FRESH = new Set(['review', 'proposals', 'proposal', 'photos']);

async function refresh(): Promise<void> {
  const at = location.pathname + location.search;
  if (!FRESH.has(location.pathname.split('/')[1] || '')) return;
  const before = signature();
  try {
    await Promise.all([loadQueue(), loadRequests(), loadPhotos()]);
  } catch {
    return; // what was loaded stays
  }
  if (location.pathname + location.search === at && signature() !== before) draw(view.scrollTop);
}

const signature = (): string => JSON.stringify([queueFile().version, state.requests?.list, state.photos?.list]);

function show(scroll = 0): void {
  draw(scroll);
  void refresh();
}

// Each history entry keeps how far its page was scrolled (scroll) and what else it needs to
// look as it was left (see look-up's rows): Back draws it there again.
function keepState(): void {
  history.replaceState({ ...history.state, scroll: view.scrollTop }, '');
}

// go opens an address of the page; such entries are marked, so Back goes back to them
// only when the page itself made them, not out of the page.
function go(url: string): void {
  keepState();
  history.pushState({ inPage: true }, '', url);
  show();
}

// sends are the pages with buttons that send photos: coming back to them from the camera
// must not draw them again
const sends = (path: string): boolean => path.startsWith('/photos') || /^\/review\/[^/]+$/.test(path);

async function start(): Promise<void> {
  view.replaceChildren(el('p', { class: 'hint loading' }, 'Loading the collection…'));
  try {
    await Promise.all([loadSchema().then(() => applyKinds()), loadManifest(), loadTemplates('phone/look-up', 'phone/record', 'phone/photos', 'phone/review', 'phone/entry', 'phone/request', 'phone/summary', 'phone/taste')]);
    await Promise.all([...mediaKeys().map((m) => loadMedia(m)), loadQueue(), loadWishlist(), loadPhotos(), loadThumbs(), loadRequests()]);
    // the taste profile, not waited for: the offline copy keeps it, for Taste away from home
    // (ADR-0084); a failure leaves Taste to ask for it when opened
    void profile.refresh().catch(() => {});
  } catch (err) {
    view.replaceChildren(el('p', { class: 'notice err' }, 'The data could not be loaded: ' + (err instanceof Error ? err.message : String(err))));
    return;
  }
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!a || !opensInPage({ origin: a.origin, pathname: a.pathname, target: a.target, download: a.getAttribute('download') }, location.origin)) return;
    e.preventDefault();
    if (a.id === 'back' && history.state?.inPage) history.back();
    else go(a.pathname + a.search);
  });
  history.scrollRestoration = 'manual'; // the page scrolls #view, not the window: it restores it itself
  window.addEventListener('popstate', () => show(Number(history.state?.scroll) || 0));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !sends(location.pathname)) void refresh();
  });
  draw();
}

offerInstall($('#install') as HTMLButtonElement); // before the browser can say it may (ADR-0060)
setUpScheme($('#scheme') as HTMLButtonElement); // light or dark (ADR-0071)
startCopy(start());
