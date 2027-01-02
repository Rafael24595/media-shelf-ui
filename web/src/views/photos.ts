// Photos (/photos): photos waiting to be cataloged, with upload, the other folders, and the
// trash: any photo can be deleted, to the trash, and restored or deleted for good from there
// (ADR-0037). The markup is in photos.html (ADR-0012).

import { dropTarget, openLightbox, uploadButton, uploadPhotos } from '../components/photos.js';
import type { Request, TrashResult } from '../core/api-types.js';
import {
  loadDeletedImages, loadPhotos, loadQueue, loadTrash, photoUses, purgeImages, purgePhotos, restoreImage, restorePhoto, trashPhoto,
} from '../core/api.js';
import { $, checkedOf, el, toast } from '../core/dom.js';
import { blockedText, deletedFrom, deletedThumbURL, deletedURL, deleteQuestion, FOLDER_NAMES, notUndoneText, trashText, trashThumbURL, trashURL, undoneText } from '../core/trash.js';
import { REQ_STATUS } from '../core/labels.js';
import { canNotify } from '../core/model.js';
import { chosenPhotos, openCatalogRequests, photosIn, photoThumbURL, reviewClashes } from '../core/photos.js';
import { busyWith } from '../core/proposals.js';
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

// CLASH_NOTE says why a review photo stays: another photo of its name, with other content, is
// in Review closed; the owner keeps one (ADR-0079)
const CLASH_NOTE = 'Review closed holds another photo with this name, with different content, so this one cannot move there. Keep the right one and move the other to the trash.';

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
  page.show('message', !configured).show('sections', configured).show('trash', configured);
  // the images removed from the items (images_dir, not the photos' folder): shown only while
  // there are some (ADR-0041)
  const deletedBox = page.slot<HTMLDetailsElement>('deleted');
  // the trashes are read again on entering; until then they say so (ADR-0053), not "empty"
  let trashRead = false;
  let deletedRead = false;
  // the image trash shows while being read only if it held images or Storage sent here for it
  deletedBox.hidden = !state.deletedImages.length && location.hash !== '#image-trash';
  if (!configured) return;
  const upload = async (files: FileList) => { if ((await uploadPhotos(files, { folder: 'pending' })).length) draw(); };
  // pending photos left out of the catalog request (kept in the state, so drawing the view
  // again keeps the choice); new ones are chosen
  const leftOut = state.photosLeftOut;

  // deletePhoto moves the photo of a folder to the trash once the owner agrees, taking it out
  // of the entries that list it, unless another photo keeps its name (ADR-0080); it tells why
  // when a request still needs it
  async function deletePhoto(name: string, folder: string): Promise<boolean> {
    try {
      const uses = await photoUses(name);
      if (uses.blocked) { toast(blockedText(name, uses), 'err'); return false; }
      if (!confirm(deleteQuestion(name, uses, folder))) return false;
      const done = await trashPhoto(name, uses.queue_version, folder);
      leftOut.delete(name);
      await Promise.all([loadPhotos(), loadTrash(), done.entries.length ? loadQueue() : null]);
      toast(done.entries.length ? `${name} moved to the trash, and out of ${done.entries.join(', ')}` : `${name} moved to the trash`, 'ok',
        { label: 'Undo', run: () => undoTrash(done) });
      draw();
      return true;
    } catch (err) {
      toast(`${name} could not be deleted: ${err instanceof Error ? err.message : String(err)}`, 'err');
      return false;
    }
  }

  // undoTrash puts a photo just deleted back where it was (ADR-0066); the entries it was taken
  // out of do not get it back, and the toast says so
  async function undoTrash(done: TrashResult): Promise<void> {
    const t = done.trashed;
    try {
      await restorePhoto(t.path);
      toast(undoneText(t.name, t.folder, done.entries), done.entries.length ? '' : 'ok');
    } catch (err) {
      toast(notUndoneText(t.name, err instanceof Error ? err.message : String(err), 'photo'), 'err');
    }
    await Promise.all([loadPhotos(), loadTrash()]);
    if (deletedBox.isConnected) draw(); // not once the page is left
  }

  // lightboxTools offers deleting the photo of a folder shown full screen
  const lightboxTools = (folder: string) => (name: string, viewer: { close: () => void }) =>
    el('button', { type: 'button', class: 'danger', onclick: async () => { if (await deletePhoto(name, folder)) viewer.close(); } }, 'Move to the trash');

  function draw(): void {
    renderNav('photos');
    page.clear('sections');
    for (const [folder, title, help, open] of SECTIONS) {
      page.add('sections', 'section', (s) => {
        const all = photosIn(folder);
        // photos already in a catalog request still open are shown with it, and cannot be
        // chosen again until it ends (ADR-0038)
        const busy = folder === 'pending' ? busyWith(state.requests?.list ?? [], 'catalog', all, []) : new Map<string, Request>();
        const names = all.filter((n) => !busy.has(n));
        const clashes = new Set(folder === 'review' ? reviewClashes() : []);
        const choosing = folder === 'pending' && canNotify() && names.length > 0;
        const bar: ChoiceBar = { chosen: s.slot('chosen'), ask: s.slot('ask'), all: s.slot('choose-all'), none: s.slot('choose-none') };
        s.prop('section', 'open', open).attr('section', 'data-folder', folder).text('title', `${title} (${all.length})`).text('help', help);
        if (!all.length) s.add('grid', 'none', () => {});
        all.forEach((n, i) => s.add('grid', 'photo', (p) => {
          p.attr('thumb', 'title', n).on('thumb', 'click', () => openLightbox(all, i, undefined, lightboxTools(folder)))
            .on('delete', 'click', () => { void deletePhoto(n, folder); })
            .attr('img', 'src', photoThumbURL(n)).attr('img', 'alt', n)
            .text('name', n);
          const taken = busy.get(n);
          p.show('busy', taken).show('clash', clashes.has(n));
          if (clashes.has(n)) p.attr('clash', 'title', CLASH_NOTE);
          if (taken) {
            p.show('check', false).toggle('cell', 'busy', true)
              .text('busy', taken.status === 'proposed' ? 'Proposal ready' : 'Cataloging').href('busy', `/proposals#${taken.id}`)
              .attr('busy', 'title', `In ${taken.id} (${(REQ_STATUS[taken.status] ?? taken.status).toLowerCase()}): open it`);
            return;
          }
          if (!choosing) { p.show('check', false); return; }
          const cell = p.slot('cell');
          p.prop('check', 'checked', !leftOut.has(n)).toggle('cell', 'out', leftOut.has(n))
            .attr('check', 'aria-label', 'Ask to catalog ' + n).attr('check', 'title', 'Include in the cataloging')
            .on('check', 'change', (e) => {
              const on = checkedOf(e);
              if (on) leftOut.delete(n); else leftOut.add(n);
              cell.classList.toggle('out', !on);
              drawChoice(bar, names, busy.size);
            });
        }));
        if (folder === 'pending') drawPending(s, names);
        else s.show('upload-bar', false).show('requests-row', false);
        if (choosing) drawChoice(bar, names, busy.size);
        else s.show('choose-bar', false);
        s.show('help', Boolean(help));
      });
    }
    drawTrash();
  }

  // drawTrash shows the photos deleted, with where they were, to restore or delete for good
  function drawTrash(): void {
    const trash = state.trash;
    page.text('trash-title', `Photo trash · ${trashRead ? trashText(trash) : 'loading…'}`).prop('trash-loading', 'hidden', trashRead)
      .prop('trash-bar', 'hidden', !trash.length || !trashRead);
    page.clear('trash-grid');
    if (!trash.length) page.add('trash-grid', trashRead ? 'none' : 'reading', () => {});
    trash.forEach((t) => page.add('trash-grid', 'trashed', (p) => {
      waitForThumb(p.slot('thumb'), p.slot('img'));
      p.attr('img', 'src', trashThumbURL(t)).attr('img', 'alt', t.name).text('name', t.name).attr('thumb', 'title', t.name)
        .text('from', `From ${FOLDER_NAMES[t.folder] ?? t.folder}`)
        .on('thumb', 'click', () => window.open(trashURL(t), '_blank', 'noopener'))
        .on('restore', 'click', () => { void act(() => restorePhoto(t.path), `${t.name} is back in ${FOLDER_NAMES[t.folder] ?? t.folder}`, `${t.name} could not be restored`); })
        .on('purge', 'click', () => {
          if (!confirm(`Delete ${t.name} for good? It cannot be undone.`)) return;
          void act(() => purgePhotos(t.path), `${t.name} deleted for good`, `${t.name} could not be deleted`);
        });
    }));
  }

  // act runs a change of the trash, then reads the photos and the trash again and draws them
  async function act(change: () => Promise<unknown>, done: string, failed: string): Promise<void> {
    try {
      await change();
      toast(done, 'ok');
    } catch (err) {
      toast(`${failed}: ${err instanceof Error ? err.message : String(err)}`, 'err');
    }
    await Promise.all([loadPhotos(), loadTrash()]);
    draw();
  }

  // drawDeleted shows the images removed from the items, to give back or delete for good;
  // the section is there only while there are some
  function drawDeleted(): void {
    const list = state.deletedImages;
    if (deletedRead) deletedBox.hidden = !list.length;
    page.text('deleted-title', `Image trash · ${deletedRead ? trashText(list, 'image', 'images') : 'loading…'}`).prop('deleted-loading', 'hidden', deletedRead)
      .prop('deleted-bar', 'hidden', !list.length || !deletedRead);
    page.clear('deleted-grid');
    if (!list.length) page.add('deleted-grid', deletedRead ? 'none' : 'reading', () => {});
    list.forEach((d) => page.add('deleted-grid', 'removed', (p) => {
      const from = deletedFrom(d);
      waitForThumb(p.slot('thumb'), p.slot('img'));
      p.attr('img', 'src', deletedThumbURL(d)).attr('img', 'alt', d.name).text('name', d.name).attr('thumb', 'title', d.name).text('from', from.text)
        .on('thumb', 'click', () => window.open(deletedURL(d), '_blank', 'noopener'))
        .on('restore', 'click', () => { void actDeleted(() => restoreImage(d.path), `${d.name} is back in ${d.id}`, `${d.name} could not be restored`); })
        .on('purge', 'click', () => {
          if (!confirm(`Delete ${d.name} of ${d.id} for good? It cannot be undone.`)) return;
          void actDeleted(() => purgeImages(d.path), `${d.name} deleted for good`, `${d.name} could not be deleted`);
        });
      if (from.href) p.href('from', from.href);
    }));
  }

  // actDeleted runs a change of the removed images, then reads them again; a restored cover
  // shows again in the lists
  async function actDeleted(change: () => Promise<unknown>, done: string, failed: string): Promise<void> {
    try {
      await change();
      toast(done, 'ok');
      window.dispatchEvent(new Event('covers-changed'));
    } catch (err) {
      toast(`${failed}: ${err instanceof Error ? err.message : String(err)}`, 'err');
    }
    await loadDeletedImages().catch(() => {});
    if (deletedBox.isConnected) drawDeleted();
  }

  page.on('empty-deleted', 'click', () => {
    const n = state.deletedImages.length;
    if (!confirm(`Delete the ${n === 1 ? 'image' : `${n} images`} in the image trash for good? It cannot be undone.`)) return;
    void actDeleted(() => purgeImages(), 'The image trash is empty', 'The image trash could not be emptied');
  });

  page.on('empty', 'click', () => {
    const n = state.trash.length;
    if (!confirm(`Delete the ${n === 1 ? 'photo' : `${n} photos`} in the trash for good? It cannot be undone.`)) return;
    void act(() => purgePhotos(), 'The trash is empty', 'The trash could not be emptied');
  });

  // drawPending adds the upload bar, the catalog request and the open requests.
  function drawPending(s: Fragment, names: string[]): void {
    const requests = openCatalogRequests();
    dropTarget(s.slot('section'), upload);
    s.replace('upload', uploadButton('Upload photos…', upload))
      // once asked, the photos left out are chosen again: the next request is ready for them
      .on('ask', 'click', () => requestForm({ kind: 'catalog', photos: chosenPhotos(names, leftOut), title: 'Ask for cataloging', fixedPhotos: true, sent: () => leftOut.clear() }))
      .on('choose-all', 'click', () => { leftOut.clear(); draw(); })
      .on('choose-none', 'click', () => { for (const n of names) leftOut.add(n); draw(); })
      .show('requests-row', requests.length > 0);
    for (const r of requests) s.add('requests', 'request', (a) => a.text('link', `${r.id} · ${REQ_STATUS[r.status] ?? r.status}`).href('link', `/proposals#${r.id}`));
  }

  // drawChoice says how many photos the catalog request will send (with none, it cannot be
  // sent) and enables marking or unmarking them all when it changes something
  function drawChoice({ chosen, ask, all, none }: ChoiceBar, names: string[], cataloging = 0): void {
    const n = chosenPhotos(names, leftOut).length;
    chosen.textContent = `${n} of ${names.length} chosen` + (cataloging ? ` · ${cataloging} being cataloged` : '');
    ask.textContent = `Ask for cataloging (${n})`;
    ask.disabled = n === 0;
    all.disabled = n === names.length;
    none.disabled = n === 0;
  }

  draw();
  drawDeleted();
  const trashBox = page.slot<HTMLDetailsElement>('trash');
  // /photos#trash and /photos#image-trash (from Storage) open their trash and bring it into
  // view, once it is drawn with what it holds; /photos#review, the review photos
  const focus = (box: HTMLDetailsElement, hash: string) => {
    if (location.hash !== hash || box.hidden) return;
    box.open = true;
    box.scrollIntoView({ block: 'start' });
  };
  if (location.hash === '#trash') trashBox.open = true;
  // /photos#review (from Home) brings the review photos into view
  const review = document.querySelector<HTMLDetailsElement>('#view details[data-folder="review"]');
  if (review) focus(review, '#review');
  // the trashes as they are now; a failure leaves what was known, no longer as being read
  void loadTrash().catch(() => {}).finally(() => { trashRead = true; if (trashBox.isConnected) { drawTrash(); focus(trashBox, '#trash'); } });
  void loadDeletedImages().catch(() => {}).finally(() => { deletedRead = true; if (deletedBox.isConnected) { drawDeleted(); focus(deletedBox, '#image-trash'); } });
}

// waitForThumb marks a thumbnail as being loaded, a pulsing box, until its image comes or fails
// (ADR-0053): some are made on the spot, and a box with nothing in it said nothing.
function waitForThumb(thumb: HTMLElement, img: HTMLImageElement): void {
  thumb.classList.add('pending');
  const done = () => thumb.classList.remove('pending');
  img.addEventListener('load', done, { once: true });
  img.addEventListener('error', done, { once: true });
}
