import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { reviewManifestName, reviewOrigin, reviewPublicKey } from './target.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist-review');
const extension = join(output, 'extension');
const site = join(output, 'site');
const siteId = new URL(reviewOrigin).hostname.replace(/\.web\.app$/, '');
const extensionId = createHash('sha256').update(Buffer.from(reviewPublicKey, 'base64')).digest('hex').slice(0, 32)
  .replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + Number.parseInt(digit, 16)));
const parentOrigin = `chrome-extension://${extensionId}`;

const siteHeaders = {
  'Content-Security-Policy': [
    "default-src 'none'", `frame-ancestors ${parentOrigin}`, "base-uri 'none'", "form-action 'none'",
    "script-src 'self' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
    'frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/',
    "style-src 'self' 'unsafe-inline'",
    'connect-src https://www.google.com/recaptcha/ https://content-firebaseappcheck.googleapis.com https://firebasevertexai.googleapis.com'
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store'
};
const hosting = {
  public: 'site',
  headers: [{ source: '**', headers: Object.entries(siteHeaders).map(([key, value]) => ({ key, value })) }],
  site: siteId
};
const frameHtml = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Web Step Guide App Check</title><script defer src="review-config.js"></script><script defer src="review.js"></script></html>\n';
const consentLine = '          <label><input id="consent" type="checkbox"> Allow sending the reviewed step to Firebase.</label>\n';
const disclosure = '          <p class="ai-privacy">Cloud requests use reCAPTCHA. Read Google\'s <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a> and <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a>.</p>\n';

await mkdir(site, { recursive: true });
await cp(join(root, 'public'), extension, { recursive: true });

const manifestFile = join(extension, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
manifest.name = reviewManifestName;
manifest.key = reviewPublicKey;
manifest.content_security_policy = {
  extension_pages: `script-src 'self'; object-src 'self'; connect-src 'none'; frame-src ${reviewOrigin}`
};

const panelFile = join(extension, 'panel.html');
const panelHtml = await readFile(panelFile, 'utf8');
assert.equal(panelHtml.split(consentLine).length, 2, 'Could not place the reviewer disclosure after the consent checkbox.');

const bundleOptions = { absWorkingDir: root, bundle: true, target: 'chrome141', preserveSymlinks: true };
await Promise.all([
  writeFile(manifestFile, JSON.stringify(manifest, null, 2) + '\n'),
  writeFile(panelFile, panelHtml.replace(consentLine, consentLine + disclosure)),
  writeFile(join(site, 'review.html'), frameHtml),
  writeFile(join(output, 'firebase.json'), JSON.stringify({ hosting }, null, 2) + '\n'),
  build({
    ...bundleOptions,
    entryPoints: ['src/background.mjs', 'src/content.mjs', 'src/panel.mjs'],
    outdir: extension,
    define: {
      GUIDE_LOCAL_REVIEW: 'true',
      GUIDE_FIREBASE_CONFIG: 'null',
      GUIDE_REVIEW_FRAME: JSON.stringify(`${reviewOrigin}/review.html`)
    },
    plugins: [{
      name: 'reviewer-cloud-frame',
      setup(api) {
        api.onResolve({ filter: /^\.\/firebase\.mjs$/ }, args => {
          if (args.importer === join(root, 'src/panel.mjs')) return { path: join(root, 'review/panel-firebase.mjs') };
        });
      }
    }]
  }),
  build({
    ...bundleOptions,
    entryPoints: ['review/host.mjs'],
    outfile: join(site, 'review.js'),
    define: { GUIDE_HOST_PARENT: JSON.stringify(parentOrigin) }
  })
]);
