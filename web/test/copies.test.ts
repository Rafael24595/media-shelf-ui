import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import {
  type Copy, addCopy, copyFree, copyLabel, copyName, dropPhysical, heldIn, heldOnlyDigitally, joinCopies, lacksCondition, joinWarning, moveUnit, moveWarning, normalize, perCopy, readCopies,
  removalWarning, removeCopy, splitCopy, spreadsWhole, withoutCopy, writeCopies, titleCopy, titlesPerCopy, copyTitles, sharedTitle,
} from '../src/core/copies.js';

const F = ['DVD', 'Blu-ray', '4K UHD'];
const HELD = ['Physical', 'Code in box', 'Digital'];
const keys = (cs: { units: string[] }[]) => cs.map((c) => c.units.join('+'));
const copy = (units: string[], condition = '', missing: string[] = [], kinds: string[] = [], formats: string[] = [], title = ''): Copy => ({ units, condition, missing, kinds, formats, title });

describe('withoutCopy and copyFree', () => {
  it('drop the copy prefix and leave plain values alone', () => {
    assert.equal(withoutCopy('Blu-ray+4K UHD:slipcover'), 'slipcover');
    assert.equal(withoutCopy('slipcover'), 'slipcover');
    assert.deepEqual(heldIn('PS3:Physical+Digital|PS4:Digital'), ['Physical', 'Digital']);
    assert.deepEqual(copyFree('missing_items', 'DVD:box|Blu-ray:box|DVD:inserts'), ['box', 'inserts']);
    assert.deepEqual(copyFree('formats', 'DVD|Blu-ray'), ['DVD', 'Blu-ray']);
    assert.deepEqual(copyFree('tags', 'a|b'), ['a', 'b']);
    assert.deepEqual(copyFree('edition_types', 'PS3:collectors|PS3:steelbook|PS4:collectors'), ['collectors', 'steelbook']);
  });
});

describe('readCopies', () => {
  it('reads unprefixed values as one copy holding every format', () => {
    assert.deepEqual(readCopies(F, { condition: '3', missing_items: 'box|inserts' }, true), [copy(F, '3', ['box', 'inserts'])]);
  });
  it('groups prefixed values by copy and gives unnamed formats a copy of their own', () => {
    const cs = readCopies([...F, 'Digital'], { condition: 'Blu-ray+4K UHD:5|DVD:3', missing_items: 'Blu-ray+4K UHD:slipcover', edition_types: 'Blu-ray+4K UHD:steelbook' }, true);
    assert.deepEqual(keys(cs), ['DVD', 'Blu-ray+4K UHD', 'Digital']);
    assert.deepEqual(cs[1], copy(['Blu-ray', '4K UHD'], '5', ['slipcover'], ['steelbook']));
    assert.deepEqual(cs[2], copy(['Digital']));
  });
  it('drops formats no longer in the row', () => {
    assert.deepEqual(keys(readCopies(['DVD'], { condition: 'DVD:3|VHS:2' }, true)), ['DVD']);
  });
  it("reads a game's copies by platform, with what each is held in (media-shelf ADR-0024)", () => {
    assert.deepEqual(readCopies(['PS3'], { formats: 'Physical', condition: '4', edition_types: 'goty' }, false), [copy(['PS3'], '4', [], ['goty'], ['Physical'])]);
    const cs = readCopies(['PS3', 'PS4'], { formats: 'PS3:Physical|PS4:Digital', condition: 'PS3:5' }, false);
    assert.deepEqual(cs, [copy(['PS3'], '5', [], [], ['Physical']), copy(['PS4'], '', [], [], ['Digital'])]);
    const same = readCopies(['PS3', 'Xbox 360'], { formats: 'Physical', edition_types: 'PS3:collectors' }, false);
    assert.deepEqual(same.map((c) => c.formats), [['Physical'], ['Physical']], 'unprefixed formats hold for every copy');
    const whole = readCopies(['PS3', 'Xbox 360'], { formats: 'Physical', condition: 'PS3:5', edition_types: 'goty' }, false);
    assert.deepEqual(whole.map((c) => c.kinds), [['goty'], ['goty']], "the whole edition's kinds are every copy's");
  });
  it('gives each copy the condition noted for the whole edition when another field is per copy', () => {
    const f = { formats: 'Physical', condition: '4', missing_items: 'manual', edition_types: 'PS3:collectors|Xbox 360:steelbook' };
    assert.ok(perCopy(f, false));
    assert.ok(spreadsWhole(f, false));
    const cs = readCopies(['PS3', 'Xbox 360'], f, false);
    assert.deepEqual(cs.map((c) => c.condition), ['4', '4']);
    assert.deepEqual(cs.map((c) => c.missing), [['manual'], []]);
    assert.deepEqual(cs.map((c) => c.kinds), [['collectors'], ['steelbook']]);
    assert.ok(!spreadsWhole({ condition: 'PS3:4', edition_types: 'PS3:limited' }, false));
    assert.ok(!perCopy({ formats: 'Physical', condition: '4' }, false));
  });
});

