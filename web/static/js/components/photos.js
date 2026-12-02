// Photos (ADR-0006, ADR-0007): thumbnails, the full-screen viewer, uploads (button and drag
// and drop) and the photo picker of the review-entry form. The markup is in photo-strip.html,
// lightbox.html and photo-picker.html (ADR-0012); folders and the rest in core/photos.js.

import { chipEditor } from './fields.js';
import { loadPhotos } from '../core/api.js';
import { el, toast } from '../core/dom.js';
import { PHOTO_FOLDERS, photoExists, photosIn, photoURL, skipReason, wrapIndex, zoomPoint } from '../core/photos.js';
import { state } from '../core/state.js';
import { Fragment, render } from '../core/template.js';

// photoStrip shows thumbnails of the named photos; a click opens them full screen. fresh
// marks photos that will be added to the entry. Without a photo folder, only the names.
export function photoStrip(names, fresh = new Set()) {
  if (!names.length) return null;
  const strip = render('components/photo-strip');
  if (!state.photos?.configured) return strip.text('list', names.join(', ')).slot('names');
  const found = names.filter(photoExists);
  for (const n of names) {
    if (!photoExists(n)) {
      strip.add('photos', 'missing', (m) => m.text('missing', `${n} (no encontrada)`));
      continue;
    }
    strip.add('photos', 'photo', (p) => p
      .toggle('thumb', 'fresh', fresh.has(n))
      .attr('thumb', 'title', n + (fresh.has(n) ? ' · nueva: se añadirá a la entrada' : ''))
      .on('thumb', 'click', () => openLightbox(found, found.indexOf(n)))
      .attr('img', 'src', photoURL(n)).attr('img', 'alt', n)
      .show('badge', fresh.has(n)));
  }
  return strip.slot('photos');
}

// openLightbox shows photos full screen: ←/→ to move, click to zoom at that point, Esc to
// close. urlOf gives each name's address (the photo folder's by default; item images use
// their own).
export function openLightbox(names, index = 0, urlOf = photoURL) {
  let i = index;
  const many = names.length > 1;
  const box = render('components/lightbox').slot('box');
  // the lightbox is filled again on every move, once it is in the page
  const lb = new Fragment(box);
  const img = lb.slot('img');
  const stage = lb.slot('stage');
  const setHint = () => lb.text('hint', box.classList.contains('zoom') ? 'Clic para ajustar a la pantalla' : 'Clic en la foto para ampliar');
  function show(n) {
    i = wrapIndex(n, names.length);
    box.classList.remove('zoom');
    setHint();
    lb.attr('img', 'src', urlOf(names[i])).text('caption', names[i]).text('counter', many ? `${i + 1} de ${names.length}` : '');
  }
  lb.on('close', 'click', close)
    .on('prev', 'click', () => show(i - 1)).on('next', 'click', () => show(i + 1))
    .on('img', 'click', (e) => {
      const at = zoomPoint(img.getBoundingClientRect(), { width: img.naturalWidth, height: img.naturalHeight }, { x: e.clientX, y: e.clientY });
      const zoom = box.classList.toggle('zoom');
      setHint();
      if (zoom) {
        stage.scrollLeft = at.x * img.naturalWidth - stage.clientWidth / 2;
        stage.scrollTop = at.y * img.naturalHeight - stage.clientHeight / 2;
      }
    })
    .show('prev', many).show('next', many);
  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') show(i - 1);
    else if (e.key === 'ArrowRight') show(i + 1);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function close() {
    window.removeEventListener('keydown', onKey, true);
    box.remove();
  }
  window.addEventListener('keydown', onKey, true);
  document.body.append(box);
  show(i);
}

// uploadPhotos sends image files to pending/ or review/ (with entry, bound to it) and
// reloads the photo list. Returns the saved photos.
export async function uploadPhotos(files, { folder, entry = '' }) {
  files = [...files];
  if (!files.length) return [];
  if (!state.photos?.configured) { toast('Configura photos_dir para poder subir fotos.', 'err'); return []; }
  const form = new FormData();
  for (const f of files) form.append('files', f, f.name);
  const q = new URLSearchParams({ folder });
  if (entry) q.set('entry', entry);
  toast(`Subiendo ${files.length} foto(s)…`);
  let res;
  try {
    const r = await fetch(`/api/photos?${q}`, { method: 'POST', body: form, headers: { 'X-Media-Shelf': 'upload' } });
    res = await r.json();
    if (!r.ok && !res.photos) throw new Error(res.error || r.statusText);
  } catch (err) {
    toast('No se pudieron subir las fotos: ' + err.message, 'err');
    return [];
  }
  await loadPhotos();
  if (res.photos.length) toast(`${res.photos.length} foto(s) subida(s)${entry ? ' a ' + entry : ''}`);
  for (const s of res.skipped || []) toast(`${s.name || 'Fichero'} no se ha subido: ${skipReason(s.reason)}`, 'err');
  return res.photos;
}

// uploadButton is a button that opens the file chooser; dropTarget(el, …) also accepts files
// dropped on el.
export function uploadButton(text, onFiles) {
  const input = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', multiple: true, hidden: true,
    onchange: (e) => { onFiles(e.target.files); e.target.value = ''; } });
  return el('span', {}, el('button', { type: 'button', onclick: () => input.click() }, text), input);
}

export function dropTarget(node, onFiles) {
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
export function photoPicker(initial, onChange, { entry = '' } = {}) {
  if (!state.photos?.configured) return chipEditor(initial, [], onChange);
  let chosen = [...initial];
  let folder = 'review';
  const root = render('components/photo-picker').slot('picker');
  // the picker is drawn again in place once it is in the form
  const picker = new Fragment(root);
  const set = (names) => { chosen = names; onChange(chosen); drawChosen(); drawGrid(); };
  const upload = async (files) => {
    const saved = await uploadPhotos(files, { folder: 'review', entry });
    if (saved.length) set([...chosen, ...saved.map((p) => p.name)]);
  };

  function drawChosen() {
    picker.clear('chosen');
    if (!chosen.length) picker.add('chosen', 'none', () => {});
    const found = chosen.filter(photoExists);
    for (const n of chosen) {
      picker.add('chosen', 'photo', (p) => {
        p.attr('remove', 'aria-label', 'Quitar ' + n).on('remove', 'click', () => set(chosen.filter((x) => x !== n)));
        if (photoExists(n)) {
          p.attr('thumb', 'title', n).on('thumb', 'click', () => openLightbox(found, found.indexOf(n)))
            .attr('img', 'src', photoURL(n)).attr('img', 'alt', n).show('missing', false);
        } else {
          p.text('missing', `${n} (no encontrada)`).show('thumb', false);
        }
      });
    }
  }

  function drawGrid() {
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
        .attr('thumb', 'title', (on ? 'Quitar ' : 'Añadir ') + name)
        .on('thumb', 'click', () => set(on ? chosen.filter((x) => x !== name) : [...chosen, name]))
        .attr('img', 'src', photoURL(name)).attr('img', 'alt', name)
        .attr('zoom', 'title', 'Ver ' + name).attr('zoom', 'aria-label', 'Ver ' + name)
        .on('zoom', 'click', () => openLightbox(inFolder, i))
        .text('name', name)
        .show('badge', on);
    }));
  }

  picker.replace('upload', uploadButton('Subir fotos…', upload));
  dropTarget(root, upload);
  drawChosen();
  drawGrid();
  return root;
}
