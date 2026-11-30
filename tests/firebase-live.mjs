import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createPrompt, libraryUrl, muniUrl } from '../src/guide.mjs';
import { until, withChromeGuide } from './chrome-harness.mjs';
import { withSyntheticBuild } from './firebase-test-build.mjs';

const project = fileURLToPath(new URL('..', import.meta.url));
const readinessStates = ['available', 'downloadable', 'downloading', 'unavailable', 'API unavailable'];
const profileRoot = join(homedir(), '.local', 'state', 'web-step-guide');
const localProfile = join(profileRoot, 'chrome-local');
const operationModes = new Map([
  ['--cloud', 'cloud'], ['--fallback', 'hybrid'], ['--local', 'local'], ['--local-rehearsal', 'local']
]);
const argumentsList = process.argv.slice(2);
const selected = argumentsList.filter(argument => operationModes.has(argument));
const mode = operationModes.get(selected[0]);
const rehearsal = selected[0] === '--local-rehearsal';
const allowDownload = argumentsList.includes('--allow-download');
const register = argumentsList.includes('--register');
const library = argumentsList.includes('--library');
const muni = argumentsList.includes('--muni');
const task = muni ? 'muni' : library ? 'sfpl' : 'practice';
const branch = muni ? 'online-no-card' : undefined;
const pageUrl = muni ? muniUrl : library ? libraryUrl : undefined;
const allowedArguments = new Set([...operationModes.keys(), '--allow-download', '--register', '--library', '--muni']);
const validArguments = selected.length === 1 &&
  new Set(argumentsList).size === argumentsList.length &&
  argumentsList.every(argument => allowedArguments.has(argument)) &&
  !(library && muni) &&
  (!allowDownload || mode === 'local') && (!register || mode === 'cloud');

function usage() {
  console.log('node tests/firebase-live.mjs --diagnose');
  console.log('node tests/firebase-live.mjs --cloud [--register]');
  console.log('node tests/firebase-live.mjs --fallback');
  console.log('node tests/firebase-live.mjs --local [--allow-download]');
  console.log('node tests/firebase-live.mjs --local-rehearsal [--allow-download]');
  console.log('Add --library to use the live SFPL task for inference.');
  console.log('Add --muni to use the public Free Muni page and a fictional applicant without a registered card.');
}

function notRun(reason) {
  console.log('NOT RUN ' + reason);
  process.exitCode = 2;
}

async function hasPrivateConfig() {
  try {
    const config = JSON.parse(await readFile(join(project, 'firebase.local.json'), 'utf8'));
    const fields = ['apiKey', 'appId', 'projectId', 'cloudModel'];
    return config !== null && Object.keys(config).length === fields.length &&
      fields.every(field => typeof config[field] === 'string' && config[field].trim());
  } catch {
    return false;
  }
}

function debugBuild() {
  execFileSync(process.execPath, ['build.mjs'], {
    cwd: project,
    env: { ...process.env, GUIDE_FIREBASE_DEBUG: '1' },
    stdio: 'ignore'
  });
}

async function buildFingerprint(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).sort();
  const hash = createHash('sha256');
  for (const file of files) {
    const fileHash = createHash('sha256').update(await readFile(file)).digest('hex');
    hash.update(JSON.stringify([file.slice(directory.length + 1), fileHash]) + '\n');
  }
  return hash.digest('hex');
}

function routeOf(url) {
  const { hostname, pathname, protocol } = new URL(url);
  if (protocol !== 'https:') return undefined;
  if (hostname === 'firebasevertexai.googleapis.com' && pathname.endsWith(':generateContent')) return 'inference';
  if (hostname === 'content-firebaseappcheck.googleapis.com' && pathname.endsWith(':exchangeDebugToken')) {
    return 'appCheck';
  }
}

function carriesReviewedPrompt(postData) {
  try {
    const [message, ...otherMessages] = JSON.parse(postData).contents;
    const [part, ...otherParts] = message.parts;
    return otherMessages.length === 0 && otherParts.length === 0 &&
      part.text === createPrompt({ state: 'ready', task, branch });
  } catch {
    return false;
  }
}

