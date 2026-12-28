'use strict';

// 复用原有计划和计时逻辑，不给备份增加新的字段。
window.addEventListener('DOMContentLoaded', () => {
  const root = document.querySelector('#plans');
  const find = selector => root.querySelector(selector);
  const list = find('#taskList');
  const paths = {
    edit: 'M14 5l5 5M4 20l5-1L21 7l-5-5L4 14z',
    trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
    play: 'M6 4v16l14-8z',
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
  root.insertAdjacentHTML('beforeend', `
    <dialog id="planDialog" aria-labelledby="planAction">
      <form>
        <h2 id="planAction"></h2>
        <div id="editPlanFields">
          <label>学习内容<input id="planName" maxlength="100" autocomplete="off"></label>
          <div><label>计划日期<input type="date" id="planWhen"></label>
          <label>优先级<select id="planPriority"></select></label></div>
        </div>
        <div id="focusPlanFields">
          <p id="planTitle"></p>
          <label>学习科目<input id="planSubject" list="planOptions" placeholder="输入或选择科目" autocomplete="off"></label>
          <datalist id="planOptions"></datalist>
          <p id="planMode"></p>
        </div>
        <div class="plan-choices">
          <button type="button" class="btn" id="planCancel">取消</button>
          <button type="submit" class="btn primary" id="planSubmit"></button>
        </div>
      </form>
    </dialog>
    <div class="plan-undo" role="status" hidden>计划已删除<button type="button">撤销</button></div>
  `);
  const dialog = find('#planDialog');
  const title = find('#planName');
  const subject = find('#planSubject');
  find('#planPriority').innerHTML = find('#taskPriority').innerHTML;
  find('#planCancel').onclick = () => dialog.close();
  let selected, editing, initialPlan;
  const timerOccupied = () => T.running || T.accumulated > 0 || (T.mode==='pomodoro' && T.phase==='break');
  function openPlan(task, edit) {
    selected = task;
    initialPlan={...task};
    editing = edit;
    title.setCustomValidity('');
    subject.setCustomValidity('');
    find('#editPlanFields').hidden = !edit;
    find('#focusPlanFields').hidden = edit;
    title.disabled = !edit;
    subject.disabled = edit;
    find('#planAction').textContent = edit ? '编辑计划' : '开始专注';
    if (edit) {
      title.value = task.text;
      find('#planWhen').value = task.date || '';
      find('#planPriority').value = task.priority;
      find('#planSubmit').textContent = '保存修改';
    } else {
      const names = subjectOptions().sort((a,b)=>b.length-a.length);
      find('#planTitle').textContent = task.text;
      subject.parentElement.hidden = timerOccupied();
      subject.value = names.find(name=>task.text.includes(name)) || '';
      find('#planOptions').replaceChildren(...names.map(name=>new Option(name,name)));
      find('#planMode').textContent = timerOccupied() ? '当前计时尚未结束，先回首页处理本次计时。' :
        (T.mode==='pomodoro' ? '番茄钟 · '+Math.round(T.phaseTotal/60000)+' 分钟' : '自由计时')+' · 完成后请手动勾选计划';
      find('#planSubmit').textContent = timerOccupied() ? '返回计时' : '开始计时';
    }
    dialog.showModal();
    if (edit) title.focus();
    else if (!timerOccupied()) subject.focus();
  }
  for (const input of [title,subject]) input.oninput=()=>input.setCustomValidity('');
  dialog.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const input = editing ? title : subject;
    const value = input.value.trim();
    if (!value && (editing || !timerOccupied())) {
      input.setCustomValidity(editing ? '请填写学习内容' : '请先选择或填写学习科目');
      input.reportValidity();
      return;
    }
    dialog.close();
    if (editing) {
      selected = data.tasks.find(t=>String(t.id)===String(selected.id));
      if (!selected) { alert('这项计划已在另一台设备上删除。'); return; }
      const newDate=find('#planWhen').value || null;
      const newPriority=find('#planPriority').value;
      if (initialPlan.text!==value) selected.text=value;
      if (initialPlan.date!==newDate) selected.date=newDate;
      if (initialPlan.priority!==newPriority) selected.priority=newPriority;
      saveData();
      renderTasks();
    } else {
      if (!timerOccupied()) {
        document.querySelector('#subjectInput').value = value;
        rememberSubject();
        startTimer();
      }
      location.hash='home';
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
        if (source !== data || data.tasks.some(t=>String(t.id)===String(task.id))) return;
        data.tasks.splice(index,0,task);
        saveData();
        renderTasks();
      };
    } else openPlan(task,button.matches('.plan-edit'));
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
      const remove=li.querySelector('[data-del-task]');
      remove.innerHTML=icon('trash');
      remove.setAttribute('aria-label','删除计划');
      const actions=document.createElement('div');
      actions.className='plan-actions';
      if (!task.done) actions.innerHTML='<button class="plan-start" title="选择科目并开始专注">'+icon('play')+'<span>专注</span></button>';
      actions.insertAdjacentHTML('beforeend','<button class="icon-btn plan-edit" aria-label="编辑计划" title="编辑计划">'+icon('edit')+'</button>');
      actions.append(remove);
      li.append(actions);
    }
  }
  new MutationObserver(decorateTasks).observe(list,{childList:true});
  decorateTasks();
});
