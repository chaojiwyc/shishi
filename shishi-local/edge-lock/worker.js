'use strict';
// 只接受这个扩展在指定本地文件顶层发来的消息。会话内存只保存接收端和最近一次锁屏时间。
const cache = chrome.storage.session;
const slot = tab => 'page-' + tab;
let queue = Promise.resolve();
function serial(work) {
  const job = queue.then(work);
  queue = job.catch(()=>{});
  return job;
}
function valid(sender) {
  if (!sender.url || !URL.canParse(sender.url)) return false;
  const url = new URL(sender.url);
  return sender.id===chrome.runtime.id && sender.frameId===0 && sender.tab?.id>=0 &&
    !!sender.documentId && url.protocol==='file:' && !url.host && !url.search &&
    url.pathname.endsWith('/shishi-local/index.html');
}
chrome.runtime.onMessage.addListener((request,sender,respond)=>{
  if (!valid(sender) || !['watch','leave'].includes(request?.kind)) return;
  const key=slot(sender.tab.id);
  serial(async()=>{
    const saved=(await cache.get(key))[key];
    if (request.kind==='leave') {
      if (saved?.doc===sender.documentId) await cache.remove(key);
      return {ok:true};
    }
    const state=await chrome.idle.queryState(60);
    if (!['active','idle','locked'].includes(state)) return {ok:false};
    const page=saved?.doc===sender.documentId?saved:{doc:sender.documentId,at:0};
    if (page!==saved) await cache.set({[key]:page});
    return {ok:true,at:page.at};
  }).then(respond,()=>respond({ok:false}));
  return true;
});
chrome.tabs.onRemoved.addListener(tab=>{
  serial(async()=>{const key=slot(tab);if ((await cache.get(key))[key]) await cache.remove(key);});
});
// 后台可随时由 Edge 休眠，锁屏事件会唤起它。忽略 idle 和 active，不记录键鼠活动。
function onIdleState(state) {
  if (state!=='locked') return;
  const at=Date.now();
  return serial(async()=>{
    const pages=await cache.get(null);
    for (const [key,page] of Object.entries(pages)) {
      if (!/^page-\d+$/.test(key) || !page.doc) continue;
      await cache.set({[key]:{doc:page.doc,at}});
      // 不等待冻结中的标签页。回到前台时也能重新拿到相同时间戳。
      chrome.tabs.sendMessage(Number(key.slice(5)),{kind:'locked',at},{documentId:page.doc})
        .catch(()=>{});
    }
  });
}
chrome.idle.onStateChanged.addListener(onIdleState);