describe('writeCopies', () => {
  it('writes one copy without prefixes', () => {
    assert.deepEqual(writeCopies(F, [copy(F, '4', ['box'], ['limited'])], true), { condition: '4', missing_items: 'box', edition_types: 'limited', printed_title: '' });
  });
  it('writes several copies with prefixes, in the order of the formats', () => {
    const cs = [copy(['4K UHD', 'Blu-ray'], '5', ['slipcover'], ['steelbook']), copy(['DVD'], '3')];
    assert.deepEqual(writeCopies(F, cs, true), { condition: 'DVD:3|Blu-ray+4K UHD:5', missing_items: 'Blu-ray+4K UHD:slipcover', edition_types: 'Blu-ray+4K UHD:steelbook', printed_title: '' });
    assert.equal(writeCopies(F, [copy(['DVD'], '3', [], ['limited']), copy(['Blu-ray', '4K UHD'], '5', [], ['limited'])], true).edition_types, 'limited', 'the same kinds on every copy, once');
  });
  it('reads back what it writes', () => {
    const w = writeCopies(F, [copy(['DVD'], '2', ['inserts']), copy(['Blu-ray', '4K UHD'], '5', [], ['steelbook'])], true);
    assert.deepEqual(writeCopies(F, readCopies(F, w, true), true), w);
  });
  it("writes a game's formats once when every copy has the same, else per copy", () => {
    const P = ['PS3', 'Xbox 360'];
    assert.deepEqual(writeCopies(P, [copy(['PS3'], '5', [], ['collectors'], ['Physical']), copy(['Xbox 360'], '3', [], [], ['Physical'])], false, HELD),
      { condition: 'PS3:5|Xbox 360:3', missing_items: '', edition_types: 'PS3:collectors', printed_title: '', formats: 'Physical' });
    assert.deepEqual(writeCopies(['PS3', 'PS4'], [copy(['PS3'], '', [], [], ['Digital', 'Physical']), copy(['PS4'], '', [], [], ['Digital'])], false, HELD).formats,
      'PS3:Physical+Digital|PS4:Digital');
    assert.deepEqual(writeCopies(['PS3'], [copy(['PS3'], '4', [], [], ['Physical'])], false, HELD), { condition: '4', missing_items: '', edition_types: '', printed_title: '', formats: 'Physical' });
  });
});

describe('normalize', () => {
  it('keeps each unit in one copy and gives new units a copy of their own', () => {
    const cs = normalize(F, [copy(['DVD', 'Blu-ray'], '3'), copy(['Blu-ray'], '5')]);
    assert.deepEqual(keys(cs), ['DVD+Blu-ray', '4K UHD']);
    assert.deepEqual(normalize(['PS3', 'PS4'], [copy(['PS3'])], ['Physical'])[1], copy(['PS4'], '', [], [], ['Physical']), 'held in what the row says');
  });
});

