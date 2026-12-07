// Photos (ADR-0006, ADR-0007, ADR-0019): thumbnails, the full-screen viewer, uploads (button and drag
// and drop) and the photo picker of the review-entry form. The markup is in photo-strip.html,
// lightbox.html and photo-picker.html (ADR-0012); folders and the rest in core/photos.ts.

import { chipEditor } from './fields.js';
import { loadPhotos } from '../core/api.js';
import type { ErrorResponse, Photo, UploadResponse } from '../core/api-types.js';
import { el, toast } from '../core/dom.js';
import { plural } from '../core/labels.js';
import { PHOTO_FOLDERS, photoExists, photoShown, photosIn, photoThumbURL, skipReason, wrapIndex, zoomPoint } from '../core/photos.js';
import type { Shown } from '../core/photos.js';
import { state } from '../core/state.js';
import { Fragment, render } from '../core/template.js';

// photoStrip shows thumbnails of the named photos; a click opens them full screen. fresh
// marks photos that will be added to the entry. Without a photo folder, only the names.
export function photoStrip(names: string[], fresh: Set<string> = new Set()): HTMLElement | null {
  if (!names.length) return null;
  const strip = render('components/photo-strip');
  if (!state.photos?.configured) return strip.text('list', names.join(', ')).slot('names');
  const found = names.filter(photoExists);
  for (const n of names) {
    if (!photoExists(n)) {
      strip.add('photos', 'missing', (m) => m.text('missing', `${n} (not found)`));
      continue;
    }
    strip.add('photos', 'photo', (p) => p
      .toggle('thumb', 'fresh', fresh.has(n))
      .attr('thumb', 'title', n + (fresh.has(n) ? ' · new: it will be added to the entry' : ''))
      .on('thumb', 'click', () => openLightbox(found, found.indexOf(n)))
      .attr('img', 'src', photoThumbURL(n)).attr('img', 'alt', n)
      .show('badge', fresh.has(n)));
  }
  return strip.slot('photos');
}

// openLightbox shows photos full screen: ←/→ to move, click to zoom at that point, Esc to
// close. shownOf gives each name's addresses (the photo folder's by default; item images use
// their own): the reduced version shows at once and the picture itself replaces it once
// loaded, so moving through large photos never waits on a blank screen (ADR-0019).
export function openLightbox(names: string[], index = 0, shownOf: (name: string) => Shown = photoShown): void {
  let i = index;
  let loading = ''; // the full picture being loaded for the one shown; '' once it shows
  let pre: HTMLImageElement | null = null; // where it loads
  const many = names.length > 1;
  const box = render('components/lightbox').slot('box');
  // the lightbox is filled again on every move, once it is in the page
  const lb = new Fragment(box);
  const img = lb.slot<HTMLImageElement>('img');
  const stage = lb.slot('stage');
  const setHint = () => lb.text('hint', loading ? 'Loading full size…'
    : box.classList.contains('zoom') ? 'Click to fit the screen' : 'Click the photo to zoom in');
  function show(n: number): void {
    i = wrapIndex(n, names.length);
    box.classList.remove('zoom');
    const name = names[i] ?? '';
    const { thumb, full } = shownOf(name);
    loading = full;
    setHint();
    lb.attr('img', 'src', thumb).text('caption', name).text('counter', many ? `${i + 1} of ${names.length}` : '');
    // loaded and decoded aside, so the swap does not stall on a large picture; the one of
    // the picture left behind stops loading
    stopLoading();
    const mine = new Image();
    pre = mine;
    mine.src = full;
    mine.decode().then(
      () => { if (pre === mine) swap(full); },
      () => { if (pre === mine) { pre = null; loading = ''; setHint(); } }, // the reduced one stays
    );
  }
  function stopLoading(): void {
    if (pre) pre.src = '';
    pre = null;
  }
  // swap puts the loaded picture in place of its reduced version, keeping the point a zoom
  // was looking at
  function swap(full: string): void {
    pre = null;
    loading = '';
    setHint();
    if (!box.classList.contains('zoom') || !img.naturalWidth) { img.src = full; return; }
    const at = { x: (stage.scrollLeft + stage.clientWidth / 2) / img.naturalWidth, y: (stage.scrollTop + stage.clientHeight / 2) / img.naturalHeight };
    img.addEventListener('load', () => {
      stage.scrollLeft = at.x * img.naturalWidth - stage.clientWidth / 2;
      stage.scrollTop = at.y * img.naturalHeight - stage.clientHeight / 2;
    }, { once: true });
    img.src = full;
  }
  lb.on('close', 'click', close)
    .on('prev', 'click', () => show(i - 1)).on('next', 'click', () => show(i + 1))
    .on('img', 'click', (event) => {
      const e = event as MouseEvent;
      const at = zoomPoint(img.getBoundingClientRect(), { width: img.naturalWidth, height: img.naturalHeight }, { x: e.clientX, y: e.clientY });
      const zoom = box.classList.toggle('zoom');
      setHint();
      if (zoom) {
        stage.scrollLeft = at.x * img.naturalWidth - stage.clientWidth / 2;
        stage.scrollTop = at.y * img.naturalHeight - stage.clientHeight / 2;
      }
    })
    .show('prev', many).show('next', many);
  function onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') show(i - 1);
    else if (e.key === 'ArrowRight') show(i + 1);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function close(): void {
    loading = '';
    stopLoading();
    window.removeEventListener('keydown', onKey, true);
    box.remove();
  }
  window.addEventListener('keydown', onKey, true);
  document.body.append(box);
  show(i);
}

