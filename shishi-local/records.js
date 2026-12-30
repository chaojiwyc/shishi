'use strict';

// 只管理补记与编辑。持久化、撤销及页面切换统一交给调用方。
globalThis.StudyRecords = (() => {
  const dialog = document.createElement('dialog');
  dialog.id = 'recordDialog';
  dialog.setAttribute('aria-labelledby','recordHeading');
  dialog.innerHTML = `
    <form id="recordForm" novalidate>
      <div class="record-head">
        <h2 id="recordHeading">补记学习记录</h2>
        <button id="recordClose" type="button" aria-label="关闭"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg></button>
      </div>
      <label for="recordSubject">学习科目</label>
      <div class="record-picker">
        <i aria-hidden="true"></i>
        <input id="recordSubject" type="text" list="recordOptions" placeholder="输入或选择科目" autocomplete="off" required autofocus>
        <datalist id="recordOptions"></datalist>
      </div>
      <div class="record-start">
        <label>开始日期<input id="recordDate" type="date" min="1970-01-01" aria-describedby="recordDay" required></label>
        <label>开始时间<input id="recordTime" type="time" step="1" aria-describedby="recordDay" required></label>
      </div>
      <p id="recordDay" aria-live="polite"></p>
      <fieldset>
        <legend>学习时长 <small>不含休息时间</small></legend>
        <div class="record-duration">
          <label><input id="recordHours" type="number" inputmode="numeric" min="0" step="1" placeholder="0"><span>小时</span></label>
          <label><input id="recordMinutes" type="number" inputmode="numeric" min="0" max="59" step="1" placeholder="0"><span>分</span></label>
          <label><input id="recordSeconds" type="number" inputmode="numeric" min="0" max="59" step="1" placeholder="0"><span>秒</span></label>
        </div>
        <div class="record-presets" role="group" aria-label="常用时长">
          <button type="button" data-minutes="15">15 分</button>
          <button type="button" data-minutes="25">25 分</button>
          <button type="button" data-minutes="30">30 分</button>
          <button type="button" data-minutes="45">45 分</button>
          <button type="button" data-minutes="60">1 小时</button>
        </div>
      </fieldset>
      <p id="recordHint" role="status" hidden></p>
      <p id="recordError" role="alert" hidden></p>
      <div class="record-actions">
        <button class="btn" type="button" id="recordCancel">取消</button>
        <button class="btn primary" type="submit" id="recordSave">保存记录</button>
      </div>
    </form>`;
  document.body.append(dialog);

  const find = selector => dialog.querySelector(selector);
  const form = find('#recordForm');
  const subject = find('#recordSubject'), date = find('#recordDate'), time = find('#recordTime');
  const hours = find('#recordHours'), minutes = find('#recordMinutes'), seconds = find('#recordSeconds');
  const presets = Array.from(dialog.querySelectorAll('[data-minutes]'));
  const hint = find('#recordHint'), error = find('#recordError');
  const minute = 60000;
  const dayStart = k => new Date(k+'T'+pad2(DAY_START_HOUR)+':00:00').getTime();
  const wholeSecond = ms => Math.floor(ms/1000);
  const clock = stamp => new Date(stamp).toTimeString().slice(0,8);
  let before, followClock, submitted, saving;

  function setStart(stamp) {
    date.value = calendarDayKey(stamp);
    time.value = clock(stamp);
  }

  function setLength(ms) {
    hours.value = String(Math.floor(ms/3600000));
    minutes.value = String(Math.floor(ms/minute)%60);
    seconds.value = String(wholeSecond(ms)%60);
  }

  // 补记今天时，填入时长后让起点向前推。用户选过日期或时刻就不再挪动。
  function suggestStart(ms) {
    if (!followClock || !ms) return;
    const unit = ms%minute ? 1000 : minute;
    const latest = Math.floor((Date.now()-ms)/unit)*unit;
    setStart(Math.max(dayStart(todayKey()),latest));
  }

  function getStart() {
    const hhmmss = time.value.length===5 ? time.value+':00' : time.value;
    if (!date.value || !hhmmss) return NaN;
    // 原时间未改时保留毫秒和夏令时折返处的原始时间戳。
    if (before && date.value===calendarDayKey(before.start) && hhmmss===clock(before.start)) return before.start;
    const stamp = new Date(date.value+'T'+hhmmss).getTime();
    // Date 会自动把无效时间推进到下一小时或次月，必须回读核对。
    if (!Number.isFinite(stamp) || calendarDayKey(stamp)!==date.value || clock(stamp)!==hhmmss) return NaN;
    return stamp;
  }

  function getLength() {
    for (const field of [hours,minutes,seconds]) {
      if (field.validity.badInput || !/^\d*$/.test(field.value) || (field!==hours && +field.value>59)) {
        return {field, message:field===hours?'小时请填写非负整数。':'分钟和秒请填写 0 到 59 之间的整数。'};
      }
    }
    const n = +hours.value*3600 + +minutes.value*60 + +seconds.value;
    if (!Number.isSafeInteger(n*1000) || n<1) return {field:minutes,message:'请输入至少 1 秒的有效学习时长。'};
    return {duration:before && wholeSecond(before.duration)===n ? before.duration : n*1000};
  }

  function overlaps(start, end) {
    for (const row of data.sessions) {
      if (before && String(row.id)===String(before.id)) continue;
      if (row.start<end && start<row.start+row.duration) return '这段时间可能与「'+row.subject+'」的记录重叠，请核对后保存。';
    }
    const live = currentUnsavedMs();
    if (live>0 && T.sessionStart<end && start<T.sessionStart+live) return '这段时间可能与尚未保存的计时重叠，请核对后保存。';
    return '';
  }

  function check(name, start, length) {
    if (!date.value || date.value<date.min || date.value>date.max) return {field:date,message:'请选择有效的开始日期，最晚为今天。'};
    if (!Number.isFinite(start) || start<=0) return {field:time,message:'请检查开始时间是否有效。'};
    if (start>Date.now()) return {field:time,message:'开始时间不能晚于现在。'};
    if (length.message) return length;
    const end = start + length.duration;
    if (end>Date.now()) return {field:minutes,message:'学习时长超过了从开始到现在的时间，请调整。'};
    const duplicate = data.sessions.some(row =>
      (!before || String(row.id)!==String(before.id)) && row.subject===name &&
      wholeSecond(row.start)===wholeSecond(start) && wholeSecond(row.duration)===wholeSecond(length.duration));
    if (duplicate) return {field:time,message:'已有科目、开始时间和时长都相同的记录，无需重复添加。'};
    return null;
  }

  function refresh() {
    const name = subject.value.trim();
    date.max = calendarTodayKey();
    find('.record-picker i').style.backgroundColor = name ? subjectColor(name) : 'var(--muted)';
    const start = getStart(), length = getLength();
    const label = Number.isFinite(start) ? '计入 '+studyDayKey(start).replaceAll('-','.')+' 学习日' : '按开始时间归属学习日';
    find('#recordDay').textContent = label+' · 凌晨 '+DAY_START_HOUR+' 点换日';
    for (const button of presets) {
      const active = wholeSecond(length.duration)===Number(button.dataset.minutes)*60;
      button.setAttribute('aria-pressed',String(active));
    }

    const problem = check(name,start,length);
    const missing = !name ? {field:subject,message:'请填写学习科目，或选择「未分类」。'} : null;
    const issue = (submitted && missing) || problem;
    error.textContent = issue ? issue.message : '';
    error.hidden = !issue;
    for (const input of [subject,date,time,hours,minutes,seconds]) {
      if (issue?.field===input) input.setAttribute('aria-invalid','true');
      else input.removeAttribute('aria-invalid');
    }
    hint.textContent = issue ? '' : overlaps(start,start+length.duration);
    hint.hidden = !hint.textContent;
    return {issue, name, start, duration:length.duration};
  }

  function open(session=null, day=todayKey(), initialSubject='') {
    if (dialog.open) return;
    before = session ? {...session} : null;
    submitted = saving = false;
    find('#recordHeading').textContent = before ? '编辑学习记录' : '补记学习记录';
    find('#recordSave').textContent = before ? '保存修改' : '保存记录';
    const names = new Set([...data.subjects, ...data.subjectSettings.map(s=>s.name), ...data.sessions.map(s=>s.subject), '未分类']);
    find('#recordOptions').replaceChildren(...Array.from(names).filter(Boolean).map(name=>new Option(name,name)));
    subject.value = before ? before.subject : initialSubject;
    if (!day || !Number.isFinite(dayStart(day)) || day>todayKey()) day=todayKey();
    followClock = !before && day===todayKey();
    const elapsed = Date.now()-dayStart(day);
    const available = elapsed < minute ? Math.max(1,wholeSecond(elapsed))*1000 : Math.floor(elapsed/minute)*minute;
    const duration = before ? before.duration : Math.min(25*minute,available);
    setLength(duration);
    if (followClock) suggestStart(duration);
    else setStart(before ? before.start : new Date(day+'T09:00:00').getTime());
    refresh();
    dialog.showModal();
    dialog.scrollTop = 0;
    subject.focus({preventScroll:true});
    subject.select();
  }

  form.oninput = e => {
    if (e.target===date || e.target===time) followClock=false;
    if (e.target===hours || e.target===minutes || e.target===seconds) suggestStart(getLength().duration);
    refresh();
  };
  for (const button of presets) button.onclick = () => {
    const ms = Number(button.dataset.minutes)*minute;
    setLength(ms);
    suggestStart(ms);
    refresh();
  };
  find('#recordCancel').onclick = find('#recordClose').onclick = () => dialog.close();
  form.onsubmit = e => {
    e.preventDefault();
    if (saving || !dialog.open) return;
    submitted = true;
    const {issue,name,start,duration} = refresh();
    if (issue) {
      issue.field.focus();
      return;
    }
    if (before && before.start===start && before.duration===duration && before.subject===name) {
      dialog.close();
      return;
    }
    const next = before ? {...before} : {id:globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2)};
    if (!before || start!==before.start || duration!==before.duration) next.end=start+duration;
    Object.assign(next,{start,duration,subject:name});
    saving = true;
    try {
      const result = api.onCommit(before,next);
      if (result===true) return dialog.close();
      error.textContent = typeof result==='string' && result || '未能保存，请核对记录后重试。';
    } catch {
      error.textContent = '保存失败，请检查浏览器存储空间后重试。';
    } finally {
      saving = false;
    }
    error.hidden = false;
  };
  const api = {open, onCommit:null};
  return api;
})();
