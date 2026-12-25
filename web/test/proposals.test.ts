import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import {
  busyText, busyWith, fileLines, canSendRequest, cardSignature, closedStatus, dependencies, describeOperation, refNames, requestSummary, resolveSelection, resultText, resultTone, withRefs,
  activityNote, pollText, reviewerActivity, reviewerSince, reviewerWatch, splitRequests, statusTone, toggled, waitingForReviewer,
} from '../src/core/proposals.js';
import type { Operation } from '../src/core/api-types.js';
import { items, request, resetState } from './fixture.js';

beforeEach(() => resetState());

describe('splitRequests', () => {
  it('keeps active, broken and failed-not-retried requests open; the rest is history', () => {
    const reqs = [
      request({ id: 'a', status: 'proposed' }), request({ id: 'b', status: 'pending' }), request({ id: 'c', status: 'in_progress' }),
      request({ id: 'd', status: 'applied', problem: 'bad json' }), request({ id: 'e', status: 'failed' }),
      request({ id: 'f', status: 'failed', superseded_by: 'g' }), request({ id: 'h', status: 'applied' }), request({ id: 'i', status: 'rejected' }),
    ];
    const { open, closed } = splitRequests(reqs);
    assert.deepEqual(open.map((r) => r.id), ['a', 'b', 'c', 'd', 'e']);
    assert.deepEqual(closed.map((r) => r.id), ['f', 'h', 'i']);
  });
});

describe('closedStatus', () => {
  it('is true for finished or broken requests', () => {
    assert.ok(closedStatus(request({ status: 'applied' })));
    assert.ok(closedStatus(request({ status: 'failed' })));
    assert.ok(closedStatus(request({ status: 'pending', problem: 'x' })));
    assert.ok(!closedStatus(request({ status: 'proposed' })));
  });
});

describe('tones and texts', () => {
  it('colour request statuses', () => {
    assert.deepEqual((['proposed', 'applied', 'failed', 'rejected', 'pending'] as const).map(statusTone), ['warn', 'ok', 'err', 'err', '']);
  });
  it('colour and name operation results', () => {
    assert.deepEqual(['applied', 'not_selected', 'conflict'].map(resultTone), ['ok', '', 'err']);
    assert.equal(resultText({ index: 0, status: 'applied', id: 'MOV-0009' }), 'Applied · MOV-0009');
    assert.equal(resultText({ index: 0, status: 'conflict', id: 'MOV-0009' }), 'Conflict');
    assert.equal(resultText({ index: 0, status: 'mystery' }), 'mystery');
  });
  it('say what a request asks for', () => {
    assert.equal(requestSummary('catalog', ['a.jpg', 'b.jpg'], []), 'Cataloging · 2 photos');
    assert.equal(requestSummary('review', [], ['REV-0001', 'REV-0002']), 'Review · REV-0001, REV-0002');
    assert.equal(requestSummary('other', [], []), 'Other');
  });
});

