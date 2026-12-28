'use strict';
// Node 22+; runs the publicly served scripts, without network, DOM or user storage.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {join} = require('node:path');
const {readFileSync} = require('node:fs');
const source = file=>readFileSync(join(__dirname,'..','public',file),'utf8');
const mergeScript = new vm.Script(source('merge.js'),{filename:'hosted/public/merge.js'});
const storeScript = new vm.Script(source('sync-store.js'),{filename:'hosted/public/sync-store.js'});
const engineContext = vm.createContext({});
mergeScript.runInContext(engineContext);
const M = engineContext.StudyMerge;
const copy = x=>JSON.parse(JSON.stringify(x));
const key = 'study-supervisor-v1';
const initial = ()=>({
  sessions:[],tasks:[],subjects:[],subjectSettings:[],goal:120,examDate:null,
  timer:null,reminderDays:7,backupSince:1000,lastBackup:0,remindAfter:0,
  quotePool:[],quoteUpdatedAt:0,todayQuote:null
});
const session = id=>({id,subject:'数学',start:10000,end:20000,duration:10000});
const task = id=>({id,text:'完成练习',date:'2027-01-01',priority:'high',done:false,createdAt:30000});
const profile = ()=>({
  ...initial(), goal:210, examDate:'2027-12-18',
  sessions:[session('s')], tasks:[task('t')], subjects:['数学'],
  subjectSettings:[{name:'数学',minutes:80,color:'#ABCDEF'}]
});
const names = a=>Array.from(a,s=>s.id).sort();
const json = (obj,status=200)=>Response.json(obj,{status});
let clock = 1734000000000;

function cloud(seed) {
  const server={
    owner:'account-a',revision:seed?1:0,document:M.capture(M.empty(),seed||initial(),'seed',clock++),
    log:[],hook:null,
    view(){return M.apply(server.document,initial());},
    edit(callback){
      const value=server.view();
      callback(value);
      server.document=M.capture(server.document,value,'other',clock++);
      server.revision++;
    },
    async fetch(path,options) {
      const method=options.method,body=options.body?JSON.parse(options.body):null;
      const call={method,path,body,options};
      server.log.push(call);
      if(server.hook){
        const reply=await server.hook(call);
        if(reply) return reply;
      }
      const owner=server.owner;
      if(!owner)return json({error:'signin'},401);
      if(method==='GET'){
        const known=new URL(path,'https://not-a-server.invalid').searchParams.get('revision');
        return json({owner,revision:server.revision,updated:clock++,...(known===String(server.revision)?
          {unchanged:true}:{document:server.document})});
      }
      if (body.owner!==owner)return json({error:'owner'},403);
      if (body.revision!==server.revision)return json({error:'conflict'},409);
      const joined=M.merge(server.document,body.document);
      if(JSON.stringify(joined)!==JSON.stringify(body.document))return json({error:'merge_required'},409);
      server.document=joined;
      return json({owner,revision:++server.revision,updated:clock++});
    }
  };
  return server;
}

