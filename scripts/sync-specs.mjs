// THE LABEL MAKER TAKES ITS SPEC DATA FROM CAPROCK SPECS (Chad 2026-12-10: "we should have the label maker set up
// the same way"). Caprock Specs is the one source of truth; its full build writes data/specs.json. This copies it
// into src/shared/specs.json (never edit that copy by hand). Today the label maker uses its company phone, email and
// website for the contact line printed on every unit number label (templates.ts).
//
//   node scripts/sync-specs.mjs                 copy it in from ../Caprock Specs (or ../caprock-specs)
//   node scripts/sync-specs.mjs --from <path>   copy it in from somewhere else
//
// Then run npm test, bump the version in package.json and publish a release so every installed copy updates.
import { copyFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--from');
const tries = i > 0 ? [resolve(process.argv[i + 1])] : ['Caprock Specs', 'caprock-specs'].map((n) => join(root, '..', n));
const src = tries.map((d) => join(d, 'data', 'specs.json')).find((f) => existsSync(f));
if (!src) {
  console.error("Can't find Caprock Specs next to this folder - pass --from <path to Caprock Specs>");
  process.exit(1);
}
copyFileSync(src, join(root, 'src', 'shared', 'specs.json'));
console.log('copied ' + src + ' -> src/shared/specs.json');
