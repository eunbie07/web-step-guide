import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const debug = process.env.GUIDE_FIREBASE_DEBUG === '1';
const localReview = process.argv.includes('--local-review');
if (debug && localReview) throw new Error('Choose the private Firebase build or the on-device reviewer build.');
const outdir = debug ? 'dist-debug' : localReview ? 'dist-local' : 'dist';
const firebase = debug ? JSON.parse(await readFile('firebase.local.json', 'utf8')) : null;
const fields = ['apiKey', 'appId', 'projectId', 'cloudModel'];
if (debug && (!firebase || Object.keys(firebase).length !== fields.length ||
  !fields.every(field => typeof firebase[field] === 'string' && firebase[field].trim()))) {
  throw new Error('firebase.local.json must contain exactly the four fields in firebase.example.json.');
}

await mkdir(outdir, { recursive: true });
await cp('public', outdir, { recursive: true });
if (debug || localReview) {
  const manifest = JSON.parse(await readFile('public/manifest.json', 'utf8'));
  if (debug) {
    manifest.name += ' (Private Debug)';
    manifest.host_permissions = ['https://content-firebaseappcheck.googleapis.com/*', 'https://firebasevertexai.googleapis.com/*'];
  } else {
    manifest.name += ' (On-device AI)';
    manifest.content_security_policy = { extension_pages: "script-src 'self'; object-src 'self'; connect-src 'none'" };
  }
  await writeFile(outdir + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
}
await build({
  entryPoints: ['src/background.mjs', 'src/content.mjs', 'src/panel.mjs'],
  outdir,
  bundle: true,
  target: 'chrome141',
  define: { GUIDE_FIREBASE_CONFIG: JSON.stringify(firebase), GUIDE_LOCAL_REVIEW: JSON.stringify(localReview) }
});
