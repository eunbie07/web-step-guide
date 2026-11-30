import {
  explainWithFirebase as explainOnDevice, inferMuniQuestionOnDevice, prepareModel
} from '../src/firebase.mjs';
import { createPrompt, parseExplanation } from '../src/guide.mjs';

export { inferMuniQuestionOnDevice, prepareModel };
export const firebaseConfigured = true;
export const cloudConfigured = true;

const frameUrl = new URL(GUIDE_REVIEW_FRAME);
const reviewSteps = [
  ['practice', null], ['sfpl', null], ['muni', 'online-card'],
  ['muni', 'online-no-card'], ['muni', 'paper']
];
const stepByPrompt = new Map(reviewSteps.map(([task, branch]) => [
  createPrompt({ task, branch: branch ?? undefined, state: 'ready' }), { task, branch }
]));

export async function explainWithFirebase(mode, prompt, { signal, branch } = {}) {
  if (mode === 'local') return explainOnDevice(mode, prompt, { signal, branch });
  signal?.throwIfAborted();
  const step = stepByPrompt.get(prompt);
  if (!step || step.branch !== (branch ?? null) || !['cloud', 'hybrid'].includes(mode)) {
    throw new Error('Choose a reviewed step.');
  }

  const id = crypto.randomUUID();
  const frame = document.createElement('iframe');
  frame.src = frameUrl.href;
  frame.title = 'App Check for AI explanations';
  frame.hidden = true;
  frame.tabIndex = -1;
  frame.sandbox = 'allow-scripts allow-same-origin';
  frame.allow = 'language-model';

  return new Promise((resolve, reject) => {
    function removeFrame() {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      window.removeEventListener('message', receive);
      frame.remove();
    }

    function fail(error = new Error('The reviewer AI explanation is unavailable.')) {
      removeFrame();
      reject(error);
    }

    function cancel() {
      frame.contentWindow?.postMessage({ kind: 'web-step-guide:cancel', id }, frameUrl.origin);
      fail(signal.reason);
    }

    function receive(event) {
      if (event.origin !== frameUrl.origin || event.source !== frame.contentWindow ||
          event.data?.kind !== 'web-step-guide:result' || event.data.id !== id) return;
      const { result } = event.data;
      if (!result || (result.source !== 'IN_CLOUD' && !(mode === 'hybrid' && result.source === 'ON_DEVICE')) ||
          !parseExplanation(result.text, step.task, step.branch ?? undefined)) return fail();
      removeFrame();
      resolve({ source: result.source, text: result.text });
    }

    const timeout = setTimeout(fail, 28_000);
    signal?.addEventListener('abort', cancel, { once: true });
    window.addEventListener('message', receive);
    frame.addEventListener('load', () => {
      frame.contentWindow?.postMessage({ kind: 'web-step-guide:explain', id, mode, ...step }, frameUrl.origin);
    }, { once: true });
    frame.addEventListener('error', () => fail(), { once: true });
    document.body.append(frame);
  });
}
