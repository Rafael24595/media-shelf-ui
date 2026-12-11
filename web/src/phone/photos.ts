// Photos (ADR-0033): sending photos from the phone's camera or gallery to catalog (pending/)
// or for an open review-queue entry (review/, named after it; ?entry= chooses it), and the
// photos waiting in those folders on the computer (ADR-0035).

import { uploadPhotos } from '../components/photos.js';
import { photoThumbURL, photoURL } from '../core/photos.js';
import { state } from '../core/state.js';
import { newestFirst } from './review-show.js';
import { REASON_LABELS } from '../core/labels.js';
import { queueFile } from '../core/model.js';
import { type Fragment, render } from '../core/template.js';

// the folders shown, as the computer names them
const FOLDERS: [folder: string, title: string, empty: string][] = [
  ['pending', 'Waiting to be cataloged', 'None: every photo sent to catalog has been cataloged.'],
  ['review', 'For the review queue', 'None.'],
];

// sent are the photos sent since the page opened, newest first.
const sent: string[] = [];

export function renderPhotos(view: HTMLElement): void {
  const page = render('phone/photos').mount(view);
  const open = queueFile().items.filter((e) => e.status === 'open');
  const select = page.slot<HTMLSelectElement>('entry');
  for (const e of open) {
    const text = [e.id, REASON_LABELS[e.reason || ''] || e.reason, (e.description || '').slice(0, 60)].filter(Boolean).join(' · ');
    page.add('entry', 'option', (o) => o.text('label', text).prop('label', 'value', e.id));
  }
  const asked = new URLSearchParams(location.search).get('entry');
  if (asked && open.some((e) => e.id === asked)) select.value = asked;
  if (!open.length) {
    select.disabled = true;
    page.add('entry', 'option', (o) => o.text('label', 'No open entries'));
    for (const name of ['entry-camera-label', 'entry-gallery-label']) page.slot(name).setAttribute('aria-disabled', 'true');
  }
  const drawSent = () => {
    page.clear('sent');
    page.slot('sent-title').hidden = !sent.length;
    for (const name of sent) page.add('sent', 'thumb', (t) => t.attr('img', 'src', photoThumbURL(name)));
  };
  const send = (input: HTMLInputElement, folder: string, entry = () => '') => {
    input.addEventListener('change', async () => {
      const files = [...(input.files || [])];
      input.value = ''; // the same photo can be chosen again
      const photos = await uploadPhotos(files, { folder, entry: entry() });
      sent.unshift(...photos.map((p) => p.name));
      drawSent();
      drawFolders(page);
    });
  };
  send(page.slot<HTMLInputElement>('camera'), 'pending');
  send(page.slot<HTMLInputElement>('gallery'), 'pending');
  send(page.slot<HTMLInputElement>('entry-camera'), 'review', () => select.value);
  send(page.slot<HTMLInputElement>('entry-gallery'), 'review', () => select.value);
  drawSent();
  drawFolders(page);
}

// drawFolders shows the photos in pending/ and review/, from the photos loaded.
function drawFolders(page: Fragment): void {
  page.clear('folders');
  for (const [folder, title, empty] of FOLDERS) {
    const names = newestFirst(state.photos?.list || [], folder);
    page.add('folders', 'folder', (f) => {
      f.text('title', `${title} (${names.length})`).text('empty', names.length ? '' : empty);
      for (const name of names) f.add('photos', 'photo', (p) => p.href('link', photoURL(name)).attr('img', 'src', photoThumbURL(name)).attr('img', 'title', name));
    });
  }
}
