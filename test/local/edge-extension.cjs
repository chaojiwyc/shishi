'use strict';
const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const folder=path.resolve(__dirname,'../../shishi-local');
const site=pathToFileURL(path.join(folder,'index.html')).href;
const dir=path.join(folder,'edge-lock');
const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
assert.deepEqual(manifest.permissions,['idle','storage']);
assert(!manifest.host_permissions);
assert.deepEqual(manifest.content_scripts[0].matches,['file:///*/shishi-local/index.html']);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 // 同一份离线包在未安装扩展时也应能独立计时和恢复。
 const plain=await chromium.launch({channel:'chromium',headless:true});
 try {
   const page=await plain.newPage({offline:true});
   const failures=[];
   page.on('pageerror',e=>failures.push(e.message));
   page.on('requestfailed',r=>failures.push(r.url()));
   page.setDefaultTimeout(5000);
   await page.goto(site);
   assert.equal(await page.textContent('#guardLabel'),'休眠保护已开');
   assert.deepEqual(await page.evaluate(()=>[data.sessions.length,data.tasks.length]),[0,0]);
   await page.click('#startBtn');
   await sleep(1100);
   await page.reload();
   await page.waitForFunction(()=>T.running);
   await page.click('#finishBtn');
   assert.equal(await page.evaluate(()=>data.sessions.length),1);
   assert.deepEqual(failures,[]);
   console.log('PASS offline startup, empty history, timer reload and save without extension');
 } finally {await plain.close();}
 const b=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,offline:true,args:['--disable-extensions-except='+dir,'--load-extension='+dir],reducedMotion:'reduce',locale:'zh-CN'});
 try {
 const p=await b.newPage(), errors=[];
 p.setDefaultTimeout(4800);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external request')});
 await p.addInitScript(()=>{window.probe=[];document.addEventListener('shishi:edge-state',e=>probe.push(e.detail));});
 const read=()=>p.evaluate(()=>({running:T.running,paused:T.pauseInfo?.kind,at:T.pauseInfo?.at,elapsed:T.accumulated,start:T.startedAt,sessions:data.sessions.length}));
 const label=t=>p.waitForFunction(t=>document.querySelector('#guardLabel').textContent===t,t);
 await p.goto(site+'#home');
 await label('锁屏保护已就绪');
 const worker=b.serviceWorkers().find(w=>w.url().endsWith('/worker.js'));
 assert(worker);
 const event=state=>worker.evaluate(s=>onIdleState(s),state);
 const cache=()=>worker.evaluate(()=>chrome.storage.session.get(null));
 assert(await worker.evaluate(()=>chrome.idle.onStateChanged.hasListener(onIdleState)));
 assert.equal(Object.keys(await cache()).length,1);
 await p.click('#guardQuick');assert.match(await p.textContent('#lockStatus'),/Edge 扩展/);
 await p.click('#guardDialog .primary');
 await p.click('#startBtn');await label('锁屏保护中');
 const {start}=await read();await sleep(1400);
 if(process.env.SLEEP_WORKER==='1'){
   const blank=await b.newPage();
   await blank.bringToFront();
   await sleep(37000);
   console.log('Passed 37s without input. Timer running:',(await read()).running);
   assert((await read()).running);
 }
 await event('idle');await event('active');assert((await read()).running);
 console.log('PASS exact URL, Edge-style bookmark #home, service worker subscription, idle and active ignored');
 await event('locked');await p.bringToFront();await p.waitForFunction(()=>T.pauseInfo?.kind==='lock');
 const paused=await read();
 assert.equal(paused.elapsed,paused.at-start);assert.equal(paused.running,false);assert.equal(paused.sessions,0);
 await event('active');await sleep(180);assert.deepEqual(await read(),paused);
 await p.reload();await label('锁屏保护已就绪');assert.deepEqual(await read(),paused);
 await p.click('#startBtn');await p.click('#guardQuick');await p.click('#watchLock');
 await label('锁屏暂停已关');await event('locked');await sleep(300);assert((await read()).running);
 await p.click('#watchLock');await label('锁屏保护中');
 await p.click('#guardDialog .primary');await p.click('nav a[href="#stats"]');await p.waitForSelector('#stats');
 await event('locked');await p.waitForFunction(()=>!T.running);
 assert.equal((await read()).paused,'lock');await p.click('nav a[href="#home"]');await p.click('#finishBtn');assert.equal((await read()).sessions,1);
 console.log('PASS pause at original timestamp, manual resume, no double count, reload, switch, navigation');
 await p.click('#guardQuick');await sleep(100);await event('locked');await p.waitForSelector('#lockTest:visible');
 await p.click('#guardDialog .primary');
 const unrelated=await b.newPage();
 await unrelated.goto(pathToFileURL(path.join(folder,'README.md')).href);
 await sleep(350);assert.equal(Object.keys(await cache()).length,1);
 await p.close();
 for(let i=0;i<25 && Object.keys(await cache()).length;i++)await sleep(100);
 assert.deepEqual(await cache(),{});
 console.log('PASS in-page lock self test, unrelated file excluded, closing the page clears subscription, zero external requests');
 assert.deepEqual(errors,[]);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
