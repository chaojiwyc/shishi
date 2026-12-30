'use strict';

// 只看系统锁屏信号和页面计时的中断，不跟踪键鼠、失焦或用户空闲状态。
globalThis.StudyGuard = (() => {
  const SHORT_GAP = 5000, BACKGROUND_GAP = 90000;
  const SLEEP = 'shishi-pause-on-sleep';
  const native = globalThis.LocalGuard;
  const active = () => !globalThis.Notebook?.blocked && T.running && T.phase === 'work';
  const sleeping = $('#watchSleep');
  let watchGap = true;
  try { watchGap = localStorage.getItem(SLEEP) !== 'off'; } catch {}
  let lastBeat = 0, lastClock = 0, wasHidden = document.hidden;
  let currentStart = null, installed = false, pausing = false;

  function showSleepStatus() {
    const button = $('#guardQuick');
    button.classList.toggle('watching',watchGap);
    $('#guardLabel').textContent = watchGap ? '休眠保护已开' : '休眠保护已关';
    button.title = '计时保护设置';
  }

  function paintPause() {
    const info = T.pauseInfo;
    const valid = !T.running && info && T.recordId != null && info.id === T.recordId;
    const clock = valid ? new Date(info.at).toTimeString().slice(0,5) : '';
    for (const box of document.querySelectorAll('.guard-stop')) {
      box.hidden = !valid;
      if (!valid) continue;
      box.querySelector('span').textContent = info.kind === 'lock' ?
        clock+' 锁屏时已暂停，解锁后可继续' : info.kind === 'sleep' ?
        clock+' 电脑进入待机或休眠，计时已暂停' :
        '计时中断 '+pieTime(info.gap)+'，已暂停';
      const restore = box.querySelector('button');
      restore.hidden = info.kind !== 'gap';
      restore.title = '电脑休眠或浏览器挂起可能导致计时中断。若仍在学习，可补回这段时间。';
    }
  }

  function beat(now = Date.now()) {
    lastBeat = now;
    lastClock = timerClock();
    wasHidden = document.hidden;
  }

  function changed() {
    if (!installed) return;
    if (currentStart !== T.startedAt) {
      currentStart = T.startedAt;
      beat(active() ? Date.now() : 0);
    }
    native?.changed();
    if (T.running || T.recordId == null || T.pauseInfo?.id !== T.recordId) delete T.pauseInfo;
    paintPause();
  }

  // 看上次正常运行时的可见性，不能在重新显示的一刻用前台阈值误判后台降频。
  // 部分系统休眠时单调时钟也会暂停。即使在后台，两种时钟出现明显差值也可识别。
  function suspended(now, throttled = wasHidden) {
    if (!watchGap || !lastBeat) return false;
    const gap = now - lastBeat;
    if (gap < SHORT_GAP) return false;
    return !throttled || gap >= BACKGROUND_GAP || gap - (timerClock() - lastClock) >= SHORT_GAP;
  }

  function afterPrompt(opened) {
    // 只豁免提示框自身造成的短暂阻塞，既有中断、长时间停摆和时钟差异仍需核对。
    const now = Date.now();
    if (active() && lastBeat && opened-lastBeat < SHORT_GAP && !suspended(now,true)) beat(now);
  }

  function interrupt(kind,systemTime) {
    if (!active() || pausing) return false;
    const now = Date.now();
    const at = Number.isSafeInteger(systemTime) ? Math.min(now,Math.max(T.startedAt,systemTime)) :
      suspended(now) ? Math.max(T.startedAt,lastBeat) : now;
    pausing = true;
    T.pauseInfo = {kind, at, gap:now-at, id:T.recordId};
    try {
      pauseTimer(at);
      return true;
    } catch (error) {
      delete T.pauseInfo;
      throw error;
    } finally { pausing = false; }
  }

  function check() {
    if (!installed || !active() || pausing) return false;
    const now = Date.now();
    if (native?.waiting(now,lastBeat)) return true;
    if (currentStart === T.startedAt && suspended(now)) return interrupt('gap');
    currentStart = T.startedAt;
    beat(now);
    return false;
  }

  function install() {
    if (installed) return;
    installed = true;
    const info = data.timer?.pauseInfo;
    if (info && info.id === T.recordId && ['gap','lock','sleep'].includes(info.kind) &&
      Number.isSafeInteger(info.at) && info.at > 0 && Number.isSafeInteger(info.gap) && info.gap >= 0) T.pauseInfo = info;
    document.addEventListener('shishi:timer-changed',changed);
    document.addEventListener('visibilitychange', () => {
      if (globalThis.Notebook?.blocked || check()) return;
      if (document.hidden) { if (T.running) persistTimer(); }
      else {tick();renderReport();}
    });
    document.addEventListener('freeze', () => { if (!globalThis.Notebook?.blocked && T.running && !check()) persistTimer(); });
    document.addEventListener('resume', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('click', e => {
      if (check() && e.target.closest?.('.timer-controls,.mode-switch,#focusToggle,#focusSave')) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },true);
    sleeping.checked = watchGap;
    if (native) native.install({active,interrupt,watchSleep:()=>watchGap});
    else {
      showSleepStatus();
      $('#guardOpen').onclick = $('#guardQuick').onclick = () => $('#guardDialog').showModal();
    }
    sleeping.onchange = () => {
      watchGap = sleeping.checked;
      try { localStorage.setItem(SLEEP,watchGap ? 'on' : 'off'); }
      catch { $('#guardWarning').textContent = '设置只在当前页面生效。'; }
      if (native) native.sleepChanged();
      else showSleepStatus();
      if (active()) beat();
    };
    const review = $('#gapDialog');
    for (const button of document.querySelectorAll('.guard-stop button')) button.onclick = () => {
      const info=T.pauseInfo;
      if (!info || info.kind!=='gap') return;
      const amount = phaseLimit(T.accumulated+info.gap)-T.accumulated;
      $('#gapSummary').textContent = '这段时间可能是电脑休眠，也可能是页面被浏览器挂起。已保留 '+
        pieTime(T.accumulated)+'。如果当时仍在学习，可补回 '+pieTime(amount)+'。';
      $('#gapRestore').onclick = () => {
        if (info !== T.pauseInfo || T.running || info.id !== T.recordId) return review.close();
        const total = T.accumulated+amount;
        if (T.mode==='pomodoro' && total>=T.phaseTotal) archiveTimer(T.phaseTotal);
        else changeTimer({accumulated:total,pauseInfo:null});
        review.close();
        renderAll();
      };
      review.showModal();
    };
    changed();
  }
  return {install, check, afterPrompt, reset:changed};
})();
