// The images of an item in its drawer (ADR-0015): cover, related images, uploads and the cover
// lookup. The markup is item-images.html; addresses and texts are in core/images.ts.
//
// The cover lookup is offered only where the configuration gives the media type sources.
// Nothing broken is ever shown: the server only lists real images, an image that still
// fails to load is removed, and without an images folder the section is not drawn.

import { dropTarget, openLightbox, uploadButton } from './photos.js';
import type { CoverCandidate, CoverCandidates, CoverSearch, ErrorResponse, Image, ImageList, ImageUploadResponse } from '../core/api-types.js';
import { toast } from '../core/dom.js';
import { noThumbnail, plural } from '../core/labels.js';
import { candidateNote, coverSearchURL, groupNote, searchWindowFeatures, versionQuery, groupTitle, imageCount, imageThumbURL, imageURL, lookupMessage, noCandidates, previewURL } from '../core/images.js';
import { findItem } from '../core/model.js';
import { skipReason } from '../core/photos.js';
import { notUndoneText } from '../core/trash.js';
import { state } from '../core/state.js';
import { Fragment, render } from '../core/template.js';
import { shownTitle } from '../core/titles.js';

const H = { 'X-Media-Shelf': '1' };

// Answer is a call's outcome: what the server answered (T) or the error it gave.
type Answer<T> = { status: number; ok: true; body: T } | { status: number; ok: false; body: Partial<ErrorResponse> };

async function call<T>(method: string, url: string, body?: unknown): Promise<Answer<T>> {
  const headers: Record<string, string> = { ...(method === 'GET' ? {} : H) };
  const opts: RequestInit = { method, headers };
  if (body !== undefined) { opts.body = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  const res = await fetch(url, opts);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body: json } as Answer<T>;
}

// removeOnError takes an image out when it fails to load, and calls then() afterwards.
function removeOnError(img: HTMLElement, node: HTMLElement, then: () => void = () => {}): void {
  img.addEventListener('error', () => { node.remove(); then(); }, { once: true });
}