async function captureNetwork(panel) {
  const requests = new Map();
  const tokenHeader = new Set();
  const hasAppCheck = headers => Object.keys(headers ?? {})
    .some(key => key.toLowerCase() === 'x-firebase-appcheck');

  panel.on('Network.requestWillBeSent', ({ requestId, request }) => {
    const route = routeOf(request.url);
    if (!route || request.method !== 'POST') return;
    if (hasAppCheck(request.headers)) tokenHeader.add(requestId);
    requests.set(requestId, {
      route,
      reviewedPrompt: route === 'inference' && carriesReviewedPrompt(request.postData)
    });
  });

  panel.on('Network.requestWillBeSentExtraInfo', ({ requestId, headers }) => {
    if (hasAppCheck(headers)) tokenHeader.add(requestId);
  });

  panel.on('Network.responseReceived', ({ requestId, response }) => {
    const request = requests.get(requestId);
    if (request) request.status = response.status;
  });
  await panel.command('Network.enable', { maxPostDataSize: 4_096 });

  async function explainRejections() {
    for (const [requestId, request] of requests) {
      if (request.status < 400 || !request.status) continue;
      try {
        const { body, base64Encoded } = await panel.command('Network.getResponseBody', { requestId });
        const { error } = JSON.parse(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body);
        const reasons = [error?.status, ...(error?.details ?? []).map(detail => detail.reason)]
          .filter(value => typeof value === 'string' && /^[A-Z0-9_]{1,80}$/.test(value));
        if (reasons.length) console.log(request.route + ' rejection codes: ' + [...new Set(reasons)].join(', '));
        if (/free tier is not available for this project/i.test(error?.message ?? '')) {
          console.log(request.route + ' rejection: Gemini API free tier unavailable for this project.');
        }
      } catch {
        // The response body may be unavailable after Chrome cancels the request.
      }
    }
  }

  function match(route) {
    return Array.from(requests, ([id, request]) => ({
      ...request,
      appCheck: tokenHeader.has(id)
    })).filter(request => request.route === route);
  }
  return { match, explainRejections };
}

async function availability(panel, english = true) {
  const options = english
    ? {
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }]
      }
    : {};
  const result = await panel.evaluate(`typeof globalThis.LanguageModel?.availability === 'function'
    ? LanguageModel.availability(${JSON.stringify(options)}).catch(() => 'availability check failed')
    : 'API unavailable'`);
  return readinessStates.includes(result) ? result : 'availability check failed';
}

async function diagnose() {
  await withChromeGuide(join(project, 'dist'), async ({ panel, version }) => {
    const defaultReadiness = await availability(panel, false);
    const englishReadiness = await availability(panel);
    console.log(version.product + ', default Prompt API: ' + defaultReadiness + '; English Prompt API: ' + englishReadiness);
    console.log('DIAGNOSTIC readiness only. No extension model preparation or Firebase inference invoked.');
  }, { profileDirectory: localProfile, allowComponentUpdates: true });
}

async function offerPrivateRegistration() {
  console.log('This isolated profile is kept for retries. Retrieve the SDK debug token from the side-panel DevTools console and register it privately in Firebase App Check.');
  console.log('Press Enter to close this profile, then rerun the cloud test. The runner does not read or print the token.');
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    await input.question('');
  } finally {
    input.close();
  }
}

function sourceFrom(status) {
  return status.match(/^Response source: (ON_DEVICE|IN_CLOUD)\./)?.[1];
}

