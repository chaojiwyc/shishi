'use strict';
// Tests execute the served timer, goal, focus and storage implementations.
// No browser or real scheduler is used. Time advances only through advance().
const vm = require('node:vm');
const {join} = require('node:path');
const {readFileSync} = require('node:fs');
const scripts = ['app','growth','shishi','backup','notebook'].map(name => {
  const filename = name+'.js';
  const source = readFileSync(join(process.env.APP_DIR || join(__dirname,'../../shishi-local'),filename),'utf8');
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
    lastChild:{textContent:''},setCustomValidity(){},setAttribute(){},focus(){},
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
    ...events(),querySelector:node,querySelectorAll:()=>[],documentElement:mockElement(),body:mockElement(),
    hidden:false,visibilityState:'visible',dispatchEvent(event){this.emit(event.type,event);return true}
  };
  const notices=[],beeps=[],requests=[],checks=[],intervals=new Map(),writes=[],saved=[];
  document.addEventListener('shishi:session-saved',event=>saved.push({session:snapshot(event.detail),disk:JSON.parse(store.get(key))}));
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
    ...events(),document,console,Blob,Date:Clock,Notification,AudioContext,CustomEvent:class {constructor(type,{detail}){this.type=type;this.detail=detail;}},
    navigator:{onLine:false},location:{hash:'#home'},alert(){},confirm(){return true;},
    crypto:{getRandomValues(buffer){buffer.fill(++unique%256);return buffer;}},
    MutationObserver:class {observe(){}},
    performance:{now:()=>mono},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>{store.set(k,v);if(k===key)writes.push(JSON.parse(v));}},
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
  const page={
    ctx,store,node,notices,beeps,requests,checks,run,writes,saved,
    get timer(){return snapshot(run('T'));},
    get records(){return snapshot(run('data.sessions'));},
    get live(){return run('currentUnsavedMs()');},
    get disk(){return JSON.parse(store.get(key));},
    get text(){return node('#timerDisplay').textContent;},
    get now(){return time;},
    advance(ms,perfMs=Math.max(ms,0)){time+=ms;mono+=perfMs;},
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

module.exports={instance,min,start,key,snapshot};
