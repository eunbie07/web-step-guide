import * as ort from './vendor/ort.wasm.min.mjs';
const asset=name=>new URL('./vendor/'+name,import.meta.url).href;
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;
ort.env.wasm.wasmPaths=new URL('./vendor/',import.meta.url).href;
let model, vocab;
const ready=Promise.all([
  ort.InferenceSession.create(asset('model.onnx'),{executionProviders:['wasm']}),
  fetch(asset('vocab.txt')).then(r=>r.text())
]).then(([runtime,rawVocabulary])=>{
  model=runtime;vocab=new Map(rawVocabulary.trimEnd().split(/\r?\n/).map((word,i)=>[word,i]));
});
function tokenize(text){
  const tokens=[];
  for(const m of text.matchAll(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)){
    const original=m[0];
    const word=original.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
    let pieces=[],i=0;
    while(i<word.length&&word.length<=100){
      let end=word.length,id;
      while(end>i){
        id=vocab.get((i?'##':'')+word.slice(i,end));
        if(id!==undefined)break;
        end--;
      }
      if(end===i)break;
      pieces.push({id,start:m.index+i,end:m.index+Math.min(end,original.length)});
      i=end;
    }
    if(i!==word.length)pieces=[{id:100,start:m.index,end:m.index+original.length}];
    tokens.push(...pieces);
  }
  return tokens;
}
function tensor(ids){return new ort.Tensor('int64',BigInt64Array.from(ids,BigInt),[1,ids.length]);}
function evidenceSentence(text, start, end){
  for(const seg of new Intl.Segmenter('en',{granularity:'sentence'}).segment(text)){
    if(seg.index<=start && seg.index+seg.segment.length>=end) return seg.segment.trim();
  }
  return text;
}
async function score(q,row){
  const ctx=tokenize(row.text);
  const capacity=320-q.length-3;
  let best=null;
  for(let offset=0;offset<ctx.length;offset+=capacity-32){
    const piece=ctx.slice(offset,offset+capacity);
    const ids=[101,...q,102,...piece.map(x=>x.id),102], first=q.length+2;
    const feeds={input_ids:tensor(ids),attention_mask:tensor(ids.map(()=>1)),token_type_ids:tensor(ids.map((_,i)=>Number(i>=first)))};
    let output;
    try{
      output=await model.run(Object.fromEntries(model.inputNames.map(k=>[k,feeds[k]])));
      const a=output.start_logits.data,b=output.end_logits.data,baseline=a[0]+b[0];
      for(let i=0;i<piece.length;i++)for(let j=i;j<Math.min(i+32,piece.length);j++){
        const margin=a[first+i]+b[first+j]-baseline;
        if(!best||margin>best.margin) best={margin,start:piece[i].start,end:piece[j].end};
      }
    } finally {
      Object.values(feeds).forEach(x=>x.dispose());
      if(output)Object.values(output).forEach(x=>x.dispose());
    }
    if(offset+capacity>=ctx.length)break;
  }
  return best?{id:row.id,margin:best.margin,quote:evidenceSentence(row.text,best.start,best.end)}:null;
}
self.onmessage=async({data})=>{
  try{
    await ready;
    const q=tokenize(data.question).slice(0,60).map(t=>t.id);
    let best=null;
    for(const row of data.rows){
      const result=await score(q,row);
      if(result&&(!best||result.margin>best.margin))best=result;
    }
    self.postMessage(best&&best.margin>=3?{id:best.id,quote:best.quote}:{id:-1,quote:''});
  }catch{self.postMessage({error:'inference'});}
};
