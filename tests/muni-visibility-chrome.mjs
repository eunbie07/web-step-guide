import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { withChromeGuide, until } from './chrome-harness.mjs';
import { muniUrl } from '../src/guide.mjs';

const [arg, expectedSha, out] = process.argv.slice(2);
assert(arg && /^[a-f0-9]{64}$/.test(expectedSha) && out,'Use HOSTED_ZIP EXPECTED_SHA NEW_RECEIPT');
const zip=resolve(arg);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(sha(await readFile(zip)),expectedSha);
const temp=await mkdtemp(join(tmpdir(),'wsg-visible-source-'));
const report={started:new Date().toISOString(),zipSha256:expectedSha,testSha256:sha(await readFile(new URL(import.meta.url))),page:muniUrl,
  scope:'Public official text, headings and anchor are live. Only the blocking notice is synthetic, confined to a disposable test tab. Its explicit Dismiss button simulates an ordinary page-owned close. Source geometry uses the original proof element and a text Range even after the extension clears its marks. These are native browser behavior tests, with no user observation or model call.',cases:[]};
await writeFile(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
const save=()=>writeFile(out,JSON.stringify(report,null,2)+'\n');

// This test-only scaffold holds the original page elements independently of
// the extension. No click, class, style or text of an official node is modified.
function capturePageEvidence() {
  const marked=[...document.querySelectorAll('[data-web-step-highlight]')];
  const proof=marked.find(n=>n.innerText.includes('proof of age document'));
  const route=marked.find(n=>n.getAttribute('href')&&n.href==='https://sfmta.tfaforms.net/94');
  if(!proof||!route)throw Error('Official reviewed elements absent');
  const rect=b=>({left:b.left,top:b.top,right:b.right,bottom:b.bottom,width:b.width,height:b.height});
  const mid=b=>({x:(b.left+b.right)/2,y:(b.top+b.bottom)/2});
  const containsPoint=(b,p)=>p.x>=b.left&&p.x<=b.right&&p.y>=b.top&&p.y<=b.bottom;
  const onScreen=p=>p.x>=0&&p.y>=0&&p.x<innerWidth&&p.y<innerHeight;
  const hit=(e,p)=>onScreen(p)&&e.contains(document.elementFromPoint(p.x,p.y));
  const visible=(b)=>b.left<innerWidth&&b.right>0&&b.top<innerHeight&&b.bottom>0;
  const fully=(b)=>b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight;
  const walker=document.createTreeWalker(proof,NodeFilter.SHOW_TEXT);
  const nodes=[];for(let n=walker.nextNode();n;n=walker.nextNode())if(n.data.trim())nodes.push(n);
  const leaves=nodes.map(n=>{const range=document.createRange();range.selectNodeContents(n);return {n,range};});
  const centers=()=>leaves.flatMap(({range})=>[...range.getClientRects()].filter(b=>b.width>0&&b.height>0).map(mid));
  function wordBoxes(){
    return nodes.flatMap(n=>[...n.data.matchAll(/\S+/g)].flatMap(m=>{
      const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);
      return [...r.getClientRects()].filter(b=>b.width>0&&b.height>0);
    }));
  }
  function blankAtMidpoint(){
    const p=mid(proof.getBoundingClientRect()),b={left:p.x-6,top:p.y-1,right:p.x+6,bottom:p.y+1};
    const overlaps=(a,c)=>a.left<c.right&&a.right>c.left&&a.top<c.bottom&&a.bottom>c.top;
    return fully(b)&&!wordBoxes().some(t=>overlaps(b,t))?b:null;
  }
  const options=[];
  for(const word of ['proof','age','document']){
    for(const {n,range:leaf} of leaves){
      const exp=new RegExp('\\b'+word+'\\b','ig');let m;
      while((m=exp.exec(n.data))){
        // Prefer the second "age" (within proof of age) if there is more than one.
        const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+word.length);
        const lines=[...r.getClientRects()].filter(b=>b.width>0&&b.height>0);
        if(lines.length!==1)continue;
        const b=lines[0],padding=1.1;
        const cover={left:b.left-padding,right:b.right+padding,top:b.top-padding,bottom:b.bottom+padding};
        if(!fully(cover)||centers().some(p=>containsPoint(cover,p))||containsPoint(cover,mid(proof.getBoundingClientRect()))||
          containsPoint(cover,mid(n.parentElement.getBoundingClientRect()))||containsPoint(cover,mid(leaf.getBoundingClientRect())))continue;
        options.push({word,r,n,leaf});
      }
    }
  }
  if(!options.length)throw Error('No isolated key word with clear text and box centers');
  const chosen=options[0];let overlay;
  function geometry() {
    const source=proof.getBoundingClientRect(),leaf=chosen.leaf.getBoundingClientRect(),word=chosen.r.getBoundingClientRect(),link=route.getBoundingClientRect();
    const owner=chosen.n.parentElement;
    const fractions=[0.2,0.5,0.8].map(f=>({x:word.left+f*word.width,y:word.top+word.height/2}));
    return {connected:proof.isConnected&&route.isConnected,viewport:{width:innerWidth,height:innerHeight},proofText:proof.innerText,routeText:route.innerText,routeHref:route.href,
      word:chosen.word,wordRect:rect(word),proofTextLineCount:new Set(wordBoxes().map(b=>Math.round(b.top))).size,wordBoxCount:wordBoxes().length,blankAtMidpoint:blankAtMidpoint(),allTokenCentersHitProof:wordBoxes().every(b=>hit(proof,mid(b))),proofRect:rect(source),leafRect:rect(leaf),routeRect:rect(link),proofFullyInViewport:fully(source),routeIntersectsViewport:visible(link),
      proofBoxCenterHitsProof:hit(proof,mid(source)),leafBoxCenterHitsProof:hit(proof,mid(leaf)),ownerBoxCenterHitsProof:hit(proof,mid(owner.getBoundingClientRect())),
      everyVisibleTextLineCenterHitsProof:centers().filter(onScreen).every(p=>hit(proof,p)),
      wordSamplesHitProof:fractions.map(p=>hit(proof,p)),overlayCoversWordSamples:fractions.map(p=>!!overlay&&onScreen(p)&&overlay.contains(document.elementFromPoint(p.x,p.y))),
      overlay:overlay?.isConnected?overlay.dataset.coverType:null};
  }
  function cover(kind){
    if(overlay?.isConnected)throw Error('A cover is already active');
    overlay=document.createElement('section');overlay.dataset.coverType=kind;overlay.setAttribute('aria-label','Visibility QA notice');
    overlay.style.cssText='position:fixed;z-index:2147483646;overflow:hidden;background:#fff;color:#151515;pointer-events:auto;box-sizing:border-box;margin:0;padding:0;border:0;';
    const button=document.createElement('button');button.type='button';button.setAttribute('aria-label','Dismiss visibility QA notice');button.textContent=kind==='full'?'Dismiss test notice':'×';
    button.addEventListener('click',()=>overlay.remove(),{once:true});
    if(kind==='full'){
      overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.style.inset='0';
      button.style.cssText='display:block;margin:3rem auto;padding:1rem;';
    }else{
      const b=chosen.r.getBoundingClientRect(),area=kind==='gap'?blankAtMidpoint():{left:b.left-1,top:b.top-1,right:b.right+1,bottom:b.bottom+1};
      if(!area)throw Error('The proof midpoint is not demonstrably blank');
      overlay.style.left=area.left+'px';overlay.style.top=area.top+'px';overlay.style.width=(area.right-area.left)+'px';overlay.style.height=(area.bottom-area.top)+'px';
      button.style.cssText='display:block;width:100%;height:100%;min-width:0;min-height:0;margin:0;padding:0;border:0;background:#292929;color:white;line-height:1;';
    }
    overlay.append(button);document.body.append(overlay);return geometry();
  }
  window.__wsgCoverTest={geometry,cover,restore(){proof.scrollIntoView({block:'center',behavior:'instant'});},solo(){
    const b=proof.getBoundingClientRect();
    scrollTo({top:scrollY+b.bottom-innerHeight+12,behavior:'instant'});
    return geometry();
  }};
  return {word:chosen.word,proof:proof.innerText,route:route.href};
}