// uploadPhotos sends image files to pending/ or review/ (with entry, bound to it) and
// reloads the photo list. Returns the saved photos.
export async function uploadPhotos(chosen: FileList | File[], { folder, entry = '' }: { folder: string; entry?: string }): Promise<Photo[]> {
  const files = [...chosen];
  if (!files.length) return [];
  if (!state.photos?.configured) { toast('Configure photos_dir to upload photos.', 'err'); return []; }
  const form = new FormData();
  for (const f of files) form.append('files', f, f.name);
  const q = new URLSearchParams({ folder });
  if (entry) q.set('entry', entry);
  toast(`Uploading ${plural(files.length, 'photo', 'photos')}…`);
  let res: UploadResponse;
  try {
    const r = await fetch(`/api/photos?${q}`, { method: 'POST', body: form, headers: { 'X-Media-Shelf': 'upload' } });
    const body: Partial<UploadResponse & ErrorResponse> = await r.json();
    if (!body.photos) throw new Error(body.error || r.statusText);
    res = { photos: body.photos, skipped: body.skipped ?? [] };
  } catch (err) {
    toast('The photos could not be uploaded: ' + (err instanceof Error ? err.message : String(err)), 'err');
    return [];
  }
  await loadPhotos();
  if (res.photos.length) toast(`${plural(res.photos.length, 'photo', 'photos')} uploaded${entry ? ' to ' + entry : ''}`);
  for (const s of res.skipped) toast(`${s.name || 'A file'} was not uploaded: ${skipReason(s.reason)}`, 'err');
  return res.photos;
}

// uploadButton is a button that opens the file chooser; dropTarget(el, …) also accepts files
// dropped on el.
export function uploadButton(text: string, onFiles: (files: FileList) => void): HTMLElement {
  const input: HTMLInputElement = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', multiple: true, hidden: true,
    onchange: () => { if (input.files) onFiles(input.files); input.value = ''; } });
  return el('span', {}, el('button', { type: 'button', onclick: () => input.click() }, text), input);
}

export function dropTarget<N extends HTMLElement>(node: N, onFiles: (files: FileList) => void): N {
  let depth = 0;
  node.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; node.classList.add('dropping'); e.preventDefault(); } });
  node.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  node.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; node.classList.remove('dropping'); } });
  node.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    depth = 0;
    node.classList.remove('dropping');
    onFiles(e.dataTransfer.files);
  });
  return node;
}

// photoPicker edits a list of photo names with thumbnails: the chosen ones (click to view,
// × to remove), a grid per folder to tick more, and an upload button (files are uploaded to
// review/, bound to entry when given, and chosen at once).
export function photoPicker(initial: string[], onChange: (names: string[]) => void, { entry = '' }: { entry?: string } = {}): HTMLElement {
  if (!state.photos?.configured) return chipEditor(initial, { suggestions: [] }, onChange);
  let chosen = [...initial];
  let folder = 'review';
  const root = render('components/photo-picker').slot('picker');
  // the picker is drawn again in place once it is in the form
  const picker = new Fragment(root);
  const set = (names: string[]) => { chosen = names; onChange(chosen); drawChosen(); drawGrid(); };
  const upload = async (files: FileList) => {
    const saved = await uploadPhotos(files, { folder: 'review', entry });
    if (saved.length) set([...chosen, ...saved.map((p) => p.name)]);
  };

  function drawChosen(): void {
    picker.clear('chosen');
    if (!chosen.length) picker.add('chosen', 'none', () => {});
    const found = chosen.filter(photoExists);
    for (const n of chosen) {
      picker.add('chosen', 'photo', (p) => {
        p.attr('remove', 'aria-label', 'Remove ' + n).on('remove', 'click', () => set(chosen.filter((x) => x !== n)));
        if (photoExists(n)) {
          p.attr('thumb', 'title', n).on('thumb', 'click', () => openLightbox(found, found.indexOf(n)))
            .attr('img', 'src', photoThumbURL(n)).attr('img', 'alt', n).show('missing', false);
        } else {
          p.text('missing', `${n} (not found)`).show('thumb', false);
        }
      });
    }
  }

  function drawGrid(): void {
    picker.clear('tabs').clear('grid');
    for (const [f, title] of PHOTO_FOLDERS) {
      const n = photosIn(f).length;
      picker.add('tabs', 'tab', (t) => t.text('tab', `${title} (${n})`).toggle('tab', 'on', f === folder).prop('tab', 'disabled', !n)
        .on('tab', 'click', () => { folder = f; drawGrid(); }));
    }
    const inFolder = photosIn(folder);
    if (!inFolder.length) picker.add('grid', 'empty', () => {});
    inFolder.forEach((name, i) => picker.add('grid', 'photo', (p) => {
      const on = chosen.includes(name);
      p.toggle('cell', 'on', on)
        .attr('thumb', 'title', (on ? 'Remove ' : 'Add ') + name)
        .on('thumb', 'click', () => set(on ? chosen.filter((x) => x !== name) : [...chosen, name]))
        .attr('img', 'src', photoThumbURL(name)).attr('img', 'alt', name)
        .attr('zoom', 'title', 'View ' + name).attr('zoom', 'aria-label', 'View ' + name)
        .on('zoom', 'click', () => openLightbox(inFolder, i))
        .text('name', name)
        .show('badge', on);
    }));
  }

  picker.replace('upload', uploadButton('Upload photos…', upload));
  dropTarget(root, upload);
  drawChosen();
  drawGrid();
  return root;
}
