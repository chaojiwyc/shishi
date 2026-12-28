'use strict';

// A wake lock is local, opt-in, and scoped to this single focus view.
// No background service and no changes to system settings.
(() => {
  const view = document.querySelector('#focusView');
  const button = document.querySelector('#focusWake');
  if (!button || !window.isSecureContext || typeof navigator.wakeLock?.request!=='function') return;
  const label = button.querySelector('span');
  const hint = document.querySelector('#wakeInfo');
  button.hidden = false;
  let optedIn = false, lock = null, pending = false, generation = 0;
  const studying = () => T.running && (T.mode==='stopwatch' || T.phase==='work');
  const eligible = () => optedIn && view.open && !document.hidden && studying();
  function paint() {
    if (button.getAttribute('aria-pressed')!==String(optedIn)) button.setAttribute('aria-pressed',String(optedIn));
    const text = !optedIn ? '专注时亮屏' : lock ? '已保持亮屏' :
      pending ? '正在开启' : T.mode==='pomodoro' && T.phase==='break' ? '专注时生效' :
      T.accumulated ? '继续后亮屏' : '开始后亮屏';
    if (label.textContent!==text) label.textContent=text;
  }
  function release() {
    if (!lock && !pending) return;
    generation++;
    pending = false;
    const active = lock;
    lock = null;
    if (active) active.release().catch(()=>{});
  }
  function decline() {
    optedIn = false;
    hint.textContent = '设备未允许持续亮屏，计时仍会继续。';
    paint();
  }
  async function reconcile() {
    if (!eligible()) {
      release();
      paint();
      return;
    }
    if (lock || pending) return;
    const id = ++generation;
    pending=true;
    paint();
    try {
      const acquired=await navigator.wakeLock.request('screen');
      if (id!==generation || !eligible()) {
        await acquired.release().catch(()=>{});
        return;
      }
      if (acquired.released) {decline();return;}
      lock=acquired;
      acquired.addEventListener('release',()=>{
        if (acquired!==lock) return;
        lock=null;
        if (eligible()) decline();
        else paint();
      },{once:true});
    } catch {
      if (id===generation && eligible()) decline();
    } finally {
      if (id===generation) {
        pending=false;
        paint();
      }
    }
  }

  button.onclick=()=>{
    optedIn=!optedIn;
    hint.textContent='';
    reconcile();
  };
  view.addEventListener('close',()=>{
    optedIn=false;
    hint.textContent='';
    release();
    paint();
  });
  document.addEventListener('visibilitychange',reconcile);
  window.addEventListener('pagehide',release);
  window.addEventListener('pageshow',reconcile);
  globalThis.refreshFocusWake=reconcile;
  paint();
})();
