import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import {
  chosenPhotos, onPicture, openCatalogRequests, photoExists, photoShown, photosIn, photoThumbURL, photoURL, reviewClashes, skipReason, wrapIndex, zoomable, zoomPoint, pictureSize } from '../src/core/photos.js';
import { photo, photos, request, requests, resetState } from './fixture.js';

beforeEach(() => resetState());

describe('photoURL', () => {
  it('escapes the name', () => assert.equal(photoURL('a b/c#.jpg'), '/api/photos/a%20b%2Fc%23.jpg'));
});

describe('photoThumbURL and photoShown', () => {
  it('ask for the reduced photo, with its modification time', () => {
    resetState({ photos: photos([{ ...photo('a b.jpg', 'pending'), modified: '2026-11-16T10:00:00Z' }]) });
    assert.equal(photoThumbURL('a b.jpg'), '/api/photos/a%20b.jpg/thumb?v=1794823200000');
    assert.deepEqual(photoShown('a b.jpg'), { thumb: '/api/photos/a%20b.jpg/thumb?v=1794823200000', full: '/api/photos/a%20b.jpg' });
  });
  it('still give an address for a photo not in the list', () => assert.equal(photoThumbURL('z.jpg'), '/api/photos/z.jpg/thumb'));
});

describe('reviewClashes', () => {
  it('names the review photos whose name is also in Review closed', () => {
    resetState({ photos: photos([photo('a.jpg', 'review'), photo('a.jpg', 'review/processed'), photo('b.jpg', 'review'),
      photo('c.jpg', 'review/processed'), photo('b.jpg', 'pending/processed')]) });
    assert.deepEqual(reviewClashes(), ['a.jpg']);
  });
  it('finds none without photos', () => assert.deepEqual(reviewClashes(), []));
});

describe('photosIn and photoExists', () => {
  it('list the photos of a folder and find them by name', () => {
    resetState({ photos: photos([photo('a.jpg', 'pending'), photo('b.jpg', 'review'), photo('c.jpg', 'pending')]) });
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
      requests: requests([
        request({ id: '1', kind: 'catalog', status: 'pending' }), request({ id: '2', kind: 'catalog', status: 'applied' }),
        request({ id: '3', kind: 'review', status: 'pending' }), request({ id: '4', kind: 'catalog', status: 'proposed' }),
        request({ id: '5', kind: 'catalog', status: 'in_progress' }),
      ]),
    });
    assert.deepEqual(openCatalogRequests().map((r) => r.id), ['1', '4', '5']);
  });
  it('are none before the requests are loaded', () => assert.deepEqual(openCatalogRequests(), []));
});

describe('skipReason', () => {
  it('explains the reasons the server gives', () => {
    assert.equal(skipReason('x.txt: not a JPEG, PNG, WebP or GIF image'), 'not a JPEG, PNG, WebP or GIF image');
    assert.equal(skipReason('big.jpg is larger than 25 MB'), 'larger than 25 MB');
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

describe('onPicture', () => {
  // the same 1000×500 box: a 1:1 picture is 484×484, centred: x from 258 to 742, y from 0 to 484
  const box = { left: 0, top: 0, width: 1000, height: 500 };
  const square = { width: 100, height: 100 };
  it('is on the picture inside its drawn area', () => {
    assert.ok(onPicture(box, square, { x: 500, y: 242 }));
    assert.ok(onPicture(box, square, { x: 258, y: 0 }), 'its edge');
  });
  it('is beside it in the dark space around it', () => {
    assert.ok(!onPicture(box, square, { x: 100, y: 242 }), 'left of it');
    assert.ok(!onPicture(box, square, { x: 900, y: 242 }), 'right of it');
    assert.ok(!onPicture(box, square, { x: 500, y: 495 }), 'in the space below it');
  });
  it('takes the whole element while the picture has no size yet', () => {
    assert.ok(onPicture(box, { width: 0, height: 0 }, { x: 10, y: 10 }));
  });
});

describe('zoomable', () => {
  const box = { left: 0, top: 0, width: 1000, height: 500 };
  it('zooms a picture fitted smaller than its size', () => {
    assert.equal(zoomable(box, { width: 3000, height: 2000 }), true);
  });
  it('does not zoom a picture fitted at its size or larger', () => {
    assert.equal(zoomable(box, { width: 164, height: 245 }), false);
  });
  it('does not zoom one not loaded yet', () => {
    assert.equal(zoomable(box, { width: 0, height: 0 }), false);
  });
});

describe('a picture kept at its own size', () => {
  const box = { left: 0, top: 0, width: 1000, height: 500 };
  const small = { width: 164, height: 245 };
  it('is drawn at its size, in the middle, and only there is it clicked', () => {
    // its area: 164×245 centred in 1000×(500-16)
    assert.ok(onPicture(box, small, { x: 500, y: 242 }, { enlarge: false }));
    assert.ok(!onPicture(box, small, { x: 400, y: 242 }, { enlarge: false }), 'beside it: it is not enlarged');
    assert.ok(onPicture(box, small, { x: 400, y: 242 }), 'enlarged, the same point is on it');
    const p = zoomPoint(box, small, { x: 418, y: 119.5 }, { enlarge: false });
    assert.ok(Math.abs(p.x) < 0.01 && Math.abs(p.y) < 0.01, 'its top left corner');
  });
  it('is not zoomed, and a large one still is', () => {
    assert.equal(zoomable(box, small, { enlarge: false }), false);
    assert.equal(zoomable(box, { width: 3000, height: 2000 }, { enlarge: false }), true);
  });
});

describe('pictureSize', () => {
  it('tells the size in pixels, then the bytes once known', () => {
    assert.deepEqual(pictureSize({ width: 1400, height: 2100, bytes: 0 }), { text: '1400 × 2100 px', low: false });
    assert.deepEqual(pictureSize({ width: 1400, height: 2100, bytes: 250 * 1024 }), { text: '1400 × 2100 px · 250 KB', low: false });
    assert.deepEqual(pictureSize({ width: 0, height: 0, bytes: 0 }), { text: '', low: false }, 'nothing before it loads');
  });
  it('marks a cover below the threshold by its longest side, as the Cover filter', () => {
    assert.deepEqual(pictureSize({ width: 600, height: 900, bytes: 0 }, 1000), { text: '600 × 900 px · low resolution', low: true });
    assert.equal(pictureSize({ width: 600, height: 1000, bytes: 0 }, 1000).low, false);
    assert.equal(pictureSize({ width: 600, height: 900, bytes: 0 }).low, false, 'not a cover: no threshold');
  });
});
