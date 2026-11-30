import {firebaseLocal} from './firebase-local.js';
import {choosePassages,includeLocalEvidence,MAX_QUESTION} from './contract.mjs';
import {sharingEnabled} from './cloud-target.mjs';
import {askFirebase} from './bridge.mjs';
import { runReader } from './local-reader.mjs';
import { rank, modelContext, checkedQuote, scopeToSection } from './search.mjs';
const $=id=>document.getElementById(id);
const ko=chrome.i18n.getUILanguage().startsWith('ko');
const words={
  title:['Ask this page','이 페이지에 물어보기'],
  intro:['Ask about the text on this tab. Start on this device. You can review a question and excerpts before sharing them with Firebase.','지금 보는 탭의 글에 대해 물어보세요. 먼저 기기에서 찾아요. Firebase와 공유할 질문과 원문은 직접 확인하고 선택할 수 있어요.'],
  label:['Your question','궁금한 점'], ask:['Find an answer','답 찾기'], show:['Show passage on page','페이지에서 원문 보기'],
  placeholder:['What does this page say about…?','이 페이지에서 무엇을 알고 싶으세요?'],
  read:['Reading this tab…','이 탭의 원문을 확인하고 있어요.'], thinking:['Looking for an answer on this device…','기기 내 AI가 관련 원문을 찾고 있어요.'],
  unavailable:['On-device AI was unavailable. These words matched your question.','기기 내 AI를 사용할 수 없어 질문과 표현이 일치하는 구절을 찾았어요.'],
  canceled:['The page or tab changed. Ask again on the current page.','탭이나 원문이 바뀌었어요. 현재 페이지에서 다시 질문해 주세요.'],
  timedout:['This took too long. Try a shorter question.','응답이 오래 걸렸어요. 질문을 짧게 바꿔 다시 물어보세요.'],
  nopage:['Open the extension from its toolbar button on a regular web page, then ask again.','일반 웹페이지에서 확장 아이콘을 누른 후 다시 질문해 주세요.'],
  noanswer:['I couldn’t find a supporting passage in the text checked. Try a different question or a word from the page.','확인한 원문에서 답의 근거를 찾지 못했어요. 질문을 바꾸거나 페이지에 나온 단어로 물어보세요.'],
  empty:['This page has no supported readable text. Text inside forms, images, and embedded frames is excluded.','이 페이지에서 읽을 수 있는 본문을 찾지 못했어요. 양식, 이미지, 삽입된 프레임은 읽지 않아요.'],
  firebaseLocal:['Answer from the text · Firebase on device','원문에서 찾은 답 · Firebase 기기 내 AI'],
  firebaseCloud:['Answer from the text · Firebase cloud','원문에서 찾은 답 · Firebase 클라우드'],
  muniGuide:['Continue with the Free Muni guide','Free Muni 한 단계 안내 열기'],
  sfplGuide:['Find Main Library hours step by step','중앙도서관 운영시간 한 단계 안내 열기'],
  cloudLabel:['Review a Firebase request','Firebase에 물어볼 내용 확인'],
  cloudInfo:['If needed, Firebase can send the question and only the excerpts below to Google. Consent applies to this request.','필요하면 Firebase가 아래 질문과 원문만 Google에 전송해요. 동의는 이번 요청 한 번에만 적용돼요.'],
  send:['Allow once and ask','이번 한 번 허용하고 묻기'],cancel:['Cancel this request','이번 요청 취소'],
  waitCloud:['Checking with Firebase…','Firebase에서 확인하고 있어요.'],
  failCloud:['Firebase could not answer. You can still use the on-device result.','Firebase 응답을 받지 못했어요. 기기에서 찾은 결과는 계속 확인할 수 있어요.'],
  noCloud:['Firebase found no supporting excerpt in this selection.','Firebase는 이 원문들에서 질문을 뒷받침할 구절을 찾지 못했어요.'],
  stopped:['Request canceled. You can ask again.','요청을 취소했어요. 다시 물어볼 수 있어요.'],
  reader:['Answer from the text · English reading model','원문에서 찾은 답 · 영어 독해 AI'],
  matched:['Related passage','질문과 관련된 구절'], ai:['Answer from the text · On-device AI','원문에서 찾은 답 · 기기 내 AI'],
  shown:['The original passage is highlighted on the page.','페이지에 원문을 강조했어요.'], source:['Source','출처'],
  readerMiss:['The reading model could not confirm an answer. This passage has matching words.','독해 모델이 답을 확인하지 못했어요. 질문과 표현이 일치하는 구절이에요.'],
  unverified:['The AI response could not be linked to the page. Here is a matching passage.','AI 응답의 근거를 확인할 수 없어 질문과 일치하는 원문을 보여드려요.']
};
const say=k=>words[k][ko?1:0];
document.documentElement.lang=ko?'ko':'en';
if(!sharingEnabled)words.intro=['Ask about the text on this tab and see where the answer came from.','지금 보는 페이지에 대해 물어보고 답의 근거를 원문에서 확인하세요.'];
for (const key of ['title','intro','label','ask','show']) $(key).textContent=say(key);
$('question').placeholder=say('placeholder');
const win=await chrome.windows.getCurrent();
let epoch=0, current=null;
function clear(note=''){
  epoch++;
  const old=current; current=null;
  old?.cloud?.controller.abort();
  old?.controller.abort();
  old?.port?.disconnect();
  $('cloud').hidden=true;$('cloud').open=false;$('cloud-question').textContent='';$('cloud-options').replaceChildren();$('cloud-status').textContent='';
  $('result').hidden=true;$('quote').textContent='';$('origin').textContent='';
  $('message').textContent=note;$('ask').disabled=false;
}
const pending=()=>Boolean(current);
chrome.tabs.onActivated.addListener(evt=>{if(evt.windowId===win.id){if(pending())clear(say('canceled'));refreshGuide();}});
chrome.tabs.onUpdated.addListener((id,change)=>{if(change.url || change.status==='loading'){if(id===current?.tabId)clear(say('canceled'));refreshGuide();}});
chrome.tabs.onRemoved.addListener(id=>{if(id===current?.tabId) clear(say('canceled'));});
window.addEventListener('pagehide',()=>clear());
async function grounded(question,allRows,signal){
  const rows=scopeToSection(question,allRows);
  const ranked=rank(question,rows);
  const related=ranked[0]?.row;
  const fallback=reason=>related?{row:related,quote:related.text,mode:'matched',note:reason}:null;
  async function portableAnswer(){
    if(!/^[\x20-\x7E\s’‘“”–—]+$/u.test(question) || !/[a-z]{2}/i.test(question))return fallback('unavailable');
    const shortlist=modelContext(rows,ranked).filter(row=>/[a-z]{3}/i.test(row.text)).slice(0,9);
    if(!shortlist.length)return fallback('unavailable');
    try{
      const predicted=await runReader(question,shortlist,signal);
      if(predicted.id===-1)return fallback('readerMiss');
      const answer=checkedQuote(predicted,shortlist);
      return answer?{...answer,mode:'reader'}:fallback('unverified');
    }catch(e){if(signal.aborted)throw e;return fallback('unavailable');}
  }
  const choices=choosePassages(question,rows);
  if(!choices.length || question.length>MAX_QUESTION) return portableAnswer();
  try{
    const res=await firebaseLocal({question,choices:choices.map(item=>item.text)},signal);
    if(res && res.choice>=0){const item=choices[res.choice];return {row:item.row,quote:item.text,mode:'firebaseLocal'};}
  }catch(e){if(signal.aborted)throw e;}
  return portableAnswer();
}
$('question').addEventListener('input',()=>{if(current) clear();});
$('form').addEventListener('submit',async e=>{
  e.preventDefault();
  const question=$('question').value.trim();if(!question){$('question').focus();return;}
  clear();const ticket=epoch, task={question,controller:new AbortController()};current=task;
  $('ask').disabled=true;$('message').textContent=say('read');
  const valid=()=>ticket===epoch && current===task;
  const timer=setTimeout(()=>{if(valid())clear(say('timedout'));},50000);
  task.controller.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  try{
    const [tab]=await chrome.tabs.query({active:true,windowId:win.id});
    if(!valid())return;
    if(!tab?.id||!/^https?:\/\//.test(tab.url||'')) {clear(say('nopage'));return;}
    task.tabId=tab.id;
    const [injected]=await chrome.scripting.executeScript({target:{tabId:tab.id},files:['ask/reader.js']});
    if(!valid())return;
    const port=chrome.tabs.connect(tab.id,{documentId:injected.documentId,name:'wsg-ask-page'});task.port=port;
    port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;if(valid())clear(say('canceled'));});
    port.onMessage.addListener(async msg=>{
      if(!valid())return;
      if(msg.type==='stale'){clear(say('canceled'));return;}
      if(msg.type==='passages'){
        if(!msg.rows.length){clear(say('empty'));return;}
        $('message').textContent=say('thinking');task.host=msg.host;
        task.choices=question.length<=MAX_QUESTION?choosePassages(question,msg.rows):[];
        try{
          const ans=await grounded(question,msg.rows,task.controller.signal);
          if(!valid())return;
          if(!ans){clearTimeout(timer);$('ask').disabled=false;$('message').textContent=say('noanswer');offerCloud(task);return;}
          task.choices=includeLocalEvidence(task.choices,ans);
          task.answer=ans;
          port.postMessage({type:'watch',id:ans.row.id});
        }catch{if(valid())clear(say('noanswer'));}
      }
      if(msg.type==='batch-checked' && task.cloud && (task.cloud.nonce===msg.nonce || task.cloud.finalNonce===msg.nonce)){
        const op=task.cloud;
        if(msg.nonce===op.finalNonce && op.finalCheck){op.finalCheck();op.finalCheck=null;return;}
        if(op.sent)return;
        const [tab]=await chrome.tabs.query({active:true,windowId:win.id});
        if(!valid() || task.cloud!==op || op.controller.signal.aborted)return;
        if(tab?.id!==task.tabId){clear(say('canceled'));return;}
        op.sent=true;
        try{
          const res=await askFirebase({question:task.question,choices:task.choices.map(x=>x.text)},op.controller.signal,async()=>{
            const active=await chrome.tabs.query({active:true,windowId:win.id});
            if(!valid() || task.cloud!==op || active[0]?.id!==task.tabId)throw Error('Tab changed');
            return new Promise((resolve,reject)=>{
              op.finalNonce=crypto.randomUUID();op.finalCheck=resolve;
              if(op.controller.signal.aborted){reject(Error('Canceled'));return;}
              op.controller.signal.addEventListener('abort',()=>reject(Error('Canceled')),{once:true});
              port.postMessage({type:'check-batch',ids:task.choices.map(x=>x.row.id),nonce:op.finalNonce});
            });
          });
          if(!valid() || task.cloud!==op)return;
          if(res.choice<0){$('cloud-status').textContent=say('noCloud');return;}
          const selected=task.choices[res.choice];
          task.answer={row:selected.row,quote:selected.text,mode:res.source==='ON_DEVICE'?'firebaseLocal':'firebaseCloud'};
          $('cloud-status').textContent='';$('cloud').open=false;
          port.postMessage({type:'watch',id:selected.row.id});
        }catch{if(valid() && task.cloud===op)$('cloud-status').textContent=say('failCloud');}
        finally{if(valid() && task.cloud===op){task.cloud=null;$('send-cloud').disabled=false;$('cancel-cloud').hidden=true;}}
      }
      if(msg.type==='verified' && msg.id===task.answer?.row.id){
        clearTimeout(timer);const ans=task.answer;
        $('answer-title').textContent=say(ans.mode);
        $('quote').textContent=ans.quote;$('origin').textContent=[say('source'),task.host,ans.row.section].filter(Boolean).join(' · ');
        $('message').textContent=ans.note?say(ans.note):'';$('result').hidden=false;
        $('ask').disabled=false;$('answer-title').focus();if(!task.offered)offerCloud(task);
      }
      if(msg.type==='shown')$('message').textContent=say('shown');
    });
    port.postMessage({type:'read'});
  }catch{if(valid())clear(say('nopage'));}
});
$('show').addEventListener('click',async()=>{
  const task=current;if(!task?.answer)return;
  const [tab]=await chrome.tabs.query({active:true,windowId:win.id});if(current!==task)return;
  if(tab?.id!==task.tabId){clear(say('canceled'));return;}
  try{task.port.postMessage({type:'show',id:task.answer.row.id});}catch{clear(say('canceled'));}
});

