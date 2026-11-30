import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import '../review/build.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const reviewer = join(root, 'reviewer');
const guide = join(root, 'dist-review', 'extension');
const site = join(root, 'dist-review', 'site');
const output = join(root, 'dist');
// Rebuild the generated directory so older unpacked installs cannot retain retired model assets.
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(join(reviewer, 'extension'), output, { recursive: true });
for (const file of ['content.js', 'guide-icons.svg', 'highlight.css']) {
  await cp(join(guide, file), join(output, file));
}

// The published guided panel resumes in the same scope as its startHelp function.
const guidedPanel = await readFile(join(guide, 'panel.js'), 'utf8');
const guideEntry = await readFile(join(reviewer, 'source/resume-guide.js'), 'utf8');
const endOfGuide = '\n})();\n/*! Bundled license information:';
assert.equal(guidedPanel.split(endOfGuide).length, 2, 'Unrecognized guided panel bundle');
await writeFile(join(output, 'panel.js'), guidedPanel.replace(endOfGuide, '\n' + guideEntry.trimEnd() + endOfGuide));

const manifest = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8'));
const digest = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex');
const id = [...digest.slice(0, 32)].map(h => 'abcdefghijklmnop'[parseInt(h, 16)]).join('');
const options = { bundle: true, target: 'chrome141', minify: true, legalComments: 'eof' };
await Promise.all([
  build({ ...options, entryPoints: [join(reviewer, 'source/local.mjs')],
    outfile: join(output, 'ask/firebase-local.js'), format: 'esm' }),
  build({ ...options, entryPoints: [join(reviewer, 'source/host.mjs')],
    outfile: join(site, 'ask-v1.js'), format: 'iife',
    define: { WSG_PARENT: JSON.stringify('chrome-extension://' + id) },
    plugins: [{ name: 'enterprise-app-check', setup(plugin) {
      plugin.onResolve({ filter: /^wsg-attestation$/ }, () => ({ path: join(reviewer, 'source/attest.mjs') }));
    } }] }),
  cp(join(reviewer, 'host/ask-v1.html'), join(site, 'ask-v1.html'))
]);
