'use strict';
// node --test test/sync.test.cjs
// Only platform bindings are mocked. All route validation, SQL, compression,
// document reads and conflict handling are executed from the hosted source.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {DatabaseSync} = require('node:sqlite');
const {stripTypeScriptTypes} = require('node:module');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const {gunzipSync,gzipSync} = require('node:zlib');

const hosted = join(__dirname,'..');
const source = file=>readFileSync(join(hosted,file),'utf8').replace(/^\uFEFF/,'');
const merge = source('lib/merge.js');
const route = stripTypeScriptTypes(source('app/api/sync/route.ts'))
  .replace(/^import .*?;\s*$/gm,'').replace(/^export /gm,'');
const schema = source('db/schema.ts');
const plain = x=>JSON.parse(JSON.stringify(x));
const origin = 'https://study.invalid';
const base = origin + '/api/sync';
const account = 'demo-alice';
const maxBody=12*1024*1024;

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  // Mirror the hosted schema. Fail loudly if the D1 model changes.
  assert.match(schema,/sqliteTable\("notebooks",/);
  assert.match(schema,/owner:\s*text\("owner"\).primaryKey\(\)/);
  assert.match(schema,/revision:\s*integer\("revision"\).notNull\(\)/);
  assert.match(schema,/snapshot:\s*blob\("snapshot",[^)]+\).notNull\(\)/);
  assert.match(schema,/updated:\s*integer\("updated"\).notNull\(\)/);
  db.exec('CREATE TABLE notebooks (owner TEXT PRIMARY KEY, revision INTEGER NOT NULL, snapshot BLOB NOT NULL, updated INTEGER NOT NULL)');
  const state={owner:account, arrayBlob:false, afterRead:null, sql:[]};
  const env={DB:{
    prepare(sql) {
      state.sql.push(sql);
      const stmt=db.prepare(sql);
      return {
        bind(...values) {
          const params=values.map(v=>v instanceof ArrayBuffer ? new Uint8Array(v) : v);
          return {
            async first() {
              const row=stmt.get(...params);
              if (row?.snapshot) {
                const bytes=row.snapshot;
                row.snapshot=state.arrayBlob ? [...bytes] : bytes.slice().buffer;
              }
              if (state.afterRead) await state.afterRead(sql);
              return row || null;
            },
            async run() { return {meta:{changes:stmt.run(...params).changes}}; }
          };
        }
      };
    }
  }};
  const ctx=vm.createContext({env, Blob, URL, Response, TextDecoder, CompressionStream, DecompressionStream,
    getChatGPTUser:async()=>state.owner ? {userId:state.owner}:null});
  vm.runInContext(merge,ctx,{filename:'hosted/lib/merge.js'});
  vm.runInContext(route,ctx,{filename:'hosted/app/api/sync/route.ts'});
  const engine=ctx.StudyMerge;
  async function request(method,body,query='',overrides={}) {
    const headers = new Headers({'x-shishi-client':'1','origin':origin,'sec-fetch-site':'same-origin'});
    if(method==='PUT') headers.set('content-type','application/json; charset=utf-8');
    for(const [key,value] of Object.entries(overrides)){
      if(value===null) headers.delete(key);
      else headers.set(key,String(value));
    }
    const req = new Request(base+query,{method,headers,body});
    const response=await ctx[method](req);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(response.headers.get('vary'),'Cookie');
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    return {status:response.status,body:await response.json()};
  }
  const get=revision=>request('GET',undefined,revision===undefined?'':'?revision='+revision);
  const put=(revision,document,owner=state.owner)=>request('PUT',JSON.stringify({owner,revision,document}));
  const capture=(data,actor='laptop',stamp=42,doc=engine.empty())=>plain(engine.capture(doc,data,actor,stamp));
  const materialize=doc=>plain(engine.apply(doc,{}));
  const raw=()=>db.prepare('SELECT * FROM notebooks WHERE owner=?').get(state.owner);
  return {state,db,engine,env,raw,put,get,request,capture,materialize};
}
function sample(id='s1'){
  return {goal:150,examDate:'2027-12-18',subjects:['数学'],
    subjectSettings:[{name:'数学',color:'#269399',minutes:120}],
    sessions:[{id,subject:'数学',start:1700000000000,end:1700000037000,duration:37000}],
    tasks:[{id:'t1',text:'线性代数复习',priority:'high',date:'2026-12-25',createdAt:1700000038000,done:false}]};
}
async function failure(p,status,error){
  assert.deepEqual(await p,{status,body:{error}});
}

