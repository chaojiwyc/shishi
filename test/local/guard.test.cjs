'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {instance,min,start,key,snapshot}=require('./timer-sandbox.cjs');
const {readFileSync}=require('node:fs'),{join}=require('node:path'),vm=require('node:vm');
const guard=new vm.Script(readFileSync(join(process.env.APP_DIR || join(__dirname,'../../shishi-local'),'timer-guard.js'),'utf8'),{filename:'timer-guard.js'});
function install(p){
 const box=p.node('box'),btn=p.node('restore');
 box.querySelector=name=>name==='button'?btn:p.node('pauseHint');
 p.ctx.document.querySelectorAll=s=>s==='.guard-stop'?[box]:s==='.guard-stop button'?[btn]:[];
 if(p.store.get('shishi-pause-on-lock')==='on') {
   let api;
   p.ctx.LocalGuard={
     install(callbacks){api=callbacks;},
     changed(){
       if(!api.active()){if(p.lock)p.lock.signal.aborted=true;return}
       if(!p.lock || p.lock.signal.aborted){
         const signal={aborted:false};
         p.lock={signal,emit(state){if(!signal.aborted && state==='locked')api.interrupt('lock')}};
       }
     },
     canSleep(){return false},
     waiting(){return false},
     sleepChanged(){}
   };
 }
 p.ctx.IdleDetector=class {static requestPermission(){throw Error('Device activity permission is no longer supported')}};
 guard.runInContext(p.ctx);p.ctx.StudyGuard.install();
 return p;
}
function study(p,n){for(let i=0;i<n*min;i+=2000){p.advance(2000);p.tick();}}
function gap(p,pomo=false){
 p.start(pomo);study(p,4);p.advance(10*min);p.tick();
 assert.equal(p.live,4*min);assert.equal(p.timer.running,false);
 assert.equal(p.timer.pauseInfo.kind,'gap');assert.equal(p.timer.pauseInfo.gap,10*min);
}
test('挂起 10 分钟后只保留已学习时间，补回只生效一次',()=>{
 const p=install(instance());gap(p);
 const b=install(p.reload());assert.equal(b.node('box').hidden,false);
 b.node('restore').click();b.click('gapRestore');b.click('gapRestore');
 assert.equal(b.live,14*min);assert.equal(b.node('box').hidden,true);
 b.click('finishBtn');assert.equal(b.records[0].duration,14*min);
});
test('恢复休眠时间超出番茄上限，自动结算满一轮',()=>{
 const p=install(instance());p.start(true);study(p,3);p.advance(29*min);p.tick();
 p.node('restore').click();p.click('gapRestore');
 assert.equal(p.records.length,1);assert.equal(p.records[0].duration,25*min);assert.equal(p.timer.phase,'break');
});
test('明确锁屏信号暂停，无自动继续和不可错误补回的锁屏时长',()=>{
 const p=install(instance({store:new Map([['shishi-pause-on-lock','on']])}));
 p.start();study(p,7);p.lock.emit('locked');
 assert.equal(p.live,7*min);assert.equal(p.timer.running,false);assert.ok(p.lock.signal.aborted);
 p.advance(12*min);p.lock.emit('unlocked');assert.equal(p.live,7*min);assert.equal(p.timer.running,false);
 assert.equal(p.node('restore').hidden,true);
});
test('切换标签和正常隐藏不暂停，60 秒后台节流不误判',()=>{
 const p=install(instance());p.start();study(p,1);p.hidden(true);p.advance(min);p.tick();p.advance(min);p.hidden(false);
 assert.equal(p.live,3*min);assert.equal(p.timer.running,true);
});
test('恢复后原来的中断提示从磁盘中一并清除',()=>{
 const p=install(instance());gap(p);p.click('startBtn');assert.equal(p.timer.running,true);assert.equal(p.node('box').hidden,true);
 const b=install(p.reload(3*min));assert.equal(b.timer.running,false);assert.equal(b.node('box').hidden,true);
});
test('开始后立即挂起，再次打开保留待核对时段',()=>{
 const p=install(instance());p.start();p.advance(2*min);p.tick();
 assert.equal(p.live,0);assert.equal(p.node('box').hidden,false);
 const b=install(p.reload()); assert.equal(b.node('box').hidden,false);
 b.node('restore').click();b.click('gapRestore');b.click('finishBtn');assert.equal(b.records[0].duration,2*min);
});

