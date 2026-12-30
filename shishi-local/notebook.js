'use strict';

// 原有文件和存储键保持不变。先核对最后读到的原文，旧标签页不能用过期快照写回。
globalThis.Notebook = (() => {
  let known = null, problem = '';
  const dialog = $('#storageDialog');
  const reload = $('#reloadData');
  const rescue = $('#rescueData');
  const choose = $('#repairChoose'), file = $('#repairFile');
  const summary = $('#repairSummary'), replace = $('#repairConfirm');
  let repair;
  const title = $('#storageTitle'), description = $('#storageMessage');
  const messages = {
    busy: ['另一页正在使用拾时','为防止计时重复和记录相互覆盖，请先使用原标签页。关闭那一页后，这里会自动接手。'],
    stale: ['发现更新的本机记录','另一页修改了学习数据。已停止本页写入，请重新读取最新记录后再继续。'],
    broken: ['原存档未能读取','拾时已停止写入，原文保留在浏览器里。请先下载原文件留存，再检查备份。'],
    blocked: ['浏览器未开放本地存储','当前页面无法安全保存记录。请回到原来的浏览器和同一个文件再试。'],
    full: ['本次未能保存','浏览器存储不可写或空间不足。已停止写入，可以先下载上次成功保存的备份。重新读取将恢复到上次成功保存的状态。']
  };
  function warn(code) {
    problem=code;
    [title.textContent,description.textContent]=messages[code];
    rescue.hidden = known===null || !['broken','full'].includes(code);
    rescue.textContent = code==='broken' ? '下载原文件' : '下载上次备份';
    choose.hidden=summary.hidden=replace.hidden=true;
    repair=null;
    reload.hidden = code==='busy';
    if (!dialog.open) dialog.showModal();
  }
  dialog.oncancel=e=>e.preventDefault();
  reload.onclick=()=>location.reload();
  rescue.onclick=()=>{
    if(known===null) return;
    const raw=problem==='broken';
    const text=raw ? known : JSON.stringify(backupSnapshot({...defaultData(),...JSON.parse(known)},false),null,2);
    downloadFile(new Blob([text],{type:'application/json'}),'拾时'+(raw?'原始存档':'备份')+'-'+calendarTodayKey()+'.json');
    if (raw) choose.hidden=false;
  };
  choose.onclick=()=>file.click();
  file.onchange=async()=>{
    const selected=file.files[0];
    file.value='';
    if (!selected || problem!=='broken') return;
    replace.hidden=true;
    summary.hidden=false;
    choose.disabled=true;
    repair=null;
    try {
      const candidate=readBackup(await selected.text());
      if (problem!=='broken') return;
      repair=candidate;
      summary.textContent=new Date(repair.lastBackup).toLocaleString('zh-CN')+' 的备份含 '+
        repair.sessions.length+' 条记录和 '+repair.tasks.length+' 项计划。替换前请确认原文件已下载。';
      replace.hidden=false;
    } catch {
      summary.textContent='所选文件不是有效的拾时备份，原文件未更改。';
    } finally { choose.disabled=false; }
  };
  replace.onclick=()=>{
    if (problem!=='broken' || !repair) return;
    if (fetchRaw()!==known) return warn('stale');
    try {localStorage.setItem(STORAGE_KEY,JSON.stringify(repair));}
    catch {summary.textContent='恢复未成功，原文件未更改。';return;}
    location.reload();
  };

  function fetchRaw() {
    try {return localStorage.getItem(STORAGE_KEY);}
    catch(error){warn('blocked');throw error;}
  }
  function current() {
    if (problem) return false;
    if (fetchRaw()!==known) warn('stale');
    return !problem;
  }
  function write(model) {
    if (!current()) throw new Error('拾时已停止写入');
    const raw=JSON.stringify(model);
    if (raw===known) return true;
    try {localStorage.setItem(STORAGE_KEY,raw);}
    catch(error){warn('full');throw error;}
    known=raw;
    return true;
  }

  function load() {
    known=fetchRaw();
    if (known===null) return defaultData();
    try {
      const raw=JSON.parse(known);
      if (!raw || !Array.isArray(raw.sessions) || !Array.isArray(raw.tasks)) throw Error();
      const model={...defaultData(),...raw};
      const list=(a,test)=>Array.isArray(a) && a.every(test);
      const validId=x=>Number.isSafeInteger(x) || (typeof x==='string' && x.length>0);
      const unique=a=>new Set(a.map(item=>String(item.id))).size===a.length;
      const validDay=s=>s===null || (typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
        Number.isFinite(Date.parse(s)) && shiftDay(s,0)===s);
      if (!model.sessions.every(s=>s && validId(s.id) && typeof s.subject==='string' &&
          Number.isSafeInteger(s.start) && s.start>0 && s.start<253402214400000 &&
          Number.isFinite(s.duration) && s.duration>0) || !unique(model.sessions) ||
          !model.tasks.every(t=>t && validId(t.id) && typeof t.text==='string' && validDay(t.date??null) &&
            ['high','med','low'].includes(t.priority)) || !unique(model.tasks) ||
          !list(model.subjects,x=>typeof x==='string') ||
          !list(model.subjectSettings,x=>x && typeof x.name==='string' && /^#[a-f0-9]{6}$/i.test(x.color) &&
            Number.isInteger(x.minutes) && x.minutes>=0 && x.minutes<=1440) ||
          !list(model.quotePool,x=>x && typeof x.text==='string') || !validDay(model.examDate) ||
          typeof model.countdownName!=='string' || typeof model.countdownVisible!=='boolean' ||
          (model.timer!=null && (typeof model.timer!=='object' || Array.isArray(model.timer)))) throw Error();
      return model;
    } catch {
      warn('broken');
      return null;
    }
  }

  function start(init) {
    try {
      const model=load();
      if(!model) return;
      data=model;
      init();
      window.addEventListener('storage', e=>{
        if ((e.key===STORAGE_KEY || e.key===null) && !problem) current();
      });
    } catch(error) {if(!problem) throw error;}
  }

  // 同一路径只让一页驱动计时和自动保存。旧版或不支持 Web Locks 的页面仍有原文比对保护。
  function boot(init) {
    if (!navigator.locks?.request) return start(init);
    const key='shishi:'+location.pathname;
    let acquired=false;
    document.body.classList.add('booting');
    navigator.locks.request(key,{ifAvailable:true},async lock=>{
      if (!lock) {
        warn('busy');
        return navigator.locks.request(key,()=>location.reload());
      }
      acquired=true;
      document.body.classList.remove('booting');
      start(init);
      // 先执行 init() 注册的计时器落盘，再交还写入权。
      await new Promise(done=>{
        window.addEventListener('pagehide',e=>{
          if(e.persisted) window.addEventListener('pageshow',()=>location.reload(),{once:true});
          problem='leaving';
          done();
        },{once:true});
      });
    }).catch(error=>{
      document.body.classList.remove('booting');
      if (!acquired && !problem) start(init);
      else if(!problem) throw error;
    });

  }
  return {boot,write,get blocked(){return !!problem;}};
})();
