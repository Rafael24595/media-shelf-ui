// Photos (ADR-0033): sending photos from the phone's camera or gallery to catalog (pending/)
// or for an open review-queue entry (review/, named after it).

import { uploadPhotos } from '../components/photos.js';
import { photoThumbURL } from '../core/photos.js';
import { REASON_LABELS } from '../core/labels.js';
import { queueFile } from '../core/model.js';
import { render } from '../core/template.js';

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
    });
  };
  send(page.slot<HTMLInputElement>('camera'), 'pending');
  send(page.slot<HTMLInputElement>('gallery'), 'pending');
  send(page.slot<HTMLInputElement>('entry-camera'), 'review', () => select.value);
  send(page.slot<HTMLInputElement>('entry-gallery'), 'review', () => select.value);
  drawSent();
}
