'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {generate} = require('./generate.cjs');

const origin = 'https://shishi.invalid';
const home = origin + '/';
const app = '<meta name="application-name" content="拾时"><button id="syncButton" type="button">同步</button>';

// 仅在测试新建的独立目录内执行，不引用部署站点。
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, 'fixture-'));
  t.after(() => {
    if (path.dirname(dir) === __dirname && path.basename(dir).startsWith('fixture-')) {
      fs.rmSync(dir, {recursive:true});
    }
  });
  function write(file, value) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), {recursive:true});
    fs.writeFileSync(target, value);
  }
  write('ui/index.html', app);
  write('public/merge.js', '/* client */');
  write('public/icons/a b.png', 'fixture');
  write('public/api/client.js', 'ignored');
  write('public/sign-in.js', 'ignored');
  write('public/auth/callback.js', 'ignored');
  write('public/secret.json', 'ignored');
  write('public/other.html', 'ignored');
  const manifest = generate(dir);
  const source = fs.readFileSync(path.join(dir, 'public', 'sw.js'), 'utf8');
  return {manifest, write, source, dir};
}

function response(url, body, type, status=200) {
  const r = new Response(body, {status, headers:{'Content-Type':type}});
  Object.defineProperty(r, 'url', {value:url});
  return r;
}
function worker(t) {
  const {source,manifest} = fixture(t);
  const listeners = {};
  const cacheName = 'shishi-offline-v1-'+manifest.revision;
  const store = new Map();
  const cache = {put:async (url, res) => store.set(url,res)};
  const sandbox = {
    URL,
    self:{navigator:{onLine:true},location:{origin},addEventListener:(key,fn)=>{listeners[key]=fn;}},
    caches:{
      open: async name => {assert.equal(name,cacheName);return cache;},
      match: async (url, opts) => {assert.equal(opts.cacheName,cacheName);return store.get(url);},
    },
    fetch: async (url, options) => {
      assert.equal(options.redirect, 'error');
      assert.equal(options.credentials,'same-origin');
      if (url===home) return response(url, '<script>/* bridge */</script>'+app,'text/html; charset=utf-8');
      return response(url, 'fixture',url.endsWith('.js')?'application/javascript':'image/png');
    },
  };
  vm.runInNewContext(source, sandbox);
  const run = (key, request) => {
    let promise;
    const capture = p => {promise=p;};
    listeners[key]({waitUntil:capture,respondWith:capture,request});
    return promise;
  };
  const request = (url, mode='navigate', method='GET', headers={}) =>
    run('fetch',{url,mode,method,headers:new Headers(headers)});
  return {sandbox,store,request,run,cacheName,cache};
}

test('清单限定目录、扩展名和精确路径，版本随内容变化且重复构建稳定',t=>{
  const {dir,write,manifest}=fixture(t);
  assert.deepEqual(manifest.assets,[['/','html'],['/icons/a%20b.png','png'],['/merge.js','js']]);
  assert.deepEqual(generate(dir),manifest);
  write('public/merge.js','changed');
  const changed=generate(dir);
  assert.notEqual(changed.revision,manifest.revision);
  write('ui/index.html',app+'updated');
  assert.notEqual(generate(dir).revision,changed.revision);
});

test('仅真正离线且网络失败时回退；不缓存或拦截接口、认证、查询及额外路径', async t=>{
  const {sandbox,request,store,run}=worker(t);
  await run('install');
  assert.equal(store.size,3);
  assert.equal(request(home),undefined);
  assert.equal(request(home+'merge.js','cors'),undefined);
  sandbox.self.navigator.onLine=false;
  sandbox.fetch=async()=>{throw new Error('offline');};
  for (const part of ['?', '?v=1', '?code=x', 'api', 'auth/callback', 'login','logout',
    'sign-in','sign-out', 'index.html','nosuch.js','sw.js','merge.js?x','merge.js/']) {
    assert.equal(request(home+part), undefined);
    assert.equal(request(home+part,'cors'), undefined);
  }
  assert.equal(request('https://other.invalid/merge.js','cors'),undefined);
  assert.equal(request(home,'cors'),undefined);
  assert.equal(request(home+'merge.js'),undefined);
  assert.equal(request(home,'navigate','POST'),undefined);
  assert.equal(request(home,'navigate','GET',{authorization:'test'}),undefined);
  assert.equal(request(home+'merge.js','cors','GET',{range:'bytes=20-'}),undefined);
  assert.equal(await request(home),store.get(home));
  assert.equal(await request(home+'merge.js','cors'),store.get(home+'merge.js'));
  assert.equal(store.size,3);
  store.delete(home);
  await assert.rejects(request(home),/offline/);
});