describe('describeOperation', () => {
  it('describes a new row with its title, original title and formats', () => {
    const d = describeOperation({ op: 'add_row', media: 'movie', fields: { printed_title: 'Alien', original_title: 'Alien!', formats: 'DVD', notes: '' }, why: 'foto 3', evidence: ['https://x.org/a', 'caja'] });
    assert.equal(d.verb, 'Add movie: ');
    assert.equal(d.title, 'Alien');
    assert.equal(d.detail, ' · Alien! · DVD');
    assert.deepEqual(d.fields, [{ name: 'Printed title', value: 'Alien' }, { name: 'Original title', value: 'Alien!' }, { name: 'Formats', value: 'DVD' }]);
    assert.equal(d.changes, null);
    assert.equal(d.why, 'foto 3');
    assert.deepEqual(d.evidence, [{ text: 'https://x.org/a', url: 'https://x.org/a' }, { text: 'caja', url: '' }]);
  });
  it('leaves out an original title equal to the printed title, and uses the platform', () => {
    const d = describeOperation({ op: 'add_row', media: 'video_game', fields: { printed_title: 'Halo', original_title: 'Halo', platform: 'Xbox' } });
    assert.equal(d.verb, 'Add video game: ');
    assert.equal(d.detail, ' · Xbox');
    assert.equal(describeOperation({ op: 'add_row', media: 'movie' }).title, '(untitled)');
  });
  it('describes a change to a row with the current title and each change', () => {
    resetState({ data: { movie: items({ id: 'MOV-0001', printed_title: 'Alien' }) } });
    const d = describeOperation({ op: 'update_row', media: 'movie', id: 'MOV-0001', changes: { creator: { from: 'Ridley', to: 'Ridley Scott' }, notes: { from: '', to: 'x' } } });
    assert.equal(d.verb, 'Change MOV-0001');
    assert.equal(d.title, ' · Alien');
    assert.deepEqual(d.changes, [{ field: 'Director', from: 'Ridley', to: 'Ridley Scott' }, { field: 'Notes', from: '', to: 'x' }]);
    assert.equal(d.fields, null);
    assert.equal(describeOperation({ op: 'update_row', media: 'movie', id: 'MOV-0404' }).title, '');
  });
  it('describes photos alone as linked to the row, which keeps its mark (media-shelf ADR-0027)', () => {
    resetState({ data: { video_game: items({ id: 'GAM-0128', printed_title: 'Leyendas Pokémon Z-A', reviewed: 'true' }) } });
    const d = describeOperation({ op: 'update_row', media: 'video_game', id: 'GAM-0128', changes: {}, photos: ['REV-0106_1.jpg', 'close.jpg'] });
    assert.equal(d.verb, 'Link photos to GAM-0128');
    assert.equal(d.title, ' · Leyendas Pokémon Z-A');
    assert.equal(d.detail, ' · REV-0106_1.jpg, close.jpg');
    assert.equal(d.changes, null, 'nothing changes, the reviewed mark neither');
  });
  it('says that a reviewed row a proposal changes loses the mark (ADR-0036)', () => {
    resetState({ data: { movie: items({ id: 'MOV-0001', printed_title: 'Alien', reviewed: 'true' }, { id: 'MOV-0002', printed_title: 'Heat', reviewed: 'false' }) } });
    const change = (id: string, changes: Record<string, { from: string; to: string }>) =>
      describeOperation({ op: 'update_row', media: 'movie', id, changes }).changes;
    assert.deepEqual(change('MOV-0001', { notes: { from: '', to: 'x' } }), [{ field: 'Notes', from: '', to: 'x' }, { field: 'Reviewed', from: 'true', to: 'false' }]);
    assert.deepEqual(change('MOV-0002', { notes: { from: '', to: 'x' } }), [{ field: 'Notes', from: '', to: 'x' }], 'nothing to lose');
    assert.deepEqual(change('MOV-0002', { reviewed: { from: 'false', to: 'true' } }), [], 'a proposal cannot mark it');
    assert.deepEqual(change('MOV-0001', { reviewed: { from: 'true', to: 'true' } }), [{ field: 'Reviewed', from: 'true', to: 'false' }]);
    const added = describeOperation({ op: 'add_row', media: 'movie', fields: { printed_title: 'Alien', formats: 'DVD', reviewed: 'true' } });
    assert.ok(!added.fields?.some((f) => f.name === 'Reviewed'), 'a new row is never reviewed: no line');
  });
  it('describes a new wish with its type and the edition wanted', () => {
    const d = describeOperation({ op: 'add_wish', fields: { media_type: 'movie', original_title: 'Dune: Part Two', formats: '4K UHD', edition: 'Steelbook', links: 'https://x.org/d' } });
    assert.equal(d.verb, 'Add wish: ');
    assert.equal(d.title, 'Dune: Part Two');
    assert.equal(d.detail, ' · Movie · 4K UHD · Steelbook');
    assert.deepEqual(d.fields?.map((f) => f.name), ['Type', 'Original title', 'Formats', 'Edition', 'Links']);
    assert.equal(describeOperation({ op: 'add_wish' }).title, '(untitled)');
  });
  it('describes closing a wish as bought, with its title', () => {
    resetState({ wishlist: { version: 'w', owned: {}, items: [{ id: 'WSH-0001', original_title: 'Dune: Part Two' }] } });
    const d = describeOperation({ op: 'update_wish', id: 'WSH-0001', changes: { status: { from: 'wanted', to: 'acquired' }, acquired_id: { from: '', to: '${t1}' } } });
    assert.equal(d.verb, 'Close as bought WSH-0001');
    assert.equal(d.title, ' · Dune: Part Two');
    assert.deepEqual(d.changes, [{ field: 'Status', from: 'wanted', to: 'acquired' }, { field: 'Bought as', from: '', to: '${t1}' }]);
    assert.equal(describeOperation({ op: 'update_wish', id: 'WSH-0002', changes: { status: { from: 'wanted', to: 'discarded' } } }).verb, 'Discard WSH-0002');
  });
  it('describes a new entry with its reason, description and question', () => {
    const d = describeOperation({ op: 'add_entry', fields: { reason: 'ambiguous', description: 'd', question: 'q', candidates: 'a|b' } });
    assert.equal(d.verb, 'New review entry: ');
    assert.equal(d.title, 'Ambiguous');
    assert.deepEqual([d.description, d.question], ['d', 'q']);
    assert.deepEqual(d.fields?.map((f) => f.name), ['Reason', 'Description', 'Question', 'Candidates']);
  });
  it('names a change to an entry by what it does', () => {
    assert.equal(describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { status: { from: 'open', to: 'resolved' } } }).verb, 'Resolve REV-0001');
    assert.equal(describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { status: { from: '', to: 'discarded' } } }).verb, 'Discard REV-0001');
    const d = describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { notes: { from: '', to: 'n' } } });
    assert.equal(d.verb, 'Change REV-0001');
    assert.deepEqual(d.changes, [{ field: 'Notes', from: '', to: 'n' }]);
  });
  it('only names an unknown operation', () => {
    const d = describeOperation({ op: 'explode', why: 'no', evidence: ['x'] });
    assert.deepEqual([d.verb, d.title, d.why, d.evidence, d.changes, d.fields], ['', 'Unknown operation: explode', '', [], null, null]);
  });
});

