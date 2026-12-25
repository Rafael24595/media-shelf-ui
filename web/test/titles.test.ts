import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { differentTitles, printedTitles, shownTitle, titleBelow } from '../src/core/titles.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

// The title a row goes by (media-shelf ADR-0030).
describe('titles of a row', () => {
  const polar = { id: 'MOV-0001', original_title: 'The Polar Express', formats: 'Blu-ray', condition: 'Blu-ray:4|Blu-ray#2:5', printed_title: 'Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express' };
  const gladiator = { id: 'MOV-0002', original_title: 'Gladiator', formats: 'DVD|Blu-ray', printed_title: 'Gladiator: El gladiador' };
  it('goes by the title its copies share, its own colon kept', () => {
    assert.equal(shownTitle(gladiator), 'Gladiator: El gladiador');
    assert.equal(differentTitles(gladiator), false);
    assert.equal(titleBelow(gladiator), 'Gladiator', 'the original under it');
  });
  it('goes by its original title when the copies carry different ones, theirs under it', () => {
    assert.equal(shownTitle(polar), 'The Polar Express');
    assert.equal(differentTitles(polar), true);
    assert.deepEqual(printedTitles(polar), ['Der Polarexpress', 'Polar Express']);
    assert.equal(titleBelow(polar), 'Der Polarexpress · Polar Express');
  });
  it('knows the media type by the id, or is told it', () => {
    assert.equal(shownTitle(polar, 'movie'), 'The Polar Express');
    assert.equal(shownTitle({ id: 'VID-0001', original_title: 'Uncharted', platform: 'PS3|PS4', printed_title: 'PS3:Uncharted: El tesoro de Drake|PS4:Uncharted: Colección' }), 'Uncharted');
  });
  it('falls back on the original title, then the id', () => {
    assert.equal(shownTitle({ id: 'MOV-0003', original_title: 'Up' }), 'Up');
    assert.equal(shownTitle({ id: 'MOV-0004' }), 'MOV-0004');
    assert.equal(titleBelow({ id: 'MOV-0005', original_title: 'Up', printed_title: 'Up', formats: 'DVD' }), '', 'nothing under a title that is the original');
  });
});