test('会话失效、服务器错误和跳转响应直接透传，网络恢复时放弃缓存', async t=>{
  const {sandbox,request,run}=worker(t);
  await run('install');
  sandbox.self.navigator.onLine=false;
  for(const status of [200,302,401,403,500]){
    const auth = response(home, 'sign in','text/html',status);
    sandbox.fetch=async()=>auth;
    assert.equal(await request(home),auth);
  }
  sandbox.fetch=async()=>{
    sandbox.self.navigator.onLine=true;
    throw new Error('network changed');
  };
  await assert.rejects(request(home),/network changed/);
});

test('仅根路径的真实导航片段复用首页，片段无需也不得单独缓存',async t=>{
  const {sandbox,store,request,run}=worker(t);
  await run('install');
  const screens=['','#home','#plans','#stats','#migrate'].map(hash=>home+hash);
  for(const url of screens) assert.equal(request(url),undefined);
  sandbox.self.navigator.onLine=false;
  const seen=[];
  sandbox.fetch=async req=>{seen.push(req.url);throw new TypeError('offline');};
  for(const url of screens) {
    assert.equal(await request(url),store.get(home));
    assert.equal(request(url,'same-origin'),undefined);
    assert.equal(request(url,'navigate','POST'),undefined);
    assert.equal(request(url,'navigate','GET',{authorization:'test'}),undefined);
    assert.equal(request(url,'navigate','GET',{range:'bytes=12-'}),undefined);
  }
  assert.deepEqual(seen,screens);
  assert.equal(store.size,3);
  for(const part of ['?#plans','?code=x#home','?x#stats','#','##stats','#auth','#code=123',
    '#migrate?file=a','#migrate/','#plans?state=0','#plans/','#PLANs','#%70lans','other#home','merge.js#stats','signin#plans']){
    assert.equal(request(home+part),undefined,part);
    assert.equal(request(home+part,'cors'),undefined,part);
  }
  assert.equal(request('https://elsewhere.invalid/#stats'),undefined);
  for(const status of [200,302,401,403,500]) {
    const auth=response(home,'sign in','text/html',status);
    sandbox.fetch=async()=>auth;
    assert.equal(await request(home+'#plans'),auth);
  }
  sandbox.fetch=async()=>{throw new DOMException('cancelled','AbortError');};
  await assert.rejects(request(home+'#stats'),/cancelled/);
  sandbox.fetch=async()=>{throw new TypeError('offline');};
  sandbox.caches.match=async()=>{throw new Error('storage blocked');};
  await assert.rejects(request(home+'#plans'),/offline/);
});

test('安装拒绝同路径登录页、重定向、错误类型或状态，缓存写入失败无在线拦截',async t=>{
  const {sandbox,store,run,request,cache}=worker(t);
  const real=sandbox.fetch;
  const redirect=response(home,app,'text/html');
  Object.defineProperty(redirect,'redirected',{value:true});
  for(const invalid of [response(home,'sign in','text/html'), response(home,app,'text/plain'),
      response(home,app,'text/html',401),response(home+'login',app,'text/html'),redirect]){
    sandbox.fetch=async()=>invalid;
    await assert.rejects(run('install'));
    assert.equal(store.size,0);
  }
  sandbox.fetch=async (url,options)=>url===home?real(url,options):response(url,'sign in','text/html');
  await assert.rejects(run('install'));
  assert.equal(store.size,0);
  sandbox.fetch=real;
  cache.put=async()=>{throw new Error('quota');};
  await assert.rejects(run('install'),/quota/);
  assert.equal(request(home),undefined);
});

test('激活只清理拾时旧版本，不删除其他缓存',async t=>{
  const {sandbox,run,cacheName}=worker(t);
  const old='shishi-offline-v1-'+'f'.repeat(64);
  const removed=[];
  sandbox.caches.keys=async()=>['other',cacheName,old,'shishi-offline-v1-other'];
  sandbox.caches.delete=async name=>removed.push(name);
  await run('activate');
  assert.deepEqual(removed,[old]);
});
