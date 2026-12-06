import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  candidateNote, groupNote, groupTitle, imageCount, imageThumbURL, imageURL, lookupMessage, noCandidates, PREVIEW_GAP, previewPlace, previewURL, thumbURL,
  versionQuery,
} from '../src/core/images.js';
import type { CoverCandidate, CoverGroup } from '../src/core/api-types.js';

// candidate is a cover candidate with what a test cares about.
const candidate = (fields: Partial<CoverCandidate> = {}): CoverCandidate => ({ url: '', source: '', title: '', ...fields });

test('image addresses change when the file does', () => {
  const a = imageURL('movie', 'MOV-0001', { name: 'cover.jpg', modified: '2026-11-16T10:00:00Z' });
  const b = imageURL('movie', 'MOV-0001', { name: 'cover.jpg', modified: '2026-11-16T10:05:00Z' });
  assert.equal(a, '/api/items/movie/MOV-0001/images/cover.jpg?v=1794823200000');
  assert.notEqual(a, b);
  assert.equal(imageURL('movie', 'MOV-0001', { name: 'a b.jpg' }), '/api/items/movie/MOV-0001/images/a%20b.jpg');
});

test('image thumbnails have the address of the image plus /thumb, and change with it', () => {
  const image = { name: 'a b.jpg', modified: '2026-11-16T10:00:00Z' };
  assert.equal(imageThumbURL('movie', 'MOV-0001', image), '/api/items/movie/MOV-0001/images/a%20b.jpg/thumb?v=1794823200000');
  assert.notEqual(imageThumbURL('movie', 'MOV-0001', image), imageThumbURL('movie', 'MOV-0001', { ...image, modified: '2026-11-16T10:05:00Z' }));
  assert.equal(imageThumbURL('movie', 'MOV-0001', { name: 'x.png' }), '/api/items/movie/MOV-0001/images/x.png/thumb');
});

test('versionQuery: the modification time, or nothing when unknown', () => {
  assert.equal(versionQuery('2026-11-16T10:00:00Z'), '?v=1794823200000');
  assert.equal(versionQuery(''), '');
  assert.equal(versionQuery(undefined), '');
  assert.equal(versionQuery('not a date'), '?v=0');
});

test('previews go through the server, the small image when there is one', () => {
  assert.equal(previewURL(candidate({ url: 'https://x.org/a.jpg?b=1&c' })), '/api/covers/preview?url=https%3A%2F%2Fx.org%2Fa.jpg%3Fb%3D1%26c');
  assert.equal(previewURL(candidate({ url: 'https://x.org/big.jpg', thumb: 'https://x.org/small.jpg' })), '/api/covers/preview?url=https%3A%2F%2Fx.org%2Fsmall.jpg');
});

test('candidate notes: language and size, when the source says', () => {
  assert.equal(candidateNote(candidate({ source: 'Wikipedia', width: 300, height: 450 })), '300×450');
  assert.equal(candidateNote(candidate({ source: 'TMDB', language: 'es', width: 1000, height: 1500 })), 'ES · 1000×1500');
  assert.equal(candidateNote(candidate({ source: 'Open Library' })), '');
});

test('groups: title, note and nothing to choose', () => {
  const tmdb: CoverGroup = { source: 'TMDB', candidates: [candidate(), candidate()] };
  assert.equal(groupTitle(tmdb), 'TMDB (2)');
  assert.equal(groupTitle(tmdb, 1), 'TMDB (1)', 'counts what is shown');
  assert.equal(groupNote(tmdb), '');
  assert.equal(groupNote(tmdb, 0), 'sin resultados', 'every image failed to load');
  const failed: CoverGroup = { source: 'TMDB', candidates: [], error: 'answered 401' };
  assert.equal(groupTitle(failed), 'TMDB');
  assert.equal(groupNote(failed), 'no se pudo consultar: answered 401');
  const empty: CoverGroup = { source: 'Wikipedia', candidates: [] };
  assert.equal(noCandidates([failed, tmdb]), '');
  assert.equal(noCandidates([empty]), 'No se ha encontrado ninguna portada');
  assert.equal(noCandidates([failed, empty]), 'No se ha encontrado ninguna portada (TMDB: answered 401)');
  assert.match(noCandidates([]), /ninguna fuente/);
});

test('lookup messages', () => {
  assert.equal(lookupMessage(502, { error: 'cover lookup failed', message: 'Wikipedia: timeout' }), 'No se pudo consultar ninguna fuente: Wikipedia: timeout');
  assert.match(lookupMessage(404, {}), /images_dir/);
});

test('image count', () => {
  assert.equal(imageCount([]), 'Imágenes');
  assert.equal(imageCount([{}, {}]), 'Imágenes (2)');
});

test('thumbnail addresses carry their version', () => {
  assert.equal(thumbURL('MOV-0001', '1a-2b'), '/api/thumbs/MOV-0001?v=1a-2b');
});

test('the cover preview goes beside the title, inside the window', () => {
  const g = PREVIEW_GAP;
  const title = { left: 100, right: 300, top: 200 };
  assert.deepEqual(previewPlace(title, 180, 270, 1280, 800), { left: 300 + g, top: 200 }, 'to the right, level with it');
  const nearRight = { left: 1000, right: 1200, top: 200 };
  assert.deepEqual(previewPlace(nearRight, 180, 270, 1280, 800), { left: 1000 - g - 180, top: 200 }, 'to the left when it does not fit');
  const low = { left: 100, right: 300, top: 700 };
  assert.equal(previewPlace(low, 180, 270, 1280, 800).top, 800 - g - 270, 'raised to stay inside');
  const narrow = { left: 10, right: 200, top: 5 };
  assert.deepEqual(previewPlace(narrow, 180, 270, 300, 800), { left: g, top: g }, 'a narrow window: inside, whatever covers');
});
