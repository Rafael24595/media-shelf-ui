import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// the static files (compiled into web/.test-build/test/, hence the path)
const staticDir = new URL('../../static/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, staticDir), 'utf8');
const mark = (svg: string): string | undefined => svg.match(/<g id="mark"[\s\S]*?<\/g>/)?.[0];
// the mark's shapes, without how they are painted (one ink, or a colour per spine, ADR-0070)
const shapes = (svg: string): string[] => [...svg.matchAll(/<(rect|path) ([^>]*?)\/>/g)]
  .map(([, tag, attrs]) => `${tag} ${(attrs ?? '').replace(/\s*(fill|style)="[^"]*"/g, '')}`)
  .filter((s) => !/width="32"/.test(s)); // not the icon's background
const ICONS = ['favicon.svg', 'icons/icon.svg', 'icons/icon-maskable.svg'];

describe('the logo', () => {
  it('has the mark the top bar uses', () => {
    assert.ok(mark(read('logo.svg')), 'logo.svg has no <g id="mark">');
    assert.match(read('index.html'), /<use href="\/logo\.svg#mark"\/>/);
  });
  it('is the same mark in the tab icon and the installed app\'s', () => {
    const logo = shapes(mark(read('logo.svg')) ?? '');
    assert.equal(logo.length, 4, 'a shelf and three spines');
    for (const icon of ICONS) assert.deepEqual(shapes(read(icon)), logo, icon);
    assert.match(read('index.html'), /<link rel="icon" href="\/favicon\.svg"/);
  });
});
