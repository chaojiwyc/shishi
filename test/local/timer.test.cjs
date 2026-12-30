'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {instance,min,start,key,snapshot}=require('./timer-sandbox.cjs');

test('目标剩余时长向上取整，未满一分钟时不提前显示已完成',()=>{
  const p=instance();
  for (const [ms,expected] of [[0,'0分'],[1,'1秒'],[12999,'13秒'],[59000,'59秒'],[60000,'1分'],
    [60001,'2分'],[1199329,'20分'],[3599999,'1小时'],[3600001,'1小时1分']]) {
    assert.equal(p.run('remainingTime('+ms+')'),expected);
  }
  p.run('data.goal=70');p.start();p.advance(50*min+671);p.tick();
  assert.equal(p.node('#goalRemaining').textContent,'还差 20分');
  p.advance(20*min-672);p.tick();
  assert.equal(p.node('#goalRemaining').textContent,'还差 1秒');
  p.advance(1);p.tick();
  assert.equal(p.node('#goalRemaining').textContent,'今日目标已达成');
});

function link(p, id='plan-3') {
  p.node('#subjectInput').value='数学';
  p.ctx.targetPlan=id;
  p.run("data.tasks.push({id:targetPlan,text:'一章',date:null,priority:'med',done:false,createdAt:Date.now()});T.planId=targetPlan");
}
function assertOne(p,ms){
  assert.equal(p.records.length,1);
  assert.equal(p.records[0].duration,ms);
  assert.equal(p.saved.length,1);
  assert.deepEqual(p.saved[0].session,p.records[0]);
  assert.deepEqual(p.saved[0].disk.sessions,p.records);
  assert.equal(p.saved[0].disk.timer.running,false);
  assert.equal(p.saved[0].disk.timer.accumulated,0);
  assert.equal(p.saved[0].disk.timer.planId,null);
  assert.equal(p.saved[0].disk.timer.sessionStart,null);
}