describe('split, join and move', () => {
  it('splits a copy into one per unit, keeping the condition, kinds and formats, and the missing items once', () => {
    const cs = splitCopy(['PS3', 'Xbox 360'], copy(['PS3', 'Xbox 360'], '4', ['box'], [], ['Physical']));
    assert.deepEqual(keys(cs), ['PS3', 'Xbox 360']);
    assert.deepEqual(cs.map((c) => [c.condition, c.missing, c.formats]), [['4', ['box'], ['Physical']], ['4', [], ['Physical']]]);
  });
  it('joins copies with the worst condition, every missing item, kind and format', () => {
    const one = joinCopies(F, [copy(['DVD'], '3', ['box']), copy(['Blu-ray', '4K UHD'], '5', ['box', 'slipcover'], ['steelbook'])]);
    assert.deepEqual(one, copy(F, '3', ['box', 'slipcover'], ['steelbook']));
  });
  it('moves a unit into another copy, or out to a copy of its own', () => {
    const cs = splitCopy(F, copy(F));
    const joined = moveUnit(F, cs, '4K UHD', 1);
    assert.deepEqual(keys(joined), ['DVD', 'Blu-ray+4K UHD']);
    assert.deepEqual(keys(moveUnit(F, joined, '4K UHD', null)), ['DVD', 'Blu-ray', '4K UHD']);
  });
});

describe('joinWarning', () => {
  it('says nothing when joining loses nothing', () => {
    assert.equal(joinWarning([copy(['DVD'], '4'), copy(['Blu-ray'], '4')]), null);
    assert.equal(joinWarning([copy(['DVD']), copy(['Blu-ray'])]), null);
  });
  it('lists what each copy has when conditions or kinds differ, or something is missing', () => {
    const w = joinWarning([copy(['DVD'], '3'), copy(['Blu-ray', '4K UHD'], '5', ['slipcover'], ['steelbook'])]);
    assert.ok(w?.includes('- DVD: condition 3'));
    assert.ok(w?.includes('- Blu-ray + 4K UHD: condition 5, missing slipcover, edition steelbook'));
    assert.ok(joinWarning([copy(['DVD'], '4', ['box']), copy(['Blu-ray'], '4')]));
    assert.ok(joinWarning([copy(['PS3'], '', [], ['collectors']), copy(['Xbox 360'])]), 'which copy is the collector\'s would be lost');
    assert.equal(joinWarning([copy(['PS3'], '', [], ['goty']), copy(['Xbox 360'], '', [], ['goty'])]), null);
  });
});

describe('moveWarning', () => {
  const cs = [copy(['DVD'], '3'), copy(['Blu-ray'], '5'), copy(['4K UHD'])];
  it('warns when the move empties a copy that records something', () => {
    assert.ok(moveWarning(cs, 'DVD', 1)?.includes('- DVD: condition 3'));
  });
  it('says nothing when the copy keeps units, records nothing, or the unit leaves to a copy of its own', () => {
    assert.equal(moveWarning([copy(['Blu-ray', '4K UHD'], '5'), cs[0]!], '4K UHD', 1), null);
    assert.equal(moveWarning(cs, '4K UHD', 1), null);
    assert.equal(moveWarning(cs, 'DVD', null), null);
  });
});

describe('removalWarning', () => {
  const cs = [copy(['DVD'], '3'), copy(['Blu-ray', '4K UHD'], '5', ['slipcover'])];
  it('warns when every unit of a copy that records something is removed', () => {
    const w = removalWarning(cs, ['Blu-ray', '4K UHD']);
    assert.ok(w?.startsWith('Remove DVD?'));
    assert.ok(w?.includes('- DVD: condition 3'));
  });
  it('says nothing when the copy keeps a unit, or there is only one copy', () => {
    assert.equal(removalWarning(cs, ['DVD', 'Blu-ray']), null);
    assert.equal(removalWarning([copy(F, '4', ['box'])], ['DVD']), null);
  });
});

