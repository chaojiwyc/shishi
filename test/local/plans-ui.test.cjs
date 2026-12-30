'use strict';
// node --test plans-ui.test.cjs. All plans and timer states are synthetic.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const script=new vm.Script(fs.readFileSync(path.resolve(__dirname,'../../shishi-local/plans-ui.js'),'utf8'));
const day='2026-12-29';
class Node {
  constructor(){
    this.children=[];this.dataset={};this.listeners={};this.attrs={};this.nodes={};
    this.value='';this.classList={add(){}};this.innerHTML='';this.textContent='';
  }
  insertAdjacentHTML(pos,html){this.innerHTML+=html}
  querySelector(selector){return this.nodes[selector]??=new Node()}
  querySelectorAll(){return []}
  addEventListener(event,fn){this.listeners[event]=fn}
  setAttribute(name,value){this.attrs[name]=value}
  setCustomValidity(text){this.validation=text}
  reportValidity(){}
  focus(){}
  scrollIntoView(){}
  showModal(){this.open=true}
  close(){this.open=false}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=[...items]}
}
function fixture(){
  const document=new Node(), window=new Node();
  document.body=new Node();document.getElementById=id=>document.querySelector('#'+id);document.createElement=()=>new Node();
  const root=document.querySelector('#plans'),dialog=document.getElementById('planDialog'),field=s=>dialog.querySelector('#'+s);
  field('planSubject').parentElement=new Node();
  const buttons=[new Node(),new Node()];buttons.forEach((b,i)=>b.dataset.planDay=String(i));
  dialog.querySelectorAll=selector=>selector==='[data-plan-day]'?buttons:[];
  root.querySelector('.plan-card').nextElementSibling=new Node();
  const list=root.querySelector('#taskList');
  const data={timer:null,tasks:[
    {id:0,date:day,text:'数学题集',priority:'high',done:false},
    {id:'backup',date:null,text:'作文',priority:'low',done:true},
    {id:2,date:day,text:'英语听力',priority:'med',done:false},
  ],sessions:[
    {planId:'0',duration:60000,subject:'数学',start:1000},
    {planId:0,duration:90000,subject:'高数',start:9000},
    {duration:3600000,subject:'独立记录',start:10000},
  ]};
  const T={running:false,accumulated:0,planId:null,mode:'stopwatch',phase:'work'};
  const picker=document.querySelector('#subjectInput');
  const starts=[];
  let decorated;
  const ctx={window,document,location:{hash:'#plans'},data,T,Option:Node,MutationObserver:class{
    constructor(callback){decorated=callback} observe(){}
  },subjectOptions:()=>['数学','高数','英语'],todayKey:()=>day,
  shiftDay:(s,n)=>new Date(Date.parse(s)+n*86400000).toISOString().slice(0,10),
  briefTime:ms=>Math.floor(ms/60000)+'分',pieTime:ms=>ms/1000+'秒',
  startTimer(){starts.push([T.planId,picker.value]);T.running=true;ctx.saveData()},
  saveData(){return true},renderTasks(){reload()},taskFilter:'all'};
  function reload(){
    list.children=data.tasks.map(t=>{
      const li=new Node();
      li.querySelector('.check').dataset.toggleTask=String(t.id);
      li.querySelector('.task-tags').querySelector('.prio').title=t.priority;
      return li;
    });
    list.querySelectorAll=()=>list.children;
    decorated?.();
  }
  reload();
  script.runInNewContext(ctx);
  window.listeners.DOMContentLoaded();
  function edit(id){
    const button={matches:s=>s==='.plan-edit',closest:()=>({querySelector:()=>({dataset:{toggleTask:String(id)}})})};
    list.listeners.click({target:{closest:()=>button}});
  }
  return {data,ctx,T,buttons,picker,field,dialog,starts,edit,list,reload,start:window.StudyPlans.start,
    submit(){dialog.querySelector('form').onsubmit({preventDefault(){}})}};
}
test('首页与计划页引用同一计划，数字 0、重复点击和历史科目匹配正确',()=>{
  const a=fixture();
  a.ctx.location.hash='#home';
  assert.equal(a.start('0'),true);
  assert.equal(a.start('2'),false);
  assert.equal(a.field('planSubject').value,'高数');
  a.submit();a.submit();
  assert.deepEqual(a.starts,[[0,'高数']]);
  assert.equal(a.data.tasks[0].done,false);
  a.reload();
  const row=a.list.children[0];
  assert.match(row.children.at(-1).innerHTML,/专注中/);
  assert.equal(row.querySelector('.task-tags').children.at(-1).children[0],'已专注 2分');
  assert.equal(a.list.children[1].querySelector('.task-tags').children.length,2);
  assert.equal(a.start(0),true);assert.equal(a.dialog.open,false);
});
test('暂停、番茄休息、弹窗打开后才出现的已有计时，均不得覆盖',()=>{
  const a=fixture();
  a.T.accumulated=15000;a.T.planId='0';a.reload();
  assert.match(a.list.children[0].children.at(-1).innerHTML,/已暂停/);
  a.start(2);a.submit();
  assert.equal(a.T.planId,'0');
  Object.assign(a.T,{mode:'pomodoro',phase:'break',accumulated:0});
  a.start(2);a.T.phase='work';a.submit();
  a.start(2);a.T.running=true;a.submit();
  assert.deepEqual(a.starts,[]);
  assert.equal(a.start('backup'),false);
  assert.equal(a.start('missing'),false);
});
test('再安排一次隔离原计划、日期、优先级和历史时长，可返回未提交草稿',()=>{
  const a=fixture();a.ctx.taskFilter='done';
  const old=structuredClone(a.data);
  a.edit('backup');a.field('planName').value='作文草稿';a.field('repeatPlan').onclick();
  assert.equal(a.field('planWhen').value,day);
  a.field('planName').value='未提交副本';a.field('repeatPlan').onclick();
  assert.equal(a.field('planName').value,'作文草稿');assert.equal(a.field('planWhen').value,'');
  a.field('repeatPlan').onclick();a.buttons[1].onclick();
  a.field('planPriority').value='high';a.submit();
  const copy=a.data.tasks[0];
  assert.notEqual(copy.id,'backup');assert.equal(copy.date,'2026-12-30');assert.equal(copy.done,false);
  assert.equal(copy.priority,'high');assert.equal(a.ctx.taskFilter,'all');
  assert.deepEqual(Array.from(a.data.tasks).slice(1),old.tasks);assert.deepEqual(a.data.sessions,old.sessions);
  a.edit(0);a.field('repeatPlan').onclick();assert.equal(a.field('planWhen').value,'2026-12-30');
  a.buttons[0].onclick();assert.equal(a.field('planWhen').value,day);
});
test('空标题、无日期、存储失败、任务失效均有保护',()=>{
  const a=fixture();a.edit(0);a.field('planName').value='  ';a.submit();assert.equal(a.dialog.open,true);
  a.field('planName').value='数学订正';a.field('planWhen').value='';a.submit();
  assert.equal(a.data.tasks[0].date,null);
  a.ctx.saveData=()=>{throw Error('full')};
  a.edit(0);a.field('repeatPlan').onclick();a.submit();
  assert.equal(a.data.tasks.length,3);assert.equal(a.dialog.open,true);
  a.field('planCancel').onclick();a.picker.value='旧科目';a.start(2);a.submit();
  assert.equal(a.T.planId,null);assert.equal(a.T.running,false);assert.equal(a.picker.value,'旧科目');
  a.data.tasks.pop();a.submit();
  assert.equal(a.starts.length,1);assert.equal(a.field('planError').hidden,false);
});