function disk(start=null) {
  return {
    raw:typeof start==='string'?start:start?JSON.stringify(start):null,
    readError:false,writeError:false,writes:0,
    getItem(k) {
      assert.equal(k,key);
      if(this.readError) throw new DOMException('storage read denied','SecurityError');
      return this.raw;
    },
    setItem(k,v) {
      assert.equal(k,key);
      if(this.writeError)throw new DOMException('storage full','QuotaExceededError');
      this.raw=v;this.writes++;
    },
    value(){return JSON.parse(this.raw);}
  };
}
let device=0;
function client(server,storage=disk(),online=true) {
  const events={};
  const listener=(type,cb)=>(events[type]??=[]).push(cb);
  const fire=(type,e={})=>(events[type]||[]).forEach(cb=>cb(e));
  const jobs=new Map();
  let serial=0;
  function schedule(cb,delay){jobs.set(++serial,{cb,delay});return serial;}
  const navigator={onLine:online};
  const document={hidden:false,addEventListener:listener};
  const runtime={
    Blob,AbortController,URL,document,navigator,console,localStorage:storage,
    crypto:{getRandomValues(buffer){buffer.fill(++device);return buffer;}},
    fetch:(path,options)=>server.fetch(path,options),
    Date:class extends Date{static now(){return ++clock;}},
    addEventListener:listener,setInterval:()=>0,setTimeout:schedule,clearTimeout:id=>jobs.delete(id),
    alert:()=>{}
  };
  runtime.window=runtime;
  const ctx=vm.createContext(runtime);
  mergeScript.runInContext(ctx);
  storeScript.runInContext(ctx);
  const api=ctx.ShishiCloud;
  const model=api.load(key,initial());
  const statuses=[];
  let refreshed=0;
  api.start(view=>statuses.push(copy(view)),()=>{refreshed++;});
  return {
    api,model,storage,document,statuses,fire,
    get state(){return statuses.at(-1);},
    get refreshed(){return refreshed;},
    get pendingDelays(){return Array.from(jobs.values(),v=>v.delay);},
    save(callback){callback(model);return api.save(model);},
    sync:()=>api.sync(),
    notifyStorage(){fire('storage',{storageArea:storage,key});},
    setOnline(value){navigator.onLine=value;fire(value?'online':'offline');}
  };
}

test('空设备先完整获取，成功后使用修订号，计时与名言不触发上传',async()=>{
  const server=cloud(profile()), a=client(server);
  assert.equal(a.api.canReplace(),false);
  await a.sync();
  assert.equal(a.state.status,'synced');
  assert.equal(a.api.canReplace(),true);
  assert.equal(server.log.length,1);
  assert.equal(server.log[0].path,'/api/sync');
  assert.equal(server.log[0].options.credentials,'same-origin');
  assert.equal(server.log[0].options.headers['X-Shishi-Client'],'1');
  assert.deepEqual(copy(a.model),profile());
  assert.equal(a.state.owner,true);
  assert.equal(a.state.dirty,false);
  const before=a.refreshed;
  assert.ok(a.save(d=>{d.timer={subject:'本机',savedAt:1000};d.quotePool=[{text:'设备本地'}];}));
  await a.sync();
  assert.equal(a.refreshed,before);
  assert.equal(server.log[1].path,'/api/sync?revision=1');
  assert.equal(server.log.filter(c=>c.method==='PUT').length,0);
  assert.equal(a.storage.value().local.timer.subject,'本机');
  assert.equal(a.storage.value().format,2);
});

test('旧版存储和备份增量导入，重复导入幂等，不覆盖已同步值或复活已删除任务',async()=>{
  const server=cloud(profile());
  const old={...profile(),goal:320,sessions:[session('old')],tasks:[task('t')],timer:{subject:'本机计时',savedAt:10000}};
  old.tasks[0].text='旧版标题';
  const a=client(server,disk(old));
  await a.sync();
  assert.deepEqual(names(a.model.sessions),['old','s']);
  assert.equal(a.model.tasks[0].text,'完成练习');
  assert.equal(a.model.goal,210);
  assert.equal(a.model.timer.subject,'本机计时');
  assert.equal(JSON.stringify(server.log).includes('本机计时'),false);
  assert.equal(a.storage.value().format,2);
  a.save(d=>{d.tasks=[];});
  await a.sync();
  const backup={...old,tasks:[task('t'),task('n')],timer:{subject:'外部备份计时'}};
  assert.equal(a.api.importBackup(backup),true);
  assert.equal(a.api.importBackup(backup),false);
  assert.deepEqual(names(a.model.tasks),['n']);
  assert.equal(a.model.timer.subject,'本机计时');
  await a.sync();
  assert.deepEqual(names(server.view().tasks),['n']);
  assert.equal(server.view().goal,210);
  assert.equal(a.state.status,'synced');
});

