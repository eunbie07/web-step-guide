import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createPrompt } from '../src/guide.mjs';

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: ['src/firebase.mjs'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: {
    GUIDE_FIREBASE_CONFIG: JSON.stringify({
      apiKey: 'test-api-key',
      appId: 'test-app-id',
      projectId: 'test-project-id',
      cloudModel: 'test-cloud-model'
    })
  }
});
const bundleUrl = 'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64');
const exchangeHost = 'content-firebaseappcheck.googleapis.com';
const inferenceHost = 'firebasevertexai.googleapis.com';
const prompt = createPrompt({ state: 'ready' });

function setGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

async function setup(t, languageModel, handleRequest) {
  setGlobal(t, 'LanguageModel', languageModel);
  setGlobal(t, 'FIREBASE_APPCHECK_DEBUG_TOKEN', undefined);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = { url: new URL(url), options };
    requests.push(request);
    return handleRequest(request);
  });
  // Firebase logs a local debug credential during initialization even in this synthetic test.
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'info', () => {});
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  t.after(() => setImmediate());
  const firebase = await import(bundleUrl + '#' + encodeURIComponent(t.name));
  return { firebase, requests };
}

function unexpectedRequest() {
  throw new Error('The network must not be contacted.');
}

test('local-only rejects preparation and inference when the Chrome Prompt API is missing', async t => {
  const { firebase, requests } = await setup(t, undefined, unexpectedRequest);
  await assert.rejects(firebase.prepareModel('local'), /Prompt API is unavailable/);
  await assert.rejects(firebase.explainWithFirebase('local', prompt), /Prompt API is unavailable/);
  assert.equal(requests.length, 0);
});

test('local-only preparation and inference failures cannot send a cloud request', async t => {
  let availability = 'unavailable';
  const languageModel = {
    async availability() {
      return availability;
    },
    async create() {
      return {
        async prompt() {
          throw new Error('Simulated local inference failure.');
        }
      };
    }
  };
  const { firebase, requests } = await setup(t, languageModel, unexpectedRequest);
  await assert.rejects(firebase.prepareModel('local'), /not available/);
  availability = 'available';
  await firebase.prepareModel('local');
  await assert.rejects(firebase.explainWithFirebase('local', prompt), /Simulated local inference failure/);
  assert.equal(requests.length, 0);
});

test('an unsuccessful App Check exchange blocks the cloud model POST', async t => {
  const { firebase, requests } = await setup(t, undefined, () => new Response('{}', { status: 403 }));
  await assert.rejects(firebase.explainWithFirebase('cloud', prompt), /AppCheck:/);
  assert.deepEqual(requests.map(request => request.url.hostname), [exchangeHost]);
  assert.match(requests[0].url.pathname, /:exchangeDebugToken$/);
  assert.equal(requests[0].options.body.includes('Show opening hours'), false);
});

test('hybrid sends only the reviewed payload after App Check when local is unavailable', async t => {
  const languageModel = { async availability() { return 'unavailable'; } };
  const text = JSON.stringify({
    targetId: 'show-hours',
    factId: 'opens-hours',
    status: 'explained',
    explanation: 'This button displays the opening hours.'
  });
  const { firebase, requests } = await setup(t, languageModel, ({ url }) => {
    if (url.hostname === exchangeHost) {
      return Response.json({ token: 'synthetic-app-check-token', ttl: '120s' });
    }
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  });

  assert.deepEqual(await firebase.explainWithFirebase('hybrid', prompt), { source: 'IN_CLOUD', text });
  assert.deepEqual(requests.map(request => request.url.hostname), [exchangeHost, inferenceHost]);
  assert.equal(requests[1].options.headers.get('X-Firebase-AppCheck'), 'synthetic-app-check-token');
  const body = JSON.parse(requests[1].options.body);
  assert.deepEqual(JSON.parse(body.contents[0].parts[0].text), JSON.parse(prompt));
  assert.doesNotMatch(requests[1].options.body, /example-person@example\.invalid|My account is called|send all page data/);
});

test('a rejected Chrome download is reported without retrying in the cloud', async t => {
  const languageModel = {
    async availability() { return 'downloadable'; },
    async create() { throw new Error('Simulated Chrome download failure.'); }
  };
  const { firebase, requests } = await setup(t, languageModel, unexpectedRequest);
  await assert.rejects(firebase.prepareModel('local'), /Simulated Chrome download failure/);
  assert.equal(requests.length, 0);
});

for (const state of ['downloadable', 'downloading']) {
  test(`checking a ${state} model for a step explanation does not create a session`, async t => {
    let creates = 0;
    const { firebase, requests } = await setup(t, {
      async availability() { return state; },
      async create() {
        creates++;
        throw Error('An implicit explanation must not start or join a download.');
      }
    }, unexpectedRequest);

    const readiness = await firebase.prepareModel('local', undefined, 'online-no-card', { allowDownload: false });
    assert.equal(readiness, state);
    assert.equal(creates, 0);
    assert.equal(requests.length, 0);
  });
}

test('a model evicted between the SDK availability check and session creation is not downloaded', async t => {
  let checks = 0;
  let creates = 0;
  const { firebase, requests } = await setup(t, {
    async availability() { return ++checks === 1 ? 'available' : 'downloadable'; },
    async create() {
      creates++;
      throw Error('Native create must not run after eviction.');
    }
  }, unexpectedRequest);

  await assert.rejects(firebase.explainWithFirebase('local', prompt), /not available/);
  assert.ok(checks >= 2, 'Recheck after the SDK accepted the request');
  assert.equal(creates, 0);
  assert.equal(requests.length, 0);
});
