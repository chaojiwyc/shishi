'use strict';
// Tests execute the served timer, goal, focus and storage implementations.
// No browser or real scheduler is used. Time advances only through advance().
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {join} = require('node:path');
const {readFileSync} = require('node:fs');
const scripts = ['merge','sync-store','app','growth','shishi'].map(name => {
  const filename = 'public/'+name+'.js';
  const source = readFileSync(join(__dirname,'..',filename),'utf8');
  return new vm.Script(source,{filename});
});
const min = 60000;
const start = new Date(2027,0,2,11,0,0).getTime();
const key = 'study-supervisor-v1';
const snapshot = obj=>JSON.parse(JSON.stringify(obj));
let unique = 0;
function events() {
  const callbacks = new Map();
  return {
    addEventListener(name,fn) {
      const listeners = callbacks.get(name) || [];
      listeners.push(fn);
      callbacks.set(name,listeners);
    },
    emit(name,event={}) {
      for (const handler of callbacks.get(name)||[]) handler.call(this,event);
      this['on'+name]?.(event);
    }
  };
}
function mockElement() {
  const classList = new Set();
  classList.remove=classList.delete;
  classList.contains=classList.has;
  classList.toggle=(name,set)=>set?classList.add(name):classList.delete(name);
  return {
    ...events(),value:'',style:{},dataset:{},classList,hidden:false,disabled:false,open:false,
    lastChild:{textContent:''},setAttribute(){},focus(){},
    showModal(){this.open=true;},
    close(){this.open=false;this.emit('close');},
    click(){if(!this.disabled)this.emit('click',{target:this});}
  };
}
function instance({now=start,store=new Map(),notifications='granted',throwNotify=false}={}){
  let time=now,mono=0;
  class Clock extends Date {
    constructor(...args){super(...(args.length?args:[time]));}
    static now(){return time;}
  }
  const elements=new Map();
  const node=selector=>{
    if(!elements.has(selector))elements.set(selector,mockElement());
    return elements.get(selector);
  };
  const document={
    ...events(),querySelector:node,querySelectorAll:()=>[],documentElement:mockElement(),
    hidden:false,visibilityState:'visible'
  };
  const notices=[],beeps=[],requests=[],checks=[],intervals=new Map();
  class Notification {
    static permission=notifications;
    static requestPermission(){requests.push(time);return Promise.resolve(notifications);}
    constructor(title,options){
      if(throwNotify)throw new TypeError('Document notifications disabled');
      notices.push({title,options});
    }
  }
  class AudioContext {
    constructor(){ this.currentTime=0; }
    createOscillator(){ return {frequency:{},connect(){},start(){beeps.push(time);},stop(){}}; }
    createGain(){return {connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}};}
  }
  const runtime={
    ...events(),document,console,Date:Clock,Notification,AudioContext,
    navigator:{onLine:false},location:{hash:'#home'},alert(){},confirm(){return true;},
    crypto:{getRandomValues(buffer){buffer.fill(++unique%256);return buffer;}},
    MutationObserver:class {observe(){}},
    performance:{now:()=>mono},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
    setInterval(fn,ms){intervals.set(ms,fn);},setTimeout(){},clearTimeout(){},
    fetch(){throw new Error('network disabled');}
  };
  runtime.window=runtime;
  const ctx=vm.createContext(runtime);
  const run=source=>vm.runInContext(source,ctx);
  for(const script of scripts)script.runInContext(ctx);
  // Keep timer, renderTimer, renderGoal, checkGoal, showDailyQuote and lifecycle intact.
  // Replace only unrelated chart, plan, theme/backup and page wiring.
  run('setupGrowth=()=>{};setupPages=()=>{};renderTasks=()=>{};renderSubjects=()=>{};renderStats=()=>{};renderReport=()=>{};setDates=()=>{};');
  ctx.setupBackup=()=>{};
  ctx.updateReminder=()=>{};
  ctx.emit('DOMContentLoaded');
  ctx.ShishiCloud.start(status=>checks.push(status),()=>{});
  const page={
    ctx,store,node,notices,beeps,requests,checks,run,
    get timer(){return snapshot(run('T'));},
    get records(){return snapshot(run('data.sessions'));},
    get live(){return run('currentUnsavedMs()');},
    get disk(){return JSON.parse(store.get(key));},
    get text(){return node('#timerDisplay').textContent;},
    get now(){return time;},
    advance(ms){ time+=ms;mono+=Math.max(ms,0);},
    click(id){node('#'+id).click();},
    tick(){intervals.get(500)();},
    checkpoint(){intervals.get(30000)();},
    hidden(v){document.hidden=v;document.visibilityState=v?'hidden':'visible';document.emit('visibilitychange');},
    lifecycle(type){ctx.emit(type,{persisted:true});},
    reload(delay=0){return instance({now:time+delay,store});},
    start(pomodoro=false){
      node('#subjectInput').value='高等数学';
      if(pomodoro)page.click('modePomodoroBtn');
      page.click('startBtn');
    }
  };
  return page;
}

