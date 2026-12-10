// Safety check: this project is PUBLIC, so nothing secret may ever be committed.
// Looks through every file Git tracks for things shaped like keys, passwords or
// signing certificates. Runs in the GitHub check on every pull request.
//   node scripts/check-secrets.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const RULES = [
  ['a Claude key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['a Label Maker connection key', /cap_[A-Za-z0-9_-]{28,}/],
  ['a GitHub token', /(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a Dropbox token', /sl\.[A-Za-z0-9_-]{60,}/],
  ['an AWS key', /AKIA[0-9A-Z]{16}/],
  ['a Slack token', /xox[baprs]-[A-Za-z0-9-]{10,}/],
  ['a password written into a file', /(password|passwd|secret|api[_-]?key)\s*[:=]\s*["'][^"'\s${}<>]{8,}["']/i],
];
const BAD_NAMES = /(^|\/)(\.env(\..*)?|.*\.p12|.*\.pfx|.*\.pem|.*\.key|.*\.mobileprovision|admin\.json|hub\.json)$/i;
const SKIP = /(^|\/)(package-lock\.json|scripts\/check-secrets\.mjs)$|\.(png|jpg|jpeg|icns|ico|woff2?|zip)$/i;

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const found = [];
for (const f of files) {
  if (BAD_NAMES.test(f)) found.push(`${f}: this kind of file must never be committed`);
  if (SKIP.test(f) || statSync(f).size > 2_000_000) continue;
  const lines = readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const [what, re] of RULES) if (re.test(line)) found.push(`${f}:${i + 1}: looks like ${what}`);
  });
}
if (found.length) {
  console.error('STOP - possible secrets in a public project:\n  ' + found.join('\n  '));
  process.exit(1);
}
console.log(`No secrets found in ${files.length} tracked files.`);