for(const [id,key] of Object.entries({'cloud-label':'cloudLabel','cloud-info':'cloudInfo','send-cloud':'send','cancel-cloud':'cancel'})) $(id).textContent=say(key);
function offerCloud(task){
  if(!sharingEnabled || !task.choices?.length)return;
  task.offered=true;$('cloud').hidden=false;$('cloud-question').textContent=task.question;
  $('cloud-options').replaceChildren(...task.choices.map(item=>{const li=document.createElement('li');li.textContent=item.text;return li;}));
  $('send-cloud').disabled=false;$('cancel-cloud').hidden=true;
}
function stopSharing(){
  const task=current;if(!task?.cloud)return;
  const op=task.cloud;task.cloud=null;op.controller.abort();
  $('send-cloud').disabled=false;$('cancel-cloud').hidden=true;$('cloud-status').textContent=say('stopped');
}
$('cloud').addEventListener('toggle',()=>{if(!$('cloud').open)stopSharing();});
$('cancel-cloud').addEventListener('click',stopSharing);
$('send-cloud').addEventListener('click',()=>{
  const task=current;if(!task?.choices?.length || task.cloud || !$('cloud').open)return;
  const nonce=crypto.randomUUID();task.cloud={nonce,controller:new AbortController(),sent:false};
  $('send-cloud').disabled=true;$('cancel-cloud').hidden=false;$('cloud-status').textContent=say('waitCloud');
  try{task.port.postMessage({type:'check-batch',ids:task.choices.map(x=>x.row.id),nonce});}
  catch{clear(say('canceled'));}
});
let guideEpoch=0,guideTab=null;
function guideFor(raw){
  try{
    const u=new URL(raw);
    if(u.search || u.username || u.password)return null;
    if(!u.hash && u.origin==='https://www.sfmta.com' && /^\/fares\/free-muni-seniors-ages-65\/?$/.test(u.pathname))return 'muniGuide';
    if((!u.hash || u.hash==='#!/filters?sort_by=weight&sort_order=ASC') && u.origin==='https://sfpl.org' && /^\/locations\/?$/.test(u.pathname))return 'sfplGuide';
  }catch{}
  return null;
}
async function refreshGuide(){
  const n=++guideEpoch;
  const [tab]=await chrome.tabs.query({active:true,windowId:win.id});
  if(n!==guideEpoch)return;
  const key=guideFor(tab?.url);if(!key){guideTab=null;$('guide-nav').hidden=true;return;}
  guideTab=tab;$('guided').textContent=say(key);$('guide-nav').hidden=false;
}
$('guided').addEventListener('click',async evt=>{
  evt.preventDefault();const shown=guideTab;
  const [tab]=await chrome.tabs.query({active:true,windowId:win.id});
  if(!shown || tab?.id!==shown.id || !guideFor(tab.url) || guideFor(tab.url)!==guideFor(shown.url)){refreshGuide();return;}
  clear();sessionStorage.setItem('wsg-guide-entry',JSON.stringify({id:tab.id,url:tab.url,time:Date.now()}));
  location.assign(chrome.runtime.getURL('panel.html'));
});
chrome.runtime.onMessage.addListener((msg,sender)=>{
  if(sender.id===chrome.runtime.id && msg?.kind==='wsg:refresh-guide' && msg.windowId===win.id)void refreshGuide();
});

refreshGuide();

$('close-panel').textContent=ko?'패널 닫기':'Close panel';
async function closeQuestions(){
  clear();
  await chrome.sidePanel.close({windowId:win.id});
}
$('close-panel').addEventListener('click',closeQuestions);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.isComposing&&!e.defaultPrevented){
    e.preventDefault();
    if(current?.cloud){stopSharing();return;}
    void closeQuestions();
  }
});

$('provider-notice').textContent=ko?'클라우드 요청에는 Google reCAPTCHA가 적용돼요.':'Cloud requests use Google reCAPTCHA.';
$('privacy-link').textContent=ko?'개인정보처리방침':'Privacy Policy';
$('terms-link').textContent=ko?'이용약관':'Terms of Service';
