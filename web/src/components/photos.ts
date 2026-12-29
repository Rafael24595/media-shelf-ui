// Photos (ADR-0006, ADR-0007, ADR-0019): thumbnails, the full-screen viewer, uploads (button and drag
// and drop) and the photo picker of the review-entry form. The markup is in photo-strip.html,
// lightbox.html and photo-picker.html (ADR-0012); folders and the rest in core/photos.ts.

import { chipEditor } from './fields.js';
import { loadPhotos } from '../core/api.js';
import type { ErrorResponse, Photo, UploadResponse } from '../core/api-types.js';
import { el, toast } from '../core/dom.js';
import { noThumbnail, plural } from '../core/labels.js';
import { PHOTO_FOLDERS, onPicture, pictureSize, zoomable, photoExists, photoShown, photosIn, photoThumbURL, skipReason, wrapIndex, zoomPoint } from '../core/photos.js';
import type { Shown } from '../core/photos.js';
import { state } from '../core/state.js';
import { Fragment, render } from '../core/template.js';
import { enterViewer, leaveViewer } from '../core/viewer-history.js';

// LightboxTools gives what a page offers for the photo shown full screen, drawn in the
// viewer's bar, or null; it can close the viewer or draw the tools again (after a change).
export type LightboxTools = (name: string, viewer: { close: () => void; refresh: () => void }) => Node | null;

// StripOptions: mark is a short text on a photo's thumbnail ('' for none, ADR-0027); tools
// go to the viewer the thumbnails open.
export interface StripOptions {
  mark?: (name: string) => string;
  tools?: LightboxTools;
}

// photoStrip shows thumbnails of the named photos; a click opens them full screen. fresh
// marks photos that will be added to the entry. Without a photo folder, only the names.
export function photoStrip(names: string[], fresh: Set<string> = new Set(), { mark, tools }: StripOptions = {}): HTMLElement | null {
  if (!names.length) return null;
  const strip = render('components/photo-strip');
  if (!state.photos?.configured) return strip.text('list', names.join(', ')).slot('names');
  const found = names.filter(photoExists);
  for (const n of names) {
    if (!photoExists(n)) {
      strip.add('photos', 'missing', (m) => m.text('missing', `${n} (not found)`));
      continue;
    }
    const shared = mark?.(n) || '';
    strip.add('photos', 'photo', (p) => p
      .toggle('thumb', 'fresh', fresh.has(n))
      .attr('thumb', 'title', n + (fresh.has(n) ? ' · new: it will be added to the entry' : '') + (shared ? ' · also in other entries' : ''))
      .on('thumb', 'click', () => openLightbox(found, found.indexOf(n), photoShown, tools))
      .attr('img', 'src', photoThumbURL(n)).attr('img', 'alt', n)
      .text('mark', shared)
      .show('badge', fresh.has(n)).show('mark', Boolean(shared)));
  }
  return strip.slot('photos');
}

// shownFull holds the pictures the viewer has already loaded and shown in this visit: opened
// again, they show at once, not after their reduced version, which would jump (ADR-0019). The
// browser keeps their files (Cache-Control); the oldest names go past FULL_KEPT.
const shownFull = new Set<string>();
const FULL_KEPT = 300;
function keepShown(full: string): void {
  shownFull.delete(full);
  shownFull.add(full);
  if (shownFull.size > FULL_KEPT) shownFull.delete(shownFull.values().next().value as string);
}

