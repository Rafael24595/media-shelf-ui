import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { appliedTheme, choiceOf, storedChoice, THEME_LABELS, themeOptions, type ThemePage } from '../src/core/theme.js';

// the stylesheets (compiled into web/.test-build/test/, hence the path)
const css = new URL('../../static/css/', import.meta.url);
const themeFiles = readdirSync(new URL('themes/', css)).filter((f) => f.endsWith('.css')).map((f) => f.slice(0, -4));
const base = readFileSync(new URL('base.css', css), 'utf8');
// the palette is the first :root block of base.css: every theme sets all of it
const palette = [...(base.match(/:root \{([^}]*)\}/)?.[1] ?? '').matchAll(/(--[a-z-]+):/g)].map((m) => m[1]);

const page = (p: Partial<ThemePage>): ThemePage => ({ themes: ['system', 'light', 'dark', 'win95'], configured: 'system', prefersDark: false, stored: null, ...p });

describe('the theme files', () => {
  it('are the themes of the selector, besides system and light', () => {
    assert.deepEqual([...themeFiles].sort(), Object.keys(THEME_LABELS).filter((k) => k !== 'system' && k !== 'light').sort());
  });
  it('set every palette variable', () => {
    assert.ok(palette.length >= 14, `palette: ${palette.join(' ')}`);
    for (const theme of themeFiles) {
      const text = readFileSync(new URL(`themes/${theme}.css`, css), 'utf8');
      const block = text.match(new RegExp(`:root\\[data-theme="${theme}"\\] \\{([^}]*)\\}`))?.[1];
      assert.ok(block, `${theme}.css has no :root[data-theme="${theme}"] block`);
      for (const v of palette) assert.ok(block.includes(`${v}:`), `${theme}.css does not set ${v}`);
    }
  });
  it('scope every rule to their theme', () => {
    for (const theme of themeFiles) {
      const text = readFileSync(new URL(`themes/${theme}.css`, css), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      // [{}]: the rules inside @supports too
      const selectors = [...text.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/g)].map((m) => (m[1] ?? '').trim());
      for (const sel of selectors) {
        if (/^(\d+%|from|to)$/.test(sel)) continue; // keyframes
        // the commas of a selector list, not those inside :is(…)
        for (const part of sel.split(/,(?![^(]*\))/)) assert.match(part.trim(), new RegExp(`^(:root)?\\[data-theme="${theme}"\\]`), `${theme}.css: ${part.trim()}`);
      }
    }
  });
  it('reset scrollbar-color where they draw their own scroll bars', () => {
    // Chrome ignores ::-webkit-scrollbar wherever scrollbar-color is set, and base.css sets it
    for (const theme of themeFiles) {
      const text = readFileSync(new URL(`themes/${theme}.css`, css), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      if (!text.includes('::-webkit-scrollbar')) continue;
      const at = text.indexOf('@supports selector(::-webkit-scrollbar)');
      assert.ok(at >= 0 && !text.slice(0, at).includes('::-webkit-scrollbar'), `${theme}.css draws scroll bars outside @supports selector(::-webkit-scrollbar)`);
      const supports = text.slice(at);
      assert.match(supports, new RegExp(`:root\\[data-theme="${theme}"\\] \\{[^}]*scrollbar-color: auto;`), `${theme}.css does not reset scrollbar-color`);
    }
  });
});

describe('choosing a theme', () => {
  it('prefers the browser\'s choice, then the configured one, then system', () => {
    assert.equal(choiceOf(page({ stored: 'dark', configured: 'win95' })), 'dark');
    assert.equal(choiceOf(page({ configured: 'win95' })), 'win95');
    assert.equal(choiceOf(page({})), 'system');
  });
  it('ignores a choice or default the page does not offer', () => {
    assert.equal(choiceOf(page({ stored: 'vaporwave', configured: 'win95' })), 'win95');
    assert.equal(choiceOf(page({ configured: 'vaporwave' })), 'system');
  });
  it('draws system as light or dark', () => {
    assert.equal(appliedTheme('system', true), 'dark');
    assert.equal(appliedTheme('system', false), 'light');
    assert.equal(appliedTheme('win95', true), 'win95');
  });
  it('offers the themes in the selector\'s order, marking the configured default', () => {
    assert.deepEqual(themeOptions(page({ themes: ['system', 'light', 'win95', 'dark', 'amber', 'zzz'], configured: 'win95' })), [
      { value: 'system', text: 'System (light or dark)', group: 'Basic' },
      { value: 'light', text: 'Light', group: 'Basic' },
      { value: 'dark', text: 'Dark', group: 'Basic' },
      { value: 'win95', text: 'Windows 95 ★', group: 'Desktops' },
      { value: 'amber', text: 'Amber', group: 'Retro' },
      { value: 'zzz', text: 'zzz', group: 'Other' },
    ]);
    assert.equal(themeOptions(page({ configured: 'vaporwave' }))[0]?.text, 'System (light or dark) ★', 'an unknown default is system');
  });
  it('forgets the browser\'s choice when it is the configured default', () => {
    assert.equal(storedChoice('win95', page({ configured: 'win95' })), null);
    assert.equal(storedChoice('dark', page({ configured: 'win95' })), 'dark');
    assert.equal(storedChoice('system', page({})), null);
  });
});
