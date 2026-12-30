'use strict';

// 计划的累计时长只从已保存的学习记录推导，避免与修改后的记录不一致。
window.addEventListener('DOMContentLoaded', () => {
  const root = document.querySelector('#plans');
  const find = selector => root.querySelector(selector);
  const list = find('#taskList');
  const paths = {
    edit: 'M14 5l5 5M4 20l5-1L21 7l-5-5L4 14z',
    trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
    play: 'M6 4v16l14-8z',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
    copy: 'M7 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2M9 9h12v12H9Z',
    back: 'M4 12h16M10 6l-6 6 6 6',
    date: 'M4 6h16v15H4zM8 3v5m8-5v5M4 11h16',
    plus: 'M5 12h14M12 5v14',
    check: 'M5 12l5 5L20 7',
    flag: 'M5 21V4q4-2 7 0t7 0v10q-4 2-7 0t-7 0'
  };
  const icon = name => '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
  find('.plan-card').insertAdjacentHTML('beforebegin',
    '<section class="plan-progress card"><div><h2>今日进度</h2><div id="planRatio"></div><p id="planRemaining"></p></div>'+
    '<div class="plan-dial"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><circle id="planArc" cx="50" cy="50" r="44" pathLength="100"/></svg><strong id="planPercent"></strong></div></section>');
  find('.plan-card').nextElementSibling.classList.add('plan-board');
  find('.plan-card h2').textContent='新建计划';
  find('#taskInput').setAttribute('aria-label','学习内容');
  find('#taskDate').setAttribute('aria-label','计划日期');
  find('#taskPriority').setAttribute('aria-label','优先级');
  find('#addTaskBtn').innerHTML = icon('plus') + '添加';
  find('#taskInput').addEventListener('keydown', e => {
    if (e.isComposing && e.key==='Enter') e.stopImmediatePropagation();
  }, true);
  root.insertAdjacentHTML('beforeend', '<div class="plan-undo" role="status" hidden>计划已删除<button type="button">撤销</button></div>');
  // 首页快捷入口和计划页共用此弹窗，不受 #plans 隐藏状态影响。
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="planDialog" aria-labelledby="planAction">
      <form>
        <div class="plan-header">
          <h2 id="planAction"></h2>
          <button type="button" id="repeatPlan"></button>
        </div>
        <div id="editPlanFields">
          <p id="planCopyHint" hidden>原计划和学习时长会保留，新计划从待完成开始。</p>
          <label>学习内容<input id="planName" maxlength="100" autocomplete="off"></label>
          <div class="plan-schedule"><label>计划日期<input type="date" id="planWhen"></label>
          <label>优先级<select id="planPriority"></select></label></div>
          <div class="plan-shortcuts" role="group" aria-label="快速选择计划日期">
            <button type="button" data-plan-day="0">今天</button>
            <button type="button" data-plan-day="1">明天</button>
          </div>
        </div>
        <div id="focusPlanFields">
          <p id="planTitle"></p>
          <label>学习科目<input id="planSubject" list="planOptions" placeholder="输入或选择科目" maxlength="80" autocomplete="off"></label>
          <datalist id="planOptions"></datalist>
          <p id="planMode"></p>
        </div>
        <p id="planError" role="alert" hidden></p>
        <div class="plan-choices">
          <button type="button" class="btn" id="planCancel">取消</button>
          <button type="submit" class="btn primary" id="planSubmit"></button>
        </div>
      </form>
    </dialog>
  `);
  const dialog = document.getElementById('planDialog');
  const field = selector => dialog.querySelector(selector);
  const title = field('#planName');
  const subject = field('#planSubject');
  const when = field('#planWhen');
  const priority = field('#planPriority');
  const repeat = field('#repeatPlan');
  const error = field('#planError');
  const dayButtons = dialog.querySelectorAll('[data-plan-day]');
  priority.innerHTML = find('#taskPriority').innerHTML;
  field('#planCancel').onclick = () => dialog.close();
  let selected, editing, copying, draft;
  const sameId = (a,b) => a!=null && b!=null && String(a)===String(b);
  const findPlan = id => data.tasks.find(t=>sameId(t.id,id));
  const timerOccupied = () => T.running || T.accumulated > 0 || (T.mode==='pomodoro' && T.phase==='break');
  const currentPlan = task => sameId(T.planId,task.id) && (T.running || T.accumulated>0) &&
    !(T.mode==='pomodoro' && T.phase==='break');
  const reportError = text => { error.textContent=text; error.hidden=false; };
  function highlightDay() {
    const today=todayKey();
    for (const b of dayButtons) b.setAttribute('aria-pressed', String(when.value===shiftDay(today,Number(b.dataset.planDay))));
  }
  for (const button of dayButtons) button.onclick=()=>{
    when.value=shiftDay(todayKey(),Number(button.dataset.planDay));
    highlightDay();
  };
  when.oninput=highlightDay;
  function editMode(copy) {
    copying=copy;
    field('#planAction').textContent=copy?'再安排一次':'编辑计划';
    repeat.innerHTML=copy?icon('back')+'返回编辑':icon('copy')+'再安排一次';
    field('#planCopyHint').hidden=!copy;
    field('#planSubmit').textContent=copy?'添加新计划':'保存修改';
    title.setCustomValidity('');
    error.hidden=true;
    highlightDay();
  }
  repeat.onclick=()=>{
    if (!copying) {
      draft={text:title.value,date:when.value,priority:priority.value};
      when.value=selected.date===todayKey()?shiftDay(todayKey(),1):todayKey();
    } else {
      title.value=draft.text;
      when.value=draft.date;
      priority.value=draft.priority;
    }
    editMode(!copying);
  };
  function inferredSubject(task,names) {
    let last=null;
    for (const row of data.sessions) {
      if (sameId(row.planId,task.id) && row.subject && row.subject!=='未分类' &&
          (!last || row.start>last.start)) last=row;
    }
    return last?.subject || names.find(name=>task.text.includes(name)) || '';
  }
  function openPlan(task, edit) {
    if (dialog.open) return false;
    selected = task;
    editing = edit;
    error.hidden = true;
    title.setCustomValidity('');
    subject.setCustomValidity('');
    field('#editPlanFields').hidden = repeat.hidden = !edit;
    field('#focusPlanFields').hidden = edit;
    title.disabled = when.disabled = priority.disabled = !edit;
    subject.disabled = edit;
    if (edit) {
      title.value = task.text;
      when.value = task.date || '';
      priority.value = task.priority;
      editMode(false);
    } else {
      const busy=timerOccupied();
      const names = subjectOptions().sort((a,b)=>b.length-a.length);
      field('#planAction').textContent=busy?'已有计时':'开始专注';
      field('#planTitle').textContent = task.text;
      subject.disabled=subject.parentElement.hidden=busy;
      subject.value = busy?'':inferredSubject(task,names);
      field('#planOptions').replaceChildren(...names.map(name=>new Option(name,name)));
      field('#planMode').textContent = busy ?
        (T.mode==='pomodoro' && T.phase==='break' ? '当前是番茄钟休息阶段，请先回首页处理休息。' : '请先结束当前计时，再开始这项计划。') :
        (T.mode==='pomodoro' ? '番茄钟 · '+Math.round(T.phaseTotal/60000)+' 分钟' : '自由计时')+' · 保存后可选择是否完成计划';
      field('#planSubmit').textContent = busy ? '返回计时' : '开始计时';
    }
    dialog.showModal();
    if (edit) title.focus();
    else if (!timerOccupied()) subject.focus();
    return true;
  }
  function backToTimer(){
    if (location.hash!=='#home') location.hash='home';
    else document.querySelector('#timerDisplay').scrollIntoView({block:'center'});
  }
  function focusPlan(id){
    const task=findPlan(id);
    if (!task || dialog.open) return false;
    if (currentPlan(task)) {backToTimer();return true;}
    if (task.done) return false;
    return openPlan(task,false);
  }
  window.StudyPlans={start:focusPlan};
  for (const input of [title,subject]) input.oninput=()=>input.setCustomValidity('');
  dialog.querySelector('form').onsubmit = e => {
    e.preventDefault();
    if (!dialog.open) return;
    if (!editing && (subject.disabled || timerOccupied())) {
      dialog.close();
      backToTimer();
      return;
    }
    if (findPlan(selected.id)!==selected || (!editing && selected.done)) {
      return reportError('这项计划已变更，请重新打开。');
    }
    const input = editing ? title : subject;
    const value = input.value.trim();
    if (!value) {
      input.setCustomValidity(editing ? '请填写学习内容' : '请先选择或填写学习科目');
      input.reportValidity();
      return;
    }
    if (editing) {
      const changes={text:value,date:when.value||null,priority:priority.value};
      const original=data.tasks;
      if (copying) {
        const id=Date.now()+Math.random().toString(36).slice(2,8);
        data.tasks=[{id,...changes,done:false,createdAt:Date.now()},...original];
      } else {
        data.tasks=original.map(t=>t===selected?{...t,...changes}:t);
      }
      try {
        if (saveData()===false) throw new Error();
      } catch {
        data.tasks=original;
        return reportError('未能保存，请检查浏览器的存储空间。');
      }
      if (copying && (taskFilter==='done' || (taskFilter==='today' && when.value!==todayKey()))) taskFilter='all';
      dialog.close();
      renderTasks();
    } else {
      const picker=document.querySelector('#subjectInput');
      const oldSubject=picker.value, oldState={...T}, previousTimer=data.timer;
      picker.value=value;
      T.planId=selected.id;
      try {
        if (startTimer()===false) throw new Error();
      } catch {
        picker.value=oldSubject;
        Object.assign(T,oldState);
        T.planId=oldState.planId;
        data.timer=previousTimer;
        return reportError('计时未能启动，请检查浏览器的存储空间。');
      }
      dialog.close();
      backToTimer();
    }
  };
  window.addEventListener('hashchange',()=>{if (dialog.open) dialog.close();});
  const undo = find('.plan-undo');
  let undoTimeout;
  list.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button || button.matches('[data-toggle-task]')) return;
    const id = button.closest('li').querySelector('[data-toggle-task]').dataset.toggleTask;
    const index = data.tasks.findIndex(t=>String(t.id)===id);
    if (index<0) return;
    const task = data.tasks[index];
    if (button.matches('[data-del-task]')) {
      // 原处理器负责删除，保留最近一次删除以便立即撤销。
      clearTimeout(undoTimeout);
      undo.hidden=false;
      undoTimeout=setTimeout(()=>undo.hidden=true,6500);
      const source = data;
      undo.querySelector('button').onclick=()=>{
        undo.hidden=true;
        if (source !== data || findPlan(task.id)) return;
        data.tasks.splice(index,0,task);
        saveData();
        renderTasks();
      };
    } else if (button.matches('.plan-edit')) openPlan(task,true);
    else if (button.matches('.plan-start')) focusPlan(task.id);
  });
  function decorateTasks(){
    const day = todayKey();
    const today = data.tasks.filter(t=>t.date===day);
    const count = today.filter(t=>t.done).length;
    const pct = today.length ? Math.round(count/today.length*100) : 0;
    find('#planRatio').innerHTML = '<b>'+count+'</b> / '+today.length+' 项';
    find('#planArc').setAttribute('stroke-dasharray',pct+' 100');
    find('#planPercent').textContent=pct+'%';
    find('#planRemaining').textContent = !today.length ? '今天还没有安排' :
      count===today.length ? '今日计划全部完成' : '还有 '+(today.length-count)+' 项待完成';
    const records = new Map(data.tasks.map(t=>[String(t.id),t]));
    const totals=new Map();
    for (const row of data.sessions) {
      if (row.planId==null || !(row.duration>0)) continue;
      const key=String(row.planId);
      totals.set(key,(totals.get(key)||0)+row.duration);
    }
    const late = data.tasks.filter(t=>!t.done && t.date && t.date<day).length;
    if(late) find('#taskStats').append(' · '+late+' 项逾期');
    for (const li of list.querySelectorAll('.task-item')){
      const check=li.querySelector('.check');
      const task=records.get(check.dataset.toggleTask);
      if(!task) continue;
      check.setAttribute('aria-pressed',String(task.done));
      check.setAttribute('aria-label',task.text+'，'+(task.done?'取消完成':'标记完成'));
      if(task.done) check.innerHTML=icon('check');
      const tags=li.querySelector('.task-tags');
      const priority=tags.querySelector('.prio');
      priority.innerHTML=icon('flag')+priority.title;
      const when=document.createElement('span');
      const overdue=task.date && task.date<day && !task.done;
      when.className='plan-date'+(overdue?' late':task.date===day?' due':'');
      when.innerHTML=icon('date');
      when.append(!task.date?'未安排日期':task.date===day?'今天':task.date===shiftDay(day,1)?'明天':
        (overdue?'已逾期 · ':'')+task.date.replaceAll('-','.'));
      tags.replaceChildren(priority,when);
      const elapsed=totals.get(String(task.id));
      if (elapsed) {
        const time=document.createElement('span');
        time.className='plan-duration';
        time.innerHTML=icon('clock');
        time.append('已专注 '+briefTime(elapsed));
        time.title='已保存 '+pieTime(elapsed);
        tags.append(time);
      }
      const remove=li.querySelector('[data-del-task]');
      remove.innerHTML=icon('trash');
      remove.setAttribute('aria-label','删除计划');
      const actions=document.createElement('div');
      actions.className='plan-actions';
      if (currentPlan(task)) {
        const state=T.running?'专注中':'已暂停';
        actions.innerHTML='<button type="button" class="plan-start plan-current" title="返回当前计时" aria-label="'+state+'，返回当前计时">'+icon('clock')+'<span>'+state+'</span></button>';
      } else if (!task.done) {
        actions.innerHTML='<button type="button" class="plan-start" title="选择科目并开始专注">'+icon('play')+'<span>专注</span></button>';
      }
      actions.insertAdjacentHTML('beforeend','<button type="button" class="icon-btn plan-edit" aria-label="编辑计划" title="编辑或再安排一次">'+icon('edit')+'</button>');
      actions.append(remove);
      li.append(actions);
    }
  }
  new MutationObserver(decorateTasks).observe(list,{childList:true});
  decorateTasks();
});