test('首次读取、保存后读回、两种 BLOB 形式、版本查询省略快照',async t=>{
  const {state,raw,get,put,capture,materialize}=setup(t);
  const doc=capture(sample());
  const initial=await get();
  assert.deepEqual(initial,{status:200,body:{owner:account,revision:0,updated:0,document:{version:1,records:[]}}});
  assert.equal((await get(0)).body.unchanged,true);
  const save=await put(0,doc);
  assert.equal(save.status,200);
  assert.equal(save.body.owner,account);
  assert.equal(save.body.revision,1);
  assert.ok(save.body.updated>0);
  assert.deepEqual(JSON.parse(gunzipSync(raw().snapshot)),doc);
  const first=await get();
  assert.deepEqual(first.body,{...save.body,document:doc});
  assert.deepEqual(materialize(first.body.document),sample());
  state.arrayBlob=true;
  assert.deepEqual(await get(0),first);
  state.sql=[];
  assert.deepEqual((await get(1)).body,{...save.body,unchanged:true});
  assert.equal(state.sql.length,1);
  assert.doesNotMatch(state.sql[0],/snapshot/i);
});

test('未登录、登录账号与请求不符、错误来源或缺少客户端标识均不读写',async t=>{
  const {state,request,get,put,capture}=setup(t);
  const doc=capture(sample());
  state.owner=null;
  await failure(get(),401,'signin');
  await failure(put(0,doc,account),401,'signin');
  state.owner=account;
  await failure(put(0,doc,'demo-bob'),403,'owner');
  for(const overrides of [{'sec-fetch-site':'cross-site'},{'origin':'https://other.invalid'},{'x-shishi-client':null}]){
    await failure(request('GET',undefined,'',overrides),403,'source');
    await failure(request('PUT','{}','',overrides),403,'source');
  }
  assert.equal(state.sql.length,0);
});

test('两个账号相同修订号、相同记录 ID 时仍各自独立',async t=>{
  const {state,get,put,capture}=setup(t);
  const alice=capture(sample());
  assert.equal((await put(0,alice)).status,200);
  state.owner='demo-bob';
  assert.equal((await get(1)).body.revision,0);
  const bob=capture({...sample(),goal:800},'tablet');
  assert.equal((await put(0,bob)).status,200);
  await failure(put(1,alice,account),403,'owner');
  assert.deepEqual((await get()).body.document,bob);
  state.owner=account;
  assert.deepEqual((await get()).body.document,alice);
});

test('旧修订、遗漏记录、未见修改不会被覆盖；重读合并重试；墓碑防止复活',async t=>{
  const {engine,raw,get,put,capture,materialize}=setup(t);
  const seed=capture(sample());
  await put(0,seed);
  const a=sample();
  a.tasks[0].done=true;
  a.sessions.push({...a.sessions[0],id:'s2'});
  const phone=capture(a,'phone',100,seed);
  const b=sample();
  b.examDate=null;
  b.sessions.push({...b.sessions[0],id:'s3'});
  const pad=capture(b,'pad',101,seed);
  assert.equal((await put(1,phone)).status,200);
  const original=raw();
  await failure(put(1,pad),409,'conflict');
  await failure(put(2,pad),409,'merge_required');
  const missing=structuredClone(phone);
  missing.records=missing.records.filter(r=>r.key!=='s2');
  await failure(put(2,missing),409,'merge_required');
  await failure(put(2,engine.empty()),409,'merge_required');
  assert.deepEqual(raw(),original);
  const fresh=(await get()).body;
  const combined=engine.merge(fresh.document,pad);
  assert.equal((await put(fresh.revision,combined)).body.revision,3);
  const data=materialize((await get()).body.document);
  assert.deepEqual(data.sessions.map(s=>s.id),['s1','s2','s3']);
  assert.equal(data.tasks[0].done,true);
  assert.equal(data.examDate,null);
  data.sessions=data.sessions.filter(s=>s.id!=='s2');
  const deleted=capture(data,'pad',200,combined);
  assert.equal((await put(3,deleted)).status,200);
  await failure(put(4,combined),409,'merge_required');
  const after=materialize((await get()).body.document);
  assert.deepEqual(after.sessions.map(s=>s.id),['s1','s3']);
});