test('关闭休眠保护时仍可跨后台继续',()=>{
 const p=install(instance({store:new Map([['shishi-pause-on-sleep','off']])}));p.start();p.advance(4*min);p.tick();
 assert.equal(p.live,4*min);assert.equal(p.timer.running,true);p.click('finishBtn');assert.equal(p.records[0].duration,4*min);
});
test('超过阈值才暂停，后台短时间节流不会丢进度',()=>{
 const p=install(instance());p.start();p.hidden(true);p.advance(89999);p.tick();assert.equal(p.timer.running,true);
 p.advance(90000);p.tick();assert.equal(p.timer.running,false);assert.equal(p.live,89999);
});
test('先计时后休眠，进入后台后不执行 tick 就触发 pagehide 也能保存',()=>{
 const p=install(instance());p.start();study(p,3);p.advance(4*min);p.lifecycle('pagehide');
 const b=install(p.reload(10*min));assert.equal(b.live,3*min);assert.equal(b.timer.running,false);assert.equal(b.node('box').hidden,false);
});
test('休息阶段忽略锁屏或休眠信号，专注结束不会重复计入',()=>{
 const p=install(instance({store:new Map([['shishi-pause-on-lock','on']])}));p.start(true);
 const old=p.lock;study(p,25);assert.equal(p.timer.phase,'break');assert.equal(p.records.length,1);
 p.click('startBtn');p.advance(2*min);p.tick();old.emit('locked');assert.equal(p.timer.running,true);
 p.advance(4*min);p.tick();assert.equal(p.timer.phase,'work');assert.equal(p.records.length,1);
});
test('旧锁屏观察器已经解除绑定，迟到的事件不会暂停新计时',()=>{
 const p=install(instance({store:new Map([['shishi-pause-on-lock','on']])}));p.start();const old=p.lock;
 study(p,2);p.click('pauseBtn');assert.equal(old.signal.aborted,true);p.click('startBtn');assert.notEqual(p.lock,old);
 old.emit('locked');assert.equal(p.timer.running,true);
 p.lock.emit('locked');assert.equal(p.timer.running,false);assert.equal(p.live,2*min);
});
test('存储写入失败不会留下错误的补回提示，不会自动重试',()=>{
 const p=install(instance());p.start();study(p,2);p.advance(5*min);
 const set=p.ctx.localStorage.setItem;p.ctx.localStorage.setItem=()=>{throw Error('quota')};
 assert.throws(()=>p.tick(),/quota/);assert.equal(p.timer.running,true);assert.equal(p.timer.pauseInfo,undefined);
 p.ctx.localStorage.setItem=set;p.tick();assert.ok(p.ctx.Notebook.blocked);assert.equal(p.records.length,0);
});
test('前台刚好 5 秒中断，返回时停在最后一次正常计时',()=>{
 const p=install(instance());p.start();p.advance(4999);p.tick();
 assert.equal(p.timer.running,true);p.advance(5000);p.lifecycle('pageshow');
 assert.equal(p.timer.running,false);assert.equal(p.live,4999);assert.equal(p.timer.pauseInfo.gap,5000);
});
test('刚切回前台沿用后台阈值，下一次前台中断使用 5 秒',()=>{
 const p=install(instance());p.start();p.hidden(true);p.advance(65000);p.hidden(false);
 assert.equal(p.timer.running,true);p.advance(6000);p.tick();
 assert.equal(p.timer.running,false);assert.equal(p.live,65000);
});
test('后台不检查键鼠，暂停单调时钟的短休眠仍然可以识别',()=>{
 const p=install(instance());p.start();p.hidden(true);p.advance(60000);p.tick();
 p.advance(12500,200);p.hidden(false);assert.equal(p.live,60000);
 assert.equal(p.timer.running,false);assert.equal(p.timer.pauseInfo.gap,12500);
});
test('晚到的锁屏事件不计入中断时长，补回仅适用于不确定的中断',()=>{
 const p=install(instance({store:new Map([['shishi-pause-on-lock','on']])}));p.start();
 p.advance(3000);p.tick();p.advance(8000);p.lock.emit('locked');
 assert.equal(p.live,3000);assert.equal(p.timer.pauseInfo.kind,'lock');assert.equal(p.node('restore').hidden,true);
});
test('短暂确认框阻塞不会误暂停，长时间停摆依然核对',()=>{
 const p=install(instance());p.start();p.advance(3200);p.tick();
 p.ctx.confirm=()=>{p.advance(14200);return false};p.click('resetBtn');p.tick();
 assert.equal(p.timer.running,true);assert.equal(p.live,17400);
 p.ctx.confirm=()=>{p.advance(93000);return false};p.click('modePomodoroBtn');p.tick();
 assert.equal(p.live,17400);assert.equal(p.timer.running,false);
});
test('中断后的第一个操作可以打开设置，不能误触发继续或结束',()=>{
 for (const control of [true,false]) {
 const p=install(instance());p.start();p.advance(3000);p.tick();p.advance(12000);
 let blocked=false;p.ctx.document.emit('click',{target:{closest:selector=>control && selector.includes('#focusToggle')},preventDefault(){blocked=true},stopImmediatePropagation(){}});
 assert.equal(blocked,control);assert.equal(p.live,3000);assert.equal(p.timer.running,false);
 }
});
test('短休眠保护可以独立关闭，仍能响应授权的锁屏信号',()=>{
 const p=install(instance({store:new Map([['shishi-pause-on-lock','on'],['shishi-pause-on-sleep','off']])}));
 p.start();p.advance(12500);p.tick();assert.equal(p.timer.running,true);p.lock.emit('locked');
 assert.equal(p.live,12500);assert.equal(p.timer.running,false);
});
