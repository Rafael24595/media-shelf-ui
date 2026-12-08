import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// the static files (compiled into web/.test-build/test/, hence the path)
const staticDir = new URL('../../static/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, staticDir), 'utf8');
const mark = (svg: string): string | undefined => svg.match(/<g id="mark"[\s\S]*?<\/g>/)?.[0];

describe('the logo', () => {
  it('has the mark the top bar uses', () => {
    assert.ok(mark(read('logo.svg')), 'logo.svg has no <g id="mark">');
    assert.match(read('index.html'), /<use href="\/logo\.svg#mark"\/>/);
  });
  it('is the same mark in the tab icon', () => {
    assert.equal(mark(read('favicon.svg')), mark(read('logo.svg')));
    assert.match(read('index.html'), /<link rel="icon" href="\/favicon\.svg"/);
  });
});
