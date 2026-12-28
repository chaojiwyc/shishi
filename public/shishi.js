'use strict';

// 专注视图只呈现原计时器的状态，所有操作都使用同一份计时进度。
function refreshFocus() {
  globalThis.refreshFocusWake?.();
  const label = T.mode === 'stopwatch' ? '自由计时' : T.phase === 'work' ? '番茄专注' : '番茄休息';
  $('#focusTime').textContent = $('#timerDisplay').textContent;
  $('#focusInfo').textContent = (currentSubject() === '未分类' ? '' : currentSubject() + '　·　') + label;
  $('#focusPhase').textContent = $('#phaseLabel').textContent;
  $('#focusToggle').textContent = T.running ? '暂停' : T.accumulated ? '继续' : '开始';
  $('#focusSave').disabled = !T.running && !T.accumulated;
  $('#focusSave').lastChild.textContent = T.mode==='pomodoro' && T.phase==='break' ? '结束休息' : '结束并保存';
  $('#focusProgress').textContent = '今天已学习 ' + briefTime(durationSince(startOfToday())) + '　/　目标 ' + briefTime(data.goal*60000);
}

(() => {
  const view = $('#focusView');
  const full = $('#screenBtn');
  let requestedScreen = false;
  const exitFull = async () => {
    if (requestedScreen && document.fullscreenElement) await document.exitFullscreen().catch(()=>{});
    requestedScreen = false;
  };
  $('#enterFocus').onclick = () => {
    closeSubjectMenu();
    refreshFocus();
    view.showModal();
    $('#focusToggle').focus();
  };
  $('#focusToggle').onclick = () => T.running ? pauseTimer() : startTimer();
  $('#focusSave').onclick = () => {
    finishTimer();
    view.close();
  };
  $('#exitFocus').onclick = () => view.close();
  view.addEventListener('close',exitFull);
  window.addEventListener('hashchange',()=>{if(view.open) view.close();});
  full.hidden = !document.fullscreenEnabled;
  full.onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen().catch(()=>{});
    try {
      await document.documentElement.requestFullscreen();
      requestedScreen = true;
    } catch {full.hidden=true;}
  };
  document.addEventListener('fullscreenchange',()=>{
    const text = document.fullscreenElement ? '退出全屏' : '全屏';
    full.title = text;
    full.setAttribute('aria-label',text);
    if (!document.fullscreenElement) requestedScreen = false;
  });
  const saveButton = $('#finishBtn');
  function showTimerState() {
    const rest = T.mode==='pomodoro' && T.phase==='break';
    saveButton.lastChild.textContent = rest ? '结束休息' : '结束并保存';
    for(const btn of document.querySelectorAll('.mode-btn')) btn.setAttribute('aria-pressed',btn.classList.contains('active'));
  }
  new MutationObserver(showTimerState).observe($('#phaseLabel'),{childList:true});
  window.addEventListener('DOMContentLoaded',showTimerState);
})();

// 独立保存外观偏好，旧版学习备份仍可直接恢复。
(() => {
  const toggle = $('#themeSwitch');
  const root = document.documentElement;
  function applyTheme() {
    const night = root.dataset.theme === 'night';
    toggle.setAttribute('aria-pressed',String(night));
    toggle.title = night ? '切换日间模式' : '切换夜间模式';
    $('meta[name="theme-color"]').content=night?'#0b2026':'#064b40';
  }
  toggle.onclick = () => {
    root.dataset.theme = root.dataset.theme === 'night' ? 'day' : 'night';
    applyTheme();
    try {localStorage.setItem('shishi-theme',root.dataset.theme);} catch {}
  };
  applyTheme();
})();
