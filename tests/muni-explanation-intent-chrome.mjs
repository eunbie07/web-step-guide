import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { until, withChromeGuide } from './chrome-harness.mjs';

const [zipArg, expectedHash, receiptArg, suite = 'all'] = process.argv.slice(2);
assert(zipArg && /^[a-f0-9]{64}$/.test(expectedHash) && receiptArg,
  'node tests/muni-explanation-intent-chrome.mjs HOSTED_ZIP EXACT_SHA256 NEW_RECEIPT.json [all|readiness|intent]');
assert(['all', 'readiness', 'intent'].includes(suite));
const url = 'https://www.sfmta.com/fares/free-muni-seniors-ages-65';
const reviewer = 'https://web-step-guide-cloud-test.web.app';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const archive = resolve(zipArg);
const output = resolve(receiptArg);
assert.equal(hash(await readFile(archive)), expectedHash);
await access(output).then(() => { throw Error('Choose a new receipt'); }, e => { if (e.code !== 'ENOENT') throw e; });
const temp = await mkdtemp(join(tmpdir(), 'wsg-intent-'));
const extension = join(temp, 'web-step-guide');
const report = {
  started: new Date().toISOString(), zipSha256: expectedHash, publicPage: url,
  scope: 'Headed Chrome with an installed side panel, controlled LanguageModel API, and blocked hosted-frame destination. Model state, sessions and replies are synthetic.',
  protections: 'An iframe src setter records intended reviewer navigation and replaces it with about:blank before assignment to Chrome. MutationObserver independently counts inserted frames. Panel Network.setBlockedURLs and HTTPS routing also deny reviewer and Google API origins.',
  cases: []
};
const save = () => writeFile(output, JSON.stringify(report, null, 2) + '\n');
const plans = [
  {id:'local-to-hybrid', changes:['hybrid','consent-on']},
  {id:'local-to-cloud', changes:['cloud','consent-on']},
  {id:'local-away-back', changes:['hybrid','local']},
  {id:'consent-away-back-local', changes:['consent-on','consent-off']},
  {id:'fresh-click-after-old-gesture', changes:['hybrid','consent-on'], fresh:true},
  ...['downloadable', 'downloading', 'unavailable', 'available', 'explicit-prepare'].map(readiness => ({
    id: 'local-' + readiness, readiness
  }))
].filter(plan => suite === 'all' || (plan.readiness ? 'readiness' : 'intent') === suite);

// This exact function is installed in the native extension panel for this test
// only. Intercepting the frame setter prevents the real hosted document from
// ever receiving a request or being able to send a Firebase request.
function installProbe(expectedOrigin) {
  const state = { availabilityCalls:0, creates:0, prompts:0, intendedFrames:0,
    insertedFrames:0, unexpectedFrame:false, explanationClickEvents:0,
    releasedAvailabilityCallbacks:0, createsWhileMissing:0 };
  let availability = 'available';
  let simulateDownload = false;
  let resolveGate;
  const gate = new Promise(resolve => { resolveGate = resolve; });
  const stub = {
    async availability() {
      state.availabilityCalls++;
      await gate;
      state.releasedAvailabilityCallbacks++;
      return availability;
    },
    async create() {
      state.creates++;
      if (availability !== 'available') {
        state.createsWhileMissing++;
        if (!simulateDownload) throw Error('Download blocked in controlled fixture');
        availability = 'available';
      }
      return {
        async prompt() {
          state.prompts++;
          return JSON.stringify({ targetId:'muni-online-no-card-link', factId:'muni-proof-of-age', status:'explained',
            explanation:'Proof of age means a document that shows your age.' });
        },
        destroy() {}
      };
    }
  };
  Object.defineProperty(window, 'LanguageModel', {configurable:true, value:stub});
  const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
  Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
    ...descriptor,
    set(value) {
      const destination = new URL(value, location.href);
      if (destination.origin === expectedOrigin && destination.pathname === '/review.html') state.intendedFrames++;
      else state.unexpectedFrame = true;
      descriptor.set.call(this, 'about:blank');
    }
  });
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof HTMLIFrameElement) state.insertedFrames++;
    }
  }).observe(document.body, {childList:true, subtree:true});
  document.querySelector('#muni-explain').addEventListener('click', () => {state.explanationClickEvents++;});
  window.__intentTest = {
    state,
    release() { resolveGate(); },
    setAvailability(value, allowSyntheticDownload) {
      availability = value;
      simulateDownload = Boolean(allowSyntheticDownload);
    },
    marker() { return {...state, mode:document.querySelector('#mode').value,
      consent:document.querySelector('#consent').checked, status:document.querySelector('#ai-status').textContent,
      modelState:availability, notice:document.querySelector('#muni-ai-progress').textContent,
      canReturn:!document.querySelector('#muni-return').hidden, busy:document.querySelector('#muni-explain').getAttribute('aria-busy'),
      offersSetup:document.querySelector('#muni-setup')?.hidden === false,
      explanation:document.querySelector('#explanation').hidden ? null : document.querySelector('#explanation').textContent,
      visibleFrames:document.querySelectorAll('iframe').length}; }
  };
}