// A second copy of the same units is numbered, in the prefixes only (media-shelf ADR-0025).
describe('numbered copies', () => {
  const P = ['PS3', 'Xbox 360'];
  const fallout = { condition: 'PS3:5|PS3#2:4|Xbox 360:4', missing_items: '', edition_types: 'PS3:collectors|PS3#2:goty', printed_title: 'Fallout 3', formats: 'Physical' };
  it('reads a numbered copy beside the one it repeats, in order', () => {
    const cs = readCopies(P, fallout, false);
    assert.deepEqual(cs.map(copyName), ['PS3', 'PS3#2', 'Xbox 360']);
    assert.deepEqual(cs.map(copyLabel), ['PS3', 'PS3 #2', 'Xbox 360']);
    assert.deepEqual(cs.map((c) => [c.condition, c.kinds, c.formats]), [['5', ['collectors'], ['Physical']], ['4', ['goty'], ['Physical']], ['4', [], ['Physical']]]);
  });
  it('writes it back, with the formats per copy so that it is kept', () => {
    const w = writeCopies(P, readCopies(P, fallout, false), false, HELD);
    assert.deepEqual(w, { ...fallout, formats: 'PS3:Physical|PS3#2:Physical|Xbox 360:Physical' });
    assert.deepEqual(writeCopies(P, readCopies(P, w, false), false, HELD), w, 'and reads back what it writes');
  });
  it('keeps a numbered copy that records nothing but its formats', () => {
    const cs = addCopy(['PS3'], readCopies(['PS3'], { condition: '4', formats: 'Physical' }, false), 0);
    assert.deepEqual(writeCopies(['PS3'], cs, false, HELD), { condition: 'PS3:4', missing_items: '', edition_types: '', printed_title: '', formats: 'PS3:Physical|PS3#2:Physical' });
  });
  it('keeps the kinds of a numbered copy prefixed even when every copy has the same', () => {
    const cs = [copy(['DVD'], '3', [], ['limited']), { ...copy(['DVD'], '', [], ['limited']), n: 2 }];
    assert.equal(writeCopies(['DVD'], cs, true).edition_types, 'DVD:limited|DVD#2:limited');
  });
  it('adds another copy after the last of the same units, held in what the copy is', () => {
    const cs = readCopies(P, fallout, false);
    const more = addCopy(P, cs, 0);
    assert.deepEqual(more.map(copyName), ['PS3', 'PS3#2', 'PS3#3', 'Xbox 360']);
    assert.deepEqual(more[2], { ...copy(['PS3'], '', [], [], ['Physical'], 'Fallout 3'), n: 3 }, 'with its title');
    assert.deepEqual(addCopy(['Blu-ray', '4K UHD'], [copy(['Blu-ray', '4K UHD'], '5')], 0).map(copyName), ['Blu-ray+4K UHD', 'Blu-ray+4K UHD#2'], 'a box of two');
  });
  it('removes a copy and numbers the rest again from 2', () => {
    const three = addCopy(P, readCopies(P, fallout, false), 0);
    const left = removeCopy(P, three, 1);
    assert.deepEqual(left.map(copyName), ['PS3', 'PS3#2', 'Xbox 360']);
    assert.equal(left[1]!.condition, '', 'the third copy, now the second');
  });
  it('drops a numbered copy whose units leave the row, and does not move its units', () => {
    const cs = readCopies(P, fallout, false);
    assert.deepEqual(normalize(['Xbox 360'], cs).map(copyName), ['Xbox 360']);
    assert.deepEqual(moveUnit(P, cs, 'Xbox 360', 0).map(copyName), ['PS3+Xbox 360', 'PS3#2']);
  });
  it('counts a second copy in filters as the same platform or format', () => {
    assert.deepEqual(copyFree('edition_types', fallout.edition_types), ['collectors', 'goty']);
    assert.deepEqual(heldIn('PS3:Physical|PS3#2:Physical|Xbox 360:Physical'), ['Physical']);
  });
});