async function runLive({ panel, page, version }) {
  const initialReadiness = await availability(panel);
  console.log(version.product + ', English Prompt API: ' + initialReadiness);
  if (mode === 'hybrid' && initialReadiness !== 'unavailable') {
    return notRun('A Chrome profile with an exposed Prompt API and an unavailable local model is required to prove automatic fallback.');
  }

  if (mode === 'local' && initialReadiness !== 'available') {
    const canDownload = initialReadiness === 'downloadable' || initialReadiness === 'downloading';
    if (!canDownload || !allowDownload) return notRun('English Prompt API is not ready. Use --allow-download for an eligible profile.');
  }

  const { match: network, explainRejections } = await captureNetwork(panel);
  let blockedRequests = 0;
  if (rehearsal) {
    panel.on('Fetch.requestPaused', ({ requestId }) => {
      blockedRequests++;
      panel.command('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    });
    await panel.command('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
  }

  if (library) await page.locator('a[href="/quickview/location/31"]').waitFor({ state: 'visible' });
  const status = () => panel.evaluate('document.querySelector("#ai-status").textContent');
  await panel.activate('#help');
  if (muni) {
    await until(() => panel.evaluate('!document.querySelector("#muni-choices").hidden'), 'Free Muni guide choices');
    await panel.activate('[name="apply-route"][value="online"]', 'Space');
    await panel.activate('[name="card-status"][value="unregistered"]', 'Space');
    await panel.activate('#muni-continue');
  }
  const readyCheck = muni ? 'Boolean(document.querySelector("#muni-highlight"))' : library
    ? 'document.querySelector("#status").textContent === "Open Quick View for Main Library."'
    : '!document.querySelector("#highlight").hidden';
  await until(() => panel.evaluate(readyCheck), 'active reviewed step');
  await panel.evaluate(`(() => {
    if (document.querySelector('#ai-options').hidden) throw new Error('Private Firebase build required');
    document.querySelector('#ai-tools').open = true;
    const modeControl = document.querySelector('#mode');
    modeControl.value = ${JSON.stringify(mode)};
    modeControl.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);

  if (mode === 'local') {
    const startedAt = Date.now();
    await panel.activate('#prepare');
    const readyStatus = await until(async () => {
      const value = await status();
      return /^On-device AI is (ready|unavailable)\b/.test(value) && value;
    }, 'local model preparation', allowDownload ? 1_800_000 : 10_000);
    console.log('Local preparation seconds: ' + Math.round((Date.now() - startedAt) / 1_000));
    if (!readyStatus.startsWith('On-device AI is ready')) {
      const cloudAttempts = network('inference').length;
      console.log('FAIL local model preparation. Cloud model requests: ' + cloudAttempts);
      process.exitCode = 1;
      return;
    }
    console.log('English Prompt API after preparation: ' + await availability(panel));
  } else {
    await panel.evaluate('document.querySelector("#consent").click()');
  }

  const startedAt = Date.now();
  await panel.activate(muni ? '#muni-explain' : '#explain');
  const result = await until(async () => {
    const value = await status();
    return /^(Response source:|AI is unavailable|AI took too long)/.test(value) && value;
  }, 'Firebase inference result', 35_000);
  const source = sourceFrom(result);
  const reviewedExplanation = Boolean(source) && await panel.evaluate('!document.querySelector("#explanation").hidden');
  if (source) console.log('Reviewed explanation shown: ' + reviewedExplanation);
  const cloud = network('inference');
  const exchanges = network('appCheck');
  console.log('Inference seconds: ' + ((Date.now() - startedAt) / 1_000).toFixed(2));

  if (mode === 'local') {
    const passed = source === 'ON_DEVICE' && (!muni || reviewedExplanation) &&
      cloud.length === 0 && exchanges.length === 0 && blockedRequests === 0;
    const label = rehearsal ? 'local-only rehearsal with synthetic project settings' : 'local-only';
    const firewall = rehearsal ? `; blocked extension HTTPS requests: ${blockedRequests}` : '';
    console.log(`${passed ? 'PASS' : 'FAIL'} ${label}. Source: ${source ?? 'none'}; cloud model requests: ${cloud.length}; App Check exchanges: ${exchanges.length}${firewall}`);
    if (!passed) process.exitCode = 1;
    return;
  }

  const exchangePassed = exchanges.some(({ status }) => status >= 200 && status < 300);
  const reviewedRequest = cloud.length === 1 && cloud[0].appCheck && cloud[0].reviewedPrompt;
  const modelPassed = reviewedRequest && cloud[0].status >= 200 && cloud[0].status < 300;
  const passed = source === 'IN_CLOUD' && exchangePassed && modelPassed && (!muni || reviewedExplanation);
  console.log(`${passed ? 'PASS' : 'FAIL'} ${mode === 'hybrid' ? 'automatic fallback' : 'cloud-only'}. Source: ${source ?? 'none'}; App Check exchange HTTP: ${exchanges.map(({ status }) => status ?? 'none').join(', ') || 'none'}; model HTTP: ${cloud.map(({ status }) => status ?? 'none').join(', ') || 'none'}; reviewed prompt and App Check header: ${reviewedRequest ? 'confirmed' : 'unconfirmed'}`);
  if (!passed) {
    process.exitCode = 1;
    await explainRejections();
    if (register && exchanges.some(({ status }) => status === 403) && process.stdin.isTTY) {
      await offerPrivateRegistration();
    }
  }
}

async function main() {
  if (argumentsList.length === 1 && argumentsList[0] === '--help') return usage();
  if (argumentsList.length === 1 && argumentsList[0] === '--diagnose') return diagnose();
  if (!validArguments) {
    usage();
    return notRun('Choose one explicit live inference mode.');
  }
  if (rehearsal) {
    console.log('Testing the actual on-device model with a temporary build, synthetic project settings and no extension HTTPS.');
    return withSyntheticBuild(extensionDir =>
      withChromeGuide(extensionDir, runLive, { profileDirectory: localProfile, allowComponentUpdates: true, pageUrl }));
  }
  if (!await hasPrivateConfig()) {
    return notRun('Configure the ignored firebase.local.json before running a live test.');
  }

  debugBuild();
  const debugDir = join(project, 'dist-debug');
  const panelBundle = await readFile(join(debugDir, 'panel.js'));
  const settings = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
  console.log('Private extension SHA-256 (all files): ' + await buildFingerprint(debugDir));
  console.log('Private build SHA-256 (panel.js): ' + createHash('sha256').update(panelBundle).digest('hex'));
  console.log('Firebase AI Logic ' + settings.dependencies['@firebase/ai'] +
    '; Firebase App Check ' + settings.dependencies['@firebase/app-check']);
  // This is a persistent test-only Chrome profile. It is neither the temporary
  // functional-test profile nor the developer's regular Chrome profile.
  const profileDirectory = mode === 'local' ? localProfile : join(profileRoot, 'chrome-cloud');
  await withChromeGuide(debugDir, runLive, { profileDirectory, allowComponentUpdates: mode === 'local', pageUrl });
}

main().catch(() => {
  console.error('FAIL Chrome verification could not finish. Check the build, Chrome, and the fixture server on port 4173.');
  process.exitCode = 1;
});