async function checkReadiness(plan, row, panel, sample) {
  const setModel = (value, allowSyntheticDownload = false) => panel.evaluate(
    'window.__intentTest.setAvailability(' + JSON.stringify(value) + ',' + allowSyntheticDownload + ')');
  // Previous cloud consent must have no effect on a local-only action.
  await panel.activate('#consent', 'Space');
  assert.equal((await sample()).consent, true);
  const state = plan.readiness === 'explicit-prepare' ? 'downloadable' : plan.readiness;
  await setModel(state, plan.readiness === 'explicit-prepare');
  await panel.evaluate('window.__intentTest.release()');
  if (plan.readiness === 'explicit-prepare') {
    await panel.activate('#prepare');
    row.activated = 'Prepare on-device AI';
    await until(async () => (await sample()).status === 'On-device AI is ready.', 'explicit preparation result');
    row.afterPrepare = await sample();
    assert.equal(row.afterPrepare.createsWhileMissing, 1, 'Explicit preparation initiates one synthetic download');
    assert.equal(row.afterPrepare.prompts, 0, 'Preparing does not ask a question');
  }
  await panel.activate('#muni-explain');
  row.activated = 'Explain this step';
  await until(async () => {
    const value = await sample();
    return value.busy === 'false' && (value.canReturn || value.explanation);
  }, 'a local answer or a usable guide');
  row.afterExplain = await sample();
  const missing = !['available', 'explicit-prepare'].includes(plan.readiness);
  if (missing) {
    assert.equal(row.afterExplain.creates, 0, 'Explain must not create a session for a missing model');
    assert.equal(row.afterExplain.prompts, 0);
    assert.equal(row.afterExplain.canReturn, true);
    if (state === 'downloadable') assert.match(row.afterExplain.notice, /needs a download/i);
    if (state === 'downloading') assert.match(row.afterExplain.notice, /is downloading/i);
    if (state === 'unavailable') assert.match(row.afterExplain.notice, /unavailable/i);
    await panel.activate('#muni-return');
    assert.equal(await panel.evaluate('document.activeElement.id'), 'muni-highlight');
    assert.equal(row.afterExplain.offersSetup, state === 'downloadable');
    if (state === 'downloadable') {
      // Test this route from the default collapsed state.
      await panel.activate('#ai-tools summary');
      await panel.activate('#muni-setup');
      assert.deepEqual(await panel.evaluate('({open:document.querySelector("#ai-tools").open, focus:document.activeElement.id})'),
        { open:true, focus:'prepare' });
      assert.equal((await sample()).creates, 0, 'Inspecting setup options must not prepare a model');
    }
    return;
  }
  assert.equal(row.afterExplain.createsWhileMissing, plan.readiness === 'explicit-prepare' ? 1 : 0);
  assert.equal(row.afterExplain.prompts, 1);
  assert.equal(row.afterExplain.explanation, 'Proof of age means a document that shows your age.');
  if (state !== 'available') return;

  // A previously working model can be removed while this panel remains open.
  await setModel('downloadable');
  await panel.activate('#muni-explain');
  await until(async () => (await sample()).canReturn, 'recovery after model eviction');
  row.afterEviction = await sample();
  assert.equal(row.afterEviction.creates, row.afterExplain.creates, 'Cached readiness must not initiate a download');
  assert.equal(row.afterEviction.prompts, row.afterExplain.prompts);
  assert.equal(row.afterEviction.explanation, null);
}

