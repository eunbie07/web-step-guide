// A browser integration test of a source area fading out during a page refresh.
// All page responses in this scenario are served from this in-memory fixture.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { until, withChromeGuide } from './chrome-harness.mjs';
import { muniUrl } from '../src/guide.mjs';

const [archive, expectedSha, output] = process.argv.slice(2);
assert(archive && /^[a-f0-9]{64}$/.test(expectedSha) && output, 'Pass a ZIP, its digest and a fresh JSON path.');
const digest = createHash('sha256').update(await readFile(archive)).digest('hex');
assert.equal(digest, expectedSha);
const folder = await mkdtemp(join(tmpdir(), 'wsg-source-refresh-'));
const html = `<!doctype html><html lang="en"><title>Source refresh test</title>
<style>.refreshing #instruction {opacity:0}</style>
<main id="main"><h1 class="title">Free Muni for Seniors (ages 65+)</h1>
<div class="field--name-body"><div class="text_with_summary" lang="en">
<h2>Apply Online (Preferred) or by Mail/Drop-off</h2><h3>Option 1: Apply Online (Recommended)</h3>
<ul><li><span id="instruction">If you do not have a registered Senior Clipper card, upload a copy or photo of a proof of age document.</span></li></ul>
<p><a href="https://sfmta.tfaforms.net/94">Apply online now</a></p>
<h3>Option 2: Apply by Mail or Drop-off</h3><h2>End of sample instructions</h2>
</div></div></main></html>`;
const receipt = { scope: 'Synthetic, browser-rendered fixture. Real extension and panel, zero external page responses or model calls.',
  archiveSha256: digest, fixtureResponses: 0, blockedRequests: 0, status: 'NOT RUN' };
try {
  execFileSync('unzip', ['-q', resolve(archive), '-d', folder]);
  await withChromeGuide(join(folder, 'web-step-guide'), async ({page, context, panel, version}) => {
    receipt.chrome = version.product;
    await context.route(/^https?:/, route => {
      if (route.request().url() === muniUrl) {
        receipt.fixtureResponses++;
        return route.fulfill({contentType:'text/html',body:html});
      }
      receipt.blockedRequests++;
      return route.abort();
    });
    await page.goto(muniUrl);
    await panel.activate('#help');
    await panel.activate('[name="apply-route"][value="online"]','Space');
    await panel.activate('[name="card-status"][value="unregistered"]','Space');
    await panel.activate('#muni-continue');
    await panel.activate('#muni-highlight');
    await until(() => page.locator('[data-web-step-highlight]').count().then(count => count === 2), 'the live fixture highlight');
    const hasResult = () => panel.evaluate('Boolean(document.querySelector("#muni-preparation")?.getClientRects().length)');
    const status = () => panel.evaluate('document.querySelector("#status").textContent');
    await panel.activate('#muni-check');
    await until(hasResult, 'initial preparation confirmed');
    await page.locator('main').evaluate(el => el.classList.add('refreshing'));
    await until(async () => !(await hasResult()) && (await status()).includes('could not be confirmed'), 'withdraw the fading source');
    assert.equal(await page.locator('[data-web-step-highlight]').count(),0);
    receipt.whileRefreshing = await status();
    await page.locator('main').evaluate(el => el.classList.remove('refreshing'));
    await until(async () => (await status()).startsWith('Find the instruction'), 'current source available again');
    assert.equal(await hasResult(),false);
    await panel.activate('#muni-check');
    await until(hasResult,'new explicit confirmation after refresh');
    assert.equal(receipt.fixtureResponses,1);
    receipt.afterNewCheck = await status();
    receipt.status = 'PASS';
  }, {pageUrl:'about:blank'});
} catch (error) {
  receipt.status = 'FAIL'; receipt.error = error.message; process.exitCode = 1;
} finally {
  await rm(folder,{recursive:true,force:true});
  await writeFile(output,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  console.log(receipt.status,receipt.error??'');
}