test('绑定账号变化时，即使 revision 相同且返回 unchanged 也不会提交或误显示已同步',async()=>{
  const server=cloud(profile()), a=client(server);
  await a.sync();
  a.save(d=>d.tasks.push(task('local')));
  server.owner='account-b';
  const before=a.storage.raw;
  await a.sync();
  assert.equal(server.log.at(-1).path,'/api/sync?revision=1');
  assert.equal(a.state.status,'account');
  assert.equal(a.state.dirty,true);
  assert.equal(a.api.canReplace(),false);
  assert.equal(a.storage.raw,before);
  assert.equal(server.log.filter(c=>c.method==='PUT').length,0);
  server.owner='account-a';
  await a.sync();
  assert.deepEqual(names(server.view().tasks),['local','t']);
  assert.equal(a.state.status,'synced');
});

test('提交尚未返回又编辑一次，第二次变更跟随首个回复继续上传',async()=>{
  const server=cloud(), a=client(server);
  await a.sync();
  a.save(d=>d.tasks.push(task('first')));
  const started=Promise.withResolvers(),control=Promise.withResolvers();
  server.hook=async c=>{
    if(c.method==='PUT'){
      server.hook=null;
      started.resolve();
      await control.promise;
    }
  };
  const inFlight=a.sync();
  await started.promise;
  a.save(d=>{d.tasks[0].done=true;d.tasks.push(task('second'));});
  await a.sync();
  control.resolve();
  await inFlight;
  assert.equal(server.revision,2);
  assert.deepEqual(names(server.view().tasks),['first','second']);
  assert.equal(server.view().tasks.find(t=>t.id==='first').done,true);
  assert.deepEqual(server.log.filter(c=>c.method==='PUT').map(c=>c.body.revision),[0,1]);
  assert.equal(a.state.dirty,false);
});

test('409 强制全量拉取合并；持续争用限制为 4 次并安排延迟重试',async()=>{
  const server=cloud(profile()), a=client(server);
  await a.sync();
  a.save(d=>{d.goal=315;});
  server.hook=c=>{
    if(c.method==='PUT'){
      server.hook=null;
      server.edit(d=>d.tasks.push(task('other')));
    }
  };
  await a.sync();
  assert.equal(server.log.at(-2).path,'/api/sync');
  assert.equal(server.log.at(-2).method,'GET');
  assert.equal(a.model.goal,315);
  assert.deepEqual(names(a.model.tasks),['other','t']);
  a.save(d=>{d.goal=410;});
  server.hook=c=>c.method==='PUT'?json({error:'conflict'},409):null;
  const start=server.log.length;
  await a.sync();
  assert.equal(server.log.slice(start).filter(c=>c.method==='PUT').length,4);
  assert.equal(a.state.status,'pending');
  assert.equal(a.state.dirty,true);
  assert.ok(a.pendingDelays.includes(2000));
  server.hook=null;
  await a.sync();
  assert.equal(a.state.status,'synced');
  assert.equal(server.view().goal,410);
});

test('两台设备离线编辑，跨重载恢复待提交记录，删除和并发补录均保留',async()=>{
  const server=cloud(profile()), a=client(server), b=client(server);
  await Promise.all([a.sync(),b.sync()]);
  a.setOnline(false);
  b.setOnline(false);
  a.save(d=>{d.sessions.push(session('phone'));d.tasks=[];d.goal=225;});
  b.save(d=>{d.sessions.push(session('desktop'));d.tasks[0].done=true;d.examDate='2028-01-01';});
  await a.sync();
  assert.equal(a.state.status,'offline');
  const fresh=client(server,a.storage);
  b.setOnline(true);
  await Promise.all([fresh.sync(),b.sync()]);
  await Promise.all([fresh.sync(),b.sync()]);
  for(const item of [b.model,fresh.model,server.view()]){
    assert.deepEqual(names(item.sessions),['desktop','phone','s']);
    assert.equal(item.tasks.length,0);
    assert.equal(item.goal,225);
    assert.equal(item.examDate,'2028-01-01');
  }
  assert.equal(b.state.status,'synced');
  assert.equal(fresh.state.status,'synced');
});

