// Photos (/photos): photos waiting to be cataloged, with upload, and the other folders. The
// markup is in photos.html (ADR-0012).

import { dropTarget, openLightbox, uploadButton, uploadPhotos } from '../components/photos.js';
import { $, checkedOf } from '../core/dom.js';
import { REQ_STATUS } from '../core/labels.js';
import { canNotify } from '../core/model.js';
import { chosenPhotos, openCatalogRequests, photosIn, photoThumbURL } from '../core/photos.js';
import { state } from '../core/state.js';
import { render, type Fragment } from '../core/template.js';
import { renderNav } from './nav.js';
import { requestForm } from './proposals.js';

// the folders shown, in order: [folder, title, help, open]
const SECTIONS: [folder: string, title: string, help: string, open: boolean][] = [
  ['pending', 'Waiting to be cataloged', 'Photos of new items. The app keeps them; cataloging them is work for Claude (skill media-shelf-add-from-images).', true],
  ['review', 'Review', 'Photos that answer entries of the queue. Assign and upload them from the review queue.', true],
  ['pending/processed', 'Cataloged', '', false],
  ['review/processed', 'Review closed', '', false],
  ['wishlist', 'Wishlist', 'Pictures of wanted titles, sent with wish requests from the wishlist. They are never cataloged.', false],
  ['wishlist/processed', 'Wishlist done', '', false],
];

// ChoiceBar is the bar to choose the photos of the catalog request.
interface ChoiceBar {
  chosen: HTMLElement;
  ask: HTMLButtonElement;
  all: HTMLButtonElement;
  none: HTMLButtonElement;
}

// renderPhotos is the /photos view: photos waiting to be cataloged (with upload) and the
// other folders, read-only.
export function renderPhotos(): void {
  const page = render('views/photos').mount($('#view'));
  const configured = Boolean(state.photos?.configured);
  page.show('message', !configured).show('sections', configured);
  if (!configured) return;
  const upload = async (files: FileList) => { if ((await uploadPhotos(files, { folder: 'pending' })).length) draw(); };
  // pending photos left out of the catalog request (kept in the state, so drawing the view
  // again keeps the choice); new ones are chosen
  const leftOut = state.photosLeftOut;

  function draw(): void {
    renderNav('photos');
    page.clear('sections');
    for (const [folder, title, help, open] of SECTIONS) {
      page.add('sections', 'section', (s) => {
        const names = photosIn(folder);
        const choosing = folder === 'pending' && canNotify() && names.length > 0;
        const bar: ChoiceBar = { chosen: s.slot('chosen'), ask: s.slot('ask'), all: s.slot('choose-all'), none: s.slot('choose-none') };
        s.prop('section', 'open', open).text('title', `${title} (${names.length})`).text('help', help);
        if (!names.length) s.add('grid', 'none', () => {});
        names.forEach((n, i) => s.add('grid', 'photo', (p) => {
          p.attr('thumb', 'title', n).on('thumb', 'click', () => openLightbox(names, i))
            .attr('img', 'src', photoThumbURL(n)).attr('img', 'alt', n)
            .text('name', n);
          if (!choosing) { p.show('check', false); return; }
          const cell = p.slot('cell');
          p.prop('check', 'checked', !leftOut.has(n)).toggle('cell', 'out', leftOut.has(n))
            .attr('check', 'aria-label', 'Ask to catalog ' + n).attr('check', 'title', 'Include in the cataloging')
            .on('check', 'change', (e) => {
              const on = checkedOf(e);
              if (on) leftOut.delete(n); else leftOut.add(n);
              cell.classList.toggle('out', !on);
              drawChoice(bar, names);
            });
        }));
        if (folder === 'pending') drawPending(s, names);
        else s.show('upload-bar', false).show('requests-row', false);
        if (choosing) drawChoice(bar, names);
        else s.show('choose-bar', false);
        s.show('help', Boolean(help));
      });
    }
  }

  // drawPending adds the upload bar, the catalog request and the open requests.
  function drawPending(s: Fragment, names: string[]): void {
    const requests = openCatalogRequests();
    dropTarget(s.slot('section'), upload);
    s.replace('upload', uploadButton('Upload photos…', upload))
      .on('ask', 'click', () => requestForm({ kind: 'catalog', photos: chosenPhotos(names, leftOut), title: 'Ask for cataloging', fixedPhotos: true }))
      .on('choose-all', 'click', () => { leftOut.clear(); draw(); })
      .on('choose-none', 'click', () => { for (const n of names) leftOut.add(n); draw(); })
      .show('requests-row', requests.length > 0);
    for (const r of requests) s.add('requests', 'request', (a) => a.text('link', `${r.id} · ${REQ_STATUS[r.status] ?? r.status}`).href('link', `/proposals#${r.id}`));
  }

  // drawChoice says how many photos the catalog request will send (with none, it cannot be
  // sent) and enables marking or unmarking them all when it changes something
  function drawChoice({ chosen, ask, all, none }: ChoiceBar, names: string[]): void {
    const n = chosenPhotos(names, leftOut).length;
    chosen.textContent = `${n} of ${names.length} chosen`;
    ask.textContent = `Ask for cataloging (${n})`;
    ask.disabled = n === 0;
    all.disabled = n === names.length;
    none.disabled = n === 0;
  }

  draw();
}
