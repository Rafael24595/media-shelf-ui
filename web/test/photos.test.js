import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { chosenPhotos, openCatalogRequests, photoExists, photosIn, photoURL, skipReason, wrapIndex, zoomPoint } from '../static/js/core/photos.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

describe('photoURL', () => {
  it('escapes the name', () => assert.equal(photoURL('a b/c#.jpg'), '/api/photos/a%20b%2Fc%23.jpg'));
});

describe('photosIn and photoExists', () => {
  it('list the photos of a folder and find them by name', () => {
    const list = [{ name: 'a.jpg', folder: 'pending' }, { name: 'b.jpg', folder: 'review' }, { name: 'c.jpg', folder: 'pending' }];
    resetState({ photos: { configured: true, list, byName: new Map(list.map((p) => [p.name, p])) } });
    assert.deepEqual(photosIn('pending'), ['a.jpg', 'c.jpg']);
    assert.deepEqual(photosIn('review/processed'), []);
    assert.ok(photoExists('b.jpg'));
    assert.ok(!photoExists('z.jpg'));
  });
  it('find nothing without a photos folder', () => {
    assert.deepEqual(photosIn('pending'), []);
    assert.ok(!photoExists('a.jpg'));
  });
});

describe('openCatalogRequests', () => {
  it('are the catalog requests not finished', () => {
    resetState({
      requests: {
        list: [
          { id: '1', kind: 'catalog', status: 'pending' }, { id: '2', kind: 'catalog', status: 'applied' },
          { id: '3', kind: 'review', status: 'pending' }, { id: '4', kind: 'catalog', status: 'proposed' },
          { id: '5', kind: 'catalog', status: 'in_progress' },
        ],
      },
    });
    assert.deepEqual(openCatalogRequests().map((r) => r.id), ['1', '4', '5']);
  });
  it('are none before the requests are loaded', () => assert.deepEqual(openCatalogRequests(), []));
});

describe('skipReason', () => {
  it('explains the reasons the server gives', () => {
    assert.equal(skipReason('x.txt: not a JPEG, PNG, WebP or GIF image'), 'no es una imagen JPEG, PNG, WebP o GIF');
    assert.equal(skipReason('big.jpg is larger than 25 MB'), 'pesa más de 25 MB');
    assert.equal(skipReason('disk full'), 'disk full');
  });
});

describe('wrapIndex', () => {
  it('goes round in both directions', () => {
    assert.equal(wrapIndex(-1, 3), 2);
    assert.equal(wrapIndex(3, 3), 0);
    assert.equal(wrapIndex(1, 3), 1);
  });
});

describe('zoomPoint', () => {
  // a 1000×500 box; the picture leaves 56 px on each side and 16 below
  const box = { left: 0, top: 0, width: 1000, height: 500 };
  it('maps a click on a picture as wide as the box allows', () => {
    // 888 px wide available → a 2:1 picture is 888×444, centred in 484 px of height
    const natural = { width: 2000, height: 1000 };
    const centre = zoomPoint(box, natural, { x: 500, y: 242 });
    assert.ok(Math.abs(centre.x - 0.5) < 1e-9 && Math.abs(centre.y - 0.5) < 1e-9);
    const corner = zoomPoint(box, natural, { x: 56, y: 20 });
    assert.ok(Math.abs(corner.x) < 1e-9 && Math.abs(corner.y) < 1e-9);
  });
  it('keeps clicks in the margins on the edge of the picture', () => {
    const p = zoomPoint(box, { width: 100, height: 100 }, { x: 0, y: 499 });
    assert.deepEqual(p, { x: 0, y: 1 });
  });
});

describe('chosenPhotos', () => {
  it('keeps the photos not left out, in order', () => {
    assert.deepEqual(chosenPhotos(['a', 'b', 'c'], new Set(['b', 'z'])), ['a', 'c']);
    assert.deepEqual(chosenPhotos(['a'], new Set()), ['a']);
  });
});