// openLightbox shows photos full screen: ←/→ to move, click to zoom at that point, Esc, Back
// or a click on the dark space around the photo to close (it is a step in the history, core/viewer-history.ts); tools, when given,
// are drawn in its bar for the photo shown. shownOf gives each name's addresses (the photo folder's by default; item images use
// their own): the reduced version shows at once and the picture itself replaces it once
// loaded, so moving through large photos never waits on a blank screen (ADR-0019).
export function openLightbox(names: string[], index = 0, shownOf: (name: string) => Shown = photoShown, tools?: LightboxTools): void {
  let i = index;
  let loading = ''; // the full picture being loaded for the one shown; '' once it shows
  let pre: HTMLImageElement | null = null; // where it loads
  const many = names.length > 1;
  const box = render('components/lightbox').slot('box');
  // the lightbox is filled again on every move, once it is in the page
  const lb = new Fragment(box);
  const img = lb.slot<HTMLImageElement>('img');
  const stage = lb.slot('stage');
  const natural = () => ({ width: img.naturalWidth, height: img.naturalHeight });
  // the picture itself shows at its own size at most; its reduced version, while it loads,
  // fills the room (photos.css: img.full)
  const fit = () => ({ enlarge: !img.classList.contains('full') });
  // fitted at its own size or more, the picture has nothing more to show zoomed in
  const canZoom = () => box.classList.contains('zoom') || zoomable(img.getBoundingClientRect(), natural(), fit());
  const setHint = () => {
    img.classList.toggle('nozoom', !canZoom());
    lb.text('hint', loading ? 'Loading full size…'
      : box.classList.contains('zoom') ? 'Click the photo to fit the screen, outside it to close'
        : canZoom() ? 'Click the photo to zoom in, outside it to close' : 'Click outside the photo to close');
  };
  function show(n: number): void {
    i = wrapIndex(n, names.length);
    box.classList.remove('zoom');
    const name = names[i] ?? '';
    const { thumb, full, lowBelow } = shownOf(name);
    loading = full;
    setHint();
    stopLoading();
    // the size is the picture's own, known once it has loaded: the reduced one shown meanwhile
    // would tell the thumbnail's
    lb.text('caption', name).text('size', '').toggle('size', 'low', false).text('counter', many ? `${i + 1} of ${names.length}` : '');
    drawTools();
    if (shownFull.has(full)) {
      // shown before in this visit: the picture itself at once, no reduced one to jump from;
      // the one shown before stays, fitted as it was, until it is in place
      keepShown(full);
      swap(full);
      void img.decode().then(() => { if (shownOf(names[i] ?? '').full === full) drawSize(img, full, lowBelow); }, () => {});
      return;
    }
    img.classList.remove('full');
    lb.attr('img', 'src', thumb);
    // loaded and decoded aside, so the swap does not stall on a large picture; the one of
    // the picture left behind stops loading
    const mine = new Image();
    pre = mine;
    mine.src = full;
    mine.decode().then(
      () => { if (pre === mine) { keepShown(full); drawSize(mine, full, lowBelow); swap(full); } },
      () => { if (pre === mine) { pre = null; loading = ''; setHint(); } }, // the reduced one stays
    );
  }
  // drawSize tells the picture's size, then its file's once a HEAD request answers (it is
  // cached, so this costs no download); still for the picture shown only
  function drawSize(pic: HTMLImageElement, full: string, lowBelow?: number): void {
    const size = { width: pic.naturalWidth, height: pic.naturalHeight, bytes: 0 };
    const put = () => { const s = pictureSize(size, lowBelow); lb.text('size', s.text).toggle('size', 'low', s.low); };
    put();
    void fetch(full, { method: 'HEAD' }).then((r) => {
      size.bytes = Number(r.headers.get('Content-Length')) || 0;
      if (shownOf(names[i] ?? '').full === full) put();
    }, () => {});
  }
  function drawTools(): void {
    const node = tools?.(names[i] ?? '', { close, refresh: drawTools });
    lb.slot('tools').replaceChildren(...(node ? [node] : []));
  }
  function stopLoading(): void {
    if (pre) pre.src = '';
    pre = null;
  }
  // swap puts the loaded picture in place of its reduced version, keeping the point a zoom
  // was looking at
  // The picture is fitted as itself (img.full: at its own size at most) only once it is in the
  // element: marked before, the reduced one still shown would shrink to its own small size
  // for a moment, and the picture jump from large to small to large.
  function swap(full: string): void {
    pre = null;
    loading = '';
    const address = new URL(full, location.href).href;
    if (img.src === address && img.complete && img.naturalWidth) { img.classList.add('full'); setHint(); return; } // already in place
    // only a reduced picture in the element waits for the swap to be fitted as itself; an empty
    // one, or another full picture, is fitted so from the start, or it would show enlarged
    // for a moment
    if (!img.getAttribute('src') || img.classList.contains('full')) img.classList.add('full');
    const zoomed = box.classList.contains('zoom') && img.naturalWidth > 0;
    const at = zoomed ? { x: (stage.scrollLeft + stage.clientWidth / 2) / img.naturalWidth, y: (stage.scrollTop + stage.clientHeight / 2) / img.naturalHeight } : null;
    img.addEventListener('load', () => {
      if (img.src !== address) return; // moved on meanwhile
      img.classList.add('full');
      setHint();
      if (at) {
        stage.scrollLeft = at.x * img.naturalWidth - stage.clientWidth / 2;
        stage.scrollTop = at.y * img.naturalHeight - stage.clientHeight / 2;
      }
    }, { once: true });
    img.src = full;
    setHint();
  }
  lb.on('close', 'click', close)
    .on('prev', 'click', () => show(i - 1)).on('next', 'click', () => show(i + 1))
    // a click on the dark space around the picture closes, zoomed or not (ADR-0006): fitted,
    // that space is the picture's own element, beside the picture (below); zoomed, it is the
    // stage around a picture smaller than the window. A click on the zoomed picture fits it.
    .on('stage', 'click', (event) => {
      if (event.target === stage) close();
    })
    .on('img', 'mousemove', (event) => {
      const e = event as MouseEvent;
      img.classList.toggle('beside', !box.classList.contains('zoom') && !onPicture(img.getBoundingClientRect(), natural(), { x: e.clientX, y: e.clientY }, fit()));
    })
    .on('img', 'click', (event) => {
      const e = event as MouseEvent;
      const click = { x: e.clientX, y: e.clientY };
      if (!box.classList.contains('zoom') && !onPicture(img.getBoundingClientRect(), natural(), click, fit())) { close(); return; }
      if (!canZoom()) return;
      const at = zoomPoint(img.getBoundingClientRect(), natural(), click, fit());
      const zoom = box.classList.toggle('zoom');
      setHint();
      if (zoom) {
        stage.scrollLeft = at.x * img.naturalWidth - stage.clientWidth / 2;
        stage.scrollTop = at.y * img.naturalHeight - stage.clientHeight / 2;
      }
    })
    // the size it shows at is known once it loads, the reduced version and then the picture
    .on('img', 'load', setHint)
    .show('prev', many).show('next', many);
  function onKey(e: KeyboardEvent): void {
    // keys in a part of the tools that handles its own (a search box and its list) are theirs
    if (e.target instanceof Element && e.target.closest('[data-keys="own"]')) return;
    // with Alt, Ctrl or ⌘ the keys are the browser's: Alt+← is Back, which closes the viewer
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') show(i - 1);
    else if (e.key === 'ArrowRight') show(i + 1);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  // the page under the viewer does not scroll while it is open (the wheel would move it)
  const page = document.documentElement;
  const pageOverflow = page.style.overflow;
  // hide takes the viewer off the page; close also takes its step out of the history
  function hide(): void {
    loading = '';
    stopLoading();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', setHint);
    page.style.overflow = pageOverflow;
    box.remove();
  }
  function close(): void {
    if (!box.isConnected) return;
    hide();
    leaveViewer(history);
  }
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', setHint); // the size the picture is fitted at changes
  page.style.overflow = 'hidden';
  document.body.append(box);
  enterViewer(hide, history);
  show(i);
}

// uploadPhotos sends image files to pending/ or review/ (with entry, bound to it; a picture
// already there comes back under its own name, ADR-0029) and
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
    res = { photos: body.photos, skipped: body.skipped ?? [], reused: body.reused ?? [] };
  } catch (err) {
    toast('The photos could not be uploaded: ' + (err instanceof Error ? err.message : String(err)), 'err');
    return [];
  }
  await loadPhotos();
  const reused = new Set(res.reused);
  const fresh = res.photos.filter((p) => !reused.has(p.name)).length;
  if (fresh) toast(`${plural(fresh, 'photo', 'photos')} uploaded${entry ? ' to ' + entry : ''}`);
  for (const name of reused) toast(`${name} was already there with the same picture: it is used instead of a copy`);
  for (const p of res.photos) if (p.thumbnail === false && !reused.has(p.name)) toast(noThumbnail(p.name));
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

