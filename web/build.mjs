// Steps of `npm run build` around tsc (ADR-0018), as Node so they work on any platform:
//   node build.mjs clean      empties static/js, so nothing of a removed source is left behind
//   node build.mjs templates  copies the HTML templates, which sit next to their scripts in
//                             src (ADR-0012), to the same place in static/js
//   node build.mjs clean-tests  empties .test-build, where `npm test` compiles src and test
import { cpSync, rmSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = dirname(fileURLToPath(import.meta.url));
const src = join(web, 'src');
const out = join(web, 'static', 'js');
const tests = join(web, '.test-build');

const steps = {
  clean: () => rmSync(out, { recursive: true, force: true }),
  'clean-tests': () => rmSync(tests, { recursive: true, force: true }),
  templates: () => cpSync(src, out, { recursive: true, filter: (path) => extname(path) === '' || extname(path) === '.html' }),
};

const step = steps[process.argv[2]];
if (!step) {
  console.error(`usage: node build.mjs ${Object.keys(steps).join('|')}`);
  process.exit(2);
}
step();