async function observe(plan, row) {
  await withChromeGuide(extension, async ({panel, page, context, version}) => {
    report.chrome=version.product;
    await page.getByRole('heading',{level:1, name:'Free Muni for Seniors (ages 65+)'}).waitFor();
    const denied = [];
    const isService = address => {const u = new URL(address);
      return u.origin === reviewer || /(^|\.)googleapis\.com$/.test(u.hostname);};
    await context.route('**/*', async route => {
      if (!isService(route.request().url())) return route.continue();
      denied.push('browser-context');return route.abort('blockedbyclient');
    });
    await panel.command('Network.enable');
    await panel.command('Network.setBlockedURLs',{urls:[reviewer+'/*','*://*.googleapis.com/*']});
    const serviceRequestEvents = [];
    panel.on('Network.requestWillBeSent', e => {if(isService(e.request.url)) serviceRequestEvents.push('panel-network');});
    await panel.evaluate('('+installProbe.toString()+')('+JSON.stringify(reviewer)+')');
    const sample=()=>panel.evaluate('window.__intentTest.marker()');
    await panel.activate('#help');
    await panel.activate('[name="apply-route"][value="online"]','Space');
    await panel.activate('[name="card-status"][value="unregistered"]','Space');
    await panel.activate('#muni-continue');
    await until(()=>panel.evaluate('document.querySelector("#status").textContent.startsWith("Find the instruction for people without a registered Senior Clipper card.")'),'reviewed no-card step');
    await panel.activate('#ai-tools summary');
    const initial=await sample();assert.equal(initial.mode,'local');assert.equal(initial.consent,false);
    if (plan.readiness) {
      try {
        await checkReadiness(plan, row, panel, sample);
        row.verdict = 'PASS';
      } finally {
        const final = await sample();
        row.intendedFrames = final.intendedFrames;
        row.observedServiceNetworkEvents = serviceRequestEvents.length;
        row.additionalBlockedRoutes = denied.length;
        assert.equal(final.intendedFrames + final.insertedFrames + denied.length + serviceRequestEvents.length, 0);
        assert.equal(final.unexpectedFrame, false);
      }
      return;
    }
    await panel.activate('#muni-explain');
    row.activated = 'Explain this step';
    await until(async()=>(await sample()).availabilityCalls>0,'local model readiness gate');
    row.whileHeld=await sample();
    for(const change of plan.changes) {
      if(change.startsWith('consent-')) {
        await panel.activate('#consent','Space');
        assert.equal((await sample()).consent, change==='consent-on');
      } else {
        await panel.evaluate('(()=>{const s=document.querySelector("#mode");s.value='+JSON.stringify(change)+';s.dispatchEvent(new Event("change",{bubbles:true}))})()');
        assert.equal((await sample()).mode,change);
      }
    }
    row.beforeRelease=await sample();
    assert.equal(row.beforeRelease.explanationClickEvents,1);assert.equal(row.beforeRelease.intendedFrames,0);
    await panel.evaluate('window.__intentTest.release()');
    await until(async()=>(await sample()).releasedAvailabilityCallbacks>0,'held browser API continuation ran');
    // The SFMTA consent/connection controller confirms the step asynchronously
    // through the real content-script port before it can request an explanation.
    await delay(1100);
    row.afterRelease=await sample();
    if(plan.fresh) {
      // The old release may still have its (blocked) request pending. Toggling
      // the actual consent checkbox off and on dismisses it before the NEW click.
      await panel.activate('#consent','Space');await panel.activate('#consent','Space');
      row.beforeFresh=await sample();
      await panel.activate('#muni-explain');
      await until(async()=>(await sample()).intendedFrames>row.beforeFresh.intendedFrames,'fresh cloud frame');
      row.afterFresh=await sample();
    }
    row.observedServiceNetworkEvents=serviceRequestEvents.length;
    row.additionalBlockedRoutes=denied.length;
    row.noRealInference=serviceRequestEvents.length===0 && denied.length===0 && !row.afterRelease.unexpectedFrame;
    row.staleDidNothing=row.afterRelease.intendedFrames===0 && row.afterRelease.insertedFrames===0 &&
      row.afterRelease.prompts===0 && row.afterRelease.creates===0;
    if(plan.fresh) row.freshClickWorked=row.afterFresh.intendedFrames===row.beforeFresh.intendedFrames+1 &&
      row.afterFresh.insertedFrames===row.beforeFresh.insertedFrames+1 && row.afterFresh.explanationClickEvents===2;
    row.verdict=row.noRealInference && row.staleDidNothing && row.freshClickWorked!==false?'PASS':'FAIL';
  },{pageUrl:url});
}
try {
  execFileSync('unzip',['-q',archive,'-d',temp]);
  report.panelJsSha256=hash(await readFile(join(extension,'panel.js')));
  for(const plan of plans) {
    const row={id:plan.id};report.cases.push(row);
    try {await observe(plan,row);}
    catch(error) {
      row.verdict=row.activated || error.code==='ERR_ASSERTION'?'FAIL':'NOT RUN';
      row.error=error.message.replaceAll(temp,'[temporary]').slice(0,250);
    }
    await save();
    const result = row.afterEviction ?? row.afterExplain ?? row.afterRelease;
    console.log(JSON.stringify({id:row.id, verdict:row.verdict, frames:result?.intendedFrames,
      creates:result?.creates, prompts:result?.prompts, serviceEvents:row.observedServiceNetworkEvents, error:row.error}));
  }
  report.verdict=report.cases.every(x=>x.verdict==='PASS')?'PASS':report.cases.some(x=>x.verdict==='FAIL')?'FAIL':'NOT RUN';
  if(report.verdict!=='PASS')process.exitCode=1;
} finally {report.finished=new Date().toISOString();await save();await rm(temp,{recursive:true,force:true});}
