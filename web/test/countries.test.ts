import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { countriesText, countryName, countryOption, countryOptions, parseCountry } from '../src/core/countries.js';
import { valueLabel } from '../src/core/labels.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

describe('countryName and countryOption', () => {
  it('name a code in English', () => {
    assert.equal(countryName('ES'), 'Spain');
    assert.equal(countryName('MX'), 'Mexico');
    assert.equal(countryName('GB'), 'United Kingdom');
    assert.equal(countryOption('US'), 'United States (US)');
  });
  it('use the short name where the long one carries a note', () => {
    assert.equal(countryName('HK'), 'Hong Kong', 'not "Hong Kong SAR China"');
    assert.equal(countryName('MM'), 'Myanmar', 'not "Myanmar (Burma)"');
  });
  it('give the code itself when it names nothing', () => {
    assert.equal(countryName('QQ'), 'QQ');
    assert.equal(countryName('not a code'), 'not a code');
  });
  it('are what valueLabel shows for countries', () => {
    assert.equal(valueLabel('countries', 'JP'), 'Japan');
    assert.equal(valueLabel('tags', 'JP'), 'JP', 'other columns as they are');
    assert.equal(valueLabel('missing_items', 'cover_art'), 'cover art');
  });
});

describe('countryOptions', () => {
  it('offer every code of the vocabulary, by name in alphabetical order', () => {
    assert.deepEqual(countryOptions(), [
      'France (FR)', 'Hong Kong (HK)', 'Japan (JP)', 'Mexico (MX)', 'Spain (ES)', 'United Kingdom (GB)', 'United States (US)',
    ]);
  });
});

describe('parseCountry', () => {
  it('reads a code in any case', () => {
    assert.equal(parseCountry('ES'), 'ES');
    assert.equal(parseCountry(' mx '), 'MX');
  });
  it('reads an English name, long or short, in any case', () => {
    assert.equal(parseCountry('Spain'), 'ES');
    assert.equal(parseCountry('united kingdom'), 'GB');
    assert.equal(parseCountry('UK'), 'GB');
    assert.equal(parseCountry('Hong Kong SAR China'), 'HK');
  });
  it('reads a Spanish name too, with or without accents', () => {
    assert.equal(parseCountry('España'), 'ES');
    assert.equal(parseCountry('mexico'), 'MX');
    assert.equal(parseCountry('REINO UNIDO'), 'GB');
    assert.equal(parseCountry('EE. UU.'), 'US');
  });
  it('reads an option as offered', () => {
    assert.equal(parseCountry('Japan (JP)'), 'JP');
    assert.equal(parseCountry('Hong Kong (HK)'), 'HK');
  });
  it('refuses what is not in the vocabulary', () => {
    assert.equal(parseCountry(''), null);
    assert.equal(parseCountry('Hollywood'), null);
    assert.equal(parseCountry('Spa'), null, 'a name must be whole');
    assert.equal(parseCountry('PL'), null, 'a real code the vocabulary does not have');
    assert.equal(parseCountry('SU'), null);
  });
});

describe('countriesText', () => {
  it('gives the codes and every name they may be typed by, for the search box', () => {
    assert.equal(countriesText('MX|ES'), 'MX Mexico México ES Spain España');
    assert.equal(countriesText(''), '');
    assert.equal(countriesText(undefined), '');
  });
});
