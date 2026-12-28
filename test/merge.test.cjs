'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../lib/merge.js');
const {empty,capture,merge,apply,validate} = globalThis.StudyMerge;
const clone = object=>JSON.parse(JSON.stringify(object));
const fresh = () => ({
  sessions:[],tasks:[],subjects:[],subjectSettings:[],goal:120,examDate:null,
  timer:{running:true,subject:'本机临时输入'},quotePool:[{text:'本机每日一句'}],
  todayQuote:'本机名言',lastBackup:1721,backupSince:555,reminderDays:7,theme:'night'
});
const session = (id,start=1000) => ({id,subject:'数学',start,end:start+12000,duration:12000});
const task = (id,text='完成练习',createdAt=2500) => ({id,text,createdAt,date:'2028-02-29',priority:'med',done:false});
const profile = () => ({
  ...fresh(),sessions:[session('s')],tasks:[task('t')],subjects:['数学'],
  subjectSettings:[{name:'数学',minutes:150,color:'#10776d'}],goal:300,examDate:'2027-12-18'
});
const seed=capture(empty(),profile(),'seed',2000,true);
const value=doc=>apply(doc,fresh());
const edit=(doc,device,now,fn)=>{
  const data=value(doc);
  fn(data);
  return capture(doc,data,device,now);
};

test('不发送计时、名言、提醒等设备字段，并保留本机对象',()=>{
  const local=fresh();
  const doc=capture(empty(),local,'A',1,true);
  assert.deepEqual(doc,empty());
  assert.equal(JSON.stringify(seed).includes('本机'),false);
  const updated=apply(seed,local);
  assert.equal(updated.timer,local.timer);
  assert.equal(updated.quotePool,local.quotePool);
  assert.equal(updated.theme,local.theme);
  assert.equal(updated.lastBackup,local.lastBackup);
  assert.equal(updated.sessions.length,1);
  assert.equal(local.sessions.length,0);
  updated.sessions[0].subject='英语';
  assert.equal(value(seed).sessions[0].subject,'数学');
});

test('首次接入只补充新键；空设备不删远端；新设备不能复活已删除记录',()=>{
  assert.deepEqual(capture(seed,fresh(),'new',5000,true),seed);
  const joined=profile();
  joined.goal=440; joined.tasks[0].text='旧备份里同一条';
  joined.tasks.push(task('local','新增任务',3000));
  const state=capture(seed,joined,'B',2001,true);
  assert.equal(value(state).goal,300);
  assert.deepEqual(value(state).tasks.map(t=>t.text),['新增任务','完成练习']);
  const deleted=edit(seed,'A',2001,d=>{d.tasks=[]});
  assert.deepEqual(capture(deleted,profile(),'new',2005,true),deleted);
  assert.equal(value(deleted).tasks.length,0);
});

test('幂等、交换、结合；不同键上的改动同时保留',()=>{
  const a=edit(seed,'A',2001,d=>{d.sessions.push(session('a',9000)); d.goal=360;});
  const b=edit(seed,'B',2001,d=>{d.tasks[0].done=true; d.examDate=null;});
  const c=edit(seed,'C',2004,d=>{d.subjectSettings[0].minutes=160;d.subjects.push('英语');});
  const result=merge(a,merge(b,c));
  assert.deepEqual(merge(a,b),merge(b,a));
  assert.deepEqual(result,merge(merge(c,b),a));
  assert.deepEqual(result,merge(merge(a,b),c));
  assert.deepEqual(merge(result,result),result);
  assert.deepEqual(result,capture(result,value(result),'A',9000));
  const next=value(result);
  assert.equal(next.examDate,null);
  assert.equal(next.goal,360);
  assert.equal(next.subjectSettings[0].minutes,160);
  assert.equal(next.tasks[0].done,true);
  assert.deepEqual(next.sessions.map(s=>s.id),['s','a']);
  assert.deepEqual(next.subjects,['数学','英语']);
});

test('删除优先于同时编辑，时钟倒退后仍可显式撤销，旧副本不能复活已见墓碑',()=>{
  const removed=edit(seed,'offline',10,d=>{d.tasks=[];d.sessions=[];d.subjects=[];d.subjectSettings=[];});
  const modified=edit(seed,'online',8100,d=>{d.tasks[0].text='另一台设备';d.sessions[0].subject='英语';d.subjectSettings[0].minutes=10;});
  const both=merge(removed,modified);
  for (const kind of ['tasks','sessions','subjects','subjectSettings']) assert.deepEqual(value(both)[kind],[]);
  assert.deepEqual(merge(removed,seed),removed);
  const undo=capture(both,profile(),'offline',1);
  assert.deepEqual(value(merge(both,undo)),profile());
  assert.deepEqual(merge(undo,modified),undo);
  assert.deepEqual(merge(undo,removed),undo);
  assert.deepEqual(merge(removed,capture(removed,value(removed),'offline',6)),removed);
});

test('并发冲突同毫秒按设备稳定裁决；后续已知修改优先于快时钟',()=>{
  const x=edit(seed,'X',10000,d=>d.goal=210);
  const y=edit(seed,'Y',10000,d=>d.goal=240);
  const xy=merge(x,y);
  assert.equal(value(xy).goal,240);
  const y2=edit(y,'Y',10,d=>d.goal=250);
  assert.equal(value(merge(xy,y2)).goal,210);
  assert.deepEqual(merge(merge(x,y),y2),merge(x,merge(y,y2)));
  const z=edit(xy,'Z',0,d=>d.goal=120);
  assert.equal(value(merge(z,xy)).goal,120);
  assert.equal(value(merge(z,x)).goal,120);
});

