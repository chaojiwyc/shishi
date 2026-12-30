'use strict';

// 扩展只传锁屏时刻。网页单独使用时仍可进行休眠保护。
if (location.protocol === 'file:' && /^Win/i.test(navigator.platform)) {
  globalThis.LocalGuard = (() => {
    const LOCK = 'shishi-windows-lock';
    const dialog = $('#guardDialog'), quick = $('#guardQuick'), toggle = $('#watchLock');
    let settings, enabled = true, lockSince = 0;
    let testSince = 0, lastTest = 0, lastLock = 0;
    try { enabled = localStorage.getItem(LOCK) !== 'off'; } catch {}

    const put = (node,text) => { if (node.textContent !== text) node.textContent = text; };
    let edgeReady=false, edgeRead=0, edgePending=0, edgeTimeout=0;
    function draw() {
      const active = settings.active(), watching = enabled && edgeReady;
      const sleepOn = settings.watchSleep();
      $('#nativeLockRow').hidden = !edgeReady;
      let label, message = '';
      if (!edgeReady) {
        label = sleepOn ? '休眠保护已开' : '休眠保护已关';
      } else if (!enabled) {
        label = '锁屏暂停已关';
        message = '开启后，锁屏会暂停学习，解锁后手动继续。';
      } else {
        label = active ? '锁屏保护中' : '锁屏保护已就绪';
        const source='已连接拾时 Edge 扩展。';
        message = source+(active ? '锁屏时暂停，解锁后手动继续。' :
          '可按 Win + L 测试，解锁后在这里查看结果。');
      }
      put($('#guardLabel'),label);
      quick.classList.toggle('watching',edgeReady ? watching : sleepOn);
      quick.title = '计时保护设置';
      put($('#lockStatus'),message);
      toggle.disabled = !edgeReady;
      toggle.setAttribute('aria-pressed',String(watching));
      toggle.title = !edgeReady ? '等待本机助手' : watching ? '关闭锁屏暂停' : '开启锁屏暂停';
      put(toggle,!edgeReady ? '未连接' : watching ? '已开启' : '开启');
      put($('#sleepStatus'),'前台计时中断 5 秒会暂停，后台通常等 90 秒再判断。仍在学习时，可核对并补回时长。');
      put($('#guardTip'),edgeReady ? '从收藏夹打开拾时就会自动连接。切换窗口、看网课或长时间不动鼠标都不会触发锁屏暂停。' :
        '锁屏暂停需要连接拾时 Edge 扩展，安装方法见离线版说明。仅熄屏或极短待机可能无法识别。');
      const test = $('#lockTest');
      test.hidden = !lastTest || !dialog.open;
      if (!test.hidden) put(test,new Date(lastTest).toTimeString().slice(0,8)+' 已收到锁屏信号');
    }

    // 内容脚本和网页先后顺序不固定，启动时双向握手。扩展失联后退回网页休眠保护。
    function edgeCheck() {
      if (edgePending) return;
      edgePending=Date.now();
      edgeTimeout=setTimeout(()=>edgeState('off'),4000);
      document.dispatchEvent(new Event('shishi:edge-check'));
    }
    function edgeState(value) {
      if (typeof value!=='string' || !/^(off|0|[1-9]\d{12})$/.test(value)) return;
      const now=Date.now(), lock=Number(value);
      if (lock>now) return;
      clearTimeout(edgeTimeout);
      edgePending=0;
      edgeRead=now;
      const before=edgeReady;
      edgeReady=value!=='off';
      if (!edgeReady) lastTest=0;
      if (edgeReady!==before) draw();
      if (!edgeReady || !lock || lock<=lastLock || lock<lockSince || !enabled) return;
      lastLock=lock;
      if (dialog.open && lock>=testSince) {lastTest=lock;draw();}
      if (settings.active() && lock>=T.startedAt) settings.interrupt('lock',lock);
    }

    function install(api) {
      settings=api;
      document.addEventListener('shishi:edge-state',event=>edgeState(event.detail));
      const open=() => {
        testSince = Date.now();
        lastTest = 0;
        if (!dialog.open) dialog.showModal();
        draw();
        edgeCheck();
      };
      quick.onclick = $('#guardOpen').onclick = open;
      toggle.onclick = () => {
        if (!edgeReady) return;
        enabled = !enabled;
        lockSince = Date.now();
        lastTest = 0;
        try {localStorage.setItem(LOCK,enabled?'on':'off');}
        catch {$('#guardWarning').textContent = '设置只在当前页面生效。';}
        draw();
      };
      for (const event of ['focus','pageshow']) window.addEventListener(event,edgeCheck);
      for (const event of ['resume','visibilitychange']) document.addEventListener(event,edgeCheck);
      setInterval(()=>{
        if (edgeReady && !document.hidden && Date.now()-edgeRead>=20000) edgeCheck();
      },1000);
      draw();
      edgeCheck();
    }

    // 唤醒和番茄钟到点时，先读取系统的精确时间，再决定是否应结算。
    function waiting(now,lastBeat) {
      if (enabled && edgeReady) {
        const resumed=lastBeat && now-lastBeat>=5000 && now-edgeRead>=2000;
        const due=T.mode==='pomodoro' && T.accumulated+liveElapsed()>=T.phaseTotal &&
          edgeRead<T.startedAt+T.phaseTotal-T.accumulated;
        if (resumed || due) {
          if (edgePending && now-edgePending>=1500) edgeState('off');
          else {edgeCheck();return true;}
        }
      }
      return false;
    }
    return {install, waiting, changed: draw, sleepChanged: draw};
  })();
}
