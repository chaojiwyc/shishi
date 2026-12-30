'use strict';

// 科目颜色只依赖名称或用户选定的色值，切换统计区间不会改变。
const fixedColors = new Map([
  ['数学','#10776d'],['英语','#517fbe'],['政治','#de9136'],['专业课','#8d70b9'],
  ['错题复盘','#d96561'],['未分类','#819892']
]);
function subjectColor(name) {
  const custom = data.subjectSettings.find(s => s.name === name);
  if (custom) return custom.color;
  if (fixedColors.has(name)) return fixedColors.get(name);
  let hash = 0;
  for (const c of name) hash = (Math.imul(hash,31)+c.codePointAt(0)) >>> 0;
  const hue = (hash*137.508)%360 / 60;
  return '#' + [0,4,2].map(n=>{
    const k=(n+hue)%6;
    return Math.round(132-65*Math.max(-1,Math.min(k-3,9-k,1))).toString(16).padStart(2,'0');
  }).join('');
}

function openSubjectSettings() {
  $('#editorRows').replaceChildren();
  $('#newSubject').value = '';
  const names = new Set([...data.subjects,...data.subjectSettings.map(s=>s.name),...data.sessions.map(s=>s.subject)]);
  if ($('#subjectInput').value.trim()) names.add(currentSubject());
  if (!names.size) for (const key of ['数学','英语','政治','专业课']) names.add(key);
  for (const name of names) insertSubject(name);
  showGoalSum();
  $('#subjectsDialog').showModal();
}

function insertSubject(name) {
  const row = document.createElement('div');
  row.className = 'subject-editor';
  const saved = data.subjectSettings.find(s=>s.name===name);
  row.dataset.name = name;
  row.innerHTML = '<input type="color"><span></span><input type="number" min="0" max="1440" step="1" placeholder="0">';
  row.querySelector('span').textContent = name;
  const [color,goal] = row.querySelectorAll('input');
  color.value = subjectColor(name);
  color.setAttribute('aria-label',name+'颜色');
  goal.value = saved?.minutes || '';
  goal.setAttribute('aria-label',name+'每日目标分钟数');
  $('#editorRows').append(row);
  return row;
}
function editorValues() {
  return Array.from($('#editorRows').children,row=>({
    name:row.dataset.name,
    color:row.querySelector('input[type=color]').value,
    minutes:Number(row.querySelector('input[type=number]').value)
  }));
}
function showGoalSum() {
  const total = editorValues().reduce((sum,item)=>sum+item.minutes,0);
  $('#goalSum').textContent = '各科合计 '+total+' 分钟 · 每日总目标 '+data.goal+' 分钟（独立设置）';
}
function addSubjectRow() {
  const input = $('#newSubject');
  const name = input.value.trim();
  if (!name) return input.focus();
  const row = Array.from($('#editorRows').children).find(r=>r.dataset.name===name) || insertSubject(name);
  input.value = '';
  row.querySelector('input[type=number]').focus();
}
function renderSubjectGoals(sessions) {
  const done = new Map(groupSubjects(sessions));
  const box = $('#subjectGoals');
  const markup = data.subjectSettings.filter(s=>s.minutes>0).map(({name,color,minutes})=>{
    const ms = done.get(name)||0;
    const pct = goalPercent(ms,minutes*60000);
    return '<div class="mini-goal" style="--swatch:'+color+';--pct:'+Math.min(100,pct)+'%"><strong>'+
      escapeHtml(name)+'</strong><span>'+briefTime(ms)+' / '+briefTime(minutes*60000)+'</span><b>'+
      (pct>=100?'✓ ':'')+pct+'%</b></div>';
  }).join('');
  if (box.cached !== markup) {
    box.innerHTML = markup;
    box.cached = markup;
  }
}

let lastGoalCheck;
function checkGoal() {
  const key = todayKey()+'-'+data.goal;
  const reached = data.goal>0 && durationSince(startOfToday()) >= data.goal*60000;
  if (lastGoalCheck?.key===key && !lastGoalCheck.reached && reached) {
    const note = $('#milestone');
    note.textContent = '✓  今日学习目标已达成！';
    note.classList.add('achieved');
    setTimeout(()=>note.classList.remove('achieved'),3400);
  }
  lastGoalCheck = {key,reached};
}