describe('dependencies', () => {
  it('finds the operations whose ${ref} each one uses', () => {
    const ops: Operation[] = [
      { op: 'add_row', ref: 'film', fields: {} },
      { op: 'add_entry', ref: 'entry', fields: { related_ids: '${film}' } },
      { op: 'update_entry', id: '${entry}', changes: { notes: { from: '', to: '${film} y ${nope}' } } },
      { op: 'update_row', id: 'MOV-0001', changes: {} },
    ];
    assert.deepEqual(dependencies(ops), [[], [0], [1, 0], []]);
  });
});

describe('resolveSelection', () => {
  // 0 defines a ref used by 1, which defines one used by 2; 3 is independent
  const deps = [[], [0], [1], []];
  const usable = [true, true, true, true];

  it('leaves everything selectable when what is used is ticked', () => {
    const checked = [true, true, true, false];
    assert.deepEqual(resolveSelection(usable, deps, checked, new Set<number>()), [undefined, undefined, undefined, undefined]);
    assert.deepEqual(checked, [true, true, true, false]);
  });
  it('unticks and blocks the whole chain behind an unticked operation', () => {
    const checked = [false, true, true, true];
    const blocked = resolveSelection(usable, deps, checked, new Set<number>());
    assert.deepEqual(checked, [false, false, false, true]);
    assert.deepEqual(blocked, [undefined, 0, 1, undefined]);
  });
  it('ticks again what it unticked itself once the operation it uses is ticked', () => {
    const autoOff = new Set<number>();
    const checked = [false, true, true, false];
    resolveSelection(usable, deps, checked, autoOff);
    checked[0] = true;
    resolveSelection(usable, deps, checked, autoOff);
    assert.deepEqual(checked, [true, true, true, false]);
    assert.equal(autoOff.size, 0);
  });
  it('does not tick what the owner had unticked', () => {
    const autoOff = new Set<number>();
    const checked = [false, false, false, false];
    resolveSelection(usable, deps, checked, autoOff);
    checked[0] = true;
    resolveSelection(usable, deps, checked, autoOff);
    assert.deepEqual(checked, [true, false, false, false]);
  });
  it('leaves alone operations whose check failed, and blocks those that use them', () => {
    const checked = [false, true, true, false];
    const blocked = resolveSelection([false, true, true, true], deps, checked, new Set<number>());
    assert.deepEqual(checked, [false, false, false, false]);
    assert.deepEqual(blocked, [undefined, 0, 1, undefined]);
  });
});

