import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } from '@firebase/ai';
import { initializeApp } from '@firebase/app';
import { CustomProvider, initializeAppCheck } from '@firebase/app-check';
import { explanationSchema, muniExplanationSchema } from './guide.mjs';
import { muniQuestionSchema } from './muni-question.mjs';

const config = typeof GUIDE_FIREBASE_CONFIG === 'undefined' ? null : GUIDE_FIREBASE_CONFIG;
const localReview = typeof GUIDE_LOCAL_REVIEW !== 'undefined' && GUIDE_LOCAL_REVIEW;
export const cloudConfigured = config !== null;
export const firebaseConfigured = cloudConfigured || localReview;

const onDeviceOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }]
};
const modes = new Map([
  ['local', InferenceMode.ONLY_ON_DEVICE],
  ['cloud', InferenceMode.ONLY_IN_CLOUD],
  ['hybrid', InferenceMode.PREFER_ON_DEVICE]
]);
const models = new Map();
let ai;

function createAI() {
  if (localReview) {
    // SDK 3.1 requires nonempty app metadata when it constructs the model.
    // These values identify no project. The reviewer manifest blocks network connections.
    return getAI(initializeApp({
      apiKey: 'on-device-only', appId: 'on-device-only', projectId: 'on-device-only'
    }, { name: 'web-step-guide-local-review' }));
  }
  const { cloudModel, ...firebaseOptions } = config;
  const app = initializeApp(firebaseOptions, { name: 'web-step-guide-debug' });
  globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  initializeAppCheck(app, {
    // The debug SDK performs the real token exchange. No other provider can issue a token.
    provider: new CustomProvider({
      async getToken() {
        throw new Error('The Firebase App Check debug provider is required.');
      }
    }),
    isTokenAutoRefreshEnabled: false
  });
  // Exchange errors reject the request before the SDK sends the model prompt.
  return getAI(app, {
    backend: new GoogleAIBackend(),
    useLimitedUseAppCheckTokens: true
  });
}

function getModel(mode, branch) {
  if (!firebaseConfigured || !modes.has(mode) || (mode !== 'local' && !cloudConfigured)) {
    throw new Error('Firebase mode is unavailable.');
  }
  // Firebase AI 3.1 drops its Chrome adapter when the Prompt API is absent. Its
  // generic dispatcher otherwise sends the request to cloud even in device-only mode.
  if (mode === 'local' && typeof globalThis.LanguageModel?.availability !== 'function') {
    throw new Error('The on-device Prompt API is unavailable.');
  }

  const key = branch ? mode + ':' + branch : mode;
  if (!models.has(key)) {
    const schema = branch ? muniExplanationSchema(branch) : explanationSchema;
    ai ??= createAI();
    const model = getGenerativeModel(ai, {
      mode: modes.get(mode),
      onDeviceParams: {
        createOptions: onDeviceOptions,
        promptOptions: { responseConstraint: schema }
      },
      inCloudParams: config && {
        model: config.cloudModel,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: schema
        }
      }
    });
    if (mode === 'local') requireLocalAdapter(model);
    models.set(key, model);
  }
  return models.get(key);
}

function requireLocalAdapter(model) {
  // The pinned SDK dispatches to cloud when it cannot construct a Chrome adapter.
  if (model.chromeAdapter?.mode !== InferenceMode.ONLY_ON_DEVICE) {
    throw new Error('The local Firebase adapter is unavailable.');
  }
}

export async function prepareModel(mode, onProgress, branch) {
  if (mode !== 'local' && mode !== 'hybrid') throw new Error('Choose an on-device mode first.');
  const model = getModel('local', branch);
  const languageModel = globalThis.LanguageModel;
  const availability = await languageModel.availability(onDeviceOptions);
  if (availability === 'downloadable' || availability === 'downloading') {
    // Await Chrome's download directly. The pinned SDK can lose its in-flight
    // promise when a download rejects before initializeDeviceModel awaits it.
    const session = await languageModel.create({
      ...onDeviceOptions,
      monitor(monitor) {
        monitor.addEventListener('downloadprogress', event => onProgress?.(event.loaded));
      }
    });
    session.destroy();
  }
  if (await languageModel.availability(onDeviceOptions) !== 'available') {
    throw new Error('The on-device model is not available.');
  }
  await model.initializeDeviceModel();
}

export async function explainWithFirebase(mode, prompt, { signal, branch } = {}) {
  const { response } = await getModel(mode, branch).generateContent(prompt, { signal, timeout: 30_000 });
  if (response.inferenceSource === InferenceSource.ON_DEVICE && mode !== 'cloud') {
    return { source: 'ON_DEVICE', text: response.text() };
  }
  if (response.inferenceSource === InferenceSource.IN_CLOUD && mode !== 'local') {
    return { source: 'IN_CLOUD', text: response.text() };
  }
  throw new Error('Firebase returned an unexpected inference source.');
}

export async function inferMuniQuestionOnDevice(prompt, { signal } = {}) {
  const languageModel = globalThis.LanguageModel;
  if (!firebaseConfigured || typeof languageModel?.availability !== 'function' || typeof languageModel.create !== 'function' ||
      await languageModel.availability(onDeviceOptions) !== 'available' || globalThis.LanguageModel !== languageModel) {
    throw new Error('The on-device model is unavailable.');
  }
  signal?.throwIfAborted();
  ai ??= createAI();
  const model = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: { ...onDeviceOptions, signal },
      promptOptions: { responseConstraint: muniQuestionSchema, signal }
    }
  });
  requireLocalAdapter(model);
  await model.initializeDeviceModel();
  signal?.throwIfAborted();
  const { response } = await model.generateContent(prompt, { signal, timeout: 30_000 });
  if (response.inferenceSource !== InferenceSource.ON_DEVICE) {
    throw new Error('Firebase returned an unexpected inference source.');
  }
  return response.text();
}
