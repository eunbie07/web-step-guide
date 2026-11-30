import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, utimes, writeFile
} from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'output');
const folder = 'web-step-guide';
const localReview = process.argv.includes('--local-review');
const hostedReview = process.argv.includes('--hosted-review');
assert.ok(!(localReview && hostedReview), 'Choose one reviewer build.');
const runtimeFiles = ['background.js', 'content.js', 'guide-icons.svg', 'highlight.css', 'manifest.json', 'panel.css', 'panel.html', 'panel.js'];
const files = ['README.md', 'THIRD_PARTY_NOTICES.txt', ...runtimeFiles];
const secretPatterns = [/(?<![0-9A-Za-z_-])AIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/, /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/];
const sha256 = contents => createHash('sha256').update(contents).digest('hex');

async function readOptional(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function thirdPartyNotices(buildDir) {
  const packageBoundary = /^\s*\/\/ (?:\.\.\/)*node_modules\/(@[^/]+\/[^/]+|[^/]+)\//gm;
  const bundles = await Promise.all(runtimeFiles.filter(file => file.endsWith('.js')).map(file =>
    readFile(join(buildDir, file), 'utf8')));
  const packages = [...new Set(bundles.flatMap(bundle =>
    [...bundle.matchAll(packageBoundary)].map(match => match[1])))].sort();
  assert.ok(packages.includes('@a2ui/lit') && packages.includes('@firebase/ai'), 'Could not identify bundled dependencies');

  const apachePath = join(root, 'node_modules', '@a2ui/lit', 'LICENSE');
  const apache = (await readFile(apachePath, 'utf8')).split(/\n-{20,}\n/)[0].trim();
  assert.ok(apache.includes('END OF TERMS AND CONDITIONS') && apache.endsWith('under the License.'));
  const entries = await Promise.all(packages.map(async packageName => {
    const directory = join(root, 'node_modules', packageName);
    const metadata = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    const notices = (await readdir(directory)).filter(name => /^(?:licen[cs]e|notice)(?:\.[\w-]+)?$/i.test(name)).sort();
    const header = `${packageName} ${metadata.version} (${metadata.license})`;
    if (!notices.some(name => /^licen[cs]e/i.test(name))) {
      assert.equal(metadata.license, 'Apache-2.0', `Missing upstream license for ${packageName}`);
      notices.unshift(null);
    }
    const texts = await Promise.all(notices.map(async notice => notice === null
      ? 'See Apache License 2.0 below. Source notices are retained in the bundled JavaScript.'
      : (await readFile(join(directory, notice), 'utf8')).trim()));
    return `${header}\n${texts.join('\n\n')}`;
  }));
  const icons = await readFile(join(root, 'licenses', 'lucide.txt'), 'utf8');
  return ['Third-party licenses and notices for the bundled build', ...entries, 'Lucide 1.8.0', icons.trim(), apache].join('\n\n') + '\n';
}

await mkdir(output, { recursive: true });
const temp = await mkdtemp(join(output, '.judge-package-'));
try {
  const buildInputs = ['public', 'src', hostedReview ? 'review' : 'build.mjs'];
  await Promise.all(buildInputs.map(path =>
    cp(join(root, path), join(temp, path), { recursive: true })));
  await symlink(join(root, 'node_modules'), join(temp, 'node_modules'), 'dir');
  const buildArgs = localReview ? ['build.mjs', '--local-review'] : ['build.mjs'];
  execFileSync(process.execPath, hostedReview ? ['review/build.mjs'] : buildArgs, {
    cwd: temp, env: { ...process.env, GUIDE_FIREBASE_DEBUG: '0' }, stdio: 'inherit'
  });

  const buildDir = join(temp, hostedReview ? 'dist-review/extension' : localReview ? 'dist-local' : 'dist');
  assert.deepEqual((await readdir(buildDir)).sort(), runtimeFiles, 'Unexpected files in the reviewer build');
  const standardManifest = await readFile(join(root, 'public', 'manifest.json'), 'utf8');
  const manifest = JSON.parse(await readFile(join(buildDir, 'manifest.json'), 'utf8'));
  const expectedManifest = JSON.parse(standardManifest);
  assert.equal(expectedManifest.name, 'Web Step Guide');
  if (localReview) {
    expectedManifest.name = 'Web Step Guide (On-device AI)';
    expectedManifest.content_security_policy = { extension_pages: "script-src 'self'; object-src 'self'; connect-src 'none'" };
  }
  if (hostedReview) {
    const { reviewOrigin, reviewPublicKey, reviewManifestName } = await import('../review/target.mjs');
    expectedManifest.name = reviewManifestName;
    expectedManifest.key = reviewPublicKey;
    expectedManifest.content_security_policy = {
      extension_pages: `script-src 'self'; object-src 'self'; connect-src 'none'; frame-src ${reviewOrigin}`
    };
  }
  assert.deepEqual(manifest, expectedManifest);
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+(\.\d+){0,3}$/);
  assert.deepEqual(manifest.permissions, ['sidePanel']);
  for (const field of ['host_permissions', 'optional_host_permissions', 'optional_permissions']) {
    assert.equal(Object.hasOwn(manifest, field), false, `Unexpected manifest field ${field}`);
  }

  const packageDir = join(temp, folder);
  await rename(buildDir, packageDir);
  const installGuide = hostedReview ? 'judge-install-hosted.md' : localReview ? 'judge-install-local.md' : 'judge-install.md';
  await cp(join(root, 'docs', 'submission', installGuide), join(packageDir, 'README.md'));
  await writeFile(join(packageDir, 'THIRD_PARTY_NOTICES.txt'), await thirdPartyNotices(packageDir));

  const configText = await readOptional(join(root, 'firebase.local.json'));
  let localConfig;
  try {
    localConfig = JSON.parse(configText ?? '{}');
  } catch {
    throw new Error('Unable to parse the local Firebase configuration for the package check.');
  }
  const blockedValues = ['apiKey', 'appId', 'projectId']
    .map(key => localConfig?.[key]).filter(value => typeof value === 'string' && value.length > 0);
  const hashes = new Map();
  const timestamp = new Date('2026-01-01T00:00:00Z');
  for (const file of files) {
    const path = join(packageDir, file);
    assert.ok((await lstat(path)).isFile(), `Unexpected entry type for ${file}`);
    const contents = await readFile(path);
    assert.ok(!secretPatterns.some(pattern => pattern.test(contents.toString())), `Credential pattern in ${file}`);
    assert.ok(!blockedValues.some(value => contents.includes(value)), `Private Firebase configuration in ${file}`);
    hashes.set(file, sha256(contents));
    await utimes(path, timestamp, timestamp);
  }

  const variant = hostedReview ? '-hosted' : localReview ? '-local' : '';
  const zipName = `${folder}-chrome${variant}-v${manifest.version}.zip`;
  const archive = join(temp, zipName);
  const entries = files.map(file => `${folder}/${file}`);
  execFileSync('zip', ['-q', '-X', archive, ...entries], { cwd: temp, env: { ...process.env, TZ: 'UTC' } });
  const listed = execFileSync('unzip', ['-Z', '-1', archive], { encoding: 'utf8' }).trimEnd().split('\n');
  assert.deepEqual(listed, entries, 'Unexpected files in the ZIP');
  const checked = join(temp, 'checked');
  execFileSync('unzip', ['-q', archive, '-d', checked]);
  for (const [file, expected] of hashes) {
    assert.equal(sha256(await readFile(join(checked, folder, file))), expected, `Extracted content differs for ${file}`);
  }
  const digest = sha256(await readFile(archive));
  const checksum = archive + '.sha256';
  await writeFile(checksum, `${digest}  ${zipName}\n`);
  await rename(archive, join(output, zipName));
  await rename(checksum, join(output, zipName + '.sha256'));
  console.log(`Verified ${entries.length} ZIP entries and their extracted contents.\n${join(output, zipName)}\nSHA-256 ${digest}`);
} finally {
  await rm(temp, { recursive: true, force: true });
}