test('自由计时后台长时间挂起，回到前台后按真实时间计时，重复显示不会重复保存',()=>{
  const a=instance();
  a.start();
  a.advance(30000);
  a.hidden(true);
  assert.equal(a.disk.local.timer.savedAt,a.now);
  a.advance(75*min);
  a.hidden(false);
  assert.equal(a.text,'01:15:30');
  a.lifecycle('pageshow');
  a.hidden(false);
  a.click('finishBtn');
  a.tick();
  a.click('finishBtn');
  assert.equal(a.records.length,1);
  assert.equal(a.records[0].duration,75*min+30000);
});

test('工作阶段超时回到前台，只记录 25 分钟且仅提醒一次，休息不计入统计',()=>{
  const a=instance();
  a.start(true);
  a.advance(min);
  a.hidden(true);
  a.advance(70*min);
  a.hidden(false);
  a.tick();
  a.hidden(false);
  a.lifecycle('pageshow');
  assert.equal(a.timer.phase,'break');
  assert.equal(a.records.length,1);
  assert.equal(a.records[0].duration,25*min);
  assert.equal(a.beeps.length,1);
  assert.equal(a.notices.length,1);
  a.click('startBtn');
  a.advance(4*min);
  assert.equal(a.live,0);
  a.hidden(true);
  a.advance(6*min);
  a.hidden(false);
  a.tick();
  assert.equal(a.timer.phase,'work');
  assert.equal(a.notices.length,2);
  assert.equal(a.records.length,1);
});

test('未授权通知或构造器不支持时不会阻断计时结算',()=>{
  for(const mode of [{notifications:'denied'},{notifications:'default'},{throwNotify:true}]){
    const a=instance(mode);
    a.start(true);
    a.advance(25*min);
    a.tick();
    assert.equal(a.records[0].duration,25*min);
    assert.equal(a.beeps.length,1);
    assert.equal(a.notices.length,0);
    assert.equal(a.requests.length,mode.notifications==='default'?1:0);
  }
});

test('同一次专注反复进出全屏、暂停继续，只保存一个不含间隔的时间段',()=>{
  const a=instance();
  a.start();
  const id=a.timer.recordId;
  a.advance(3*min);
  a.click('enterFocus');
  a.click('focusToggle');
  a.click('exitFocus');
  a.advance(42*min);
  a.click('enterFocus');
  a.click('focusToggle');
  a.advance(2*min);
  a.click('focusSave');
  assert.equal(a.records.length,1);
  assert.equal(a.records[0].id,id);
  assert.equal(a.records[0].start,start);
  assert.equal(a.records[0].duration,5*min);
  assert.equal(a.node('#focusView').open,false);
});

test('凌晨 4 点切换学习日，跨日专注记入开始日',()=>{
  const a=instance({now:new Date(2027,0,1,3,59).getTime()});
  a.start();
  assert.equal(a.run('todayKey()'),'2026-12-31');
  a.advance(2*min);
  a.tick();
  assert.equal(a.run('todayKey()'),'2027-01-01');
  assert.equal(a.run('durationSince(startOfToday())'),0);
  a.click('finishBtn');
  assert.equal(a.run('studyDayKey(data.sessions[0].start)'),'2026-12-31');
  assert.equal(a.run('durationSince(startOfToday())'),0);
});

