'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const original=path.resolve(__dirname,'../../shishi-local');
const source=process.env.SHISHI_RECORDS||path.join(original,'records.js');
process.env.TZ='Asia/Shanghai';
const when=text=>new Date(text).getTime();
const row=(start='2026-12-28T14:52:44.613',duration=33*60000+17748,subject='数学')=>({
  id:'abc1',start:when(start),duration,end:when(start)+duration,subject,extra:'preserve-me'
});
function env(now='2026-12-29T10:06:45.419'){
  let stamp=when(now),begun=[];
  const nodes=new Map(), noop=()=>{};
  const options=[15,25,30,45,60].map(n=>node('[data-minutes="'+n+'"]'));
  options.forEach((b,i)=>b.dataset.minutes=String([15,25,30,45,60][i]));
  function node(key){
    if (!nodes.has(key)){
      const n={style:{},attrs:{},validity:{badInput:false},dataset:{},value:'',textContent:'',hidden:false,
        setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},
        select:noop,focus(){begun.push(key)},
        showModal(){this.open=true},close(){this.open=false},
        replaceChildren(...children){this.children=children},querySelector:node,
        querySelectorAll:s=>s==='[data-minutes]'?options:[]};
      nodes.set(key,n);
    }
    return nodes.get(key);
  }
  const dom=node('#recordDialog');
  const ctx=vm.createContext({
    document:{body:{append:noop},querySelector:node,createElement:()=>dom,addEventListener:noop},
    window:{addEventListener:noop},localStorage:{getItem:()=>null,setItem(){throw Error('UI edited persistence directly')}},
    StudyGuard:{check:()=>false},console,Blob,Date:class extends Date {constructor(...args){super(...(args.length?args:[stamp]))}static now(){return stamp}},
    Option:class Option {constructor(text,value){Object.assign(this,{text,value})}}
  });
  for(const f of [path.join(original,'app.js'),path.join(original,'growth.js'),path.join(original,'backup.js'),source]){
    vm.runInContext(fs.readFileSync(f,'utf8'),ctx,{filename:f});
  }
  const api=ctx.StudyRecords,form=node('#recordForm');
  const commits=[];
  api.onCommit=(before,next)=>{commits.push({before,next});return true};
  function update(key,value){
    const target=node('#record'+key);target.value=String(value);
    form.oninput({target});
  }
  return {
    api,dom,node,options,commits,begun,update,ctx,run:text=>vm.runInContext(text,ctx),
    data:vm.runInContext('data',ctx),timer:vm.runInContext('T',ctx),
    value:key=>node('#record'+key).value, text:key=>node('#record'+key).textContent,
    press:n=>options.find(b=>Number(b.dataset.minutes)===n).onclick(),
    advance:ms=>stamp+=ms, submit:()=>form.onsubmit({preventDefault:noop})
  };
}

test('补记使用本机时间，默认最近 25 分钟，时长选择不会写入已有记录',()=>{
  const e=env();e.data.subjects=['英语','高数','英语'];e.data.subjectSettings=[{name:'政治',color:'#ccddee'}];
  e.data.sessions=[row()];
  e.api.open(null,undefined,'英语');
  assert.equal(e.value('Subject'),'英语');
  assert.deepEqual(e.node('#recordOptions').children.map(n=>n.value),['英语','高数','政治','数学','未分类']);
  assert.equal(e.value('Time'),'09:41:00');assert.equal(e.value('Minutes'),'25');
  assert.equal(e.options[1].attrs['aria-pressed'],'true');
  e.press(45);assert.equal(e.value('Time'),'09:21:00');
  e.press(60);e.submit();
  assert.equal(e.dom.open,false);assert.equal(e.commits.length,1);assert.equal(e.data.sessions.length,1);
  const {next,before}=e.commits[0];assert.equal(before,null);
  assert.equal(next.subject,'英语');assert.equal(next.duration,3600000);
  assert.equal(next.start,when('2026-12-29T09:06:00'));
  assert.equal(next.end,next.start+next.duration);assert.equal(typeof next.id,'string');
});

test('手动填写时刻后，快捷时长不再挪动开始时间',()=>{
  const e=env();e.api.open(null,'2026-12-29','英语');
  e.update('Time','05:03:05');e.press(60);e.submit();
  assert.equal(e.commits[0].next.start,when('2026-12-29T05:03:05'));
});

