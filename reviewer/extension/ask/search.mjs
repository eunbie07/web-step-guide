const stop = new Set(('a an the and or of on in for to with is are was were do does did can could would should what which when why how who where i me my we you your these those this that it they their as by at be about from please tell find page according'.split(' ')));
const endings = /(?:에서는|에서도|으로는|에서|에게|에는|으로|은|는|을|를|이|가|와|과|에)$/u;
function terms(text) {
  const raw = text.toLocaleLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu) || [];
  return [...new Set(raw.filter(s => s.length > 1 && !stop.has(s)).map(s => {
    if (/[가-힣]/u.test(s)) return s.replace(endings,'') || s;
    return s.length>4 ? s.replace(/ies$/,'y').replace(/(?:ing|ed|s)$/,'') : s;
  }))];
}
export function rank(question, rows) {
  const q = terms(question);
  if (!q.length) return [];
  const docs = rows.map(r => new Set(terms(r.text)));
  const weights = new Map(q.map(w => [w, 1 + Math.log((rows.length+1) / (1+docs.filter(d=>d.has(w)).length))]));
  return rows.map((r,i) => {
    const matches=q.filter(w=>docs[i].has(w));
    const score=matches.reduce((sum,w)=>sum+weights.get(w),0)*(1+matches.length/q.length)/(1+Math.log1p(docs[i].size)/10);
    return {row:r,score,count:matches.length};
  }).filter(x=>x.count).sort((a,b)=>b.score-a.score || a.row.id-b.row.id);
}
export function modelContext(rows, ranked) {
  const selected=new Map();
  for (const {row} of ranked.slice(0,8)) selected.set(row.id,row);
  // Include unranked material for questions that paraphrase the page.
  for (let i=0;i<Math.min(rows.length,16);i++) {
    const row=rows[Math.floor(i*rows.length/Math.min(rows.length,16))];
    selected.set(row.id,row);
  }
  let length=0;
  return [...selected.values()].filter(row=>{if(length+row.text.length>9500)return false;length+=row.text.length;return true;});
}
export function checkedQuote(value, rows) {
  const row=rows.find(r=>r.id===value?.id);
  const quote=typeof value?.quote==='string' ? value.quote.trim() : '';
  return row && quote.length>=5 && row.text.includes(quote) ? {row,quote} : null;
}

// If the question names a section, compare passages under that heading first.
// This keeps an explicitly requested policy distinct from a nearby exception.
export function scopeToSection(question, rows) {
  const query = new Set(terms(question));
  const sections = [...new Set(rows.map(row=>row.section).filter(Boolean))];
  const scores = sections.map(section=>{
    const words = terms(section), hits = words.filter(word=>query.has(word)).length;
    return {section,hits,coverage:hits/Math.max(1,words.length)};
  }).filter(s=>s.hits>=2 && s.coverage>=2/3)
    .sort((a,b)=>b.hits-a.hits || b.coverage-a.coverage);
  const [best,next]=scores;
  if (!best || (next && next.hits===best.hits && next.coverage===best.coverage)) return rows;
  return rows.filter(row=>row.section===best.section && row.text!==best.section);
}