for(const action of ['finishBtn','pauseBtn','resetBtn','focusToggle','focusSave','tick']){
  test('25 分钟番茄延迟到 53 分钟，'+action+' 仅入账 25 分钟',()=>{
    const p=instance();p.click('modePomodoroBtn');link(p);p.click('startBtn');
    if(action.startsWith('focus')) p.click('enterFocus');
    p.run('data.goal=30');p.tick();
    p.advance(53*min);
    assert.equal(p.live,25*min);
    const before=p.writes.length;
    if(action==='tick')p.tick();else p.click(action);
    assert.equal(p.writes.length-before,1);
    p.tick();p.tick();
    assertOne(p,25*min);
    assert.equal(p.records[0].planId,'plan-3');
    assert.equal(p.timer.phase,'break');
    assert.equal(p.node('#milestone').classList.has('achieved'),false);
    assert.equal(p.beeps.length,1);
    assert.equal(p.notices.length,1);
    p.click('startBtn');p.advance(12*min);assert.equal(p.live,0);
    p.tick();assertOne(p,25*min);
    assert.equal(p.timer.phase,'work');
    assert.equal(p.timer.planId,null);
    p.click('startBtn');p.advance(5*min);p.click('finishBtn');
    assert.equal(p.records.length,2);assert.equal(p.saved.length,2);
    assert.equal(p.records[1].planId,undefined);
  });
}
test('已超时后切换模式先结算',()=>{
 const p=instance();p.start(true);p.advance(26*min);p.click('modeStopwatchBtn');
 assertOne(p,25*min);assert.equal(p.timer.mode,'stopwatch');
});
test('本次未到 1 秒不新增学习记录、不触发事件',()=>{
 const p=instance();link(p);p.click('startBtn');p.advance(999);p.click('finishBtn');
 assert.equal(p.saved.length,0);assert.equal(p.records.length,0);assert.equal(p.timer.planId,null);
});
test('清空和切换模式丢弃未完成计时并清除绑定',()=>{
 for(const action of ['resetBtn','modePomodoroBtn']){
  const p=instance();link(p);p.click('startBtn');p.advance(min);p.click(action);
  assert.equal(p.timer.planId,null);assert.equal(p.timer.sessionStart,null);
  assert.equal(p.records.length,0);assert.equal(p.saved.length,0);
 }
});
test('取消重置保留计时和计划。等待对话框期间到时会正常结算',()=>{
 const p=instance();p.click('modePomodoroBtn');link(p);p.click('startBtn');p.advance(min);
 p.ctx.confirm=()=>false;p.click('resetBtn');
 assert.equal(p.timer.planId,'plan-3');assert.equal(p.live,min);
 p.ctx.confirm=()=>{p.advance(25*min);return true;};p.click('resetBtn');
 assertOne(p,25*min);
});
test('自由计时暂停和恢复，不记录间歇，支持数字计划 ID',()=>{
 const p=instance();link(p,0);p.click('startBtn');const {recordId}=p.timer;
 p.advance(5*min);p.click('pauseBtn');p.advance(7*min);
 const b=p.reload();b.click('startBtn');b.advance(10*min);b.click('finishBtn');
 assertOne(b,15*min);assert.equal(b.records[0].start,start);assert.equal(b.records[0].id,recordId);
 assert.equal(b.records[0].planId,0);assert.equal(b.records[0].subject,'数学');
});
test('短暂重载继续，长时间关闭只取最后一次存储',()=>{
 for(const pomo of [false,true]){
   const p=instance();p.start(pomo);p.advance(3*min);p.lifecycle('pagehide');
   const b=p.reload(5000);assert.equal(b.live,3*min+5000);assert.equal(b.timer.running,true);
   b.lifecycle('pagehide');const c=b.reload(8*60*min);
   assert.equal(c.live,3*min+5000);assert.equal(c.timer.running,false);
   c.click('finishBtn');assertOne(c,3*min+5000);
 }
});
test('到时页面关闭，重载自动结算后不重复入账',()=>{
 for(const gap of [1,5*min]){
  const p=instance();p.click('modePomodoroBtn');link(p);p.click('startBtn');p.advance(48*min);p.lifecycle('pagehide');
  const b=p.reload(gap);assertOne(b,25*min);assert.equal(b.beeps.length,0);
  const c=b.reload(300);assert.equal(c.saved.length,0);assert.equal(c.records.length,1);
  assert.equal(c.timer.phase,'break');
 }
});
test('历史版本的计时器缺少新字段，仍能按旧时间戳恢复',()=>{
 const p=instance();p.start();p.advance(3*min);p.checkpoint();
 const d=p.disk;delete d.timer.sessionStart;delete d.timer.elapsedAtSave;delete d.timer.recordId;delete d.timer.planId;
 p.store.set(key,JSON.stringify(d));const b=p.reload(90*min);assert.equal(b.live,3*min);b.click('finishBtn');
 assertOne(b,3*min);assert.equal(b.records[0].start,start);
});
test('暂停时长已经超过上限的旧备份恢复后仅结算一次',()=>{
 const p=instance();p.start(true);p.advance(5*min);p.click('pauseBtn');
 const d=p.disk;d.timer.accumulated=40*min;p.store.set(key,JSON.stringify(d));
 const b=p.reload();assertOne(b,25*min);assert.equal(b.timer.phase,'break');
});
test('完成记录与重载中的旧计时器 ID 一致时，不产生重复事件',()=>{
 const p=instance();p.start(true);p.advance(30*min);p.lifecycle('pagehide');
 const d=p.disk;const b=p.reload();assertOne(b,25*min);
 d.sessions=b.records;p.store.set(key,JSON.stringify(d));const c=b.reload();
 assert.equal(c.saved.length,0);assert.equal(c.records.length,1);assert.equal(c.timer.phase,'break');
});
test('页面时间回拨，暂停、重载进度不倒退',()=>{
 const p=instance();p.start();p.advance(3*min);p.checkpoint();p.advance(-8*min);
 p.tick();assert.equal(p.live,3*min);assert.equal(p.text,'00:03:00');
 p.advance(min);p.checkpoint();const b=p.reload(1000);assert.equal(b.live,4*min+1000);
 b.advance(min);b.click('pauseBtn');assert.equal(b.live,5*min+1000);
 b.click('finishBtn');assertOne(b,5*min+1000);
});
test('自由计时后台冻结，回到前台时采用日历差值',()=>{
 const p=instance();p.start();p.advance(42*min,0);p.tick();assert.equal(p.live,42*min);
 p.click('finishBtn');assertOne(p,42*min);
});
test('番茄计时开始前通知 API 出错不影响计时',()=>{
 const p=instance({notifications:'default'});p.ctx.Notification.requestPermission=()=>{throw Error('unsupported')};
 p.start(true);p.advance(30*min);p.tick();assertOne(p,25*min);
});
test('跨凌晨 4 点归入开始日',()=>{
 const p=instance({now:new Date(2027,0,1,3,59).getTime()});p.start();p.advance(2*min);
 assert.equal(p.run('durationSince(startOfToday())'),0);p.click('finishBtn');
 assert.equal(p.run('studyDayKey(data.sessions[0].start)'),'2026-12-31');assertOne(p,2*min);
});
test('保存失败时记录和计时器同时回滚，保护上次存档，不提前发布完成事件',()=>{
 for(const pomo of [false,true]){
  const p=instance();p.start(pomo);p.advance(2*min);const previous=p.disk;
  const set=p.ctx.localStorage.setItem;p.ctx.localStorage.setItem=()=>{throw Error('quota')};
  assert.throws(()=>p.click('finishBtn'),/quota/);
  assert.equal(p.saved.length,0);assert.equal(p.records.length,0);assert.equal(p.timer.running,true);
  assert.deepEqual(p.disk,previous);assert.deepEqual(snapshot(p.run('data')),previous);
  p.ctx.localStorage.setItem=set;assert.throws(()=>p.click('finishBtn'),/停止写入/);assert.equal(p.records.length,0);
 }
});
test('结束计时后再调用结束函数不会重复入账',()=>{
 const p=instance();p.start(true);p.advance(min);p.click('finishBtn');p.run('finishTimer();completePhase()');
 assertOne(p,min);assert.equal(p.timer.phase,'break');
});
test('独立调用 addSession 仍立即持久化，拒绝无效值',()=>{
 const p=instance();const before=p.writes.length;p.run('addSession(14000,Date.now()-14000)');
 assert.equal(p.writes.length,before+1);assert.equal(p.disk.sessions[0].duration,14000);
 assert.throws(()=>p.run('addSession(-1000,Date.now())'));assert.throws(()=>p.run('addSession(NaN,0)'));
 assert.equal(p.disk.sessions.length,1);
});
test('旧版损坏的负数暂停进度应按零处理',()=>{
 const p=instance();p.start();p.advance(min);p.click('pauseBtn');const d=p.disk;
 d.timer.accumulated=-10000;p.store.set(key,JSON.stringify(d));const b=p.reload();
 assert.equal(b.live,0);assert.equal(b.timer.planId,null);assert.equal(b.timer.sessionStart,null);
});

