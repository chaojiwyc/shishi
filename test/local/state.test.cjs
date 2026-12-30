'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {instance,min}=require('./timer-sandbox.cjs');

test('重复暂停、切换模式、刷新、休眠和后台超时与独立状态机一致',()=>{
  let seed=2718;
  const random=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor((seed/4294967296)*n);};
  for(let round=0;round<12;round++){
    let p=instance(), spent=0, pomo=false, work=true, running=false;
    const records=[];
    const cap=()=>pomo?(work?25:5)*min:Infinity;
    const zero=()=>{running=false;spent=0;};
    const end=()=>{if(work&&spent>=1000)records.push(spent);if(pomo)work=!work;zero();};
    const settle=()=>{if(running&&spent>=cap())end();};
    for(let step=0;step<160;step++){
      const t=random(11), ms=random(45*min);
      switch(t){
        case 0:case 1:
          p.click('startBtn');running=true;break;
        case 2:
          p.tick();settle();break;
        case 3:
          p.click('pauseBtn');settle();running=false;break;
        case 4:
          p.click('finishBtn');if(running||spent)end();break;
        case 5:
          p.click('resetBtn');settle();zero();break;
        case 6:
          p.click(pomo?'modeStopwatchBtn':'modePomodoroBtn');settle();pomo=!pomo;work=true;zero();break;
        case 7:
          p.checkpoint();p=p.reload();settle();break;
        case 8:case 9:case 10:
          p.advance(ms);if(running)spent=Math.min(cap(),spent+ms);break;
      }
      const hint='轮 '+round+' 步 '+step+' 操作 '+t;
      assert.equal(p.timer.running,running,hint);
      assert.equal(p.timer.mode,pomo?'pomodoro':'stopwatch',hint);
      assert.equal(p.timer.phase,work?'work':'break',hint);
      assert.equal(p.live,work?spent:0,hint);
      assert.deepEqual(p.records.map(s=>s.duration),records,hint);
    }
  }
});
