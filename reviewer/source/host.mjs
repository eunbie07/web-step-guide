import {initializeApp,setLogLevel} from '@firebase/app';
import {getAI,getGenerativeModel,GoogleAIBackend,InferenceMode,InferenceSource} from '@firebase/ai';
import {configureCheck} from 'wsg-attestation';
import {validPayload,selectionSchema,promptFor,decodeChoice} from '../extension/ask/contract.mjs';
const parentOrigin=WSG_PARENT;
let active, ai;
function ensureAI(){
  if(!ai){
    const {apiKey,appId,projectId,siteKey}=globalThis.webStepGuideReviewerConfig;
    setLogLevel('silent');
    const app=initializeApp({apiKey,appId,projectId},{name:'ask-and-guide',automaticDataCollectionEnabled:false});
    configureCheck(app,siteKey);
    ai=getAI(app,{backend:new GoogleAIBackend(),useLimitedUseAppCheckTokens:true});
  }
  return ai;
}
window.addEventListener('message',async({source,origin,data})=>{
  if(window.parent===window || source!==window.parent || origin!==parentOrigin || !data || typeof data.id!=='string' || !/^[a-f0-9-]{36}$/.test(data.id))return;
  if(data.kind==='wsg:cancel'){if(active?.id===data.id)active.controller.abort();return;}
  if(data.kind!=='wsg:ask' || active || !validPayload(data.payload) || Object.keys(data).length!==3)return;
  const {id,payload}=data,controller=new AbortController();active={id,controller};
  try{
    const prompt=promptFor(payload);
    const language=/[가-힣]/u.test(payload.question)?'ko':'en';
    const model=getGenerativeModel(ensureAI(),{mode:InferenceMode.PREFER_ON_DEVICE,
      onDeviceParams:{createOptions:{expectedInputs:[{type:'text',languages:[language]}],expectedOutputs:[{type:'text',languages:['en']}],signal:controller.signal},promptOptions:{responseConstraint:selectionSchema,signal:controller.signal}},
      inCloudParams:{model:globalThis.webStepGuideReviewerConfig.cloudModel,generationConfig:{responseMimeType:'application/json',responseSchema:selectionSchema,temperature:0}}});
    const {response}=await model.generateContent(prompt,{signal:controller.signal,timeout:30000});
    const choice=decodeChoice(response.text(),payload.choices.length);
    if(choice===null || ![InferenceSource.ON_DEVICE,InferenceSource.IN_CLOUD].includes(response.inferenceSource)) throw Error('Unsupported response');
    if(!controller.signal.aborted)source.postMessage({kind:'wsg:result',id,choice,source:response.inferenceSource===InferenceSource.ON_DEVICE?'ON_DEVICE':'IN_CLOUD'},parentOrigin);
  }catch{if(!controller.signal.aborted)source.postMessage({kind:'wsg:error',id},parentOrigin);}
  finally{active=null;}
});
window.parent.postMessage({kind:'wsg:ready'},parentOrigin);