describe('choosing the photos of a request', () => {
  const offered = ['a.jpg', 'b.jpg', 'c.jpg'];
  it('leaves a photo out and takes it back in its place', () => {
    const without = toggled(offered, offered, 'b.jpg');
    assert.deepEqual(without, ['a.jpg', 'c.jpg']);
    assert.deepEqual(toggled(offered, without, 'b.jpg'), offered);
    assert.deepEqual(toggled(offered, [], 'c.jpg'), ['c.jpg']);
  });
  it('needs photos or review entries to send', () => {
    assert.ok(canSendRequest('catalog', ['a.jpg'], []));
    assert.ok(canSendRequest('review', [], ['REV-0001']));
    assert.ok(!canSendRequest('review', [], []));
    assert.ok(!canSendRequest('catalog', [], [], 'a note alone'));
    assert.ok(canSendRequest('wish', [], [], 'the 4K steelbook of Dune'), 'a wish request can be only a note');
    assert.ok(!canSendRequest('wish', [], [], '  '));
  });
});

describe('waitingForReviewer', () => {
  it('is true while a request is pending or in progress', () => {
    assert.ok(waitingForReviewer([request({ status: 'applied' }), request({ status: 'in_progress' })]));
    assert.ok(waitingForReviewer([request({ status: 'pending' })]));
    assert.ok(!waitingForReviewer([request({ status: 'proposed' }), request({ status: 'failed' })]));
    assert.ok(!waitingForReviewer([request({ status: 'pending', problem: 'bad json' })]));
    assert.ok(!waitingForReviewer([]));
  });
  it('does not wait for a stalled request, which will not move', () => {
    const now = new Date('2026-12-02T21:30:00');
    assert.ok(!waitingForReviewer([request({ status: 'in_progress', claimed_at: '2026-12-02T20:55:44' })], now, { review: 600 }));
    assert.ok(waitingForReviewer([request({ status: 'in_progress', claimed_at: '2026-12-02T21:25:00' })], now, { review: 600 }));
  });
});

describe('reviewerActivity', () => {
  const now = new Date('2026-12-02T21:30:00');
  it('shows a request as queued or being reviewed only while it is with its reviewer', () => {
    assert.deepEqual((['pending', 'in_progress', 'proposed', 'applied', 'failed'] as const).map((status) => reviewerActivity(request({ status }))),
      ['queued', 'working', '', '', '']);
    assert.equal(reviewerActivity(request({ status: 'pending', problem: 'bad json' })), '', 'a broken file is not waiting for anybody');
  });
  it('is stalled once with its reviewer for longer than the limit', () => {
    const working = request({ status: 'in_progress', created: '2026-12-02T20:00:00', claimed_at: '2026-12-02T21:20:00' });
    assert.equal(reviewerActivity(working, now, { review: 600 }), 'working', 'exactly at the limit: still working');
    assert.equal(reviewerActivity(working, now, { review: 599 }), 'stalled');
    assert.equal(reviewerActivity(request({ status: 'pending', created: '2026-12-02T21:00:00' }), now, { review: 600 }), 'stalled', 'pending counts from when it was sent');
  });
  it('is never stalled without a limit or a date to count from', () => {
    assert.equal(reviewerActivity(request({ status: 'in_progress', claimed_at: '2026-01-01T00:00:00' }), now, { review: 0 }), 'working');
    assert.equal(reviewerActivity(request({ status: 'in_progress', claimed_at: 'yesterday' }), now, { review: 600 }), 'working');
    assert.equal(reviewerActivity(request({ status: 'in_progress' }), now, { review: 600 }), 'working');
  });
});

describe('reviewerSince', () => {
  it('counts a request in progress from when it was taken, otherwise from when it was sent', () => {
    const r = { created: '2026-12-02T20:00:00', claimed_at: '2026-12-02T20:55:44' };
    assert.deepEqual(reviewerSince(request({ ...r, status: 'in_progress' })), new Date(r.claimed_at));
    assert.deepEqual(reviewerSince(request({ ...r, status: 'pending' })), new Date(r.created));
    assert.deepEqual(reviewerSince(request({ status: 'in_progress', created: r.created })), new Date(r.created), 'no claimed_at: when it was sent');
    assert.equal(reviewerSince(request({ status: 'pending' })), null);
  });
});

