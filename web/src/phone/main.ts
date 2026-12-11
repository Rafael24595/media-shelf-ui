// The phone's page (ADR-0033): loads the schema and the data the phone may read, and draws
// Look up, a record or Photos from the address. Served by the phone's listener for every page
// address; the desktop's entry point is main.ts.

import { loadMedia, loadPhotos, loadQueue, loadSchema, loadThumbs, loadWishlist } from '../core/api.js';
import { $, el } from '../core/dom.js';
import { mediaKeys } from '../core/model.js';
import { loadTemplates } from '../core/template.js';
import { renderLookUp } from './look-up.js';
import { renderPhotos } from './photos.js';
import { renderRecord } from './record.js';

const view = $('#view');

function draw(): void {
  const parts = location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  view.replaceChildren();
  view.scrollTop = 0;
  let heading = 'media-shelf';
  let tab = 'look-up';
  let back = false;
  if (parts[0] === 'photos') {
    tab = 'photos';
    heading = 'Send photos';
    renderPhotos(view);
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
}

// go opens an address of the page; such entries are marked, so Back goes back to them
// only when the page itself made them, not out of the page.
function go(url: string): void {
  history.pushState({ inPage: true }, '', url);
  draw();
}

async function start(): Promise<void> {
  try {
    await Promise.all([loadSchema(), loadTemplates('phone/look-up', 'phone/record', 'phone/photos')]);
    await Promise.all([...mediaKeys().map((m) => loadMedia(m)), loadQueue(), loadWishlist(), loadPhotos(), loadThumbs()]);
  } catch (err) {
    view.replaceChildren(el('p', { class: 'notice err' }, 'The data could not be loaded: ' + (err instanceof Error ? err.message : String(err))));
    return;
  }
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!a || a.target || a.origin !== location.origin || a.pathname.startsWith('/api/')) return;
    e.preventDefault();
    if (a.id === 'back' && history.state?.inPage) history.back();
    else go(a.pathname + a.search);
  });
  window.addEventListener('popstate', draw);
  draw();
}

void start();
