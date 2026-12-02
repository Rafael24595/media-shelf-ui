import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import {
  canSendRequest, closedStatus, dependencies, describeOperation, requestSummary, resolveSelection, resultText, resultTone,
  splitRequests, statusTone, toggled, waitingForReviewer,
} from '../static/js/core/proposals.js';
import { items, resetState } from './fixture.js';

beforeEach(() => resetState());

describe('splitRequests', () => {
  it('keeps active, broken and failed-not-retried requests open; the rest is history', () => {
    const reqs = [
      { id: 'a', status: 'proposed' }, { id: 'b', status: 'pending' }, { id: 'c', status: 'in_progress' },
      { id: 'd', status: 'applied', problem: 'bad json' }, { id: 'e', status: 'failed' },
      { id: 'f', status: 'failed', superseded_by: 'g' }, { id: 'h', status: 'applied' }, { id: 'i', status: 'rejected' },
    ];
    const { open, closed } = splitRequests(reqs);
    assert.deepEqual(open.map((r) => r.id), ['a', 'b', 'c', 'd', 'e']);
    assert.deepEqual(closed.map((r) => r.id), ['f', 'h', 'i']);
  });
});

describe('closedStatus', () => {
  it('is true for finished or broken requests', () => {
    assert.ok(closedStatus({ status: 'applied' }));
    assert.ok(closedStatus({ status: 'failed' }));
    assert.ok(closedStatus({ status: 'pending', problem: 'x' }));
    assert.ok(!closedStatus({ status: 'proposed' }));
  });
});

describe('tones and texts', () => {
  it('colour request statuses', () => {
    assert.deepEqual(['proposed', 'applied', 'failed', 'rejected', 'pending'].map(statusTone), ['warn', 'ok', 'err', 'err', '']);
  });
  it('colour and name operation results', () => {
    assert.deepEqual(['applied', 'not_selected', 'conflict'].map(resultTone), ['ok', '', 'err']);
    assert.equal(resultText({ status: 'applied', id: 'MOV-0009' }), 'Aplicada · MOV-0009');
    assert.equal(resultText({ status: 'conflict', id: 'MOV-0009' }), 'Conflicto');
    assert.equal(resultText({ status: 'mystery' }), 'mystery');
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
    assert.deepEqual(d.fields.map((f) => f.name), ['Motivo', 'Descripción', 'Pregunta', 'Candidatos']);
  });
  it('names a change to an entry by what it does', () => {
    assert.equal(describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { status: { from: 'open', to: 'resolved' } } }).verb, 'Resolver REV-0001');
    assert.equal(describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { status: { to: 'discarded' } } }).verb, 'Descartar REV-0001');
    const d = describeOperation({ op: 'update_entry', id: 'REV-0001', changes: { notes: { to: 'n' } } });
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
    const ops = [
      { op: 'add_row', ref: 'film', fields: {} },
      { op: 'add_entry', ref: 'entry', fields: { related_ids: '${film}' } },
      { op: 'update_entry', id: '${entry}', changes: { notes: { to: '${film} y ${nope}' } } },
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
    assert.deepEqual(resolveSelection(usable, deps, checked, new Set()), [undefined, undefined, undefined, undefined]);
    assert.deepEqual(checked, [true, true, true, false]);
  });
  it('unticks and blocks the whole chain behind an unticked operation', () => {
    const checked = [false, true, true, true];
    const blocked = resolveSelection(usable, deps, checked, new Set());
    assert.deepEqual(checked, [false, false, false, true]);
    assert.deepEqual(blocked, [undefined, 0, 1, undefined]);
  });
  it('ticks again what it unticked itself once the operation it uses is ticked', () => {
    const autoOff = new Set();
    const checked = [false, true, true, false];
    resolveSelection(usable, deps, checked, autoOff);
    checked[0] = true;
    resolveSelection(usable, deps, checked, autoOff);
    assert.deepEqual(checked, [true, true, true, false]);
    assert.equal(autoOff.size, 0);
  });
  it('does not tick what the owner had unticked', () => {
    const autoOff = new Set();
    const checked = [false, false, false, false];
    resolveSelection(usable, deps, checked, autoOff);
    checked[0] = true;
    resolveSelection(usable, deps, checked, autoOff);
    assert.deepEqual(checked, [true, false, false, false]);
  });
  it('leaves alone operations whose check failed, and blocks those that use them', () => {
    const checked = [false, true, true, false];
    const blocked = resolveSelection([false, true, true, true], deps, checked, new Set());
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
    assert.ok(waitingForReviewer([{ status: 'applied' }, { status: 'in_progress' }]));
    assert.ok(waitingForReviewer([{ status: 'pending' }]));
    assert.ok(!waitingForReviewer([{ status: 'proposed' }, { status: 'failed' }]));
    assert.ok(!waitingForReviewer([{ status: 'pending', problem: 'bad json' }]));
    assert.ok(!waitingForReviewer([]));
  });
});
