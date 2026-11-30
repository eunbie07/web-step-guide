(() => {
  // executeScript may run again for a second question in the same document.
  if (globalThis.__wsgPageReader) return;
  globalThis.__wsgPageReader = true;
  const candidates = 'p, li, dd, dt, td, th, h1, h2, h3, h4, figcaption, summary, blockquote';
  const excluded = 'form, input, textarea, select, option, button, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="dialog"], [aria-hidden="true"], [hidden], [inert], nav, footer, script, style, pre, iframe';
  const clean = text => text.replace(/\s+/gu, ' ').trim();
  function readable(element) {
    return element.isConnected && !element.closest(excluded) && !element.querySelector(excluded) &&
      element.checkVisibility({opacityProperty:true, visibilityProperty:true}) && element.getClientRects().length > 0;
  }
  function gather() {
    const root = document.querySelector('main, [role="main"]') || document.body;
    if (!root) return [];
    const rows = [], counts = new Map();
    let section = '', heading = null;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode(el) {
        if (el.matches(excluded)) return NodeFilter.FILTER_REJECT;
        return el.matches(candidates) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    let n = 0, total = 0;
    while (n++ < 1000 && rows.length < 200 && total < 95000 && walker.nextNode()) {
      const el = walker.currentNode;
      if (el.querySelector(candidates) || !readable(el)) continue;
      const text = clean(el.innerText);
      if (el.matches('h1,h2,h3,h4,dt') || (el.matches('p') && el.children.length===1 && el.firstElementChild.matches('strong,b') && clean(el.firstElementChild.innerText)===text)) { section=text.slice(0,120); heading=el; }
      if (text.length < 12 || text.length > 1600) continue;
      counts.set(text, (counts.get(text) || 0) + 1);
      rows.push({el, text, section, heading}); total += text.length;
    }
    return rows.filter(row => counts.get(row.text) === 1);
  }
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'wsg-ask-page' || port.sender?.id !== chrome.runtime.id) return;
    const initialUrl = location.href;
    let rows = [], watched = null, animation = null, timer = null;
    let observer = null;
    const post = m => { try { port.postMessage(m); } catch {} };
    function valid(row) {
      return location.href === initialUrl && row && readable(row.el) && clean(row.el.innerText) === row.text &&
        (!row.heading || (readable(row.heading) && clean(row.heading.innerText).slice(0,120)===row.section));
    }
    function reset() {
      observer?.disconnect(); observer = null;
      clearTimeout(timer); timer = null;
      animation?.cancel(); animation = null;
      watched = null;
    }
    function stale() { reset(); rows = []; post({type:'stale'}); }
    port.onDisconnect.addListener(() => { reset(); rows = []; });
    port.onMessage.addListener(msg => {
      if (!/^https?:$/.test(location.protocol) || initialUrl !== location.href) { stale(); return; }
      if (msg.type === 'read') {
        reset(); rows = gather();
        post({type:'passages', host:location.hostname, rows:rows.map(({text,section}, id) => ({id,text,section}))});
        return;
      }
      if(msg.type==='check-batch'){
        if(!Array.isArray(msg.ids) || !msg.ids.length || msg.ids.length>4 || !msg.ids.every(id=>Number.isInteger(id) && valid(rows[id]))){stale();return;}
        post({type:'batch-checked',nonce:msg.nonce});return;
      }
      const row = rows[msg.id];
      if (!Number.isInteger(msg.id) || !valid(row)) { stale(); return; }
      if (msg.type === 'watch') {
        reset(); watched = row;
        observer = new MutationObserver(() => {
          if (timer !== null) return;
          timer = setTimeout(() => { timer=null; if (watched && !valid(watched)) stale(); }, 80);
        });
        observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,
          attributeFilter:['style','class','hidden','aria-hidden','inert','open','contenteditable']});
        post({type:'verified',id:msg.id});
      }
      if (msg.type === 'show' && watched === row) {
        animation?.cancel();
        row.el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
        animation = row.el.animate([{outline:'4px solid #005f67',outlineOffset:'3px',backgroundColor:'#fff0a8',color:'#152627'},
                                    {outline:'4px solid #005f67',outlineOffset:'3px',backgroundColor:'#fff0a8',color:'#152627'}],
                                   {duration:8000});
        post({type:'shown',id:msg.id});
      }
    });
  });
})();