test('凌晨 4 点前按前一学习日归属，编辑历史默认所在日期 09:00',()=>{
  const e=env('2026-01-01T03:43:20');e.api.open(null,'2025-12-31','英语');
  assert.equal(e.value('Date'),'2026-01-01');assert.match(e.text('Day'),/2025\.12\.31/);
  e.node('#recordCancel').onclick();assert.equal(e.dom.open,false);
  e.api.open(null,'2025-12-17','英语');assert.equal(e.value('Date'),'2025-12-17');
  assert.equal(e.value('Time'),'09:00:00');e.update('Time','03:59:59');
  assert.match(e.text('Day'),/2025\.12\.16/);
  e.update('Time','04:00');assert.match(e.text('Day'),/2025\.12\.17/);
  e.submit();assert.equal(e.commits[0].next.start,when('2025-12-17T04:00:00'));
});

test('编辑科目不丢毫秒、元数据或已有结束时间，原对象不变',()=>{
  const e=env(),s=row();s.end+=900000;e.data.sessions.push(s);e.api.open(s);
  assert.equal(e.value('Time'),'14:52:44');assert.equal(e.value('Seconds'),'17');
  assert.equal(e.text('Hint'),'');
  e.update('Subject',' 地理 ');e.submit();
  const saved=e.commits[0];assert.notEqual(saved.before,s);assert.notEqual(saved.next,s);
  assert.deepEqual({...saved.before},s);assert.deepEqual({...saved.next},{...s,subject:'地理'});
  assert.equal(s.subject,'数学');
});
test('编辑启动时间不改变净时长，编辑净时长不改变启动时间',()=>{
  const e=env(),s=row();e.api.open(s);
  e.update('Time','15:00');e.submit();const a=e.commits[0].next;
  assert.equal(a.duration,s.duration);assert.equal(a.end,a.start+s.duration);
  e.api.open(s);e.update('Seconds','21');e.submit();const b=e.commits[1].next;
  assert.equal(b.duration,33*60000+21000);assert.equal(b.start,s.start);assert.equal(b.end,b.start+b.duration);
});

test('取消或原样保存不触发提交',()=>{
  const e=env();e.api.open(row());e.node('#recordClose').onclick();assert.equal(e.dom.open,false);
  e.api.open(row());e.submit();assert.equal(e.dom.open,false);assert.deepEqual(e.commits,[]);
});

test('未来日期、未来时间、未来结束、无效的日历和 0 时长等均不通过',()=>{
  const cases=[
    {Date:'2027-01-01'},{Date:'2025-02-29'},{Date:''},{Time:''},
    {Time:'10:07'},{Time:'10:06:10'},{Minutes:0},{Minutes:60},{Minutes:-1},{Minutes:'2e1'},
    {Hours:1.5},{Hours:'9999999999999999'},{Seconds:60},{Subject:'   '}
  ];
  for (const c of cases) {
    const e=env();e.api.open(null,'2026-12-29','英语');
    for(const [key,value] of Object.entries(c)) e.update(key,value);
    e.submit();
    assert.equal(e.commits.length,0,JSON.stringify(c));
    assert.notEqual(e.text('Error'),'');assert.equal(e.dom.open,true);
  }
});
test('完全重复会拦截，仅重叠会提醒且允许提交，首尾相接无误报',()=>{
  const e=env();e.data.sessions.push(row('2026-12-28T09:00:00.552',25*60000+33));
  e.api.open(null,'2026-12-28','数学');e.submit();assert.match(e.text('Error'),/重复/);assert.equal(e.commits.length,0);
  e.update('Time','09:02');assert.match(e.text('Hint'),/重叠/);e.submit();assert.equal(e.commits.length,1);
  e.api.open(null,'2026-12-28','英语');e.update('Time','08:35');assert.equal(e.text('Hint'),'');
});
test('未保存计时重叠时有提醒，不改计时状态',()=>{
  const e=env();e.timer.sessionStart=when('2026-12-29T09:15:00');e.timer.accumulated=40*60000;
  e.api.open(null,'2026-12-29','数学');assert.match(e.text('Hint'),/尚未保存/);
  e.submit();assert.equal(e.timer.accumulated,40*60000);assert.equal(e.commits.length,1);
});
test('保存失败时保留输入，允许重试，成功后连续提交只执行一次',()=>{
  const e=env();e.api.open(null,'2026-12-29','英语');
  e.api.onCommit=()=>false;e.submit();assert.equal(e.dom.open,true);
  e.api.onCommit=()=>{throw Error('storage failed')};e.submit();assert.match(e.text('Error'),/失败/);
  e.api.onCommit=()=>'记录已被删除';e.submit();assert.equal(e.text('Error'),'记录已被删除');assert.equal(e.value('Subject'),'英语');
  let n=0;e.api.onCommit=()=>{n++;e.submit();return true};e.submit();e.submit();assert.equal(n,1);
});

