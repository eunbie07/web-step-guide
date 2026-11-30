import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { practiceUrl } from '../src/guide.mjs';
import { until, withChromeGuide } from './chrome-harness.mjs';

const target = '[data-guide-target]';
const highlighted = '[data-web-step-highlight]';
const dist = fileURLToPath(new URL('../dist', import.meta.url));

await withChromeGuide(dist, async ({ panel, page, worker, context, version }) => {
  console.log('PASS ' + version.product + ' unpacked installation and native toolbar-action side panel');

  const availability = await panel.evaluate(`globalThis.LanguageModel
    ? LanguageModel.availability({
      expectedInputs: [{type: 'text', languages: ['en']}],
      expectedOutputs: [{type: 'text', languages: ['en']}]
    }).catch(error => error.name)
    : 'API unavailable'`);
  console.log('DIAGNOSTIC Chrome Prompt API English availability: ' + availability);
  const ready = 'Select “Show opening hours” on the practice page.';
  const unavailable = 'The practice step is unavailable.';
  const currentStatus = () => panel.evaluate('document.querySelector("#status").textContent');
  const status = async message => {
    try {
      await until(async () => (await currentStatus()).startsWith(message), message);
    } catch (error) {
      throw new Error(error.message + '. Panel displayed: ' + await currentStatus(), { cause: error });
    }
  };
  const count = (selector, number) =>
    until(async () => await page.locator(selector).count() === number, selector + ' count ' + number);
  const start = async () => {
    await panel.activate('#help');
    await status(ready);
  };
  const mark = async () => {
    await panel.activate('#highlight');
    await count(highlighted, 1);
    assert.equal(await page.locator(target).getAttribute('data-web-step-highlight'), '');
  };

  await panel.key('Tab', 9);
  assert.equal(await panel.evaluate('document.activeElement.id'), 'help');
  assert.equal(await panel.evaluate('document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineStyle !== "none"'), true);
  await panel.key('Enter', 13);
  await status(ready);
  assert.equal(await panel.evaluate('document.activeElement.id'), 'highlight');
  assert.equal(await panel.evaluate('document.querySelector("#ai-tools").hidden'), true);
  await panel.key('Enter', 13);
  await count(highlighted, 1);
  for (const control of ['stop', 'close']) {
    await panel.key('Tab', 9);
    assert.equal(await panel.evaluate('document.activeElement.id'), control);
  }
  await page.getByRole('button', { name: 'Show opening hours' }).click();
  await status('Done. The opening hours are visible');
  await count(highlighted, 0);
  assert.equal(await page.getByRole('status').isVisible(), true);
  console.log('PASS English help, visible keyboard focus, actual target emphasis, and confirmed completion');

  await page.reload();
  await start();
  await mark();
  await page.locator(target).evaluate(button => button.replaceWith(button.cloneNode(true)));
  await count(highlighted, 0);
  await page.locator(target).click();
  await status(ready);
  assert.equal(await page.locator('[data-guide-result]').isVisible(), false);
  await mark();
  await page.locator(target).evaluate(button => button.disabled = true);
  await status(unavailable);
  await count(highlighted, 0);
  console.log('PASS click without an expected result, target replacement, and disabled target');

  await page.reload();
  await start();
  await mark();
  await page.locator(target).evaluate(button => button.after(button.cloneNode(true)));
  await status(unavailable);
  await count(highlighted, 0);
  await page.reload();
  await start();
  await mark();
  await page.locator(target).evaluate(button => button.remove());
  await status(unavailable);
  await count(highlighted, 0);
  console.log('PASS duplicate or missing target and stale emphasis removal');

  await page.reload();
  await start();
  await mark();
  const second = await context.newPage();
  await second.goto(practiceUrl);
  await second.bringToFront();
  await status('Tab changed.');
  await count(highlighted, 0);
  await page.bringToFront();
  await start();
  await mark();
  await page.reload();
  await until(async () => /^(Page changed|Guide disconnected)/.test(await panel.evaluate('document.querySelector("#status").textContent')), 'document invalidation');
  await count(highlighted, 0);
  await start();
  await mark();
  await panel.activate('#stop');
  await status('Help ended.');
  await count(highlighted, 0);
  console.log('PASS tab switch, old document invalidation, and ending help');

  await start();
  await mark();
  await panel.key('Escape', 27);
  await until(async () => !(await worker.evaluate(() => chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }))).length,
    'Escape closes the native side panel');
  await count(highlighted, 0);
  console.log('PASS Escape closes native side panel and removes emphasis');

  const commands = await worker.evaluate(() => chrome.commands.getAll());
  assert.ok(commands.find(command => command.name === '_execute_action')?.shortcut,
    'Chrome must register the extension keyboard shortcut');
  const tabSession = await context.newCDPSession(page);
  const shortcut = { key: 'U', code: 'KeyU', windowsVirtualKeyCode: 85, modifiers: 9 };
  if (process.platform === 'darwin') shortcut.nativeVirtualKeyCode = 32;
  await tabSession.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...shortcut });
  await tabSession.send('Input.dispatchKeyEvent', { type: 'keyUp', ...shortcut });
  await until(async () => (await worker.evaluate(() =>
    chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }))).length, 'Alt+Shift+U opens the side panel');
  console.log('PASS registered browser keyboard shortcut opens the native side panel');
});
