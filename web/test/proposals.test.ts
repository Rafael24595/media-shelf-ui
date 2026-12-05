import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import {
  canSendRequest, closedStatus, dependencies, describeOperation, requestSummary, resolveSelection, resultText, resultTone,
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
    assert.equal(resultText({ index: 0, status: 'applied', id: 'MOV-0009' }), 'Aplicada · MOV-0009');
    assert.equal(resultText({ index: 0, status: 'conflict', id: 'MOV-0009' }), 'Conflicto');
    assert.equal(resultText({ index: 0, status: 'mystery' }), 'mystery');
  });
  it('say what a request asks for', () => {
    assert.equal(requestSummary('catalog', ['a.jpg', 'b.jpg'], []), 'Catalogación · 2 foto(s)');
    assert.equal(requestSummary('review', [], ['REV-0001', 'REV-0002']), 'Revisión · REV-0001, REV-0002');
    assert.equal(requestSummary('other', [], []), 'Otro');
  });
});

describe('describeOperation', () => {
  it('describes a new row with its title, original title and formats', () => {
    const d = describeOperation({ op: 'add_row', media: 'movie', fields: { edition_title: 'Alien', original_title: 'Alien!', formats: 'DVD', notes: '' }, why: 'foto 3', evidence: ['https://x.org/a', 'caja'] });
    assert.equal(d.verb, 'Añadir película: ');
    assert.equal(d.title, 'Alien');
    assert.equal(d.detail, ' · Alien! · DVD');
    assert.deepEqual(d.fields, [{ name: 'Título de la edición', value: 'Alien' }, { name: 'Título original', value: 'Alien!' }, { name: 'Formatos', value: 'DVD' }]);
    assert.equal(d.changes, null);
    assert.equal(d.why, 'foto 3');
    assert.deepEqual(d.evidence, [{ text: 'https://x.org/a', url: 'https://x.org/a' }, { text: 'caja', url: '' }]);
  });
  it('leaves out an original title equal to the edition title, and uses the platform', () => {
    const d = describeOperation({ op: 'add_row', media: 'video_game', fields: { edition_title: 'Halo', original_title: 'Halo', platform: 'Xbox' } });
    assert.equal(d.verb, 'Añadir videojuego: ');
    assert.equal(d.detail, ' · Xbox');
    assert.equal(describeOperation({ op: 'add_row', media: 'movie' }).title, '(sin título)');
  });
  it('describes a change to a row with the current title and each change', () => {
    resetState({ data: { movie: items({ id: 'MOV-0001', edition_title: 'Alien' }) } });
    const d = describeOperation({ op: 'update_row', media: 'movie', id: 'MOV-0001', changes: { creator: { from: 'Ridley', to: 'Ridley Scott' }, notes: { from: '', to: 'x' } } });
    assert.equal(d.verb, 'Cambiar MOV-0001');
    assert.equal(d.title, ' · Alien');
    assert.deepEqual(d.changes, [{ field: 'Director/a', from: 'Ridley', to: 'Ridley Scott' }, { field: 'Notas', from: '', to: 'x' }]);
    assert.equal(d.fields, null);
    assert.equal(describeOperation({ op: 'update_row', media: 'movie', id: 'MOV-0404' }).title, '');
  });
  it('describes a new entry with its reason, description and question', () => {
    const d = describeOperation({ op: 'add_entry', fields: { reason: 'ambiguous', description: 'd', question: 'q', candidates: 'a|b' } });
    assert.equal(d.verb, 'Nueva entrada de revisión: ');
    assert.equal(d.title, 'Ambiguo');
    assert.deepEqual([d.description, d.question], ['d', 'q']);
    assert.deepEqual(d.fields?.map((f) => f.name), ['Motivo', 'Descripción', 'Pregunta', 'Candidatos']);
  });
  it('names a change to an entry by what it does', () => {
    assert.equal(describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { status: { from: 'open', to: 'resolved' } } }).verb, 'Resolver REV-0001');
    assert.equal(describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { status: { from: '', to: 'discarded' } } }).verb, 'Descartar REV-0001');
    const d = describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { notes: { from: '', to: 'n' } } });
    assert.equal(d.verb, 'Cambiar REV-0001');
    assert.deepEqual(d.changes, [{ field: 'Notas', from: '', to: 'n' }]);
  });
  it('only names an unknown operation', () => {
    const d = describeOperation({ op: 'explode', why: 'no', evidence: ['x'] });
    assert.deepEqual([d.verb, d.title, d.why, d.evidence, d.changes, d.fields], ['', 'Operación desconocida: explode', '', [], null, null]);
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
    assert.ok(canSendRequest(['a.jpg'], []));
    assert.ok(canSendRequest([], ['REV-0001']));
    assert.ok(!canSendRequest([], []));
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
      'Desde las 21:29 (hace menos de 1 min) · ningún revisor la ha cogido aún.');
    assert.equal(activityNote(request({ status: 'in_progress', claimed_at: '2026-12-02T21:23:00' }), 'working', now, { review: 600 }),
      'Desde las 21:23 (hace 7 min).');
    assert.equal(activityNote(request({ status: 'in_progress' }), 'working', now, { review: 600 }), '', 'nothing to add without dates');
  });
  it('warns that a stalled request will not move, with the limit it went past', () => {
    assert.equal(activityNote(request({ status: 'in_progress', claimed_at: '2026-12-02T20:55:44' }), 'stalled', now, { review: 600 }),
      'Sin respuesta desde las 20:55, más que el límite del aviso (10 min): el revisor probablemente se interrumpió y no va a terminarla. Márcala como fallida para reintentarla o borrarla.');
    assert.equal(activityNote(request({ status: 'pending', created: '2026-12-01T09:05:00' }), 'stalled', now, { review: 600 }),
      'Sin revisor desde el 1/12/2026 a las 09:05, más que el límite del aviso (10 min): nadie la va a coger. Márcala como fallida para reintentarla, o cancélala.');
  });
  it('is empty for a request that is not with its reviewer', () => {
    assert.equal(activityNote(request({ status: 'proposed' }), '', now, { review: 600 }), '');
  });
});