test('同源双页共享存储，延迟 storage 通知时也合并修改，重复通知不写回',async()=>{
  const server=cloud(profile()), storage=disk(), a=client(server,storage);
  await a.sync();
  const b=client(server,storage);
  await b.sync();
  a.save(d=>{d.sessions.push(session('tab-a'));});
  b.save(d=>{d.tasks.push(task('tab-b'));});
  assert.deepEqual(names(b.model.sessions),['s','tab-a']);
  a.notifyStorage();
  assert.deepEqual(names(a.model.tasks),['t','tab-b']);
  const writes=storage.writes;
  a.notifyStorage();b.notifyStorage();
  assert.equal(storage.writes,writes);
  await a.sync();
  b.notifyStorage();
  assert.equal(b.state.dirty,false);
  assert.deepEqual(names(server.view().sessions),['s','tab-a']);
  assert.deepEqual(names(server.view().tasks),['t','tab-b']);
  storage.raw=null;
  b.notifyStorage();
  assert.equal(b.state.status,'storage');
  assert.equal(b.save(d=>{d.goal=123;}),false);
  assert.equal(storage.raw,null);
});

test('加载损坏或读取拒绝的存储时保护原值，恢复读取并重载后可继续同步',async()=>{
  const server=cloud(profile());
  for (const raw of ['{','{"format":2,"local":{},"owner":""}','{"format":99}']) {
    const storage=disk(raw);
    const a=client(server,storage);
    assert.equal(a.state.status,'storage');
    assert.equal(a.save(d=>{d.tasks=[];}),false);
    await a.sync();
    assert.equal(storage.raw,raw);
  }
  const storage=disk(profile());
  storage.readError=true;
  const a=client(server,storage);
  await a.sync();
  assert.equal(a.state.status,'storage');
  assert.equal(server.log.length,0);
  storage.readError=false;
  const b=client(server,storage);
  await b.sync();
  assert.equal(b.state.status,'synced');
  assert.deepEqual(names(b.model.sessions),['s']);
});

test('过期登录、容量与服务器错误不清除待同步记录，重新登录可重试',async()=>{
  const server=cloud(), a=client(server);
  await a.sync();
  a.save(d=>d.tasks.push(task('pending')));
  for(const [code,error,status] of [[401,'signin','signin'],[403,'owner','account'],[413,'capacity','capacity'],[422,'document','invalid'],[503,'unavailable','server']]){
    server.hook=()=>json({error},code);
    await a.sync();
    assert.equal(a.state.status,status);
    assert.equal(a.state.dirty,true);
    assert.equal(a.api.canReplace(),false);
  }
  server.hook=()=>new Response('<html>sign in</html>',{headers:{'content-type':'text/html'}});
  await a.sync();
  assert.equal(a.state.status,'signin');
  server.hook=null;
  await a.sync();
  assert.deepEqual(names(server.view().tasks),['pending']);
  assert.equal(a.state.status,'synced');
});

test('本机空间不足写入失败，恢复空间后手动重试应上传本机尚未落盘的记录',async()=>{
  const server=cloud(profile()), a=client(server);
  await a.sync();
  a.storage.writeError=true;
  assert.equal(a.save(d=>d.tasks.push(task('not-on-disk'))),false);
  assert.equal(a.state.status,'space');
  assert.deepEqual(names(M.apply(a.storage.value().document,{}).tasks),['t']);
  a.storage.writeError=false;
  await a.sync();
  assert.deepEqual(names(server.view().tasks),['not-on-disk','t']);
  assert.deepEqual(names(a.model.tasks),['not-on-disk','t']);
  assert.equal(a.state.status,'synced');
});

test('写入失败时，另一台设备新增内容不得覆盖仍留在内存里的学习记录',async()=>{
  const server=cloud(profile()), a=client(server);
  await a.sync();
  a.storage.writeError=true;
  a.save(d=>d.sessions.push(session('only-in-memory')));
  server.edit(d=>d.tasks.push(task('remote')));
  a.storage.writeError=false;
  await a.sync();
  assert.deepEqual(names(a.model.sessions),['only-in-memory','s']);
  assert.deepEqual(names(server.view().sessions),['only-in-memory','s']);
  assert.deepEqual(names(a.model.tasks),['remote','t']);
});

