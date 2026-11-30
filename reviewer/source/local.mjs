import {initializeApp} from '@firebase/app';
import {getAI,getGenerativeModel,InferenceMode,InferenceSource} from '@firebase/ai';
import {selectionSchema,promptFor,decodeChoice} from '../extension/ask/contract.mjs';
let ai;
export async function firebaseLocal(payload,signal) {
  const native=globalThis.LanguageModel;
  const lang=/[가-힣]/u.test(payload.question)?'ko':'en';
  const options={expectedInputs:[{type:'text',languages:[lang]}],expectedOutputs:[{type:'text',languages:['en']}]};
  if(!native?.availability || await native.availability(options)!=='available')return null;
  signal.throwIfAborted();
  ai??=getAI(initializeApp({apiKey:'local-only',appId:'local-only',projectId:'local-only'},{name:'wsg-ask-local',automaticDataCollectionEnabled:false}));
  const model=getGenerativeModel(ai,{mode:InferenceMode.ONLY_ON_DEVICE,onDeviceParams:{createOptions:{...options,signal},promptOptions:{responseConstraint:selectionSchema,signal}}});
  const adapter=model.chromeAdapter;
  if(adapter?.mode!==InferenceMode.ONLY_ON_DEVICE || adapter.languageModelProvider!==native)return null;
  async function ready(opts){
    signal.throwIfAborted();
    if(globalThis.LanguageModel!==native || await native.availability(opts)!=='available')throw Error('Model changed');
    signal.throwIfAborted();return 'available';
  }
  adapter.languageModelProvider={availability:ready,async create(opts){await ready(opts);return native.create(opts);}};
  const {response}=await model.generateContent(promptFor(payload),{signal,timeout:26000});
  if(response.inferenceSource!==InferenceSource.ON_DEVICE)throw Error('Unexpected local source');
  const choice=decodeChoice(response.text(),payload.choices.length);
  if(choice===null)throw Error('Invalid Firebase result');
  return {choice,source:'ON_DEVICE'};
}