describe('pollText', () => {
  const at = new Date(2026, 11, 2, 19, 52, 10);
  it('counts the requests with their reviewer and says when the page last asked', () => {
    const reqs = [request({ status: 'pending' }), request({ status: 'in_progress' }), request({ status: 'proposed' })];
    assert.equal(pollText(reqs, at, false), 'Esperando al revisor (2) · última comprobación 19:52:10');
  });
  it('says it is paused while the drawer is open', () => {
    assert.equal(pollText([request({ status: 'in_progress' })], at, true), 'En pausa mientras la ficha está abierta · última comprobación 19:52:10');
  });
  it('is empty when nobody is waiting, so the line is not shown', () => {
    assert.equal(pollText([request({ status: 'proposed' }), request({ status: 'pending', problem: 'x' })], at, false), '');
    assert.equal(pollText([], at, false), '');
  });
  it('does not count stalled requests', () => {
    const at2 = new Date('2026-12-02T21:30:00');
    const reqs = [request({ status: 'in_progress', claimed_at: '2026-12-02T20:55:44' }), request({ status: 'pending', created: '2026-12-02T21:28:00' })];
    assert.equal(pollText(reqs, at2, false, { review: 600 }), 'Esperando al revisor (1) · última comprobación 21:30:00');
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
      'Desde las 17:00 (hace 300 min) · último latido hace 1 min.');
    assert.equal(activityNote(beating('2026-12-02T21:50:00'), 'stalled', now, limits),
      'Sin latido del revisor desde las 21:50, más de 5 min: probablemente se interrumpió y no va a terminarla. Márcala como fallida para reintentarla o borrarla.');
  });
});
