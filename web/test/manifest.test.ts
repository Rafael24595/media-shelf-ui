import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// the static files (compiled into web/.test-build/test/, hence the path)
const staticDir = new URL('../../static/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, staticDir), 'utf8');

interface Icon { src: string; sizes: string; purpose: string }

describe('the installed app\'s icons (ADR-0073)', () => {
  const icons = (JSON.parse(read('phone.webmanifest')) as { icons: Icon[] }).icons;
  const version = (src: string): string | null => new URL(src, 'https://x').searchParams.get('v');

  it('carry a version, the same for all: an installed app takes a new icon only at a new address', () => {
    const versions = new Set(icons.map((i) => version(i.src)));
    assert.equal(versions.size, 1);
    assert.ok([...versions][0], 'a version');
  });
  it('are files there are', () => {
    for (const i of icons) assert.ok(existsSync(new URL('.' + new URL(i.src, 'https://x').pathname, staticDir)), i.src);
  });
  it('are the page\'s too, at the same version', () => {
    const touch = read('phone.html').match(/<link rel="apple-touch-icon" href="([^"]+)">/)?.[1] ?? '';
    assert.equal(version(touch), version(icons[0]!.src));
  });
});
