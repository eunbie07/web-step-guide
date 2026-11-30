import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { muniUrl, taskForUrl } from '../src/guide.mjs';
import { until, withChromeGuide } from './chrome-harness.mjs';

const dist = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../dist', import.meta.url));
const emphasis = '[data-web-step-highlight]';
const onlineForm = 'https://sfmta.tfaforms.net/94';
const paperForm = 'https://www.sfmta.com/media/41512/download?inline';
const unavailable = 'The official instructions could not be confirmed.';

await withChromeGuide(dist, async ({ page, panel, context, version }) => {
  assert.equal(taskForUrl(page.url()), 'muni');
  await page.getByRole('heading', { name: 'Free Muni for Seniors (ages 65+)', level: 1 }).waitFor();
  const openedTabs = [];
  const navigations = [];
  context.on('page', tab => openedTabs.push(tab));
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) navigations.push(frame.url());
  });

  const status = () => panel.evaluate('document.querySelector("#status").textContent');
  async function expectStatus(prefix) {
    try {
      await until(async () => (await status()).startsWith(prefix), prefix);
    } catch (error) {
      throw new Error(error.message + '. Panel displayed: ' + await status(), { cause: error });
    }
  }
  const choose = (field, value) => panel.activate(`input[name="${field}"][value="${value}"]`, 'Space');
  const shown = selector => panel.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)})?.getClientRects().length)`);
  const highlightedCount = () => page.locator(emphasis).count();
  const start = 'Choose how you want to apply.';
  const done = 'Confirmed on the official page.';

  async function checkReadingSize(selectors) {
    const sizes = await panel.evaluate(`Object.fromEntries(${JSON.stringify(selectors)}.map(selector => {
      const element = document.querySelector(selector);
      return [selector, element?.getClientRects().length ? parseFloat(getComputedStyle(element).fontSize) : 0];
    }))`);
    for (const [selector, size] of Object.entries(sizes)) {
      assert.ok(size >= 18, `${selector} should display at least 18 CSS pixels in the default Chrome profile, measured ${size}`);
    }
  }

  async function checkHighlights(evidence, link) {
    await until(async () => await highlightedCount() === 2, 'exactly the source and official route highlighted');
    const [source, target] = await page.locator(emphasis).evaluateAll(nodes => nodes.map(node => ({
      text: node.innerText,
      href: node.href,
      outline: parseFloat(getComputedStyle(node).outlineWidth)
    })));
    assert.match(source.text, evidence);
    assert.equal(target.href, link);
    assert.ok(source.outline >= 3 && target.outline >= 3, 'Both highlights must be visible');
  }

  async function checkResult(preparation, route) {
    await panel.activate('#muni-check');
    await expectStatus(done);
    await until(() => shown('a2ui-surface guide-muni-result #muni-preparation'), 'A2UI preparation result');
    await until(() => panel.evaluate('document.activeElement.id === "muni-result-title"'), 'focus moves to the preparation heading');
    await checkReadingSize(['#muni-result-title', '#muni-preparation', '#muni-route']);
    const viewport = await panel.evaluate(`(() => {
      const heading = document.activeElement.getBoundingClientRect();
      const preparation = document.querySelector('#muni-preparation').getBoundingClientRect();
      const root = document.documentElement;
      return { headingTop: heading.top, preparationBottom: preparation.bottom,
        height: innerHeight, width: root.clientWidth, scrollWidth: root.scrollWidth };
    })()`);
    assert.ok(viewport.headingTop >= 0 && viewport.preparationBottom <= viewport.height && viewport.scrollWidth === viewport.width,
      'The result must fit the narrow viewport without horizontal scrolling: ' + JSON.stringify(viewport));
    assert.match(await panel.evaluate('document.querySelector("#muni-preparation").textContent'), preparation);
    assert.equal(await panel.evaluate('document.querySelector("#muni-route").textContent'), route);
    const { nodes } = await panel.command('Accessibility.getFullAXTree');
    assert.ok(nodes.some(node => !node.ignored && node.role?.value === 'heading' && node.name?.value === 'What to prepare'));
    assert.ok(nodes.some(node => !node.ignored && node.role?.value === 'StaticText' && preparation.test(node.name?.value ?? '')));
    await until(async () => await highlightedCount() === 0, 'confirmed result clears the highlights');
  }

  await panel.command('Emulation.setDeviceMetricsOverride', { width: 320, height: 256, deviceScaleFactor: 1, mobile: false });
  await panel.activate('#help');
  await expectStatus(start);
  await until(() => panel.evaluate('document.activeElement.name === "apply-route" && document.activeElement.value === "online"'),
    'keyboard focus on the first application route');
  assert.equal(await panel.evaluate('document.activeElement.matches(":focus-visible")'), true);
  await panel.key(' ', 32);
  await until(() => shown('#muni-card'), 'card question for online application');
  await checkReadingSize(['#status', '#muni-choices legend', '#muni-card label', '#muni-continue']);
  await choose('card-status', 'unknown');
  await until(() => shown('#muni-card-tip'), 'clarification for an uncertain card');
  assert.equal(await panel.evaluate('document.querySelector("#muni-continue").disabled'), true);
  assert.equal(await shown('#muni-result'), false);

  await choose('card-status', 'unregistered');
  await panel.activate('#muni-continue');
  await expectStatus('Find the instruction for people without a registered Senior Clipper card.');
  await until(() => panel.evaluate('document.activeElement.id === "muni-highlight"'), 'keyboard focus on the A2UI highlight action');
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await panel.activate('#muni-check');
  await until(() => shown('#muni-feedback'), 'recovery when the checked evidence is off-screen');
  assert.match(await panel.evaluate('document.querySelector("#muni-feedback").textContent'), /Show me where/);
  assert.equal(await shown('#muni-result'), false);
  await panel.activate('#muni-highlight');
  await checkHighlights(/proof of age document/, onlineForm);
  assert.equal(await shown('#muni-feedback'), false);
  await panel.evaluate('window.previousMuniCheck = document.querySelector("#muni-check")');
  await checkResult(/document that shows your age/, 'Apply online now');

  await panel.activate('#muni-change');
  await expectStatus(start);
  await choose('card-status', 'registered');
  await panel.activate('#muni-continue');
  await expectStatus('Find the instruction for people with a registered Senior Clipper card.');
  await panel.activate('#muni-highlight');
  await checkHighlights(/registered Senior Clipper card.+serial number/, onlineForm);
  await panel.evaluate('window.previousMuniCheck.click()');
  await panel.activate('#muni-highlight');
  await checkHighlights(/registered Senior Clipper card.+serial number/, onlineForm);
  assert.equal(await shown('#muni-result'), false, 'A detached action cannot complete a newer choice');
  await checkResult(/serial number of your registered Senior Clipper card/, 'Apply online now');

  await panel.activate('#muni-change');
  await expectStatus(start);
  await choose('apply-route', 'paper');
  assert.equal(await shown('#muni-card'), false, 'Paper does not ask for card status');
  await panel.activate('#muni-continue');
  await expectStatus('Find the paper application under Apply by Mail or Drop-off.');
  await panel.activate('#muni-highlight');
  await checkHighlights(/print and submit a paper application/, paperForm);

  const paperLink = page.locator('main#main a[href="/media/41512/download?inline"]');
  await paperLink.evaluate(link => {
    const clone = link.cloneNode(true);
    clone.id = 'guide-test-duplicate';
    link.after(clone);
  });
  await expectStatus(unavailable);
  assert.equal(await shown('#muni-check'), false);
  await until(async () => await highlightedCount() === 0, 'ambiguous official route clears the highlights');
  await page.locator('#guide-test-duplicate').evaluate(link => link.remove());
  await expectStatus('Find the paper application under Apply by Mail or Drop-off.');
  await panel.activate('#muni-highlight');
  await checkHighlights(/print and submit a paper application/, paperForm);
  await checkResult(/printed copy of the official application form/, 'Apply by Mail or Drop-off');

  // A completed card also becomes invalid if the checked page evidence changes.
  await paperLink.evaluate(link => link.setAttribute('aria-disabled', 'true'));
  await expectStatus(unavailable);
  assert.equal(await shown('#muni-result'), false);
  assert.equal(await highlightedCount(), 0);
  assert.equal(taskForUrl(page.url()), 'muni');
  assert.deepEqual(context.pages(), [page], 'The extension must stop before opening any form');
  assert.equal(openedTabs.length, 0, 'The extension must never open another tab');
  assert.deepEqual(navigations, [], 'The extension must leave the official information page in place');

  console.log('PASS ' + version.product + ' native side panel on the official Free Muni page');
  console.log('PASS keyboard focus, uncertain card recovery, three branches and exact source highlights');
  console.log('PASS preparation heading and text stay visible after completion at 320 × 256 CSS pixels');
  console.log('PASS off-screen recovery, stale action rejection, duplicate and disabled route invalidation');
  console.log('PASS no hosted form or PDF opened');
}, { pageUrl: muniUrl });
