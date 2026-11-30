import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { muniUrl } from '../src/guide.mjs';
import { until, withChromeGuide } from './chrome-harness.mjs';
import { withSyntheticBuild } from './firebase-test-build.mjs';

const hosted = process.argv[2] === '--hosted-zip';
const packaged = hosted || process.argv[2] === '--review-zip';
const reviewZip = packaged ? process.argv[3] : undefined;
if (packaged && !reviewZip) throw new Error('Pass the path to the reviewer ZIP.');
const live = Boolean(reviewZip) || process.argv[2] === '--live';
const canary = 'fictional-observation-purple-taxi';
const uncertainCardQuestion = 'I have a blue Clipper card and want to apply online. Is it the right card?';
const options = live
  ? { pageUrl: muniUrl, allowComponentUpdates: true, profileDirectory: join(homedir(), '.local', 'state', 'web-step-guide', 'chrome-local') }
  : { pageUrl: muniUrl };

async function verify(extensionDir) {
  return withChromeGuide(extensionDir, async ({ panel, page, version }) => {
    await page.waitForLoadState('load', { timeout: 20_000 });
    await page.getByRole('heading', { name: 'Free Muni for Seniors (ages 65+)', level: 1 }).waitFor();
    if (reviewZip) {
      assert.equal(await panel.evaluate('document.querySelector("#cloud-options").hidden'), !hosted);
      assert.equal(await panel.evaluate('Boolean(chrome.runtime.getManifest().host_permissions?.length)'), false);
      const violation = await panel.evaluate(`new Promise(resolve => {
        window.addEventListener('securitypolicyviolation', event => resolve(event.effectiveDirective), { once: true });
        setTimeout(() => resolve(null), 1500);
        fetch('https://example.invalid/').catch(() => {});
      })`);
      assert.equal(violation, 'connect-src');
      await panel.activate('#ai-tools summary');
      await panel.activate('#prepare');
      await until(() => panel.evaluate('document.querySelector("#ai-status").textContent === "On-device AI is ready."'),
        'reviewer on-device model readiness', 30_000);
      await panel.activate('#ai-tools summary');
    }
    const network = [];
    const consoleMessages = [];
    panel.on('Runtime.consoleAPICalled', event => consoleMessages.push(JSON.stringify(event.args)));
    panel.on('Fetch.requestPaused', ({ requestId, request }) => {
      network.push(request.url);
      panel.command('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    });
    await panel.command('Runtime.enable');
    await panel.command('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });

    if (!live) {
      await panel.evaluate(`void Object.defineProperty(globalThis, 'LanguageModel', {
        configurable: true,
        value: {
          availability: async () => globalThis.testQuestionReadiness ?? 'available',
          create: async () => ({
            prompt: async (messages, { signal }) => {
              const serialized = JSON.stringify(messages);
              if (serialized.includes('stale question')) {
                return new Promise((resolve, reject) => {
                  signal.addEventListener('abort', () => reject(new Error('Test question aborted')), { once: true });
                  globalThis.finishStaleQuestion = () => resolve('{"suggestion":"paper"}');
                });
              }
              if (serialized.includes(${JSON.stringify(uncertainCardQuestion)})) return '{"suggestion":"clarify-card"}';
              if (!serialized.includes(${JSON.stringify(canary)})) throw new Error('Test prompt missing');
              return '{"suggestion":"online-no-card"}';
            }
          })
        }
      })`);
    }

    const status = () => panel.evaluate('document.querySelector("#muni-question-status").textContent');
    async function ask(question) {
      await panel.evaluate(`(() => {
        const field = document.querySelector('#muni-question');
        field.value = ${JSON.stringify(question)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await panel.activate('#muni-suggest');
      assert.equal(await panel.evaluate('document.querySelector("#muni-question").value'), '');
    }

    await panel.activate('#help');
    try {
      await until(() => panel.evaluate('!document.querySelector("#muni-choices").hidden'), 'verified public page');
    } catch (error) {
      const note = await panel.evaluate('document.querySelector("#status").textContent');
      throw new Error(error.message + '. Panel displayed: ' + note, { cause: error });
    }
    if (!live) await panel.evaluate(`(() => {
      const mode = document.querySelector('#mode');
      mode.value = 'cloud';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#consent').click();
    })()`);
    await panel.activate('#muni-question-tools summary');
    const question = 'I would like to apply online, but I only have a regular Clipper card. ' + canary;
    const started = Date.now();
    await ask(question);
    await until(async () => (await status()).startsWith('Suggested choice: Online without'), 'the no-card suggestion', 30_000);
    const seconds = ((Date.now() - started) / 1000).toFixed(2);
    assert.equal(await panel.evaluate('document.querySelector("#muni-choices").elements["apply-route"].value'), '');
    assert.equal(await page.locator('[data-web-step-highlight]').count(), 0);

    await panel.activate('#muni-use-suggestion');
    assert.equal(await panel.evaluate('document.querySelector("#muni-choices").elements["card-status"].value'), 'unregistered');
    assert.equal(await panel.evaluate('document.activeElement.id'), 'muni-continue');
    assert.equal(await page.locator('[data-web-step-highlight]').count(), 0);
    await panel.activate('#muni-continue');
    if (reviewZip) {
      await panel.activate('#muni-explain');
      await until(() => panel.evaluate('document.querySelector("#ai-status").textContent === "Response source: ON_DEVICE."'),
        'validated on-device step explanation', 35_000);
      const explanation = await panel.evaluate('document.querySelector("#explanation").textContent');
      assert.match(explanation, /age/i);
    }
    await panel.activate('#muni-highlight');
    await until(async () => await page.locator('[data-web-step-highlight]').count() === 2, 'verified branch evidence');
    await panel.activate('#muni-check');
    await until(() => panel.evaluate('Boolean(document.querySelector("guide-muni-result #muni-preparation"))'), 'verified preparation');

    await panel.activate('#muni-change');
    await panel.activate('#muni-question-tools summary');
    if (live) {
      await ask('I would rather print the form and mail it because uploading a document is hard.');
      await until(async () => (await status()).startsWith('Suggested choice: By mail or drop-off'), 'the paper suggestion', 30_000);
    }
    const choices = () => panel.evaluate(`(() => {
      const form = document.querySelector('#muni-choices');
      return { route: form.elements['apply-route'].value, card: form.elements['card-status'].value };
    })()`);
    await panel.activate('[name="apply-route"][value="paper"]', 'Space');
    const previousChoices = await choices();
    await ask(uncertainCardQuestion);
    await until(async () => (await status()).startsWith('Check whether you have a Senior Clipper card'),
      'the ambiguous-card clarification', 30_000);
    assert.deepEqual(await choices(), previousChoices);
    assert.equal(await panel.evaluate('document.querySelector("#muni-use-suggestion").hidden'), true);
    assert.equal(await page.locator('[data-web-step-highlight]').count(), 0);
    await panel.key('Tab', 9);
    assert.equal(await panel.evaluate('document.activeElement.id'), 'muni-review-card');
    await panel.key('Enter', 13);
    assert.deepEqual(await choices(), { route: 'online', card: 'unknown' });
    assert.equal(await panel.evaluate(`(() => {
      const focused = document.activeElement;
      const tip = document.querySelector('#muni-card-tip');
      return focused.value === 'unknown' && focused.matches(':focus-visible') &&
        focused.getAttribute('aria-describedby') === tip.id && !tip.hidden &&
        /automatically registers Senior cards/.test(tip.textContent) &&
        document.querySelector('#muni-continue').disabled;
    })()`), true);
    assert.equal(await page.locator('[data-web-step-highlight]').count(), 0);
    await panel.activate('[name="card-status"][value="unregistered"]', 'Space');
    await panel.activate('#muni-continue');
    await panel.activate('#muni-highlight');
    await until(async () => await page.locator('[data-web-step-highlight]').count() === 2, 'confirmed no-card evidence');
    await panel.activate('#muni-check');
    await until(() => panel.evaluate('document.querySelector("#muni-preparation")?.textContent.includes("shows your age")'),
      'verified proof-of-age preparation');

    if (!live) {
      await panel.activate('#muni-change');
      await panel.activate('#muni-question-tools summary');
      await panel.evaluate('globalThis.testQuestionReadiness = "unavailable"');
      await ask(question);
      await until(async () => (await status()) === 'No AI suggestion.', 'usable manual path');
      assert.equal(await panel.evaluate('document.querySelector("#muni-continue").disabled'), false);
      const beforeRecovery = await choices();
      await panel.key('Tab', 9);
      assert.equal(await panel.evaluate('document.activeElement.id'), 'muni-manual-choices');
      await panel.key('Enter', 13);
      assert.deepEqual(await choices(), beforeRecovery);
      assert.equal(await panel.evaluate('document.activeElement.name'), 'apply-route');
      assert.equal(await panel.evaluate('document.activeElement.checked'), true);
      await panel.activate('#muni-question-tools summary');
      await panel.evaluate('globalThis.testQuestionReadiness = "available"');
      await ask('This is a stale question.');
      await until(() => panel.evaluate('typeof globalThis.finishStaleQuestion === "function"'), 'waiting for local model');
      await panel.activate('#muni-continue');
      await panel.evaluate('globalThis.finishStaleQuestion()');
      await panel.activate('#muni-highlight');
      assert.equal(await panel.evaluate('document.querySelector("#muni-use-suggestion").hidden'), true);
    }
    assert.deepEqual(network, []);
    assert.equal(consoleMessages.some(message => message.includes(canary)), false);
    assert.equal(page.url(), muniUrl);
    console.log('PASS ' + version.product + ', ' + (live ? 'actual on-device' : 'intercepted on-device') +
      ' Free Muni suggestion in ' + seconds + ' seconds. Extension HTTPS requests: 0.');
    console.log('PASS suggestion requires user acceptance, then GuideCheck verifies the official evidence.');
    console.log('PASS card clarification leaves application unconfirmed until the person chooses and verifies the official evidence.');
    if (live) console.log('PASS actual paper suggestion and ambiguous-card clarification.');
    else console.log('PASS local question remains private with cloud mode enabled, when the model is unavailable, and on cancellation.');
    if (reviewZip) console.log('PASS reviewer ZIP prepared the model, displayed an ON_DEVICE step explanation, and blocked a CSP test connection.');
  }, options);
}

if (reviewZip) {
  const packageDir = await mkdtemp(join(tmpdir(), 'web-step-guide-review-'));
  try {
    execFileSync('unzip', ['-q', reviewZip, '-d', packageDir]);
    await verify(join(packageDir, 'web-step-guide'));
  } finally {
    await rm(packageDir, { recursive: true, force: true });
  }
} else if (live) await verify(fileURLToPath(new URL('../dist-debug', import.meta.url)));
else await withSyntheticBuild(verify);
