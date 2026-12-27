// The policy in vercel.json only lets those scripts run in a page that it knows by their hash. This says after a build
// when there is one that it does not know: browsers would leave it out, and the page would not start.
//   node scripts/check-inline-scripts.mjs [folder of the build] [file with the policy]
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder = 'dist', settings = 'vercel.json'] = process.argv.slice(2);
const { headers } = JSON.parse(readFileSync(settings, 'utf8'));
const policy = headers
  .flatMap((entry) => entry.headers)
  .find(({ key }) => key.startsWith('Content-Security-Policy'));

const pages = globSync('**/*.html', { cwd: folder });
if (pages.length === 0) throw new Error(`There are no pages in ${folder}. Build the website first.`);

const unknown = new Map();
for (const page of pages) {
  const html = readFileSync(join(folder, page), 'utf8');
  for (const [, attributes, script] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\ssrc=/.test(attributes) || !script) continue;
    const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
    if (!policy.value.includes(hash)) unknown.set(hash, `${page}: ${script.slice(0, 80)}`);
  }
}

for (const [hash, where] of unknown) console.error(`Add ${hash} to script-src in ${settings}, for ${where}`);
// While the policy only reports, nothing breaks for anybody, so the website goes out all the same.
const isEnforced = policy.key === 'Content-Security-Policy';
if (unknown.size > 0 && isEnforced) process.exit(1);
if (unknown.size === 0) console.log(`All scripts in ${pages.length} pages are known.`);