test('稳定次序、同形 id、特殊字符、原数据不变',()=>{
  const d=profile();
  d.tasks.push(task(12,'同名记录',3000),task('__proto__','同名记录',4000));
  d.sessions.push(session(88,200),session('constructor',10));
  d.subjects.push('__proto__','constructor','数学');
  const before=clone(d), doc=capture(empty(),d,'__proto__',1000);
  assert.deepEqual(d,before);
  assert.equal(validate(clone(doc)),true);
  assert.deepEqual(value(doc).tasks.map(x=>x.id),['__proto__',12,'t']);
  assert.deepEqual(value(doc).sessions.map(x=>x.id),['constructor',88,'s']);
  assert.equal(value(doc).subjects.length,3);
  const duplicate=clone(d); duplicate.tasks.push(task('12'));
  assert.throws(()=>capture(empty(),duplicate,'bad',99));
  assert.deepEqual(capture(doc,value(doc),'someone',1024),doc);
});

test('拒绝截断的本地状态与异常远端文档',()=>{
  assert.throws(()=>capture(seed,{tasks:[]},'A',5000));
  for(const doc of [null,'',[],{}, {version:2,records:[]},{version:1,records:[],timer:{}}]) {
    assert.throws(()=>validate(doc));
    assert.throws(()=>apply(doc,profile()));
    assert.throws(()=>merge(doc,empty()));
  }
  const changes=[
    r=>r.push(r[0]),
    r=>r[0].heads=[],
    r=>r[0].heads[0][0]='fake-device',
    r=>r[0].seen[0][1]=-1,
    r=>r[0].heads[0][1]=Infinity,
    r=>r[0].seen.push(['seed',3]),
    r=>r[0].kind='timer',
    r=>r.find(e=>e.kind==='tasks').heads[0][2].date='2026-02-29',
    r=>r.find(e=>e.kind==='tasks').heads[0][2].id='altered',
    r=>r.find(e=>e.kind==='tasks').heads[0][2].priority='<script>',
    r=>r.find(e=>e.kind==='subjectSettings').heads[0][2].color='url(https://example.org)',
    r=>r.find(e=>e.kind==='goal').heads[0][2]=null,
    r=>r.find(e=>e.kind==='sessions').heads[0][2].duration=-1,
    r=>r.find(e=>e.kind==='sessions').heads[0][2].extra='no'
  ];
  for(const alter of changes){
    const bad=clone(seed);
    alter(bad.records);
    assert.throws(()=>validate(bad));
  }
});

test('四设备多轮离线交错合并，在任意路由下最终收敛',()=>{
  let rnd=824;
  const random=n=>{rnd=(Math.imul(rnd,1664525)+1013904223)>>>0;return rnd%n;};
  const states=[seed,seed,seed,seed];
  for (let i=0;i<160;i++) {
    const index=random(17)%4;
    if(random(11)<4) states[index]=merge(states[index],states[random(23)%4]);
    else states[index]=edit(states[index],'d'+index,random(25),d=>{
      d.goal=1+random(500);
      if(random(3)===0) d.tasks=[];
      else d.tasks=[task('t','测试'+i)];
    });
    const [a,b,c]=states;
    assert.deepEqual(merge(a,merge(b,c)),merge(merge(a,b),c));
    assert.deepEqual(merge(a,b),merge(b,a));
  }
  const all=states.reduce(merge);
  for(const d of states) assert.deepEqual(merge(all,d),all);
  assert.deepEqual(all,[...states].reverse().reduce(merge));
});

test('另一 JavaScript 上下文可以处理主上下文的普通 JSON 文档',()=>{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const source=fs.readFileSync(require.resolve('../lib/merge.js'),'utf8');
  const context=vm.createContext({});
  vm.runInContext(source,context);
  assert.equal(context.StudyMerge.validate(seed),true);
  const remote=context.StudyMerge.capture(context.StudyMerge.empty(),profile(),'seed',2000,true);
  assert.deepEqual(clone(remote),seed);
  assert.deepEqual(value(remote),profile());
});


test('倒计时的名称、日期与显隐一起解决冲突，旧备份不覆盖当前目标',()=>{
  const a=edit(seed,'A',3000,d=>Object.assign(d,{countdownName:'高考',examDate:'2028-06-07',countdownVisible:true}));
  const b=edit(seed,'B',4000,d=>Object.assign(d,{countdownName:'毕业',examDate:'2028-07-01',countdownVisible:false}));
  const combined=merge(a,b);
  assert.deepEqual(merge(b,a),combined);
  assert.deepEqual(value(combined),value(b));
  assert.deepEqual(capture(combined,profile(),'import',5000,true),combined);
  const reset=edit(combined,'C',6000,d=>Object.assign(d,{countdownName:'考研',countdownVisible:true,examDate:null}));
  const restored=apply(reset,value(b));
  assert.equal(restored.countdownName,'考研');
  assert.equal(restored.countdownVisible,true);
  assert.equal(restored.examDate,null);
  assert.deepEqual(restored.sessions,profile().sessions);
});

test('倒计时兼容仅含日期的旧数据，并拒绝无效名称、日期和开关',()=>{
  const freshGoal={...fresh(),countdownName:'毕业',countdownVisible:false};
  const old=apply(seed,freshGoal);
  assert.equal(old.examDate,'2027-12-18');
  assert.equal(old.countdownName,'考研');
  assert.equal(old.countdownVisible,true);
  for(const patch of [{countdownName:''},{countdownName:'abc\nxyz'},{countdownName:'考研倒计时'},
    {countdownName:'x'.repeat(25)},{countdownName:'毕业',examDate:null},{countdownVisible:0},{examDate:'2027-02-29'}]){
    assert.throws(()=>capture(seed,{...profile(),...patch},'A',3000));
  }
});