for(const action of ['pauseBtn','finishBtn','resetBtn','modeStopwatchBtn','tick','checkpoint','pagehide','focusToggle','focusSave']){
  test('休眠保护优先于 '+action+'，超过番茄时间也只暂停在最后一次活动时刻',()=>{
    const p=instance();p.click('modePomodoroBtn');link(p);p.click('startBtn');
    if(action.startsWith('focus'))p.click('enterFocus');
    const events=[];p.ctx.document.addEventListener('shishi:timer-changed',event=>events.push(snapshot(event.detail)));
    p.advance(8*min);const previous=p.now;p.advance(48*min);
    let checks=0;
    p.ctx.StudyGuard={check(){assert.equal(++checks,1);p.ctx.pauseTimer(previous);return true;}};
    const writes=p.writes.length;
    if(action==='tick')p.tick();else if(action==='checkpoint')p.checkpoint();else if(action==='pagehide')p.lifecycle('pagehide');else p.click(action);
    assert.equal(p.writes.length,writes+1);assert.equal(events.length,1);assert.deepEqual(events[0],p.disk.timer);
    assert.equal(p.live,8*min);assert.equal(p.timer.phase,'work');assert.equal(p.timer.running,false);
    assert.equal(p.saved.length,0);assert.equal(p.timer.planId,'plan-3');assert.equal(p.records.length,0);
    p.ctx.StudyGuard=null;
    const b=p.reload();b.click('startBtn');b.advance(2*min);b.click('finishBtn');assertOne(b,10*min);
  });
}
test('截止时点准确包含上一段累计，忽略晚于当前时刻的时点',()=>{
 const p=instance();p.start();p.advance(4*min);p.click('pauseBtn');
 p.advance(5*min);p.click('startBtn');p.advance(8*min);p.ctx.pauseTimer(p.now-3*min);
 assert.equal(p.live,9*min);p.click('startBtn');p.advance(2*min);p.ctx.pauseTimer(p.now+3*min);
 assert.equal(p.live,11*min);p.click('finishBtn');assertOne(p,11*min);
});
test('截止时点超过番茄截止时刻，只结算本阶段一次，无休息记录',()=>{
 const p=instance();p.start(true);p.advance(52*min);p.ctx.pauseTimer(p.now-10*min);
 p.ctx.pauseTimer(p.now-10*min);assertOne(p,25*min);assert.equal(p.timer.phase,'break');
});
test('计时变更事件仅成功写入时发出，再发完成事件',()=>{
 const p=instance();const history=[];
 p.ctx.document.addEventListener('shishi:timer-changed',event=>{
   assert.deepEqual(snapshot(event.detail),p.disk.timer);history.push(event.detail.running?'start':'stop');
 });
 p.ctx.document.addEventListener('shishi:session-saved',()=>history.push('record'));
 p.start();p.advance(3*min);
 const set=p.ctx.localStorage.setItem;p.ctx.localStorage.setItem=()=>{throw Error('quota')};
 assert.throws(()=>p.click('finishBtn'),/quota/);assert.deepEqual(history,['start']);
 p.ctx.localStorage.setItem=set;assert.throws(()=>p.click('finishBtn'),/停止写入/);assert.deepEqual(history,['start']);
});