function panelState(){
 const shown=e=>!!e?.getClientRects().length;
 const text=s=>document.querySelector(s)?.textContent.trim()||'';
 const control=document.querySelector('#muni-check');
 const result=document.querySelector('#muni-preparation');
 return {status:text('#status'),feedback:shown(document.querySelector('#muni-feedback'))?text('#muni-feedback'):null,
   resultVisible:shown(result),preparation:shown(result)?text('#muni-preparation'):null,
   checkVisible:shown(control),checkEnabled:shown(control)&&!control.disabled,showVisible:shown(document.querySelector('#muni-highlight')),
   choiceVisible:shown(document.querySelector('#muni-choices'))};
}

try{
 execFileSync('unzip',['-q',zip,'-d',temp]);
 const ext=join(temp,'web-step-guide');
 report.contentJsSha256=sha(await readFile(join(ext,'content.js')));
 await withChromeGuide(ext,async({panel,page,version,context})=>{
  report.browser=version.product;
  await page.getByRole('heading',{level:1,name:'Free Muni for Seniors (ages 65+)'}).waitFor();
  const session=await context.newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride',{width:1000,height:620,deviceScaleFactor:1,mobile:false});
  await panel.command('Emulation.setDeviceMetricsOverride',{width:420,height:610,deviceScaleFactor:1,mobile:false});
  const state=()=>panel.evaluate('('+panelState.toString()+')()');
  const geom=()=>page.evaluate(()=>window.__wsgCoverTest.geometry());
  const isConfirmed=s=>s.resultVisible||/^Confirmed on the official page/i.test(s.status);
  const highlight=async()=>{
    const s=await state();if(s.showVisible)await panel.activate('#muni-highlight');
    await until(async()=>await page.locator('[data-web-step-highlight]').count()===2,'two current public evidence marks');
    await page.evaluate(capturePageEvidence);
  };
  const choose=async first=>{
    if(first)await panel.activate('#help');
    else await panel.activate('#muni-change');
    await panel.activate('[name="apply-route"][value="online"]','Space');
    await panel.activate('[name="card-status"][value="unregistered"]','Space');
    await panel.activate('#muni-continue');
    await until(async()=>(await state()).showVisible,'show reviewed step');await highlight();
  };
  const check=async()=>{
    const s=await state();if(!s.checkEnabled)return false;
    await panel.activate('#muni-check');await delay(280);return true;
  };
  const dismiss=async()=>{
    const button=page.getByRole('button',{name:'Dismiss visibility QA notice',exact:true});
    await button.click();await until(async()=>(await geom()).overlay===null,'page dismisses its notice');
    await delay(420);
  };
  for(const kind of ['full','word']){
    const row={id:kind==='full'?'cover-all-during-check':'cover-one-word-during-check'};report.cases.push(row);
    await choose(kind==='full');row.clearBefore=await geom();
    assert(row.clearBefore.connected&&row.clearBefore.wordSamplesHitProof.every(Boolean),'Initial proof word must be unobscured');
    row.coverAtAction=await page.evaluate(k=>window.__wsgCoverTest.cover(k),kind);
    assert(row.coverAtAction.overlayCoversWordSamples.every(Boolean),'All tested word samples must be genuinely covered');
    if(kind==='word')assert(row.coverAtAction.proofBoxCenterHitsProof&&row.coverAtAction.leafBoxCenterHitsProof&&row.coverAtAction.ownerBoxCenterHitsProof&&row.coverAtAction.everyVisibleTextLineCenterHitsProof,'A center-only guard would reject this probe for another reason');
    await delay(230);row.beforeCheck=await state();row.checkActivated=await check();row.afterAttempt=await state();
    row.declinesOccludedProof=!isConfirmed(row.afterAttempt);
    await dismiss();row.afterDismiss=await state();
    row.dismissAloneDidNotConfirm=!isConfirmed(row.afterDismiss);
    if(isConfirmed(row.afterDismiss))await choose(false);else await highlight();
    row.recoveredGeometry=await geom();assert(row.recoveredGeometry.wordSamplesHitProof.every(Boolean));
    row.checkAfterRecovery=await check();row.recoveredState=await state();
    row.manualRecoveryConfirmed=row.checkAfterRecovery&&isConfirmed(row.recoveredState);
    row.verdict=row.declinesOccludedProof&&row.dismissAloneDidNotConfirm&&row.manualRecoveryConfirmed?'PASS':'FAIL';
    await save();console.log(row.id,row.verdict,JSON.stringify(row.afterAttempt));
  }
  const prior={id:'preserve-a-genuinely-checked-preparation'};report.cases.push(prior);
  await choose(false);assert(await check());prior.beforeCover=await state();assert(isConfirmed(prior.beforeCover));
  // A successful Check records the fact observed then. Without a content
  // change, regular scrolling or later layering is not a new Check.
  await page.mouse.wheel(0,-3200);await delay(650);prior.afterScrollGeometry=await geom();prior.afterOrdinaryScroll=await state();
  await page.evaluate(()=>window.__wsgCoverTest.restore());await delay(180);
  prior.visibleProofBefore=await geom();prior.actualCover=await page.evaluate(()=>window.__wsgCoverTest.cover('full'));
  assert(prior.actualCover.overlayCoversWordSamples.every(Boolean));
  await delay(650);prior.coveredState=await state();
  await dismiss();prior.afterDismiss=await state();
  prior.sameRecordedResult=[prior.afterOrdinaryScroll,prior.coveredState,prior.afterDismiss].every(s=>isConfirmed(s)&&s.preparation===prior.beforeCover.preparation);
  prior.verdict=!prior.afterScrollGeometry.proofFullyInViewport&&prior.sameRecordedResult?'PASS':'FAIL';await save();
  console.log(prior.id,prior.verdict);
  const gap={id:'midpoint-covered-in-empty-space-between-lines'};report.cases.push(gap);
  await choose(false);
  for(const width of [820,760,700,640,580,520,460]){
    await session.send('Emulation.setDeviceMetricsOverride',{width,height:620,deviceScaleFactor:1,mobile:false});
    await page.evaluate(()=>window.__wsgCoverTest.restore());await delay(120);
    const g=await geom();if(g.blankAtMidpoint&&g.proofTextLineCount>1&&g.allTokenCentersHitProof){gap.clear=g;break;}
  }
  if(!gap.clear){gap.verdict='NOT RUN';gap.reason='No tested real wrap had genuine unoccupied space at its geometric midpoint.';}
  else{
    gap.covered=await page.evaluate(()=>window.__wsgCoverTest.cover('gap'));
    assert(!gap.covered.proofBoxCenterHitsProof&&gap.covered.allTokenCentersHitProof&&gap.covered.wordSamplesHitProof.every(Boolean),'The box center must hit the tiny opaque cover while all word midpoints hit the original source');
    assert(gap.covered.blankAtMidpoint,'There must be no overlap with any visible word rectangle');
    gap.activated=await check();gap.afterAttempt=await state();
    gap.verdict=gap.activated&&isConfirmed(gap.afterAttempt)?'PASS':'FAIL';
    await dismiss();
  }
  await save();console.log(gap.id,gap.verdict);
  await session.send('Emulation.setDeviceMetricsOverride',{width:1000,height:620,deviceScaleFactor:1,mobile:false});
  const solo={id:'proof-visible-official-link-offscreen'};report.cases.push(solo);await choose(false);
  solo.atAction=await page.evaluate(()=>window.__wsgCoverTest.solo());
  assert(solo.atAction.proofFullyInViewport&&solo.atAction.wordSamplesHitProof.every(Boolean)&&!solo.atAction.routeIntersectsViewport,'Expected only the public proof in viewport');
  solo.activated=await check();solo.panel=await state();solo.verdict=solo.activated&&isConfirmed(solo.panel)?'PASS':'FAIL';
  assert.equal(page.url(),muniUrl);assert.equal(context.pages().length,1);
  report.verdict=report.cases.every(c=>c.verdict==='PASS')?'PASS':'FAIL';
 },{pageUrl:muniUrl});
}catch(e){report.error=e.message.replaceAll(temp,'[temporary]').slice(0,240);report.verdict='NOT RUN';console.error(report.error);}
finally{report.finished=new Date().toISOString();await save();await rm(temp,{recursive:true,force:true});}
if(report.verdict!=='PASS')process.exitCode=1;