test('备份替换写入失败后不得稍后自动替换，旧数据仍有效',async()=>{
  const server=cloud(profile()), a=client(server);
  await a.sync();
  const raw=a.storage.raw;
  a.storage.writeError=true;
  assert.equal(a.api.save(initial()),false);
  a.storage.writeError=false;
  await a.sync();
  assert.equal(a.storage.raw,raw);
  assert.deepEqual(names(a.model.sessions),['s']);
  assert.deepEqual(names(server.view().sessions),['s']);
});

test('首次获取时本机仍可继续学习，进行中的临时计时器不上传',async()=>{
  const server=cloud(profile()), a=client(server);
  const started=Promise.withResolvers(),control=Promise.withResolvers();
  server.hook=async c=>{
    if(c.method==='GET'){
      server.hook=null;
      started.resolve();
      await control.promise;
    }
  };
  const first=a.sync();
  await started.promise;
  a.save(d=>{d.sessions.push(session('during-first-get'));d.timer={running:true,subject:'timer-local-only',savedAt:101};});
  control.resolve();
  await first;
  assert.deepEqual(names(server.view().sessions),['during-first-get','s']);
  assert.equal(JSON.stringify(server.log).includes('timer-local-only'),false);
  assert.equal(a.model.timer.running,true);
});

test('切换已绑定账号后另一标签写入不同所有者状态，禁止自动合并',async()=>{
  const server=cloud(profile()), storage=disk(), a=client(server,storage);
  await a.sync();
  const fromOther={...storage.value(),owner:'account-b',document:M.empty()};
  storage.raw=JSON.stringify(fromOther);
  a.notifyStorage();
  assert.equal(a.state.status,'account');
  assert.deepEqual(names(a.model.sessions),['s']);
  assert.equal(a.api.canReplace(),false);
  assert.equal(a.save(d=>d.tasks.push(task('a'))),false);
  assert.deepEqual(storage.value(),copy(fromOther));
});

test('同源另一页面编辑任务，不应把正在计时的较新恢复快照重置为空',async()=>{
  const server=cloud(profile()), storage=disk(), a=client(server,storage);
  await a.sync();
  const b=client(server,storage);
  await b.sync();
  a.save(d=>{d.timer={recordId:'timer-1',subject:'数学',running:true,savedAt:clock++};});
  b.notifyStorage();
  b.save(d=>{d.tasks.push(task('b-task'));});
  assert.equal(storage.value().local.timer?.recordId,'timer-1');
  assert.equal(a.model.timer.running,true);
  assert.equal(b.model.timer,null);
});

test('不同步非法版本应答；若服务端提示需完整快照，仍能再次获取',async()=>{
  const server=cloud(profile()), a=client(server);
  await a.sync();
  const prior=a.storage.raw;
  for(const reply of [
    {owner:server.owner, revision:server.revision+1, unchanged:true},
    {owner:server.owner, revision:server.revision+1, document:{version:999,records:[]}},
    {owner:server.owner, revision:-1, document:M.empty()}
  ]){
    server.hook=()=>json(reply);
    await a.sync();
    assert.equal(a.state.status,'invalid');
    assert.equal(a.storage.raw,prior);
  }
  server.hook=null;
  await a.sync();
  assert.equal(a.state.status,'synced');
});

test('已落盘的离线改动遇到 PUT 回执丢失时安全重试，不重复提交',async()=>{
  const server=cloud(), a=client(server);
  await a.sync();
  a.save(d=>d.sessions.push(session('once')));
  server.hook=call=>{
    if(call.method==='PUT'){
      server.hook=null;
      server.document=call.body.document;
      server.revision++;
      throw new Error('Simulated lost response after commit');
    }
  };
  await a.sync();
  assert.equal(a.state.status,'offline');
  assert.equal(a.storage.value().dirty,true);
  await a.sync();
  assert.equal(a.state.status,'synced');
  assert.equal(server.revision,1);
  assert.deepEqual(names(server.view().sessions),['once']);
});

