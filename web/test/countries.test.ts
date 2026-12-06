import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { countriesText, countryName, countryOption, countryOptions, parseCountry } from '../src/core/countries.js';
import { valueLabel } from '../src/core/labels.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

describe('countryName and countryOption', () => {
  it('name a code in Spanish', () => {
    assert.equal(countryName('ES'), 'España');
    assert.equal(countryName('MX'), 'México');
    assert.equal(countryName('GB'), 'Reino Unido');
    assert.equal(countryOption('US'), 'Estados Unidos (US)');
    assert.equal(countryName('HK'), 'Hong Kong', 'short when the long one carries a note');
  });
  it('give the code itself when it names nothing', () => {
    assert.equal(countryName('QQ'), 'QQ');
    assert.equal(countryName('not a code'), 'not a code');
  });
  it('are what valueLabel shows for countries', () => {
    assert.equal(valueLabel('countries', 'JP'), 'Japón');
    assert.equal(valueLabel('tags', 'JP'), 'JP', 'other columns as they are');
    assert.equal(valueLabel('missing_items', 'box'), 'caja');
  });
});

describe('countryOptions', () => {
  it('offer every code of the vocabulary, by name in Spanish order', () => {
    assert.deepEqual(countryOptions(), [
      'España (ES)', 'Estados Unidos (US)', 'Francia (FR)', 'Hong Kong (HK)', 'Japón (JP)', 'México (MX)', 'Reino Unido (GB)',
    ]);
  });
});

describe('parseCountry', () => {
  it('reads a code in any case', () => {
    assert.equal(parseCountry('ES'), 'ES');
    assert.equal(parseCountry(' mx '), 'MX');
  });
  it('reads a name, with or without accents and capitals', () => {
    assert.equal(parseCountry('España'), 'ES');
    assert.equal(parseCountry('mexico'), 'MX');
    assert.equal(parseCountry('REINO UNIDO'), 'GB');
  });
  it('reads an option as offered', () => {
    assert.equal(parseCountry('Japón (JP)'), 'JP');
    assert.equal(parseCountry('Hong Kong (HK)'), 'HK');
    assert.equal(parseCountry('RAE de Hong Kong (China)'), 'HK', 'the long name too');
    assert.equal(parseCountry('EE. UU.'), 'US', 'and the short one');
  });
  it('refuses what is not in the vocabulary', () => {
    assert.equal(parseCountry(''), null);
    assert.equal(parseCountry('Hollywood'), null);
    assert.equal(parseCountry('Esp'), null, 'a name must be whole');
    assert.equal(parseCountry('PL'), null, 'a real code the vocabulary does not have');
    assert.equal(parseCountry('SU'), null);
  });
});

describe('countriesText', () => {
  it('gives the codes and their names, for the search box', () => {
    assert.equal(countriesText('MX|ES'), 'MX México ES España');
    assert.equal(countriesText(''), '');
    assert.equal(countriesText(undefined), '');
  });
});