test('凌晨刚换日的默认记录不会落到昨天或伸入未来',()=>{
  for (const [clock,expected] of [['04:00:12',12000],['04:07:01',420000],['04:24:59',1440000],['04:25:00',1500000]]) {
    const e=env('2026-12-29T'+clock);
    e.api.open(null,undefined,'英语');
    assert.equal(e.value('Time'),'04:00:00');e.submit();assert.equal(e.commits[0].next.duration,expected);
  }
});
test('不直接选时刻时，手动增加时长跟随当前时间向前推',()=>{
  const e=env();e.api.open(null,'2026-12-29','数学');
  e.update('Minutes','05');e.update('Hours','2');e.update('Seconds','41');
  e.submit();assert.equal(e.commits[0].next.start,when('2026-12-29T08:01:04'));
});
test('新建跨学习日记录与现有 JSON 读写及 Excel 学习日汇总一致',async()=>{
  const e=env();const unusual='数学 <试题> & "作文"';
  e.api.open(null,'2026-12-28',unusual);
  e.update('Time','03:59:59');e.press(60);e.submit();
  const added=e.commits[0].next;
  e.data.sessions.push(added);
  e.run('downloadFile=blob=>globalThis.testFile=blob;saveData=()=>{};backupNow()');
  const text=await e.ctx.testFile.text();
  const received=e.ctx.readBackup(text);
  assert.deepEqual({...received.sessions[0]},{...added});
  const tables=e.ctx.reportTables();
  assert.deepEqual([...tables.每日汇总[1]],['2026-12-27',1,1,'1小时',60]);
  assert.deepEqual([...tables.学习明细[1]],['2026-12-27',unusual,'2026-12-28','03:59:59','1小时',60,'']);
  assert.match(e.ctx.makeSheet(tables.学习明细),/数学 &lt;试题&gt; &amp; &quot;作文&quot;/);
});
test('多个不同日期、不同科目的补记结果可由原统计函数按时长排序汇总',()=>{
  const e=env();
  e.api.onCommit=(_,next)=>{e.data.sessions.push(next);return true};
  for(const [day,time,name,minutes] of [
    ['2026-12-27','23:00:00','英语',30],
    ['2026-12-28','01:00:00','英语',25],
    ['2026-12-27','15:00:00','数学',60],
    ['2026-12-28','04:00:00','物理',15]
  ]) {
    e.api.open(null,day,name);e.update('Time',time);e.press(minutes);e.submit();
  }
  assert.equal(e.data.sessions.length,4);assert.equal(new Set(e.data.sessions.map(x=>x.id)).size,4);
  const totals=e.run('groupSubjects(data.sessions.filter(row=>studyDayKey(row.start)==="2026-12-27"))');
  assert.deepEqual(JSON.parse(JSON.stringify(totals)),[['数学',3600000],['英语',3300000]]);
});
test('日期前后 48 小时内的秒级编辑往返，均保持毫秒和原始结束时间',()=>{
  const e=env();
  for (let i=0;i<144;i++) {
    const stamp=when('2026-12-24T04:00:00')-(i-72)*1200000+i*3;
    const d=2000+i*997;
    const r={id:'r'+i,subject:'A',duration:d,start:stamp,end:stamp+d+13333,meta:{detail:'memo'}};
    e.api.open(r);e.update('Subject','B');e.submit();
    assert.deepEqual({...e.commits[i].next},{...r,subject:'B'});
  }
});