function animateSlices(chart,slices) {
  const paths = chart.querySelectorAll('.pie-slice path');
  const old = chart.lastSlices;
  const compatible = old && slices.length===old.length && slices.every((s,i)=>old[i].name===s.name);
  chart.lastSlices = slices;
  cancelAnimationFrame(chart.frame);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animate = !reduced && (!old || (compatible && slices.some((s,i)=>Math.abs(old[i].end-s.end)>.001)));
  const begin = performance.now();
  function paint(now) {
    const t = animate ? Math.min(1,Math.max(0,(now-begin)/(old?280:600))) : 1;
    const k = 1-(1-t)**3;
    paths.forEach((p,i)=>{
      const {start,end}=slices[i];
      const before = compatible ? old[i] : {start:0,end:0};
      const a = before.start+(start-before.start)*k;
      const b = before.end+(end-before.end)*k;
      p.setAttribute('d', t===1 ? pieShape(start,end) : b>a ? pieShape(a,b) : '');
    });
    if (t<1) chart.frame=requestAnimationFrame(paint);
  }
  paint(begin);
}
function syncHighlight(card) {
  for (const el of card.querySelectorAll('[data-index]')) {
    el.classList.toggle('linked',el.dataset.index===card.dataset.active);
  }
}
function linkSlices(card) {
  function highlight(target) {
    const item = target?.closest?.('[data-index]');
    const index = item && card.contains(item) ? item.dataset.index : '';
    if (index === card.dataset.active) return;
    card.dataset.active = index;
    syncHighlight(card);
    if (index && item.classList.contains('pie-slice')) {
      const list = card.querySelector('.pie-list');
      const row = list.children[Number(index)];
      const delta = row.getBoundingClientRect().top-list.getBoundingClientRect().top;
      if (delta < 0 || delta+row.offsetHeight > list.clientHeight) list.scrollTop+=delta;
    }
  }
  card.addEventListener('pointerover',e=>highlight(e.target));
  card.addEventListener('pointerleave',()=>highlight(null));
}

// 一列代表一周，周一在最上方。保留原有日期按钮，计时刷新不会移动焦点。
let heatYear = Number(todayKey().slice(0,4));
let heatFocus = '';
let heatTotals = new Map();
let heatScope = '';
// 科目选项来自全部学习年份，切换年份不重置选择。筛选只作用于热力图。
function heatFilterValue(rows) {
  const field = $('#heatSubject'), holder = $('#heatFilter');
  const names = [...new Set(rows.map(s=>s.subject||'未分类'))];
  const signature = JSON.stringify(names);
  if (field.dataset.names!==signature) {
    const previous = field.value;
    field.dataset.names = signature;
    names.sort((a,b)=>a.localeCompare(b,'zh-CN'));
    field.replaceChildren(new Option('全部科目',''),...names.map(name=>new Option(name,name)));
    if (names.includes(previous)) field.value=previous;
    holder.hidden = !names.length;
  }
  const value = field.value;
  holder.classList.toggle('filtered',!!value);
  holder.style.setProperty('--subject-color',value ? subjectColor(value) : 'transparent');
  field.title = value || '全部科目';
  return value;
}
function heatDetail(day) {
  const value = heatTotals.get(day) || 0;
  const text = day.replaceAll('-','.')+'　'+(value ? pieTime(value) : '暂无学习记录');
  if ($('#heatDetail').textContent!==text) $('#heatDetail').textContent=text;
}
function heatStructure(year) {
  const grid = $('#heatGrid');
  const jan = year+'-01-01';
  const offset = (new Date(jan).getUTCDay()+6)%7;
  const count = dayCount(jan,year+'-12-31');
  const columns = Math.ceil((count+offset)/7);
  grid.style.setProperty('--weeks',columns);
  let html = ['一','三','五','日'].map((day,i)=>
    '<span class="weekday" style="grid-row:'+(i*2+2)+';grid-column:1">周'+day+'</span>').join('');
  for (let i=0;i<count;i++) {
    const key = shiftDay(jan,i);
    const col = Math.floor((i+offset)/7)+2;
    const row = (i+offset)%7+2;
    if (key.endsWith('-01')) html+='<span class="month" style="grid-row:1;grid-column:'+col+' / span 2">'+Number(key.slice(5,7))+'月</span>';
    html+='<button class="heat-cell" data-day="'+key+'" style="grid-row:'+row+';grid-column:'+col+'"></button>';
  }
  grid.innerHTML = html;
  grid.dataset.year = year;
}
function renderHeat(rows) {
  const today = todayKey();
  const currentYear = Number(today.slice(0,4));
  const grid = $('#heatGrid');
  const subject = heatFilterValue(rows);
  const changed = heatScope!==subject;
  if (changed) {
    heatScope=subject;
    heatFocus='';
    grid.setAttribute('aria-label',(subject||'全部科目')+'全年每日学习时长');
    $('.heat-help').textContent=subject ?
      '筛选仅用于热力图。点月份或日期可查看全部科目的统计。' :
      '点月份看整月，点方格看当天 · 凌晨 4 点换日';
  }
  const rebuild = Number(grid.dataset.year)!==heatYear;
  if (rebuild) heatStructure(heatYear);
  $('#yearBack').disabled = heatYear<=1900;
  $('#yearNext').disabled = heatYear>=currentYear;
  $('#heatYear').textContent = heatYear+' 年';
  const end = heatYear===currentYear ? today : heatYear+'-12-31';
  const totals = new Map();
  for (const {day,duration,subject:name} of rows) {
    if (subject && (name||'未分类')!==subject) continue;
    if (day.startsWith(heatYear+'-') && day<=end) totals.set(day,(totals.get(day)||0)+duration);
  }
  heatTotals = totals;
  let longest=0, streak=0, total=0;
  for (const cell of grid.querySelectorAll('.heat-cell')) {
    const day = cell.dataset.day;
    const ms = totals.get(day)||0;
    total+=ms;
    streak = ms ? streak+1 : 0;
    longest = Math.max(longest,streak);
    const h=ms/3600000;
    const level = !ms?0:h<1?1:h<3?2:h<5?3:h<8?4:5;
    const selected = period==='day' && day===(anchor||today);
    cell.classList.toggle('picked',selected);
    if (!changed && cell.value===String(ms) && cell.disabled===(day>today)) continue;
    cell.disabled = day>today;
    cell.value=String(ms);
    cell.dataset.level = level;
    cell.title=day+' · '+(subject ? subject+' · ' : '')+(cell.disabled?'未到日期':ms?pieTime(ms):'暂无学习记录');
    cell.setAttribute('aria-label',cell.title);
  }
  const summary='学习 <b>'+totals.size+'</b> 天　累计 <b>'+briefTime(total)+'</b>　最长连续 <b>'+longest+'</b> 天';
  if ($('#heatSummary').innerHTML!==summary) $('#heatSummary').innerHTML=summary;
  const selected = period==='day' && (anchor||today).startsWith(heatYear+'-') ? anchor||today : end;
  heatDetail(heatFocus || selected);
  const size=grid.parentNode.clientWidth;
  if (rebuild || grid.dataset.chosen !== selected || grid.dataset.size!==String(size)) {
    grid.dataset.chosen=selected;
    grid.dataset.size=String(size);
    for (const tile of grid.querySelectorAll('.heat-cell')) tile.tabIndex=-1;
    const cell = grid.querySelector('[data-day="'+selected+'"]');
    cell.tabIndex=0;
    grid.parentNode.scrollLeft = cell.offsetLeft-size/2;
  }
}

