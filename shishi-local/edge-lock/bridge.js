'use strict';
// 隔离运行。只传锁屏时间和连通状态，不访问网页的存储、表单或学习数据。
(()=>{
  if (window.top !== window || location.protocol !== 'file:' || location.host || location.search ||
      !location.pathname.endsWith('/shishi-local/index.html') ||
      !document.querySelector('meta[name="application-name"][content="Shishi Local"]')) return;
  let inPage=true, pending=false, last=0;
  function tell(ok,at=0) {
    if (!inPage) return;
    if (Number.isSafeInteger(at) && at>last && at<=Date.now()) last=at;
    document.dispatchEvent(new CustomEvent('shishi:edge-state',{detail:ok?String(last):'off'}));
  }
  async function watch(){
    if (!inPage || pending) return;
    pending=true;
    try {
      const reply=await chrome.runtime.sendMessage({kind:'watch'});
      tell(reply?.ok===true,reply?.at);
    } catch { tell(false); }
    finally { pending=false; }
  }
  chrome.runtime.onMessage.addListener((message,sender)=>{
    if (sender.id===chrome.runtime.id && message?.kind==='locked') tell(true,message.at);
  });
  document.addEventListener('shishi:edge-check',watch);
  window.addEventListener('pagehide',()=>{
    inPage=false;
    try {chrome.runtime.sendMessage({kind:'leave'}).catch(()=>{});} catch {}
  });
  window.addEventListener('pageshow',()=>{inPage=true;watch();});
  watch();
})();
