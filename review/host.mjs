import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } from '@firebase/ai';
import { initializeApp, setLogLevel } from '@firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from '@firebase/app-check';
import { createPrompt, explanationSchema, getMuniBranch, muniExplanationSchema, parseExplanation } from '../src/guide.mjs';

const config = globalThis.webStepGuideReviewerConfig;
const parentOrigin = typeof GUIDE_HOST_PARENT === 'undefined' ? null : GUIDE_HOST_PARENT;
const extensionOrigin = /^chrome-extension:\/\/[a-p]{32}$/;
const requestId = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const timeout = 30_000;
const tasks = new Set(['practice', 'sfpl', 'muni']);
const modes = new Map([
  ['cloud', InferenceMode.ONLY_IN_CLOUD],
  ['hybrid', InferenceMode.PREFER_ON_DEVICE]
]);

let installed = false;
let ai;

function getHostedAI() {
  if (globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN) throw new Error('Production App Check is required.');
  if (!ai) {
    const { apiKey, appId, projectId, siteKey } = config ?? {};
    if (![apiKey, appId, projectId, siteKey, config?.cloudModel].every(value => typeof value === 'string' && value.trim())) {
      throw new Error('Hosted Firebase is unavailable.');
    }
    setLogLevel('silent');
    const app = initializeApp({ apiKey, appId, projectId }, {
      name: 'web-step-guide-host',
      automaticDataCollectionEnabled: false
    });
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: false
    });
    ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
  }
  return ai;
}

async function explain({ mode, task, branch }, signal) {
  const schema = task === 'muni' ? muniExplanationSchema(branch) : explanationSchema;
  const prompt = createPrompt({ state: 'ready', task, branch });
  const model = getGenerativeModel(getHostedAI(), {
    mode: modes.get(mode),
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
        signal
      },
      promptOptions: { responseConstraint: schema, signal }
    },
    inCloudParams: {
      model: config.cloudModel,
      generationConfig: { responseMimeType: 'application/json', responseSchema: schema }
    }
  });
  const { response } = await model.generateContent(prompt, { signal, timeout });
  const text = response.text();
  if (!parseExplanation(text, task, branch)) return null;
  if (response.inferenceSource === InferenceSource.IN_CLOUD) return { source: 'IN_CLOUD', text };
  if (mode === 'hybrid' && response.inferenceSource === InferenceSource.ON_DEVICE) return { source: 'ON_DEVICE', text };
  return null;
}

export function installHost() {
  if (installed || typeof window === 'undefined' || window.parent === window || !extensionOrigin.test(parentOrigin)) return;
  installed = true;
  const parent = window.parent;
  let active;

  function reply(id, result) {
    parent.postMessage({ kind: 'web-step-guide:result', id, result }, parentOrigin);
  }

  window.addEventListener('message', async event => {
    if (event.origin !== parentOrigin || event.source !== parent) return;
    const message = event.data;
    if (!message || typeof message !== 'object' || typeof message.id !== 'string' || !requestId.test(message.id)) return;
    const { kind, id, mode, task, branch } = message;
    if (kind === 'web-step-guide:cancel') {
      if (Object.keys(message).length === 2 && id === active?.id) active.controller.abort();
      return;
    }
    if (kind !== 'web-step-guide:explain' || id === active?.id) return;
    if (active || Object.keys(message).length !== 5 || !modes.has(mode) || !tasks.has(task) ||
        (task === 'muni' ? !getMuniBranch(branch) : branch !== null)) {
      reply(id, null);
      return;
    }

    const controller = new AbortController();
    active = { id, controller };
    const deadline = setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      reply(id, null);
    }, timeout);
    let result = null;
    try {
      result = await explain({ mode, task, branch }, controller.signal);
    } catch {
      // Attestation and inference failures provide no explanation.
    } finally {
      clearTimeout(deadline);
      // Keep the slot until the inference settles, including for canceled requests.
      active = undefined;
      if (!controller.signal.aborted) reply(id, result);
      controller.abort();
    }
  });
}

installHost();