// itemImages returns the section for an item, or null when there is no images folder.
export async function itemImages(media: string, id: string): Promise<HTMLElement | null> {
  const base = `/api/items/${encodeURIComponent(media)}/${encodeURIComponent(id)}/images`;
  const first = await call<ImageList>('GET', base);
  if (!first.ok || !first.body.configured) return null;
  let images: Image[] = first.body.images;

  const root = render('components/item-images').slot('section');
  const sec = new Fragment(root);

  function draw(): void {
    sec.clear('list').text('title', imageCount(images));
    const byName = new Map(images.map((im) => [im.name, im]));
    const shownOf = (name: string) => {
      const im = byName.get(name) ?? { name };
      // the cover is told when it is low resolution, as the Cover filter does
      const lowBelow = 'cover' in im && im.cover ? state.covers?.low_below : undefined;
      return { thumb: imageThumbURL(media, id, im), full: imageURL(media, id, im), ...(lowBelow ? { lowBelow } : {}) };
    };
    images.forEach((im, i) => sec.add('list', 'image', (f) => {
      const fig = f.slot('fig');
      removeOnError(f.slot('img'), fig, () => { sec.slot('list').hidden = !sec.slot('list').querySelector('figure'); });
      f.attr('img', 'src', imageThumbURL(media, id, im)).attr('img', 'alt', im.name)
        .attr('thumb', 'title', im.name)
        .on('thumb', 'click', () => openLightbox(images.map((x) => x.name), i, shownOf))
        // each action names the image as listed, with the version it was listed at: the names
        // change as covers do, and the server refuses an image that is not the one shown (ADR-0047)
        .on('cover', 'click', () => change('POST', `${base}/${encodeURIComponent(im.name)}/cover${versionQuery(im.modified)}`, 'Cover changed'))
        .on('remove', 'click', () => change('DELETE', `${base}/${encodeURIComponent(im.name)}${versionQuery(im.modified)}`, `${im.name} removed`, im.name))
        .show('badge', im.cover).show('cover', !im.cover);
    }));
    sec.slot('list').hidden = images.length === 0;
  }

  // reload follows a change to the images; the cover may have changed, so the tables' cover
  // previews are told (ADR-0017)
  async function reload(): Promise<void> {
    const r = await call<ImageList>('GET', base);
    if (r.ok) images = r.body.images;
    draw();
    window.dispatchEvent(new Event('covers-changed'));
  }

  // change runs one action at a time: until it ends and the images are listed again, the
  // section is busy and ignores the others, which would act on names about to change
  // (ADR-0047). An image that changed meanwhile is refused (409): the list is shown again.
  let busy = false;
  // undo puts a removed image back under the name it had (ADR-0066); if it cannot (a cover
  // came meanwhile, or an image of that name), it stays in the image trash, and says so.
  async function undo(path: string, name: string): Promise<void> {
    const r = await call<Image>('POST', '/api/deleted-images/restore', { path, as: name });
    if (r.ok) toast(`${name} is back`, 'ok');
    else toast(notUndoneText(name, r.status === 409 ? (name.startsWith('cover.') ? 'the item has another cover now' : 'the item has an image of that name now') : (r.body.message || r.body.error || 'unknown error'), 'image'), 'err');
    if (root.isConnected) await reload();
    else window.dispatchEvent(new Event('covers-changed'));
  }

  // change runs an action; removed, the name of the image removed, offers to undo it
  async function change(method: string, url: string, done: string, removed?: string): Promise<void> {
    if (busy) return;
    busy = true;
    root.setAttribute('aria-busy', 'true');
    try {
      const r = await call<ImageList>(method, url);
      if (!r.ok) {
        toast(r.status === 409 ? (r.body.message || 'The images changed meanwhile') : 'The image could not be changed: ' + (r.body.message || r.body.error), 'err');
        if (r.status === 409) await reload();
        return;
      }
      const at = removed && r.body.deleted;
      toast(done, '', at ? { label: 'Undo', run: () => undo(at, removed) } : undefined);
      await reload();
    } finally {
      busy = false;
      root.removeAttribute('aria-busy');
    }
  }

  async function upload(chosen: FileList | File[]): Promise<void> {
    const files = [...chosen];
    if (!files.length) return;
    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);
    // an upload never chooses the cover: "Use as cover" or the cover lookup do (ADR-0030)
    const res = await fetch(base, { method: 'POST', body: form, headers: { 'X-Media-Shelf': 'upload' } });
    const body: Partial<ImageUploadResponse & ErrorResponse> = await res.json().catch(() => ({}));
    if (!body.images) { toast('The images could not be uploaded: ' + (body.message || body.error), 'err'); return; }
    if (body.images.length) toast(`${plural(body.images.length, 'image', 'images')} added`);
    for (const im of body.images) if (!im.thumbnail) toast(noThumbnail(im.name));
    for (const s of body.skipped || []) toast(`${s.name || 'A file'} was not uploaded: ${skipReason(s.reason)}`, 'err');
    await reload();
  }

  async function find(): Promise<void> {
    const btn = sec.slot<HTMLButtonElement>('find');
    btn.disabled = true;
    btn.textContent = 'Searching…';
    const r = await call<CoverCandidates>('GET', `/api/items/${encodeURIComponent(media)}/${encodeURIComponent(id)}/covers`);
    btn.disabled = false;
    btn.textContent = 'Find cover…';
    hideFound();
    if (!r.ok) { toast(lookupMessage(r.status, r.body), 'err'); return; }
    const groups = r.body.groups;
    const nothing = noCandidates(groups);
    if (nothing) { toast(nothing, groups.some((g) => g.error) || !groups.length ? 'err' : ''); return; }
    // a candidate shows once its image has loaded, and goes if it fails: the found list stays
    // hidden until one shows, and when none does there is nothing found; the count of each
    // group and of the whole follow them
    const showing = 'figure:not([hidden])';
    const shown = () => sec.slot('groups').querySelectorAll(showing).length;
    let waiting = groups.reduce((n, g) => n + g.candidates.length, 0);
    const settled = (count: () => void) => {
      count();
      if (--waiting === 0 && shown() === 0) toast('No cover found: the images found could not be loaded', 'err');
    };
    const total = () => {
      const n = shown();
      sec.slot('found').hidden = n === 0;
      sec.text('found-title', `Found (${n}). Nothing is saved until you choose:`);
    };
    for (const g of groups) {
      sec.add('groups', 'group', (copy) => {
        // the copy is emptied once on the page: later changes go through its element
        const gf = new Fragment(copy.slot('box'));
        const count = () => {
          const n = gf.slot('candidates').querySelectorAll(showing).length;
          gf.text('name', groupTitle(g, n)).text('note', groupNote(g, n));
          gf.slot('candidates').hidden = n === 0;
          total();
        };
        gf.text('notice', g.notice || '');
        gf.slot('notice').hidden = !g.notice || !g.candidates.length;
        for (const c of g.candidates) {
          gf.add('candidates', 'candidate', (f) => {
            const fig = f.slot('fig');
            fig.hidden = true;
            f.slot('img').addEventListener('load', () => { fig.hidden = false; settled(count); }, { once: true });
            removeOnError(f.slot('img'), fig, () => settled(count));
            f.attr('img', 'src', previewURL(c)).attr('img', 'alt', c.title)
              .text('title', c.title).text('note', candidateNote(c))
              .attr('link', 'title', 'See on ' + c.source)
              .on('as-cover', 'click', () => accept(c, true))
              .on('add', 'click', () => accept(c, false));
            if (c.page) f.href('link', c.page);
          });
        }
        count();
      });
    }
    total();
  }

  function hideFound(): void {
    sec.clear('groups');
    sec.slot('found').hidden = true;
  }

  async function accept(candidate: CoverCandidate, cover: boolean): Promise<void> {
    const r = await call<unknown>('POST', `${base}/fetch`, { url: candidate.url, cover });
    if (!r.ok) { toast('The download failed: ' + (r.body.message || r.body.error), 'err'); return; }
    toast(cover ? 'Cover saved' : 'Image added');
    hideFound();
    await reload();
  }

  sec.replace('upload', uploadButton('Upload images…', upload));
  // the lookup is offered only when sources are configured for the media type (ADR-0016)
  // the configured web search, to do by hand in a tab or its window (ADR-0046); none
  // configured: no link
  const search = first.body.cover_search;
  if (search) {
    const it = findItem(id)?.item;
    const fields = it ? { printed_title: shownTitle(it), original_title: it.original_title, release_date: it.release_date } : {};
    const url = coverSearchURL(search.url, fields);
    const where = search.open === 'window' ? 'its own window' : 'a new tab';
    sec.text('search', `${search.name} ↗`).href('search', url)
      .attr('search', 'title', `Searches ${search.name} for this cover in ${where}. Save the one you like and upload it, or drop it here.`)
      .on('search', 'click', (e) => { if (search.open === 'window') { e.preventDefault(); openSearchWindow(url, search); } });
  } else sec.show('search', false);
  if (first.body.cover_lookup) sec.on('find', 'click', find);
  else sec.show('find', false);
  sec.slot('found').hidden = true;
  dropTarget(root, upload);
  draw();
  return root;
}

// openSearchWindow opens the cover search in its window (ADR-0046): one for every search, found
// again by its name, so the next item's search replaces the last one instead of piling windows
// up. That needs the window to keep its opener: cut, the browser can neither find it again nor
// close it (the owner chose reuse; the page there could send this tab elsewhere). A browser
// that blocks the window gets a tab.
function openSearchWindow(url: string, search: CoverSearch): void {
  const w = window.open(url, 'media-shelf-cover-search', searchWindowFeatures(search, window.screen));
  if (!w) { window.open(url, '_blank', 'noopener,noreferrer'); return; }
  w.focus();
}