test('重载不超过一分钟继续；长期关闭后只保留最后落盘进度',()=>{
  for (const pomodoro of [false,true]){
    const a=instance();
    a.start(pomodoro);
    a.advance(3*min);
    a.checkpoint();
    const fresh=a.reload(29000);
    assert.equal(fresh.timer.running,true);
    assert.equal(fresh.live,3*min+29000);
    fresh.lifecycle('pagehide');
    const later=fresh.reload(6*60*min);
    assert.equal(later.timer.running,false);
    assert.equal(later.timer.accumulated,3*min+29000);
    later.click('finishBtn');
    assert.equal(later.records[0].duration,3*min+29000);
    assert.equal(later.records[0].subject,'高等数学');
  }
});

test('两台不同设备只共享已保存记录，不共享即时计时或暂停进度',()=>{
  const a=instance(), b=instance();
  const mirror=()=>{
    b.ctx.sourceDoc=a.disk.document;
    b.run('Object.assign(data,StudyMerge.apply(sourceDoc,data))');
    assert.equal(b.timer.running,false);
    assert.equal(b.live,0);
    assert.equal(b.run('data.timer'),null);
  };
  a.start();
  a.advance(2*min);
  a.checkpoint();
  mirror(); assert.equal(b.records.length,0);
  a.click('pauseBtn');
  mirror(); assert.equal(b.records.length,0);
  a.click('finishBtn');
  mirror(); assert.equal(b.records[0].duration,2*min);
});

test('从过期的页面快照重复恢复，同一 recordId 最多计入一次',()=>{
  const a=instance();
  a.start(true);
  a.advance(25*min+5000);
  a.lifecycle('pagehide');
  const b=a.reload(50);
  const c=b.reload(1000);
  assert.equal(c.records.length,1);
  assert.equal(c.records[0].duration,25*min);
  assert.equal(c.timer.phase,'break');
  assert.equal(c.timer.running,false);
});

for(const action of ['pauseBtn','finishBtn','focusToggle','focusSave']){
  test('超时后未及执行下一次 tick，直接按 '+action+' 仍按 25 分钟封顶结算',()=>{
    const a=instance();
    a.start(true);
    if(action.startsWith('focus'))a.click('enterFocus');
    a.advance(53*min);
    a.click(action);
    assert.equal(a.records.length,1);
    assert.equal(a.records[0].duration,25*min);
    assert.equal(a.timer.phase,'break');
    assert.equal(a.timer.running,false);
    a.tick();
    assert.equal(a.records.length,1);
  });
}

test('后台超时不能让 25 分钟番茄冲过 30 分钟目标',()=>{
  const a=instance();
  a.run('data.goal=30;');
  a.start(true);
  a.tick();
  a.hidden(true);
  a.advance(50*min);
  a.hidden(false);
  assert.equal(a.records[0].duration,25*min);
  assert.equal(a.node('#milestone').classList.has('achieved'),false);
});

test('后台未结算的统计查询也不应超出本阶段总时长',()=>{
  const a=instance();
  a.start(true);
  a.advance(40*min);
  assert.equal(a.live,25*min);
});

test('设备时钟回拨到开始前，计时显示与暂停进度均不为负',()=>{
  const a=instance();
  a.start();
  a.advance(-60000);
  a.tick();
  assert.ok(a.live>=0,'负的统计时长 '+a.live);
  assert.ok(!a.text.includes('-'),'时钟显示 '+a.text);
  a.click('pauseBtn');
  assert.ok(a.timer.accumulated>=0,'暂停时长 '+a.timer.accumulated);
});

test('时钟回拨后结束计时，磁盘快照和重载页面都不能继续计时',()=>{
  const a=instance();
  a.start();
  a.advance(10*min);
  a.checkpoint();
  a.advance(-3*min);
  a.click('finishBtn');
  assert.equal(a.disk.local.timer.running,false);
  const b=a.reload();
  assert.equal(b.timer.running,false);
  assert.equal(b.records.length,1);
});
