'use strict';

// 跨页面操作只改动当前条目，计时、计划和统计继续共用同一份本地数据。
globalThis.Desktop = (() => {
  const same = (a,b) => a != null && b != null && String(a)===String(b);
  const taskFor = id => id==null ? null : data.tasks.find(t=>same(t.id,id));
  const note = $('#feedback');
  const action = note.querySelector('.feedback-action');
  const focus = $('#focusView');
  const svg = d=>'<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
  const icons = {
    edit:svg('M14 5l5 5M4 20l5-1L21 7l-5-5L4 14Z'),
    trash:svg('M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7'),
    play:svg('M7 5v14l12-7Z')
  };
  let deadline;
  function hideNote() {
    clearTimeout(deadline);
    note.hidden=true;
    action.onclick=null;
  }
  note.querySelector('.feedback-close').onclick=hideNote;
  note.addEventListener('pointerenter',()=>clearTimeout(deadline));
  note.addEventListener('pointerleave',()=>{if(!note.matches(':focus-within')) schedule();});
  note.addEventListener('focusin',()=>clearTimeout(deadline));
  note.addEventListener('focusout',schedule);
  function schedule(){
    clearTimeout(deadline);
    if(!note.hidden && !note.matches(':focus-within,:hover')) deadline=setTimeout(hideNote,action.hidden?4100:14000);
  }
  function moveNote(){
    const parent=focus.open ? focus : document.body;
    if (note.parentNode!==parent) parent.append(note);
  }
  focus.addEventListener('close',moveNote);
  new MutationObserver(moveNote).observe(focus,{attributes:true,attributeFilter:['open']});
  function tell(text,label,fn){
    hideNote();
    moveNote();
    note.querySelector('span').textContent=text;
    action.hidden=!label;
    action.textContent=label||'';
    action.onclick=fn ? ()=>{hideNote();fn();} : null;
    note.hidden=false;
    schedule();
  }

  // 只调整暂停中的净时长。沿用原计时器的存档、计划关联和学习日，不写入额外的学习记录。
  const trim = $('#trimDialog');
  const minutes = $('#trimMinutes'), seconds = $('#trimSeconds'), choices = trim.querySelector('.trim-choices');
  const trimHint = $('#trimHint'), confirmTrim = $('#trimConfirm');
  let draft, undoTrim;
  const canTrim = () => !T.running && T.phase==='work' && T.recordId!=null && T.accumulated>=2000;
  const currentTrim = snapshot => snapshot && !Notebook.blocked && !T.running && T.phase==='work' &&
    T.recordId===snapshot.id && T.accumulated===snapshot.total && T.pauseInfo===snapshot.pause;
  const snapshotTrim = () => ({id:T.recordId,total:T.accumulated,pause:T.pauseInfo});

  function previewTrim() {
    const digits = field => !field.validity.badInput && /^\d*$/.test(field.value);
    const amount = (+minutes.value*60 + +seconds.value)*1000;
    let error = '';
    if (!digits(minutes) || !digits(seconds) || +seconds.value>59 || !Number.isSafeInteger(amount))
      error='请填非负整数，秒数不能超过 59。';
    else if (draft.total - amount < 1000)
      error='至少要保留 1 秒。整段都不计入可以取消后点重置。';
    const valid = !error && amount>0;
    const net = draft.total - (valid ? amount : 0);
    $('#trimAfter').textContent = error ? '—' : formatHMS(net);
    trim.querySelector('.trim-bar i').style.width = (net/draft.total*100)+'%';
    for (const button of choices.children)
      button.setAttribute('aria-pressed',String(valid && +button.value===amount));
    trimHint.textContent = error || (T.mode==='pomodoro' ?
      '只扣除已计入的专注时间，番茄钟会相应延长。' : '保留原开始时间，扣除后仍为暂停状态。');
    trimHint.classList.toggle('invalid',!!error);
    confirmTrim.disabled = !valid;
    return valid ? amount : 0;
  }
  function openTrim() {
    if (trim.open || !canTrim() || Notebook.blocked) return;
    draft = snapshotTrim();
    minutes.value = seconds.value = '';
    minutes.max = Math.floor((draft.total-1000)/60000);
    $('#trimBefore').textContent = formatHMS(draft.total);
    const presets = draft.total<=60000 ? [1,5,10,15,30] :
      draft.total<=300000 ? [10,30,60,120,180] :
      draft.total<=1200000 ? [60,120,300,600,900] : [300,600,900,1800,3600];
    choices.replaceChildren();
    for (const n of presets) {
      if (draft.total - n*1000 < 1000) continue;
      const button = document.createElement('button');
      button.type='button';
      button.value=String(n*1000);
      button.textContent=n===3600?'1 小时':n>=60?n/60+' 分':n+' 秒';
      button.onclick=()=>{
        minutes.value=String(Math.floor(n/60));
        seconds.value=String(n%60);
        previewTrim();
      };
      choices.append(button);
    }
    previewTrim();
    trim.showModal();
    trim.scrollTop=0;
  }
  const trimButtons=document.querySelectorAll('.trim-open');
  for (const button of trimButtons) button.onclick=openTrim;
  $('#trimForm').oninput=previewTrim;
  $('#trimForm').onsubmit=e=>{
    e.preventDefault();
    if (!trim.open || !currentTrim(draft)) return trim.close();
    const amount=previewTrim();
    if (!amount) return;
    const original=draft.total;
    try { changeTimer({accumulated:original-amount}); }
    catch { return; } // 存档失败时保留原时长，由存储提示框引导恢复。
    trim.close();
    renderAll();
    const after=snapshotTrim();
    tell('已扣除 '+pieTime(amount)+'，本次保留 '+formatHMS(after.total),'撤销',()=>{
      if (!currentTrim(after)) return;
      try { changeTimer({accumulated:original}); } catch { return; }
      renderAll();
      tell('已恢复至 '+formatHMS(original));
    });
    undoTrim={after,handler:action.onclick};
  };
  function updateTrim() {
    const hide=!canTrim();
    for (const button of trimButtons) if (button.hidden!==hide) button.hidden=hide;
    if (undoTrim && !currentTrim(undoTrim.after)) {
      if (action.onclick===undoTrim.handler) hideNote();
      undoTrim=null;
    }
  }

  // 不因为完成一轮计时就自动勾选计划。
  function setDone(task,done) {
    if (!data.tasks.includes(task) || task.done===done) return;
    task.done=done;
    try {saveData();} catch {task.done=!done;return;}
    renderTasks();
    if (done) tell('已完成「'+task.text+'」','撤销',()=>setDone(task,false));
    else tell('已恢复为待完成');
  }
  document.addEventListener('shishi:session-saved',e=>{
    const row=e.detail;
    const task=taskFor(row.planId);
    const msg='已保存 '+row.subject+' · '+briefTime(row.duration);
    if (!task || task.done) {
      tell(msg,'修正时长',()=>{
        const current=data.sessions.find(s=>same(s.id,row.id));
        if (current) StudyRecords.open(current);
      });
      return;
    }
    tell(msg+'　「'+task.text+'」','标记完成',()=>setDone(task,true));
  });

  function renderPlans(){
    const active=taskFor(T.planId);
    const show=active && T.phase==='work' && (T.running || T.accumulated);
    for (const label of document.querySelectorAll('.active-plan')){
      label.hidden=!show;
      label.textContent=show ? '当前计划 · '+active.text : '';
      label.title=label.textContent;
    }
    const list=$('#homePlans');
    const today=todayKey();
    const rank={high:0,med:1,low:2};
    const todo=data.tasks.filter(t=>t.date && t.date<=today && !t.done)
      .sort((a,b)=>Number(same(b.id,T.planId))-Number(same(a.id,T.planId)) ||
        Number(b.date===today)-Number(a.date===today) || rank[a.priority]-rank[b.priority] ||
        a.date.localeCompare(b.date)).slice(0,3);
    list.hidden=!todo.length;
    list.innerHTML=todo.map(task=>{
      const current=show && same(active.id,task.id);
      const tag=task.date===today?'今天':shortDay(task.date)+' 逾期';
      return '<li><button type="button" class="check" data-home-check="'+escapeHtml(task.id)+
        '" aria-label="完成计划 '+escapeHtml(task.text)+'"></button><span class="plan-title">'+escapeHtml(task.text)+
        '</span><small class="'+(task.date<today?'late':'')+'">'+tag+'</small><button type="button" class="quiet" data-home-plan="'+
        escapeHtml(task.id)+'">'+icons.play+(current?(T.running?'计时中':'已暂停'):'专注')+'</button></li>';
    }).join('');
  }
  $('#homePlans').addEventListener('click',e=>{
    const b=e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-home-check')) {
      const task=taskFor(b.dataset.homeCheck);
      if (task) setDone(task,true);
    } else StudyPlans.start(b.dataset.homePlan);
  });

  function showToday(){
    period='day';anchor='';heatFocus='';
    $('#historyMode').value='period';
    if ($('#stats').hidden) location.hash='stats';
    else {setDates();window.scrollTo(0,0);}
  }
  $('#todayBadge').closest('a').addEventListener('click',e=>{
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    showToday();
  });

  function renderHistory(){
    if ($('#stats').hidden) return;
    const box=$('#historyList');
    const {from,to}=dateRange();
    const all=$('#historyMode').value==='all';
    const rows=data.sessions.filter(s=>{
      if (all) return true;
      const key=studyDayKey(s.start);
      return key>=from && key<=to;
    });
    const selector=$('#historySubject');
    const was=selector.value;
    const names=[...new Set(rows.map(s=>s.subject||'未分类'))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
    const signature=JSON.stringify(names);
    if (selector.dataset.names!==signature) {
      selector.dataset.names=signature;
      selector.replaceChildren(new Option('全部科目',''),...names.map(n=>new Option(n,n)));
      if (names.includes(was)) selector.value=was;
    }
    const selected=selector.value;
    const records=rows.filter(s=>!selected || (s.subject||'未分类')===selected).sort((a,b)=>b.start-a.start);
    const range=all?'全部学习日':from===to?from.replaceAll('-','.')+' 学习日':shortDay(from)+' – '+shortDay(to);
    $('#historyCount').textContent=range+'　·　已保存 '+records.length+' 次，合计 '+pieTime(sumDuration(records));
    $('#moreHistory').hidden=records.length<=historyLimit;
    box.innerHTML=records.slice(0,historyLimit).map(row=>{
      const time=new Date(row.start).toTimeString().slice(0,5);
      const day=calendarDayKey(row.start);
      const subject=row.subject||'未分类';
      const plan=taskFor(row.planId);
      const id=escapeHtml(row.id);
      const label=escapeHtml(subject+' '+day+' '+time);
      const early=day!==studyDayKey(row.start);
      return '<li class="history-item"><span class="dot" style="background:'+subjectColor(subject)+'"></span>'+
        '<div class="history-main"><div class="history-subject">'+escapeHtml(subject)+
        (plan?'<small title="'+escapeHtml(plan.text)+'">'+escapeHtml(plan.text)+'</small>':'')+
        '</div><span class="history-time">'+day.replaceAll('-','.')+'　'+time+
        (early?'<small>归入 '+shortDay(studyDayKey(row.start))+' 学习日</small>':'')+'</span></div>'+
        '<span class="history-dur">'+pieTime(row.duration)+'</span>'+
        '<div class="record-actions-inline"><button type="button" class="icon-btn" data-edit-session="'+id+
        '" title="编辑记录" aria-label="编辑 '+label+'">'+icons.edit+'</button>'+
        '<button type="button" class="icon-btn" data-del-session="'+id+
        '" title="删除记录" aria-label="删除 '+label+'">'+icons.trash+'</button></div></li>';
    }).join('') || '<li class="empty">暂无已保存的记录</li>';
  }

  function sameRecord(x,y){
    return same(x.id,y.id) && x.start===y.start && x.end===y.end && x.subject===y.subject && x.duration===y.duration;
  }
  function change(before,after,undo=false){
    const id=(before||after).id;
    const index=data.sessions.findIndex(s=>same(s.id,id));
    if (before ? index<0 || !sameRecord(before,data.sessions[index]) : index>=0)
      return '这条记录已经变化，请重新打开核对。';
    const sessions=data.sessions.slice();
    if (!before) sessions.push(after);
    else if (after) sessions[index]=after;
    else sessions.splice(index,1);
    const names=data.subjects;
    const subjects=after && after.subject!=='未分类' && !names.includes(after.subject)?[...names,after.subject]:names;
    // 先提交完整快照，成功后再替换内存中的记录和刷新视图。
    try {Notebook.write({...data,sessions,subjects});}
    catch {return '本次未能保存，原记录保持不变。';}
    data.sessions=sessions;
    data.subjects=subjects;
    if(after && $('#historySubject').value && $('#historySubject').value!==after.subject)
      $('#historySubject').value='';
    renderAll();
    const row=after||before;
    const msg=undo?'已撤销':!before?'已补记':after?'已修改':'已删除';
    const day=studyDayKey(row.start);
    const when=day===todayKey()?'':shortDay(day)+' ';
    tell(msg+' '+when+row.subject+' · '+briefTime(row.duration),undo?null:'撤销',()=>{
      const result=change(after,before,true);
      if (result!==true) tell(result);
    });
    return true;
  }
  StudyRecords.onCommit=change;
  $('#todayAdd').onclick=()=>StudyRecords.open(null,todayKey());
  $('#addRecord').onclick=()=>StudyRecords.open(null,$('#historyMode').value==='all'?todayKey():dateRange().to,$('#historySubject').value);
  $('#historyList').addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button) return;
    const id=button.dataset.editSession??button.dataset.delSession;
    const row=data.sessions.find(s=>same(id,s.id));
    if (!row) return;
    if (button.hasAttribute('data-edit-session')) StudyRecords.open(row);
    else change(row,null);
  });
  function showSubject(name,today){
    const show=()=>{
      $('#historyMode').value='period';
      historyLimit=10;
      renderHistory();
      $('#historySubject').value=name;
      renderHistory();
      $('#historyCard').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
      $('#historySubject').focus({preventScroll:true});
    };
    if (today && $('#stats').hidden) {
      // showPage 注册在初始化时，等它重设完日期和历史范围再筛选。
      window.addEventListener('hashchange',show,{once:true});
      showToday();
    } else show();
  }
  for (const card of document.querySelectorAll('.today-analysis,.daily-card')) {
    const select=e=>{
      const group=e.target.closest('[data-saved],[data-index][role=button]');
      const slice=group && card.querySelector('.subject-pie').lastSlices?.[Number(group.dataset.index)];
      if (!slice) return;
      if(e.type==='keydown') e.preventDefault();
      showSubject(slice.name,card.matches('.today-analysis'));
    };
    card.addEventListener('click',select);
    card.addEventListener('keydown',e=>{if(e.key==='Enter' || e.key===' ')select(e);});
  }
  return {renderHistory,renderPlans,updateTrim,clear:hideNote};
})();
