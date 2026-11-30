import {bridgeURL} from './cloud-target.mjs';
import {validPayload} from './contract.mjs';
export function askFirebase(payload,signal,beforeSend) {
  signal.throwIfAborted();if(!validPayload(payload))throw Error('Invalid question');
  const url=new URL(bridgeURL),id=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const frame=document.createElement('iframe');
    frame.hidden=true;frame.title='Firebase App Check';frame.sandbox='allow-scripts allow-same-origin';
    frame.allow='language-model';frame.referrerPolicy='no-referrer';let sent=false,preparing=false,finished=false;
    const finish=(fn,arg)=>{if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);window.removeEventListener('message',receive);frame.remove();fn(arg);};
    const cancel=()=>{if(sent)frame.contentWindow?.postMessage({kind:'wsg:cancel',id},url.origin);finish(reject,new Error('Canceled'));};
    const timer=setTimeout(()=>finish(reject,new Error('Firebase unavailable')),35000);
    async function receive(e){
      if(e.origin!==url.origin||e.source!==frame.contentWindow)return;
      const x=e.data;
      if(x?.kind==='wsg:ready' && !preparing && !signal.aborted){
        preparing=true;
        try{
          await beforeSend();
          if(finished || signal.aborted)return;
          sent=true;frame.contentWindow.postMessage({kind:'wsg:ask',id,payload},url.origin);
        }catch{finish(reject,new Error('Page changed'));}
        return;
      }
      if(!sent||x?.id!==id)return;
      if(x.kind==='wsg:error'){finish(reject,new Error('Firebase unavailable'));return;}
      if(x.kind==='wsg:result' && ['IN_CLOUD','ON_DEVICE'].includes(x.source) && Number.isInteger(x.choice) && x.choice>=-1 && x.choice<payload.choices.length)finish(resolve,{source:x.source,choice:x.choice});
    }
    window.addEventListener('message',receive);signal.addEventListener('abort',cancel,{once:true});
    frame.onerror=()=>finish(reject,new Error('Could not open Firebase'));frame.src=url.href;document.body.append(frame);
  });
}
