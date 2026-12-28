'use strict';

// Only the shared fields represented by StudyMerge travel over the network.
// Each local save writes the document and local-only preferences together in one operation.
globalThis.ShishiCloud = (() => {
  const M = globalThis.StudyMerge;
  const shared = new Set(['sessions','tasks','subjects','subjectSettings','goal','examDate','countdownName','countdownVisible']);
  const identifier = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), v => v.toString(16).padStart(2,'0')).join('');
  const actor = identifier(); // Independent writers, including two tabs, cannot share counters.
  let key, model, defaults, state, knownRaw = null, blocked = false;
  let status = 'waiting', booted = false, queued, running = false, signedIn = false;
  let subscriber = () => {}, refreshed = () => {};
  let unsaved=''; // Local changes still in memory after a rejected storage write.
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const now = () => Date.now();
  const timerOrder = t => t?.writeOrder ?? t?.savedAt ?? 0;
  const fail = reason => { const e = new Error(reason); e.code=reason; throw e; };

  function localFields(value) {
    return Object.fromEntries(Object.keys(defaults).filter(k=>!shared.has(k)).map(k=>[k,value[k]]));
  }
  function show(value) {
    status = blocked ? 'storage' : unsaved || value;
    subscriber({status, lastSync:state?.lastSync||0, dirty:!!state?.dirty, owner:!!state?.owner, verified:signedIn && !!state?.owner});
  }
  function initial() {
    return {format:2, document:M.empty(), owner:'', revision:0, lastSync:0, dirty:false, local:localFields(defaults)};
  }
  function parse(raw) {
    const result=JSON.parse(raw);
    if (result?.format !== 2 || !result.local || typeof result.owner!=='string' ||
        !Number.isSafeInteger(result.revision) || result.revision<0 || typeof result.dirty!=='boolean' ||
        !Number.isSafeInteger(result.lastSync)) fail('storage');
    M.validate(result.document);
    return result;
  }
  function load(storageKey, initialData) {
    key=storageKey;
    defaults=initialData;
    state=initial();
    try {
      knownRaw=localStorage.getItem(key);
      if (knownRaw) {
        const obj=JSON.parse(knownRaw);
        if (obj.format===2) state=parse(knownRaw);
        else if (obj.format===undefined && Array.isArray(obj.sessions) && Array.isArray(obj.tasks)) {
          const old={...defaults,...obj};
          state.local=localFields(old);
          state.document=M.capture(M.empty(),old,actor,now(),true);
          state.dirty=!!state.document.records.length;
        } else fail('storage');
      }
      model=M.apply(state.document,{...defaults,...state.local});
    } catch {
      // Never let a fresh empty view replace a damaged or unreadable notebook.
      blocked=true;
      model={...defaults};
    }
    return model;
  }

  function combine(a,b) {
    if (a.owner && b.owner && a.owner!==b.owner) fail('account');
    const aWins=a.revision>b.revision || (a.revision===b.revision && a.lastSync>b.lastSync);
    const head=aWins?a:b;
    const document=M.merge(a.document,b.document);
    return {...head, owner:a.owner||b.owner, document, dirty:head.dirty||!same(document,head.document),
      local:a.local};
  }

  // Reconcile any tab that wrote while a request was in flight. Apply only shared
  // fields so a new phone record cannot interrupt this browser's timer or form.
  function commit(next, value=model, useOther=false) {
    if (blocked) fail('storage');
    const raw=localStorage.getItem(key);
    let changed=!same(next.document,state.document);
    if (raw!==knownRaw) {
      if (!raw) { blocked=true; fail('storage'); }
      const other=parse(raw);
      const joined=combine(next,other);
      const fromDisk=!same(joined.document,next.document);
      changed=changed||fromDisk;
      const otherTimer=other.local.timer;
      if (value===model && otherTimer && timerOrder(otherTimer)>timerOrder(next.local.timer)) {
        next.local={...next.local,timer:otherTimer};
        joined.local=next.local;
      }
      if (fromDisk) useOther=true;
      next=joined;
    }
    const encoded=JSON.stringify(next);
    if (encoded!==raw) {
      try { localStorage.setItem(key,encoded); } catch { fail('space'); }
    }
    knownRaw=encoded;
    state=next;
    model=value;
    if (useOther && changed) {
      Object.assign(model, M.apply(state.document,model));
      refreshed();
    }
  }
  function schedule(delay=380) {
    if (!booted || blocked) return;
    clearTimeout(queued);
    queued=setTimeout(sync,delay);
  }
  function save(value) {
    try {
      if (blocked) fail('storage');
      const document=M.capture(state.document,value,actor,now());
      const changed=!same(document,state.document);
      const local=localFields(value);
      // Other tabs can edit their plans while this tab keeps a newer running timer.
      if (value===model && timerOrder(state.local.timer)>timerOrder(local.timer)) {
        local.timer=state.local.timer;
      }
      commit({...state,document,local,dirty:state.dirty||changed},value);
      unsaved='';
      if (changed || state.dirty) {
        show(navigator.onLine===false ? 'offline' : 'pending');
        schedule();
      }
      return true;
    } catch(e) {
      if (value===model) unsaved=typeof e.code==='string'?e.code:'invalid';
      show(unsaved||'space');
      return false;
    }
  }

  async function request(path, body) {
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    try {
      const headers={'X-Shishi-Client':'1','Accept':'application/json'};
      if (body) headers['Content-Type']='application/json';
      const response=await fetch('/api/sync'+path,{
        method:body?'PUT':'GET', headers, body, cache:'no-store', credentials:'same-origin',
        mode:'same-origin', redirect:'manual', signal:controller.signal,
        keepalive:!!body && new Blob([body]).size<60000
      });
      if (response.type==='opaqueredirect' || response.status===401) fail('signin');
      if (response.status===409) fail('conflict');
      if (response.status===413) fail('capacity');
      if (response.status===422) fail('invalid');
      if (response.status===403) {
        const r=await response.json().catch(()=>({}));
        fail(r.error==='owner'?'account':'signin');
      }
      if (!response.ok) fail('server');
      if (!response.headers.get('Content-Type')?.includes('application/json')) fail('signin');
      const result=await response.json();
      if (!result.owner || typeof result.owner!=='string' || !Number.isSafeInteger(result.revision) || result.revision<0) fail('invalid');
      if (state.owner && result.owner!==state.owner) fail('account');
      return result;
    } finally { clearTimeout(timeout); }
  }

  function flushPending() {
    // A late network response must never replace edits that could not fit on disk.
    return !unsaved || save(model);
  }
  async function sync(manual=false) {
    clearTimeout(queued);
    if (!booted || running || blocked || !flushPending()) return;
    if (navigator.onLine===false) { show('offline'); return; }
    running=true;
    if (manual || status!=='synced' || state.dirty) show('busy');
    try {
      let forceFull=false;
      for (let attempt=0; attempt<4; attempt++) {
        const version=state.revision;
        const known=!!state.owner && !forceFull;
        const remote=await request(known?'?revision='+version:'');
        if (!flushPending()) return;
        signedIn=true;
        if (state.revision>version && state.revision>remote.revision) {forceFull=true; continue;}
        if (remote.unchanged) {
          if (!known || version!==remote.revision) fail('invalid');
        } else {
          M.validate(remote.document);
          const joined=state.owner ? M.merge(state.document,remote.document)
            : M.capture(remote.document,model,actor,now(),true);
          const dirty=!same(joined,remote.document);
          commit({...state,document:joined,owner:remote.owner,revision:remote.revision,
            dirty, lastSync:dirty?state.lastSync:now()},model,true);
        }
        if (!state.dirty) {
          if (!state.lastSync || now()-state.lastSync>=60000) commit({...state,lastSync:now()});
          show('synced');
          return;
        }
        const snapshot=state.document;
        const revision=state.revision;
        try {
          const saved=await request('', JSON.stringify({owner:state.owner, revision, document:snapshot}));
          if (!flushPending()) return;
          if (saved.revision!==revision+1) fail('invalid');
          if (state.revision<=saved.revision) {
            commit({...state,revision:saved.revision,lastSync:now(),dirty:!same(snapshot,state.document)});
          }
          if (!state.dirty) {show('synced'); return;}
          forceFull=false;
        } catch(e) {
          if (e.code!=='conflict') throw e;
          forceFull=true;
        }
      }
      show('pending');
      schedule(2000);
    } catch(e) {
      const code=e.code && typeof e.code==='string' ? e.code :
        e instanceof TypeError && e.message.includes('拾时') ? 'invalid':'offline';
      if (['signin','account'].includes(code)) signedIn=false;
      show(code);
    } finally {
      running=false;
    }
  }

  // Use the same additive pass for preview and commit. Tombstones count as known
  // keys, even though their rows are no longer visible in the local notebook.
  function previewBackup(backup) {
    if (blocked) fail('storage');
    const base=state.document;
    const joined=M.capture(base, backup,actor,now(),true);
    const before=M.apply(base,model);
    const after=M.apply(joined,model);
    return {sessions:after.sessions.length-before.sessions.length,
      tasks:after.tasks.length-before.tasks.length, changed:!same(joined,base)};
  }

  function importBackup(backup) {
    if (status==='account' || status==='signin') fail(status);
    if (!signedIn || !state?.owner) fail('unverified');
    if (blocked || !flushPending()) fail('storage');
    // A backup is additive. It never replays old deletions or overwrites newer settings.
    const joined=M.capture(state.document, backup,actor,now(),true);
    if (same(joined,state.document)) return false;
    commit({...state,document:joined,dirty:true},model,true);
    show(navigator.onLine===false?'offline':'pending');
    schedule(30);
    return true;
  }

  function canReplace() {
    if (blocked || !signedIn || !state.owner || state.dirty || status!=='synced') {
      alert('为了保护已有记录，请先联网并完成同步，再执行替换或清空。');
      schedule(0);
      return false;
    }
    return true;
  }
  function start(onStatus, onRefresh) {
    subscriber=onStatus;
    refreshed=onRefresh;
    booted=true;
    show(status);
    if (blocked) return;
    window.addEventListener('beforeunload',e=>{
      if (unsaved) {e.preventDefault();e.returnValue='';}
    });
    window.addEventListener('online',()=>schedule(80));
    window.addEventListener('offline',()=>show('offline'));
    window.addEventListener('focus',()=>schedule(180));
    window.addEventListener('pageshow',()=>schedule(50));
    window.addEventListener('storage',e=>{
      if (unsaved || e.storageArea!==localStorage || (e.key!==key && e.key!==null)) return;
      try {
        const raw=localStorage.getItem(key);
        if (raw===knownRaw) return;
        if (!raw) {blocked=true; show('storage');return;}
        const other=parse(raw);
        const next=combine(state,other);
        // Do not write back a second tab's local preferences on every storage event.
        const changed=!same(next.document,state.document);
        next.local=other.local;
        knownRaw=raw;
        if (changed || !same(next.document,other.document)) commit(next,model,true);
        else state=next;
        if (state.dirty) schedule(150);
        if (signedIn && navigator.onLine!==false) show(state.dirty?'pending':'synced');
      } catch(e) {
        if (e.code==='account') signedIn=false;
        show(e.code || 'storage');
      }
    });
    document.addEventListener('visibilitychange',()=>{
      if (!document.hidden) schedule(70);
      else if (state.dirty) sync();
    });
    window.addEventListener('pagehide',()=>{ if (state.dirty) sync(); });
    setInterval(()=>{ if (!document.hidden && !running) schedule(0); },25000);
    schedule(0);
  }
  return Object.freeze({load,save,start,sync,previewBackup,importBackup,identifier,canReplace});
})();
