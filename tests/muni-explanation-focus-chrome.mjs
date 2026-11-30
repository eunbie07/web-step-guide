import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { withChromeGuide, until } from './chrome-harness.mjs';
import { muniUrl } from '../src/guide.mjs';

const [archive, expected, output] = process.argv.slice(2);
assert(output, 'Usage: node tests/muni-explanation-focus-chrome.mjs REVIEWER_ZIP SHA256 NEW_RECEIPT');
const sha = b => createHash('sha256').update(b).digest('hex');
const zip = resolve(archive);
assert.equal(sha(await readFile(zip)), expected);
const host = 'web-step-guide-cloud-test.web.app';
const frameUrl = 'https://' + host + '/review.html';
const temp = await mkdtemp(join(tmpdir(), 'guide-keys-'));
const profile = join(temp, 'profile'), wrapper = join(temp, 'browser'), netlog = join(temp, 'netlog.json');
const report = { build: expected, started: new Date().toISOString(), page: muniUrl,
  method: 'Fresh native Chrome profile and shipped extension files. Fake reviewer frame served locally through CDP interception simulates a provider refusing an explanation. DNS for the hosted reviewer and Firebase inference/attestation endpoints is disabled as an independent guard. Tab, Shift+Tab, Space, and Enter are CDP renderer key events. After the first explanation request no harness method focuses any element.' };
const blockedHosts = [host, 'firebasevertexai.googleapis.com', 'firebaseappcheck.googleapis.com', 'content-firebaseappcheck.googleapis.com'];
const dns = '--host-resolver-rules=' + blockedHosts.map(name => 'MAP ' + name + ' ~NOTFOUND').join(', ');
execFileSync('unzip', ['-q', zip, '-d', temp]);
await mkdir(profile);
const originalChrome = process.env.GUIDE_CHROME_EXECUTABLE;
process.env.GUIDE_RECOVERY_BROWSER = originalChrome ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
process.env.GUIDE_RECOVERY_NETLOG = netlog;
process.env.GUIDE_CHROME_EXECUTABLE = wrapper;
await writeFile(wrapper, '#!/bin/sh\nexec "$GUIDE_RECOVERY_BROWSER" ' + "'" + dns + "'" + ' "--log-net-log=$GUIDE_RECOVERY_NETLOG" "$@"\n', { mode: 0o700 });