describe('digital copies (media-shelf ADR-0029)', () => {
  const copy = (units: string[], formats: string[] = [], condition = '4', missing = ['booklet']): Copy => ({ units, condition, missing, kinds: [], formats, title: '' });
  const digital = ['Digital', 'eBook', 'Audiobook'];
  it('tells a copy held only digitally, by its formats or else the row\'s', () => {
    assert.equal(heldOnlyDigitally(copy(['Digital']), true, digital, []), true);
    assert.equal(heldOnlyDigitally(copy(['DVD', 'Digital']), true, digital, []), false, 'one copy holding a disc too');
    assert.equal(heldOnlyDigitally(copy(['PS4'], ['Digital']), false, digital, ['Physical']), true, 'a game copy by its own formats');
    assert.equal(heldOnlyDigitally(copy(['PS4'], ['Code in box']), false, digital, []), false, 'a code in a box is physical');
    assert.equal(heldOnlyDigitally(copy(['PS4']), false, digital, ['Digital']), true, 'else by the row\'s');
    assert.equal(heldOnlyDigitally(copy(['PS4']), false, digital, []), false, 'held in nothing yet: not judged');
  });
  it('drops the condition and missing pieces of those copies only', () => {
    const copies = [copy(['DVD']), copy(['Digital'])];
    assert.equal(dropPhysical(copies, (c) => heldOnlyDigitally(c, true, digital, [])), 1);
    assert.deepEqual(copies.map((c) => [c.condition, c.missing]), [['4', ['booklet']], ['', []]]);
    assert.equal(dropPhysical(copies, (c) => heldOnlyDigitally(c, true, digital, [])), 0, 'nothing left to drop');
  });
});

describe('lacksCondition', () => {
  const DIGITAL = ['Digital', 'Digital code'];
  it('finds a copy held physically with no condition', () => {
    assert.ok(lacksCondition(['DVD'], { condition: '' }, true, DIGITAL));
    assert.ok(!lacksCondition(['DVD'], { condition: '4' }, true, DIGITAL));
  });
  it('looks at every copy: one without a condition is enough', () => {
    assert.ok(lacksCondition(['DVD', 'Blu-ray'], { condition: 'DVD:3' }, true, DIGITAL));
    assert.ok(!lacksCondition(['DVD', 'Blu-ray'], { condition: 'DVD:3|Blu-ray:5' }, true, DIGITAL));
    assert.ok(!lacksCondition(['DVD', 'Blu-ray'], { condition: '4' }, true, DIGITAL), 'a condition for the whole edition covers every copy');
  });
  it('does not ask a digital copy for one (media-shelf ADR-0029)', () => {
    assert.ok(!lacksCondition(['Digital'], { condition: '' }, true, DIGITAL));
    assert.ok(!lacksCondition(['DVD', 'Digital'], { condition: 'DVD:4' }, true, DIGITAL));
    assert.ok(lacksCondition(['DVD', 'Digital'], { condition: '' }, true, DIGITAL), 'the DVD still needs one');
  });
  it('in video games, judges a copy by what it is held in', () => {
    assert.ok(!lacksCondition(['PS4'], { condition: '', formats: 'Digital' }, false, DIGITAL));
    assert.ok(lacksCondition(['PS4'], { condition: '', formats: 'Physical' }, false, DIGITAL));
    assert.ok(!lacksCondition(['PS4', 'Switch'], { condition: 'Switch:5', formats: 'PS4:Digital|Switch:Physical' }, false, DIGITAL));
  });
  it('counts a row held in nothing yet: nothing says it is digital', () => {
    assert.ok(lacksCondition([], { condition: '' }, true, DIGITAL));
  });
});

