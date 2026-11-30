export function runReader(question,rows,signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./reader-model.mjs',import.meta.url),{type:'module'});
    const deadline=setTimeout(()=>finish(reject,new Error('Model timed out')),18000);
    function finish(fn,result) {
      clearTimeout(deadline);
      signal.removeEventListener('abort',abort);
      worker.terminate(); fn(result);
    }
    const abort=()=>finish(reject,signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    worker.onmessage=e=>e.data.error?finish(reject,new Error('Model unavailable')):finish(resolve,e.data);
    worker.onerror=()=>finish(reject,new Error('Model unavailable'));
    worker.postMessage({question,rows});
  });
}