const fake = `<!doctype html><title>Offline provider fixture</title><script>
let id;
addEventListener('message', event => {
  if(event.source !== parent) return;
  if (event.data.kind === 'web-step-guide:explain') {
    id = event.data.id;
    parent.postMessage({kind:'offline-provider-ready', id}, event.origin);
  }
  if(event.data.kind === 'release-offline-failure' && id) {
    parent.postMessage({kind:'web-step-guide:result', id, result:null}, event.origin);
  }
});
</script>`;
try {
  await withChromeGuide(join(temp, 'web-step-guide'), async ({ page, panel, version, context }) => {
    report.chrome = version.product;
    const site = await context.newCDPSession(page);
    await site.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    await panel.command('Emulation.setFocusEmulationEnabled', { enabled: false });
    let served = 0;
    const errors = [];
    const headers = [{ name: 'content-type', value: 'text/html; charset=utf-8' }, { name: 'cache-control', value: 'no-store' }];
    panel.on('Fetch.requestPaused', async event => {
      try {
        if (event.request.url === frameUrl) {
          await panel.command('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200, responseHeaders: headers, body: Buffer.from(fake).toString('base64') });
          served++;
        } else await panel.command('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      } catch (e) { errors.push(e.message); }
    });
    await panel.command('Fetch.enable', { patterns: [{ urlPattern: 'https://*', requestStage: 'Request' }] });
    await panel.evaluate(`window.__offlineRequests = [];
      addEventListener('message', e => {
        if(e.origin === ${JSON.stringify(new URL(frameUrl).origin)} && e.data?.kind === 'offline-provider-ready') {
          window.__offlineRequests.push({ source:e.source, origin:e.origin, id:e.data.id });
        }
      });`);
    const enter = () => panel.key('Enter', 13);
    const tab = () => panel.key('Tab', 9);
    const back = async () => {
      for (const type of ['keyDown','keyUp']) await panel.command('Input.dispatchKeyEvent', { type, key:'Tab', code:'Tab', windowsVirtualKeyCode:9, modifiers:8 });
    };
    const active = () => panel.evaluate('document.activeElement.id || document.activeElement.tagName');
    async function tabTo(id) {
      for (let i=0; i<18; i++) { if (await active() === id) return; await tab(); }
      throw Error('Tab sequence did not reach ' + id);
    }
    const state = () => panel.evaluate(`(() => {
      const el = document.activeElement, explain = document.querySelector('#explain');
      const recovery = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Return to the guide');
      const canSee = elem => Boolean(elem && elem.getClientRects().length && !elem.closest('[hidden]') && !elem.disabled);
      const r = el.getBoundingClientRect(), style = getComputedStyle(el);
      return {active:el.id||el.tagName, name:el.textContent.trim().slice(0,65), focusVisible:el.matches(':focus-visible'),
        focusOutline:style.outlineStyle, inViewport:r.top>=0 && r.bottom<=innerHeight, panelOwnsFocus:document.hasFocus(),
        top:r.top, bottom:r.bottom, viewportHeight:innerHeight, height:r.height,
        explainDisabled:explain.disabled, ariaDisabled:explain.getAttribute('aria-disabled'),
        recoveryShown:canSee(recovery), recoveryFocused:el===recovery, consent:document.querySelector('#consent').checked,
        status:document.querySelector('#ai-status').textContent, frames:document.querySelectorAll('iframe').length};
    })()`);
    const release = () => panel.evaluate(`(() => {const x=window.__offlineRequests.at(-1);x.source.postMessage({kind:'release-offline-failure'},x.origin);})()`);
    const rejected = () => until(async () => /unavailable/i.test((await state()).status), 'provider error shown');
    const attempts = () => panel.evaluate('window.__offlineRequests.length');
    async function start() {
      const before = await attempts();
      assert.equal(await active(), 'explain');
      await enter();
      await until(async () => await attempts() === before + 1, 'offline provider request');
    }
    await page.waitForLoadState('load', { timeout: 30_000 });
    await page.getByRole('heading', { name: 'Free Muni for Seniors (ages 65+)', level: 1 }).waitFor();
    report.readyBeforeHelp = await page.evaluate(() => document.readyState);
    await panel.activate('#help');
    await panel.activate('[name="apply-route"][value="online"]', 'Space');
    await panel.activate('[name="card-status"][value="unregistered"]', 'Space');
    await panel.activate('#muni-continue');
    await until(() => panel.evaluate('!!document.querySelector("#muni-highlight")'), 'verified Free Muni step');
    await panel.activate('#ai-tools summary');
    await panel.evaluate(`{const m=document.querySelector('#mode');m.value='cloud';m.dispatchEvent(new Event('change'));}`);
    await panel.activate('#consent', 'Space');
    await tabTo('explain');
    report.start = await state();
    assert(report.start.panelOwnsFocus && !await page.evaluate(() => document.hasFocus()), 'One real focus recipient required');
    await start();
    report.pending = await state();
    if (report.pending.active === 'explain') { await enter(); await delay(100); }
    report.requestsAfterRepeat = await attempts();
    await release();
    await rejected();
    await panel.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    report.afterRefusal = await state();
    if (report.afterRefusal.active !== 'explain' || !report.afterRefusal.recoveryShown) {
      report.status = 'FAIL';
      report.observation = 'The tested flow lost its focused explanation control or had no visible Return to the guide action.';
    } else {
      await tab();
      report.afterSingleTab = await state();
      assert(report.afterSingleTab.recoveryFocused && report.afterSingleTab.focusVisible && report.afterSingleTab.inViewport);
      await enter();
      await until(async () => await active()==='muni-highlight', 'verified guide target receives focus');
      report.guideFocus = await state();
      await enter();
      await until(async () => await page.locator('[data-web-step-highlight]').count() === 2, 'both official targets highlighted');
      report.highlighted = await page.locator('[data-web-step-highlight]').count();
      await tabTo('explain');
      await start();
      await back();
      const moved = await active();
      assert.equal(moved, 'mode');
      await release();
      await rejected();
      report.userMoved = await state();
      assert.equal(report.userMoved.active, moved, 'Asynchronous refusal must respect user-moved focus');
      await page.evaluate(() => {
        const route = [...document.querySelectorAll('main#main a[href]')].find(a=>a.href==='https://sfmta.tfaforms.net/94' && a.textContent.trim()==='Apply online now');
        if(!route) throw Error('No exact application path');
        const copy = route.cloneNode(true);copy.id='test-keyboard-duplicate';route.after(copy);
      });
      await until(async () => !(await state()).recoveryShown && !await panel.evaluate('!!document.querySelector("#muni-highlight")'), 'changed official evidence invalidates recovery');
      report.stale = await state();
      await page.locator('#test-keyboard-duplicate').evaluate(el => el.remove());
      await until(() => panel.evaluate('!!document.querySelector("#muni-highlight")'), 'official evidence restored');
      assert.equal((await state()).recoveryShown, false);
      await tabTo('explain');
      await start();
      // The hosted build includes keyboard-accessible reCAPTCHA policy links
      // between the mode menu and the consent checkbox.
      for (let i = 0; i < 6 && await active() !== 'consent'; i++) await back();
      assert.equal(await active(), 'consent');
      await panel.key(' ',32);
      await until(async () => (await state()).frames === 0, 'withdrawn request removed its provider frame');
      await panel.evaluate(`{const x=window.__offlineRequests.at(-1);window.dispatchEvent(new MessageEvent('message',{source:x.source,origin:x.origin,data:{kind:'web-step-guide:result',id:x.id,result:null}}));}`);
      await delay(100);
      report.withdrawn = await state();
      assert(!report.withdrawn.consent && !report.withdrawn.recoveryShown && !report.withdrawn.status && report.withdrawn.frames === 0);
      assert(report.pending.active === 'explain' && report.pending.ariaDisabled === 'true' && !report.pending.explainDisabled);
      assert.equal(report.requestsAfterRepeat, 1);
      assert.equal(page.url(), muniUrl);
      report.completeFocusVisibility = {
        refusedRequest: report.afterRefusal.focusVisible && report.afterRefusal.inViewport,
        guideAction: report.guideFocus.focusVisible && report.guideFocus.inViewport
      };
      report.status = Object.values(report.completeFocusVisibility).every(Boolean) ? 'PASS' : 'FAIL';
      if (report.status === 'FAIL') report.observation = 'The focused control was partly outside the viewport after an asynchronous change.';
    }
    assert.deepEqual(errors, []);
    report.syntheticProviderFrames = served;
  }, { profileDirectory: profile, allowComponentUpdates: true, pageUrl: muniUrl });
} catch (error) {
  report.status = 'INSTRUMENT_OR_ASSERTION_ERROR';
  report.detail = error.message.replaceAll(temp,'[temp]').slice(0,400);
} finally {
  try {
    const log = JSON.parse(await readFile(netlog, 'utf8'));
    const T = log.constants.logEventTypes, tracked = new Set();
    for(const e of log.events) {
      if(e.type===T.URL_REQUEST_START_JOB && e.params?.url && blockedHosts.includes(new URL(e.params.url).hostname)) tracked.add(e.source.id);
    }
    report.network = { guardedUrlRequestsInNetLog:tracked.size, hosts:blockedHosts, externalReviewerOrFirebaseHttpRequests:tracked.size };
    if(tracked.size) { report.status='INSTRUMENT_ERROR'; report.detail='NetLog contained a guarded URL request. Inspect the offline guard before scoring.'; }
  } catch { report.status='INSTRUMENT_ERROR'; report.detail='Could not validate the closed browser netlog.'; }
  await rm(temp,{recursive:true,force:true});
  report.finished = new Date().toISOString();
  await writeFile(output, JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({status:report.status,observation:report.observation,detail:report.detail,pending:report.pending?.active,afterRefusal:report.afterRefusal?.active,network:report.network}));
  if(report.status!=='PASS') process.exitCode=1;
}