describe('activityNote', () => {
  const now = new Date('2026-12-02T21:30:00');
  it('says since when and how long ago while the request is moving', () => {
    assert.equal(activityNote(request({ status: 'pending', created: '2026-12-02T21:29:30' }), 'queued', now, { review: 600 }),
      'Since 21:29 (less than 1 min ago) · no reviewer has taken it yet.');
    assert.equal(activityNote(request({ status: 'in_progress', claimed_at: '2026-12-02T21:23:00' }), 'working', now, { review: 600 }),
      'Since 21:23 (7 min ago).');
    assert.equal(activityNote(request({ status: 'in_progress' }), 'working', now, { review: 600 }), '', 'nothing to add without dates');
  });
  it('warns that a stalled request will not move, with the limit it went past', () => {
    assert.equal(activityNote(request({ status: 'in_progress', claimed_at: '2026-12-02T20:55:44' }), 'stalled', now, { review: 600 }),
      'No answer since 20:55, longer than the notifier\'s limit (10 min): the reviewer was probably stopped and will not finish it. Mark it as failed to retry or delete it.');
    assert.equal(activityNote(request({ status: 'pending', created: '2026-12-01T09:05:00' }), 'stalled', now, { review: 600 }),
      'No reviewer since 01/12/2026 at 09:05, longer than the notifier\'s limit (10 min): nobody will take it. Mark it as failed to retry it, or cancel it.');
  });
  it('is empty for a request that is not with its reviewer', () => {
    assert.equal(activityNote(request({ status: 'proposed' }), '', now, { review: 600 }), '');
  });
});

describe('pollText', () => {
  const at = new Date(2026, 11, 2, 19, 52, 10);
  it('counts the requests with their reviewer and says when the page last asked', () => {
    const reqs = [request({ status: 'pending' }), request({ status: 'in_progress' }), request({ status: 'proposed' })];
    assert.equal(pollText(reqs, at, false), 'Waiting for the reviewer (2) · last checked 19:52:10');
  });
  it('says it is paused while the drawer is open', () => {
    assert.equal(pollText([request({ status: 'in_progress' })], at, true), 'Paused while the item is open · last checked 19:52:10');
  });
  it('is empty when nobody is waiting, so the line is not shown', () => {
    assert.equal(pollText([request({ status: 'proposed' }), request({ status: 'pending', problem: 'x' })], at, false), '');
    assert.equal(pollText([], at, false), '');
  });
  it('does not count stalled requests', () => {
    const at2 = new Date('2026-12-02T21:30:00');
    const reqs = [request({ status: 'in_progress', claimed_at: '2026-12-02T20:55:44' }), request({ status: 'pending', created: '2026-12-02T21:28:00' })];
    assert.equal(pollText(reqs, at2, false, { review: 600 }), 'Waiting for the reviewer (1) · last checked 21:30:00');
    assert.equal(pollText(reqs.slice(0, 1), at2, false, { review: 600 }), '');
  });
  it('is empty until the requests have been read', () => {
    assert.equal(pollText([request({ status: 'pending' })], undefined, false), '');
  });
});

describe('reviewerWatch and a reviewer that beats', () => {
  const now = new Date('2026-12-02T22:00:00');
  const limits = { review: 3600, heartbeat: 300 };
  const beating = (beat: string) => (request({ status: 'in_progress', created: '2026-12-02T17:00:00', claimed_at: '2026-12-02T17:00:00', heartbeat_at: beat }));
  it('watches the heartbeat of a reviewer that beats, whatever the notifiers\' limit', () => {
    assert.deepEqual(reviewerWatch(beating('2026-12-02T21:58:00'), limits), { since: new Date('2026-12-02T21:58:00'), allowed: 300, beating: true });
    assert.equal(reviewerActivity(beating('2026-12-02T21:58:00'), now, limits), 'working', 'five hours in, but beating');
    assert.equal(reviewerActivity(beating('2026-12-02T21:55:00'), now, limits), 'working', 'exactly the grace');
    assert.equal(reviewerActivity(beating('2026-12-02T21:54:59'), now, limits), 'stalled');
    assert.equal(reviewerActivity(beating('2026-12-02T21:00:00'), now, { heartbeat: 300 }), 'stalled', 'no notifier limit needed');
  });
  it('falls back to the notifiers\' limit without a valid beat, or while pending', () => {
    assert.deepEqual(reviewerWatch(beating('soon'), limits), { since: new Date('2026-12-02T17:00:00'), allowed: 3600, beating: false });
    assert.equal(reviewerWatch(request({ status: 'pending', created: '2026-12-02T21:00:00', heartbeat_at: '2026-12-02T21:59:00' }), limits)?.beating, false);
    assert.equal(reviewerWatch(request({ status: 'proposed', heartbeat_at: '2026-12-02T21:59:00' }), limits), null);
  });
  it('tells the last beat while working, and that it stopped once stalled', () => {
    assert.equal(activityNote(beating('2026-12-02T21:58:30'), 'working', now, limits),
      'Since 17:00 (300 min ago) · last heartbeat 1 min ago.');
    assert.equal(activityNote(beating('2026-12-02T21:50:00'), 'stalled', now, limits),
      'No heartbeat from the reviewer since 21:50, more than 5 min: it was probably stopped and will not finish it. Mark it as failed to retry or delete it.');
  });
});