test('同源页面 storage 事件尚未来得及执行时，后写的计划也不覆盖已有计时快照',async()=>{
  const server=cloud(profile()), storage=disk(), a=client(server,storage);
  await a.sync();
  const b=client(server,storage);
  await b.sync();
  a.save(d=>{d.timer={recordId:'timer-early',subject:'英语',running:true,savedAt:clock++};});
  b.save(d=>{d.tasks.push(task('b-task'));});
  assert.equal(storage.value().local.timer?.recordId,'timer-early');
  assert.equal(b.model.timer,null);
});

test('双页共享同一账号，一页正在提交，另一页写入本地，旧回执不能清掉脏标记',async()=>{
  const server=cloud(profile()), storage=disk(), a=client(server,storage);
  await a.sync();
  const b=client(server,storage);
  await b.sync();
  a.save(d=>d.tasks.push(task('a-first')));
  const started=Promise.withResolvers(), control=Promise.withResolvers();
  server.hook=async c=>{
    if(c.method==='PUT'){
      server.hook=null;started.resolve();
      await control.promise;
    }
  };
  const first=a.sync();
  await started.promise;
  b.save(d=>d.sessions.push(session('b-second')));
  control.resolve();
  await first;
  b.notifyStorage();
  assert.equal(storage.value().dirty,false);
  assert.deepEqual(names(server.view().tasks),['a-first','t']);
  assert.deepEqual(names(server.view().sessions),['b-second','s']);
  assert.equal(b.state.dirty,false);
});

test('同步请求进行中本机空间不足，迟到的回复不能覆盖未保存任务，卸载页面前提醒',async()=>{
  const server=cloud(profile()), a=client(server);
  await a.sync();
  const started=Promise.withResolvers(), control=Promise.withResolvers();
  server.hook=async c=>{
    if(c.method==='GET'){
      server.hook=null;
      server.edit(d=>d.sessions.push(session('remote-during-get')));
      started.resolve();
      await control.promise;
    }
  };
  const inFlight=a.sync();
  await started.promise;
  a.storage.writeError=true;
  assert.equal(a.save(d=>d.tasks.push(task('unsaved'))),false);
  control.resolve();
  await inFlight;
  assert.equal(a.state.status,'space');
  assert.equal(a.api.canReplace(),false);
  assert.deepEqual(names(a.model.tasks),['t','unsaved']);
  let warned=false;
  a.fire('beforeunload',{preventDefault(){warned=true;}});
  assert.ok(warned);
  a.storage.writeError=false;
  await a.sync();
  assert.deepEqual(names(a.model.sessions),['remote-during-get','s']);
  assert.deepEqual(names(server.view().tasks),['t','unsaved']);
  assert.equal(a.state.status,'synced');
});

test('同源另一页面落盘时，当前页空间耗尽的临时记录仍可重试合并',async()=>{
  const server=cloud(profile()), storage=disk(), a=client(server,storage);
  await a.sync();
  const b=client(server,storage);
  await b.sync();
  storage.writeError=true;
  assert.equal(a.save(d=>d.tasks.push(task('not-saved-yet'))),false);
  storage.writeError=false;
  b.save(d=>d.sessions.push(session('other-tab')));
  a.notifyStorage();
  assert.equal(a.state.status,'space');
  assert.deepEqual(names(a.model.tasks),['not-saved-yet','t']);
  await a.sync();
  assert.equal(a.state.status,'synced');
  assert.deepEqual(names(server.view().tasks),['not-saved-yet','t']);
  assert.deepEqual(names(server.view().sessions),['other-tab','s']);
});