// OTHERS is the picker's tab of the photos other entries have, before the folders.
const OTHERS = '@others';

// photoPicker edits a list of photo names with thumbnails: the chosen ones (click to view,
// × to remove), a grid per folder to tick more, and an upload button (files are uploaded to
// review/, bound to entry when given, and chosen at once). others, when given, are the
// photos of other entries with the ids of those entries, offered in a tab of their own
// before the folders (ADR-0027).
export function photoPicker(initial: string[], onChange: (names: string[]) => void,
  { entry = '', others = [] }: { entry?: string; others?: { name: string; ids: string[] }[] } = {}): HTMLElement {
  if (!state.photos?.configured) return chipEditor(initial, { suggestions: [] }, onChange);
  let chosen = [...initial];
  let folder = 'review';
  const othersFound = others.filter((o) => photoExists(o.name));
  const idsOf = new Map(othersFound.map((o) => [o.name, o.ids]));
  const tabs: [folder: string, title: string][] = [...(othersFound.length ? [[OTHERS, 'In other entries'] as [string, string]] : []), ...PHOTO_FOLDERS];
  const photosOf = (f: string): string[] => (f === OTHERS ? othersFound.map((o) => o.name) : photosIn(f));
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
    for (const [f, title] of tabs) {
      const n = photosOf(f).length;
      picker.add('tabs', 'tab', (t) => t.text('tab', `${title} (${n})`).toggle('tab', 'on', f === folder).prop('tab', 'disabled', !n)
        .on('tab', 'click', () => { folder = f; drawGrid(); }));
    }
    const inFolder = photosOf(folder);
    if (!inFolder.length) picker.add('grid', 'empty', () => {});
    inFolder.forEach((name, i) => picker.add('grid', 'photo', (p) => {
      const on = chosen.includes(name);
      p.toggle('cell', 'on', on)
        .attr('thumb', 'title', (on ? 'Remove ' : 'Add ') + name)
        .on('thumb', 'click', () => set(on ? chosen.filter((x) => x !== name) : [...chosen, name]))
        .attr('img', 'src', photoThumbURL(name)).attr('img', 'alt', name)
        .attr('zoom', 'title', 'View ' + name).attr('zoom', 'aria-label', 'View ' + name)
        .on('zoom', 'click', () => openLightbox(inFolder, i))
        .text('name', folder === OTHERS ? `${(idsOf.get(name) || []).join(', ')} · ${name}` : name)
        .show('badge', on);
    }));
  }

  picker.replace('upload', uploadButton('Upload photos…', upload));
  dropTarget(root, upload);
  drawChosen();
  drawGrid();
  return root;
}
