import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { until, withChromeGuide } from './chrome-harness.mjs';

const pageUrl = 'https://sfpl.org/locations';
const dist = fileURLToPath(new URL('../dist', import.meta.url));
const target = 'a.use-ajax[data-dialog-type="modal"][href="/quickview/location/31"]';
const emphasis = '[data-web-step-highlight]';
const ready = 'Open Quick View for Main Library.';

await withChromeGuide(dist, async ({ page, panel, version }) => {
  const currentUrl = new URL(page.url());
  assert.equal(currentUrl.origin, new URL(pageUrl).origin);
  assert.match(currentUrl.pathname, /^\/locations\/?$/);

  const quickView = page.locator(target);
  const modal = page.locator('#drupal-modal');
  const status = () => panel.evaluate('document.querySelector("#status").textContent');
  const expectStatus = async (check, label) => {
    try {
      await until(async () => check(await status()), label);
    } catch (error) {
      throw new Error(error.message + '. Panel displayed: ' + await status(), { cause: error });
    }
  };
  await page.waitForLoadState('load', { timeout: 20_000 });
  await quickView.waitFor({ state: 'visible', timeout: 15_000 });
  assert.equal(await quickView.count(), 1);
  assert.equal(await modal.isVisible(), false, 'The real page must begin with Quick View closed');

  await panel.activate('#help');
  await expectStatus(value => value.startsWith(ready), ready);
  await until(() => panel.evaluate('document.activeElement.id === "library-highlight"'), 'keyboard focus on the A2UI button');
  await panel.key('Enter', 13);
  await until(async () => await page.locator(emphasis).count() === 1, 'exactly one highlighted element');
  assert.equal(await quickView.getAttribute('data-web-step-highlight'), '');
  assert.ok(await quickView.evaluate(element => {
    const style = getComputedStyle(element);
    return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 3;
  }), 'The selected Quick View link must have a visible outline');
  assert.equal(await modal.isVisible(), false, 'Highlighting must leave the real page unchanged');
  assert.ok((await status()).startsWith(ready), 'Completion requires the user to open the library dialog');

  await quickView.click();
  await modal.waitFor({ state: 'visible', timeout: 20_000 });
  assert.equal(await modal.getByRole('heading', { level: 2, name: 'Main Library', exact: true }).count(), 1);
  const saturday = modal.locator('.office-hours__item').filter({ hasText: /^\s*Sat\b/ });
  assert.equal(await saturday.count(), 1);
  const slot = saturday.locator('.office-hours__item-slots');
  await slot.waitFor({ state: 'visible' });
  const displayedHours = (await slot.innerText()).replace(/\s+/g, ' ').trim();
  assert.ok(displayedHours, 'The public page must display Saturday hours');
  const done = 'Saturday hours for Main Library: ' + displayedHours;
  await expectStatus(value => value.startsWith(done), done);
  await until(() => panel.evaluate('document.querySelector("a2ui-surface guide-library-hours #hours")?.textContent')
    .then(hours => hours === displayedHours), 'A2UI result renders the verified hours');
  await until(async () => await page.locator(emphasis).count() === 0, 'confirmed result clears the highlight');

  await page.locator('.ui-dialog').filter({ has: modal }).getByRole('button', { name: 'Close', exact: true }).click();
  await modal.waitFor({ state: 'hidden' });
  await expectStatus(value => value.startsWith(ready), 'confirmation is cleared after the result closes');
  await until(() => panel.evaluate('!document.querySelector("#hours-result")'), 'A2UI hours card is removed');

  const anotherBranch = page.locator('a.use-ajax[data-dialog-type="modal"][href^="/quickview/location/"]:not([href="/quickview/location/31"]):visible').first();
  await anotherBranch.click();
  await modal.waitFor({ state: 'visible', timeout: 20_000 });
  assert.equal(await modal.getByRole('heading', { level: 2, name: 'Main Library', exact: true }).count(), 0);
  await expectStatus(value => value.startsWith('Main Library hours could not be confirmed.'),
    'a different branch does not satisfy the task');
  assert.equal(await page.locator(emphasis).count(), 0);

  console.log('PASS ' + version.product + ' native side panel on ' + currentUrl.origin + currentUrl.pathname);
  console.log('PASS exact Main Library highlight, manual Quick View click, displayed Saturday hours (' +
    displayedHours + '), and closed-dialog recovery.');
  console.log('PASS another branch dialog cannot complete the Main Library task.');
}, { pageUrl });