test('迁移预览按实际可新增的条数统计，排除重复项和已经删除的内容，不修改本机和云端', async()=>{
  const server=cloud(profile()), a=client(server);
  await a.sync();
  a.save(d=>{d.tasks=[];});
  await a.sync();
  const old={...profile(),sessions:[session('s'),session('s2')],tasks:[task('t'),task('t2')]};
  const baseline=a.storage.raw, requests=server.log.length;
  assert.deepEqual(copy(a.api.previewBackup(old)),{sessions:1,tasks:1,changed:true});
  assert.equal(a.storage.raw,baseline);
  assert.equal(server.log.length,requests);
  assert.deepEqual(names(a.model.sessions),['s']);
  assert.deepEqual(names(a.model.tasks),[]);
  assert.equal(a.api.importBackup(old),true);
  assert.deepEqual(names(a.model.sessions),['s','s2']);
  assert.deepEqual(names(a.model.tasks),['t2']);
  assert.deepEqual(copy(a.api.previewBackup(old)),{sessions:0,tasks:0,changed:false});
  assert.equal(a.state.status,'pending');
  await a.sync();
  assert.equal(a.state.status,'synced');
  const phone=client(server);await phone.sync();
  assert.deepEqual(names(phone.model.sessions),['s','s2']);
  assert.deepEqual(names(phone.model.tasks),['t2']);
});

test('预览后切换账号或退出登录，合并被拒绝且本机记录不变', async()=>{
  for(const [owner,reason] of [['account-b','account'],['','signin']]) {
    const server=cloud(), a=client(server);await a.sync();
    assert.equal(a.api.previewBackup(profile()).changed,true);
    const original=a.storage.raw;
    server.owner=owner;await a.sync();
    assert.equal(a.state.status,reason);
    assert.throws(()=>a.api.importBackup(profile()),{code:reason});
    assert.equal(a.storage.raw,original);
    assert.equal(server.log.some(call=>call.method==='PUT'),false);
  }
});

test('仅补充旧版设置时预览不会声称新增记录，也不会重复写入',async()=>{
  const server=cloud(), a=client(server);await a.sync();
  const backup={...initial(),examDate:'2027-12-18',goal:180};
  assert.deepEqual(copy(a.api.previewBackup(backup)),{sessions:0,tasks:0,changed:true});
  assert.equal(a.api.importBackup(backup),true);
  await a.sync();
  assert.equal(server.view().goal,180);
  assert.equal(a.api.importBackup(backup),false);
  assert.equal(server.log.filter(call=>call.method==='PUT').length,1);
});

test('仅有上次登录状态不能合并备份，本次核验后允许短时离线补录', async()=>{
  const server=cloud(), a=client(server);
  await a.sync();
  const b=client(server,a.storage,false), original=b.storage.raw;
  assert.equal(b.state.verified,false);
  assert.equal(b.api.previewBackup(profile()).sessions,1);
  assert.throws(()=>b.api.importBackup(profile()),{code:'unverified'});
  assert.equal(b.storage.raw,original);
  b.setOnline(true);await b.sync();assert.equal(b.state.verified,true);
  b.setOnline(false);assert.equal(b.api.importBackup(profile()),true);
  assert.equal(b.state.status,'offline');
  b.setOnline(true);await b.sync();
  assert.deepEqual(names(server.view().sessions),['s']);
});

test('切换账号后重试期间不允许把备份加入旧账号队列',async()=>{
  const server=cloud(), a=client(server);await a.sync();
  server.owner='account-b';await a.sync();
  assert.equal(a.state.status,'account');assert.equal(a.state.verified,false);
  let finish;
  server.hook=()=>new Promise(resolve=>{finish=resolve});
  const inflight=a.sync();
  assert.equal(a.state.status,'busy');
  assert.equal(a.state.verified,false);
  assert.throws(()=>a.api.importBackup(profile()),{code:'unverified'});
  finish(null);await inflight;
  assert.equal(a.state.status,'account');
  assert.equal(server.log.filter(call=>call.method==='PUT').length,0);
  assert.equal(a.model.sessions.length,0);
});