test('强制两个写请求在同一读取屏障相遇，首写和更新均只能有一个 SQL 提交成功',async t=>{
  const {state,put,capture,get,engine}=setup(t);
  for(const rev of [0,1]) {
    const old=(await get()).body.document;
    const docs=[250,350].map((goal,i)=>capture({...sample(),goal:goal+rev},'dev'+i,rev+1,old));
    let seen=0;
    const gate=Promise.withResolvers();
    state.afterRead=async ()=>{
      if(++seen===2) gate.resolve();
      await gate.promise;
    };
    const results=await Promise.all(docs.map(doc=>put(rev,doc)));
    state.afterRead=null;
    assert.equal(seen,2);
    const winner=results.findIndex(r=>r.status===200);
    assert.ok(winner>=0);
    assert.deepEqual(results[1-winner],{status:409,body:{error:'conflict'}});
    const saved=(await get()).body;
    assert.equal(saved.revision,rev+1);
    assert.deepEqual(saved.document,plain(engine.merge(old,docs[winner])));
  }
});

test('非法 JSON、版本、字段、日期、重复键、错误类型不会改变已保存版本',async t=>{
  const {capture,request,put,raw}=setup(t);
  const doc=capture(sample());
  await put(0,doc);
  const before=raw();
  await failure(request('PUT','{'),422,'document');
  await failure(request('PUT','null'),422,'document');
  await failure(request('PUT','{}','',{'content-type':'text/plain'}),415,'json');
  for(const rev of [-1,'1',1.5,null]) await failure(put(rev,doc),400,'revision');
  for(const mutate of [d=>d.version++,d=>d.records.push(d.records[0]),
    d=>d.records.find(r=>r.kind==='tasks').heads[0][2].date='2026-02-29',
    d=>d.records.find(r=>r.kind==='sessions').heads[0][2].duration=-3,
    d=>d.records.find(r=>r.kind==='subjectSettings').heads[0][2].color='unsupported',
    d=>d.timer={running:false}]){
    const malformed=structuredClone(doc);
    mutate(malformed);
    await failure(put(1,malformed),422,'document');
  }
  assert.deepEqual(raw(),before);
});

test('请求长度以实际字节数为准；超限档案不入库；高压缩率文档可读回',async t=>{
  const {request,capture,get,put,raw}=setup(t);
  const doc=capture(sample());
  const envelope=JSON.stringify({owner:account,revision:0,document:doc});
  await failure(request('PUT',envelope,'',{'content-length':maxBody+1}),413,'capacity');
  const padding=' '.repeat(maxBody-Buffer.byteLength(envelope));
  await failure(request('PUT',envelope+padding+' '),413,'capacity');
  assert.equal((await request('PUT',envelope+padding)).status,200);
  const before=raw();
  // Deterministic synthetic text, deliberately not very compressible.
  const bytes=Buffer.alloc(2100000);
  let n=123;
  for(let i=0;i<bytes.length;i++){
    n=(Math.imul(n,1664525)+1013904223)>>>0;
    bytes[i]=n>>>24;
  }
  const data=sample();
  data.tasks[0].text=bytes.toString('base64');
  const large=capture(data,'phone',80,doc);
  assert.ok(gzipSync(JSON.stringify(large)).length>1900000);
  await failure(put(1,large),413,'capacity');
  assert.deepEqual(raw(),before);
  data.tasks[0].text='数学'.repeat(360000);
  const compressible=capture(data,'phone',81,doc);
  assert.ok(Buffer.byteLength(JSON.stringify(compressible))>1900000);
  assert.equal((await put(1,compressible)).status,200);
  assert.deepEqual((await get()).body.document,compressible);
});

test('数据库缺失、压缩数据损坏或内部文档异常返回不可用，不把失败视为新账号',async t=>{
  const {db,env,get,put,capture,raw}=setup(t);
  const doc=capture(sample());
  const original=env.DB;
  env.DB=null;
  await failure(get(),503,'unavailable');
  await failure(put(0,doc),503,'unavailable');
  env.DB=original;
  await put(0,doc);
  for(const blob of [Buffer.from('bad'),gzipSync('{"version":2,"records":[]}')]){
    db.prepare('UPDATE notebooks SET snapshot=? WHERE owner=?').run(blob,account);
    const before=raw();
    await failure(get(),503,'unavailable');
    await failure(put(1,doc),503,'unavailable');
    assert.deepEqual(raw(),before);
  }
});

test('更新目标后可完整读回隐藏的倒计时，学习记录和任务保持原样',async t=>{
  const {capture,put,get,materialize}=setup(t);
  const first=capture(sample());
  assert.equal((await put(0,first)).status,200);
  const next={...sample(),examDate:'2028-04-16',countdownName:'半程马拉松',countdownVisible:false};
  assert.equal((await put(1,capture(next,'laptop',43,first))).status,200);
  assert.deepEqual(materialize((await get()).body.document),next);
});