function setupGrowth() {
  $('#openSubjects').onclick=()=>openSubjectSettings();
  $('#editorRows').oninput=showGoalSum;
  $('#addSubject').onclick=addSubjectRow;
  $('#newSubject').onkeydown=e=>{if(e.key==='Enter' && !e.isComposing){e.preventDefault();addSubjectRow();}};
  $('#subjectsForm').onsubmit=e=>{
    e.preventDefault();
    if ($('#newSubject').value.trim()) addSubjectRow();
    data.subjectSettings=editorValues();
    data.subjects=[...new Set([...data.subjects,...data.subjectSettings.map(s=>s.name)])];
    saveData();
    $('#subjectsDialog').close();
    renderAll();
  };
  document.querySelectorAll('[data-close]').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close());
  document.querySelectorAll('.today-analysis,.daily-card').forEach(linkSlices);
  function changeYear(year) {
    heatYear = year;
    heatFocus = '';
    renderReport();
  }
  $('#yearBack').onclick=()=>changeYear(heatYear-1);
  $('#yearNext').onclick=()=>changeYear(heatYear+1);
  $('#thisYear').onclick=()=>changeYear(Number(todayKey().slice(0,4)));
  $('#heatSubject').onchange=()=>renderReport();
  const grid = $('#heatGrid');
  grid.onkeydown=e=>{
    const delta=({ArrowUp:-1,ArrowDown:1,ArrowLeft:-7,ArrowRight:7})[e.key];
    if (!delta || !e.target.dataset.day) return;
    e.preventDefault();
    const next=grid.querySelector('[data-day="'+shiftDay(e.target.dataset.day,delta)+'"]');
    if (next && !next.disabled) {
      e.target.tabIndex=-1;
      next.tabIndex=0;
      next.focus();
    }
  };
  new ResizeObserver(()=>{
    if (!$('#stats').hidden && grid.dataset.size!==String(grid.parentNode.clientWidth)) renderReport();
  }).observe(grid.parentNode);
  grid.onpointerleave=()=>{
    heatFocus=grid.querySelector('.heat-cell:focus-visible')?.dataset.day || '';
    if(grid.dataset.chosen) heatDetail(heatFocus || grid.dataset.chosen);
  };
  const showDay=e=>{
    if (e.target.dataset.day && !e.target.disabled) {
      heatFocus=e.target.dataset.day;
      heatDetail(heatFocus);
    }
  };
  grid.addEventListener('pointerover',showDay);
  grid.addEventListener('focusin',showDay);
  grid.addEventListener('focusout',e=>{
    if (grid.contains(e.relatedTarget)) return;
    heatFocus=grid.querySelector('.heat-cell:enabled:hover')?.dataset.day || '';
    if (grid.dataset.chosen) heatDetail(heatFocus || grid.dataset.chosen);
  });
  grid.onclick=e=>{
    const day=e.target.dataset.day;
    if (!day || day>todayKey()) return;
    heatFocus = '';
    period='day';
    anchor=day===todayKey()?'':day;
    $('#historyMode').value='period';
    setDates();
    window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  };
}
