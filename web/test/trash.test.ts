import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { blockedText, deletedFrom, deleteQuestion, formatBytes, notUndoneText, trashSize, trashText, undoneText } from '../src/core/trash.js';
import { items, resetState } from './fixture.js';

describe('deleting a photo (ADR-0037)', () => {
  const uses = (entries: { id: string; status: string }[], requests: { id: string; status: string; blocks?: boolean }[] = []) =>
    ({ entries, requests, blocked: requests.some((r) => r.blocks), queue_version: 'v1' });
  it('says which folder, and that the entries stay, when another photo has its name (ADR-0080)', () => {
    const q = deleteQuestion('CLASH.jpg', { ...uses([{ id: 'REV-0046', status: 'resolved' }]), namesake: true }, 'review/processed');
    assert.equal(q, [
      'Move CLASH.jpg (Review closed) to the trash?',
      'Another photo, in another folder, has the same name: it stays, and so do the entries that name it.',
      'It can be restored from the photo trash, at the end of Photos, once the other is gone.',
    ].join('\n\n'));
  });
  it('names no folder when the name is of one photo only', () => {
    assert.ok(deleteQuestion('IMG_1.jpg', uses([]), 'pending').startsWith('Move IMG_1.jpg to the trash?'));
  });
  it('asks plainly when nothing uses it', () => {
    assert.equal(deleteQuestion('IMG_1.jpg', uses([])), 'Move IMG_1.jpg to the trash?\n\nIt can be restored from the photo trash, at the end of Photos.');
  });
  it('names the entries it is taken out of and the decided requests that keep it', () => {
    const q = deleteQuestion('box.jpg', uses([{ id: 'REV-0003', status: 'open' }, { id: 'REV-0004', status: 'resolved' }], [{ id: 'REQ-1', status: 'applied' }]));
    assert.equal(q, [
      'Move box.jpg to the trash?',
      'It will be taken out of 2 entries: REV-0003 (open), REV-0004 (resolved).',
      '1 decided request keeps its name: REQ-1.',
      'It can be restored from the photo trash, at the end of Photos; the entries do not get it back.',
    ].join('\n\n'));
  });
  it('says which requests keep it from being deleted', () => {
    assert.equal(blockedText('box.jpg', uses([], [{ id: 'REQ-2', status: 'pending', blocks: true }, { id: 'REQ-1', status: 'applied' }])),
      'box.jpg cannot be deleted: the request REQ-2 (pending) still needs it. Decide, reject or delete it first.');
    assert.equal(blockedText('box.jpg', uses([], [{ id: 'REQ-2', status: 'pending', blocks: true }, { id: 'REQ-3', status: 'proposed', blocks: true }])),
      'box.jpg cannot be deleted: the requests REQ-2 (pending), REQ-3 (proposal ready) still need it. Decide, reject or delete them first.');
  });
});

describe('the size of the trash', () => {
  const t = (size: number) => ({ path: 'p', name: 'n', folder: '', size, modified: '', thumbnail: true });
  it('reads as people read sizes', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(1023), '1023 B');
    assert.equal(formatBytes(1024), '1.0 KB');
    assert.equal(formatBytes(820 * 1024), '820 KB');
    assert.equal(formatBytes(12.4 * 1024 * 1024), '12.4 MB');
    assert.equal(formatBytes(1536 * 1024 * 1024), '1.5 GB');
  });
  it('says what the trash holds', () => {
    assert.equal(trashText([]), 'empty');
    assert.equal(trashText([t(3 * 1024 * 1024), t(1024 * 1024)]), '2 photos · 4.0 MB');
    assert.deepEqual(trashSize([t(10), t(20)]), { count: 2, bytes: 30 });
  });
});

describe('removed item images (ADR-0041)', () => {
  it('names the item an image was removed from, and links to it when it is loaded', () => {
    resetState({ data: { movie: items({ id: 'MOV-0001', printed_title: 'Blade Runner' }) } });
    const d = { path: 'MOV-0001/cover.jpg', id: 'MOV-0001', name: 'cover.jpg', size: 2048, modified: '', thumbnail: true };
    assert.deepEqual(deletedFrom(d), { text: 'From MOV-0001 · Blade Runner', href: '/movies/MOV-0001' });
    assert.deepEqual(deletedFrom({ ...d, id: 'MOV-0099', path: 'MOV-0099/x.jpg' }), { text: 'From MOV-0099', href: null });
    assert.equal(trashText([d, d], 'image', 'images'), '2 images · 4.0 KB');
  });
});

describe('undoing a deletion (ADR-0066)', () => {
  it('says where the photo is back', () => assert.equal(undoneText('IMG_1.jpg', 'pending', []), 'IMG_1.jpg is back in Waiting to be cataloged'));
  it('says the entries do not get it back', () =>
    assert.equal(undoneText('box.jpg', 'review', ['REV-0003', 'REV-0004']), 'box.jpg is back in Review, but not in REV-0003, REV-0004: add it there again if it belongs'));
  it('says why it could not, and where it still is', () =>
    assert.equal(notUndoneText('cover.jpg', 'the item has another cover now', 'image'), 'cover.jpg could not come back: the item has another cover now. It is still in the image trash, at the end of Photos'));
});