describe('titles per copy (media-shelf ADR-0030)', () => {
  const B = ['Blu-ray'];
  it("tells a copy's prefix from a title's own colon", () => {
    assert.equal(titleCopy('Blu-ray#2:Polar Express', B), 'Blu-ray#2');
    assert.equal(titleCopy('Blu-ray+4K UHD:Alien', ['Blu-ray', '4K UHD']), 'Blu-ray+4K UHD');
    assert.equal(titleCopy('Gladiator: El gladiador', F), null, 'not a copy of the row');
    assert.equal(titleCopy('DVD: The Movie', ['Blu-ray']), null, 'a format the row is not in');
    assert.equal(titleCopy('Blu-ray#1:X', B), null, 'numbers run from 2');
    assert.equal(titleCopy(':X', B), null);
    assert.equal(titlesPerCopy('Gladiator: El gladiador', F), false);
    assert.equal(titlesPerCopy('Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express', B), true);
  });
  it('gives the titles each once, and the one title only when the copies share it', () => {
    assert.deepEqual(copyTitles('Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express', B), ['Der Polarexpress', 'Polar Express']);
    assert.deepEqual(copyTitles('Gladiator: El gladiador', F), ['Gladiator: El gladiador']);
    assert.deepEqual(copyTitles('', F), []);
    assert.equal(sharedTitle('Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express', B), '');
    assert.equal(sharedTitle('Gladiator: El gladiador', F), 'Gladiator: El gladiador');
  });
  const polar = { condition: 'Blu-ray:4|Blu-ray#2:5', missing_items: '', edition_types: '', printed_title: 'Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express' };
  it("reads each copy's title, and the one title as every copy's", () => {
    assert.deepEqual(readCopies(B, polar, true).map((c) => [copyName(c), c.title]), [['Blu-ray', 'Der Polarexpress'], ['Blu-ray#2', 'Polar Express']]);
    assert.deepEqual(readCopies(F, { condition: 'DVD:3|Blu-ray:4', printed_title: 'Rocky' }, true).map((c) => c.title), ['Rocky', 'Rocky', 'Rocky']);
  });
  it('makes copies of titles alone', () => {
    const cs = readCopies(['DVD', 'Blu-ray'], { condition: '3', printed_title: 'DVD:Rocky|Blu-ray:Rocky (remastered)' }, true);
    assert.deepEqual(cs.map((c) => [copyName(c), c.title, c.condition]), [['DVD', 'Rocky', '3'], ['Blu-ray', 'Rocky (remastered)', '3']]);
  });
  it('writes the titles back per copy, and once when they are all the same', () => {
    assert.equal(writeCopies(B, readCopies(B, polar, true), true).printed_title, polar.printed_title);
    const same = readCopies(B, polar, true).map((c) => ({ ...c, title: 'Polar Express' }));
    assert.equal(writeCopies(B, same, true).printed_title, 'Polar Express');
    const one = readCopies(B, polar, true).map((c, i) => ({ ...c, title: i ? '' : 'Polar Express' }));
    assert.equal(writeCopies(B, one, true).printed_title, 'Polar Express', 'a copy given none carries the first one\'s');
    assert.equal(writeCopies(['DVD'], [copy(['DVD'], '3', [], [], [], 'Rocky')], true).printed_title, 'Rocky', 'one copy, unprefixed');
  });
  it('gives a new, split or moved copy the title it comes from', () => {
    const cs = readCopies(B, polar, true);
    assert.deepEqual(addCopy(B, cs, 1).map((c) => c.title), ['Der Polarexpress', 'Polar Express', 'Polar Express']);
    assert.deepEqual(splitCopy(F, copy(F, '3', [], [], [], 'Alien')).map((c) => c.title), ['Alien', 'Alien', 'Alien']);
    assert.deepEqual(moveUnit(F, [copy(F, '3', [], [], [], 'Alien')], 'DVD', null).map((c) => c.title), ['Alien', 'Alien']);
  });
  it('warns that joining copies of different titles keeps the first', () => {
    const warning = joinWarning(readCopies(B, polar, true)) ?? '';
    assert.match(warning, /own title, condition/);
    assert.match(warning, /“Der Polarexpress”/);
    assert.equal(joinCopies(B, readCopies(B, polar, true)).title, 'Der Polarexpress');
  });
});