describe('cardSignature', () => {
  it('ignores the heartbeat', () => {
    const r = request({ status: 'in_progress', heartbeat_at: '2026-12-09T10:00:00Z' });
    assert.equal(cardSignature(r, true, 'working'), cardSignature({ ...r, heartbeat_at: '2026-12-09T10:00:05Z' }, true, 'working'));
  });
  it('changes with the request, its list and its reviewer', () => {
    const r = request({ status: 'in_progress' });
    const base = cardSignature(r, true, 'working');
    assert.notEqual(cardSignature({ ...r, status: 'proposed' }, true, 'working'), base);
    assert.notEqual(cardSignature(r, false, 'working'), base);
    assert.notEqual(cardSignature(r, true, 'stalled'), base);
  });
});

describe('references to rows the proposal creates', () => {
  const ops: Operation[] = [
    { op: 'add_row', media: 'movie', ref: 't1', fields: { printed_title: 'Atraco a las tres' } },
    { op: 'add_row', media: 'movie', ref: 't2', fields: { original_title: 'Tremors' } },
    { op: 'add_entry', ref: 'e1', fields: { reason: 'needs_check' } },
    { op: 'update_entry', id: 'REV-0047', changes: { related_ids: { from: '', to: '${t1}|${t2}' } } },
  ];
  it('names them by what they create and their operation until they are applied', () => {
    const refs = refNames(ops);
    assert.equal(withRefs('${t1}|${t2}', refs), '[new movie #1]|[new movie #2]');
    assert.equal(withRefs('See ${e1}', refs), 'See [new review entry #3]');
    assert.equal(withRefs('${zz} stays', refs), '${zz} stays');
  });
  it('names them by their id once applied', () => {
    const refs = refNames(ops, [{ index: 0, status: 'applied', id: 'MOV-0737' }, { index: 1, status: 'conflict' }]);
    assert.equal(withRefs('${t1}|${t2}', refs), 'MOV-0737|[new movie #2]');
  });
});

// A photo or entry an active request of the same kind has cannot be asked about again
// (ADR-0038); the server refuses it too (requests.Busy).
describe('busyWith', () => {
  const list = [
    request({ id: 'REQ-1', kind: 'catalog', status: 'applied', photos: ['a.jpg'] }),
    request({ id: 'REQ-2', kind: 'catalog', status: 'proposed', photos: ['b.jpg'] }),
    request({ id: 'REQ-3', kind: 'catalog', status: 'in_progress', photos: ['c.jpg'], problem: 'unreadable' }),
    request({ id: 'REQ-4', kind: 'review', status: 'pending', photos: ['d.jpg'], entries: ['REV-0001'] }),
  ];
  it('names the active request of the same kind for each photo', () => {
    const busy = busyWith(list, 'catalog', ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], []);
    assert.deepEqual([...busy.keys()], ['b.jpg']);
    assert.equal(busy.get('b.jpg')?.id, 'REQ-2');
  });
  it('looks at the entries of a review request', () => {
    assert.equal(busyWith(list, 'review', ['d.jpg'], ['REV-0001']).get('REV-0001')?.id, 'REQ-4');
    assert.equal(busyWith(list, 'review', [], ['REV-0002']).size, 0);
  });
  it('never holds back wishes or other requests', () => {
    assert.equal(busyWith(list, 'wish', ['b.jpg'], []).size, 0);
  });
  it('says what to do', () => {
    assert.equal(busyText('b.jpg', list[1]!), 'b.jpg is already in REQ-2 (proposal ready): apply or reject that request, or wait for its reviewer, before asking again');
  });
});

describe('fileLines', () => {
  it('numbers the lines of a file and marks where it failed', () => {
    assert.deepEqual(fileLines('{\r\n  "a": 1,,\n}\n', 2), [
      { n: 1, text: '{', bad: false }, { n: 2, text: '  "a": 1,,', bad: true }, { n: 3, text: '}', bad: false },
    ]);
    assert.ok(fileLines('x', 0).every((l) => !l.bad), 'no line known: none marked');
  });
});
