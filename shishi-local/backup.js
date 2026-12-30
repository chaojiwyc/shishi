'use strict';

function downloadFile(blob,name) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

function updateReminder() {
  const days = data.reminderDays;
  $('#remindEvery').value = String(days);
  $('#backupInfo').textContent = (data.lastBackup ? '最近导出备份于 '+new Date(data.lastBackup).toLocaleString('zh-CN') : '还没有导出过备份') +
    (days ? ' · 到期后打开本站时提醒' : ' · 已关闭提醒');
  const due = (data.lastBackup || data.backupSince) + days*86400000;
  $('#reminder').hidden = !days || Date.now()<due || Date.now()<data.remindAfter;
  $('#reminderText').textContent = '记得备份学习数据，清除浏览器数据后可以用备份恢复。';
}

// 计划关联单列保存，让要求固定字段的旧版和云端仍能读取原始记录。
function backupSnapshot(model,live=true) {
  const now=Date.now();
  const t=live ? T : model.timer;
  const timer={...stoppedTimer('stopwatch','work'),workMs:T.workMs,breakMs:T.breakMs,subject:'',...t};
  if (live) timer.subject=currentSubject();
  const elapsed=live ? liveElapsed() : (timer.running ? (timer.elapsedAtSave ?? Math.max(0,timer.savedAt-timer.startedAt)) : 0);
  timer.accumulated+=elapsed||0;
  if (timer.mode==='pomodoro') timer.accumulated=Math.min(timer.accumulated,timer.phaseTotal);
  Object.assign(timer,{startedAt:null,running:false,savedAt:now,elapsedAtSave:0});
  const sessionPlanLinks=[];
  const sessions=model.sessions.map(({planId,...row})=>{
    if(planId!=null) sessionPlanLinks.push([row.id,planId]);
    return row;
  });
  return {type:'study-supervisor',version:1,createdAt:now,
    data:{...model,sessions,sessionPlanLinks,timer,lastBackup:now,remindAfter:0}};
}

function backupNow() {
  StudyGuard.check();
  const snapshot=backupSnapshot(data);
  const now=snapshot.createdAt;
  downloadFile(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}),'拾时备份-'+calendarTodayKey()+'.json');
  data.lastBackup=now;
  data.remindAfter=0;
  saveData();
  updateReminder();
  $('#backupStatus').textContent='已请求下载，请确认 JSON 备份已保存。';
}

// 只接受本站备份的数据结构。不把来自文件的任意字段赋给运行中的计时器。
function readBackup(text) {
  const file=JSON.parse(text.replace(/^\uFEFF/,''));
  const bad=()=>{throw new Error('备份文件不完整或格式不受支持。');};
  const positive=n=>Number.isFinite(n)&&n>0;
  const time=n=>Number.isSafeInteger(n)&&positive(n)&&n<253402214400000;
  const str=v=>typeof v==='string';
  const key=k=>str(k)&&/^\d{4}-\d\d-\d\d$/.test(k)&&Number.isFinite(Date.parse(k))&&shiftDay(k,0)===k;
  const id=n=>str(n)&&n.trim().length>0||Number.isSafeInteger(n);
  const validRows=(a,valid)=>Array.isArray(a)&&a.every(x=>x&&valid(x));
  const distinct=a=>new Set(a.map(x=>String(x.id))).size===a.length;
  if(file?.type!=='study-supervisor'||file.version!==1||!time(file.createdAt)||!file.data) bad();
  const d=file.data;
  if (!validRows(d.sessions,s=>id(s.id)&&str(s.subject)&&time(s.start)&&time(s.end)&&s.end>=s.start&&Number.isSafeInteger(s.duration)&&positive(s.duration)&&s.duration<=s.end) ||
      !distinct(d.sessions) || !validRows(d.tasks,t=>id(t.id)&&str(t.text)&&(t.date===null||key(t.date))&&
      ['low','med','high'].includes(t.priority)&&typeof t.done==='boolean'&&time(t.createdAt)) || !distinct(d.tasks) ||
      !Number.isInteger(d.goal)||d.goal<1||!Array.isArray(d.subjects)||!d.subjects.every(str)||
      !(d.examDate===null||key(d.examDate))||![0,7,14,30].includes(d.reminderDays)||
      !validRows(d.subjectSettings,s=>str(s.name)&&str(s.color)&&/^#[a-f\d]{6}$/i.test(s.color)&&Number.isInteger(s.minutes)&&s.minutes>=0&&s.minutes<=1440)||
      !validRows(d.quotePool,q=>str(q.text))||!(d.todayQuote===null||key(d.todayQuote?.date)&&str(d.todayQuote.text))) bad();
  // Version 1 exports before customizable countdowns only contained examDate.
  const countdownName=d.countdownName===undefined?'考研':d.countdownName;
  const countdownVisible=d.countdownVisible===undefined?true:d.countdownVisible;
  if(!str(countdownName) || !countdownName || countdownName!==countdownName.trim() ||
     countdownName.length>24 || /[\u0000-\u001f\u007f]/u.test(countdownName) ||
     countdownName.endsWith('倒计时') || typeof countdownVisible!=='boolean' ||
     (d.examDate===null && countdownName!=='考研')) bad();
  const t=d.timer;
  if (!t||!['stopwatch','pomodoro'].includes(t.mode)||!['work','break'].includes(t.phase)||
      !str(t.subject)||!positive(t.workMs)||!positive(t.breakMs)||!positive(t.phaseTotal)||
      !Number.isSafeInteger(t.accumulated)||t.accumulated<0||t.accumulated>file.createdAt||
      (t.sessionStart!=null&&!time(t.sessionStart))) bad();
  const timer={mode:t.mode,phase:t.phase,phaseTotal:t.phaseTotal,accumulated:t.accumulated,workMs:t.workMs,
    breakMs:t.breakMs,subject:t.subject,sessionStart:t.sessionStart||file.createdAt-t.accumulated,
    savedAt:file.createdAt,startedAt:null,running:false};
  if(timer.mode==='pomodoro') timer.accumulated=Math.min(timer.accumulated,timer.phaseTotal);
  const info=t.pauseInfo;
  if (id(t.recordId) && !d.sessions.some(s=>String(s.id)===String(t.recordId)) &&
      info?.id===t.recordId && ['gap','lock','sleep'].includes(info.kind) &&
      time(info.at) && Number.isSafeInteger(info.gap) && info.gap>=0 && info.gap<=file.createdAt-info.at) {
    timer.recordId=t.recordId;
    timer.pauseInfo={id:t.recordId,kind:info.kind,at:info.at,gap:info.gap};
  }
  const planIds=new Set(d.tasks.map(t=>String(t.id)));
  if(timer.accumulated>0 && timer.phase==='work' && id(t.planId) && planIds.has(String(t.planId))) timer.planId=t.planId;
  if(d.sessionPlanLinks!==undefined) {
    if(!Array.isArray(d.sessionPlanLinks)) bad();
    const rows=new Map(d.sessions.map(row=>[String(row.id),row]));
    for(const pair of d.sessionPlanLinks) {
      if(!Array.isArray(pair)||pair.length!==2||!pair.every(id)) bad();
      const row=rows.get(String(pair[0]));
      if(row && planIds.has(String(pair[1]))) row.planId=pair[1];
    }
  }
  return {...defaultData(),timer,examDate:d.examDate,countdownName,countdownVisible,goal:d.goal,subjects:d.subjects,
    subjectSettings:d.subjectSettings,sessions:d.sessions,tasks:d.tasks,reminderDays:d.reminderDays,
    quotePool:d.quotePool,todayQuote:d.todayQuote,quoteUpdatedAt:Number(d.quoteUpdatedAt)||0,lastBackup:file.createdAt};
}

// 使用内联文本单元格，科目和任务均按原文保存，Excel 不会将其作为公式执行。
function makeSheet(rows) {
  const xml=s=>escapeHtml(String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,''));
  const widths=rows[0].map((_,i)=>Math.min(48,Math.max(14,...rows.slice(0,500).map(r=>String(r[i]).length*2+3))));
  const cols=widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('');
  const body=rows.map((row,i)=>'<row r="'+(i+1)+'" ht="22" customHeight="1">'+row.map((v,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    const attr=' r="'+ref+'" s="'+(i===0?1:i%2?2:0)+'"';
    return typeof v==='number' ? '<c'+attr+'><v>'+v+'</v></c>' :
      '<c'+attr+' t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
  }).join('')+'</row>').join('');
  const last=String.fromCharCode(64+widths.length)+rows.length;
  return '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:'+last+
    '"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+
    cols+'</cols><sheetData>'+body+'</sheetData><autoFilter ref="A1:'+last+'"/></worksheet>';
}

function reportTables() {
  const sessions=[...data.sessions].sort((a,b)=>a.start-b.start);
  const days=new Map(),subjects=new Map();
  const minutes=ms=>Number((ms/60000).toFixed(2));
  const details=[['学习日','科目','开始日期','开始时间','学习时长','时长（分钟）','关联计划']];
  const plans=new Map(data.tasks.map(t=>[String(t.id),t.text]));
  const spent=new Map();
  for(const s of sessions){
    const day=studyDayKey(s.start), name=s.subject||'未分类';
    if(!days.has(day)) days.set(day,{total:0,count:0,names:new Set()});
    if(!subjects.has(name)) subjects.set(name,{total:0,count:0,days:new Set()});
    const d=days.get(day),item=subjects.get(name);
    d.total+=s.duration; d.count++; d.names.add(name);
    item.total+=s.duration; item.count++; item.days.add(day);
    const key=s.planId==null?null:String(s.planId);
    if(key!==null) spent.set(key,(spent.get(key)||0)+s.duration);
    details.push([day,name,calendarDayKey(s.start),new Date(s.start).toTimeString().slice(0,8),pieTime(s.duration),minutes(s.duration),plans.get(key)||'']);
  }
  const daily=[['学习日','专注次数','科目数','总时长','时长（分钟）']];
  for(const [day,d] of days) daily.push([day,d.count,d.names.size,pieTime(d.total),minutes(d.total)]);
  const bySubject=[['科目','学习天数','专注次数','总时长','时长（分钟）','当前每日目标（分钟）']];
  for(const s of data.subjectSettings) if (!subjects.has(s.name)) subjects.set(s.name,{total:0,count:0,days:new Set()});
  for(const [name,d] of subjects) bySubject.push([name,d.days.size,d.count,pieTime(d.total),minutes(d.total),data.subjectSettings.find(s=>s.name===name)?.minutes||0]);
  const tasks=[['计划日期','计划内容','优先级','完成状态','已记录（分钟）'],...data.tasks.map(t=>[t.date||'',t.text,({high:'高',med:'中',low:'低'})[t.priority],t.done?'已完成':'待完成',minutes(spent.get(String(t.id))||0)])];
  return {'每日汇总':daily,'科目汇总':bySubject,'学习明细':details,'学习计划':tasks};
}

async function exportWorkbook() {
  const zip=new JSZip(), tables=Object.entries(reportTables());
  const base='http://schemas.openxmlformats.org/';
  const rel=base+'officeDocument/2006/relationships';
  const root='<Relationships xmlns="'+base+'package/2006/relationships">';
  const main=base+'spreadsheetml/2006/main';
  const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const edge=(id,type,path)=>'<Relationship Id="rId'+id+'" Type="'+rel+'/'+type+'" Target="'+path+'"/>';
  const part=(path,type)=>'<Override PartName="/xl/'+path+'" ContentType="'+mime+type+'+xml"/>';
  let sheets='', relations='',parts='';
  tables.forEach(([name,rows],i)=>{
    const id=i+1,path='worksheets/sheet'+id+'.xml';
    zip.file('xl/'+path,makeSheet(rows));
    sheets+='<sheet name="'+name+'" sheetId="'+id+'" r:id="rId'+id+'"/>';
    relations+=edge(id,'worksheet',path);
    parts+=part(path,'worksheet');
  });
  zip.file('[Content_Types].xml','<Types xmlns="'+base+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+part('workbook.xml','sheet.main')+part('styles.xml','styles')+parts+'</Types>');
  zip.file('_rels/.rels',root+edge(1,'officeDocument','xl/workbook.xml')+'</Relationships>');
  zip.file('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+sheets+'</sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels',root+relations+edge(tables.length+1,'styles','styles.xml')+'</Relationships>');
  zip.file('xl/styles.xml','<styleSheet xmlns="'+main+'">'+
    '<fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Microsoft YaHei"/></font></fonts>'+
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF11685F"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDF6F3"/></patternFill></fill></fills>'+
    '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="3"><xf xfId="0" numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf xfId="0" numFmtId="0" fontId="1" fillId="2" borderId="0" applyFill="1" applyFont="1"/><xf xfId="0" numFmtId="0" fontId="0" fillId="3" borderId="0" applyFill="1"/></cellXfs>'+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  downloadFile(await zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:mime+'sheet'}),'拾时学习报表-'+calendarTodayKey()+'.xlsx');
}

function setupBackup() {
  const status=$('#backupStatus');
  document.querySelectorAll('[data-backup]').forEach(btn=>btn.onclick=backupNow);
  $('#remindEvery').onchange=e=>{data.reminderDays=Number(e.target.value);saveData();updateReminder();};
  $('#later').onclick=()=>{data.remindAfter=Date.now()+86400000;saveData();updateReminder();};
  setInterval(updateReminder,60000);
  $('#workbook').onclick=async e=>{
    const btn=e.currentTarget;
    btn.disabled=true;
    try {await exportWorkbook(); status.textContent='已请求下载 Excel 学习报表。';}
    catch {status.textContent='报表生成失败，请检查 JSZip 文件是否完整。';}
    finally {btn.disabled=false;}
  };
  $('#restoreBtn').onclick=()=>$('#backupFile').click();
  let pending;
  const dialog=$('#replaceDialog');
  dialog.onclose=()=>{pending=null;};
  $('#backupFile').onchange=async e=>{
    if (T.running || T.accumulated) {
      status.textContent='还有未结束的计时，请先处理本次计时，再恢复备份。';
      e.target.value='';
      return;
    }
    const file=e.target.files[0];
    if(!file) return;
    e.target.value='';
    try {
      pending=readBackup(await file.text());
      $('#replaceInfo').textContent=new Date(pending.lastBackup).toLocaleString('zh-CN')+' · '+pending.sessions.length+' 条记录 · '+pending.tasks.length+' 项计划 · 累计 '+pieTime(sumDuration(pending.sessions));
      status.textContent='';
      dialog.showModal();
    } catch {
      status.textContent='无法读取该备份，请选择拾时导出的有效 JSON 文件。现有数据未更改。';
    }
  };
  $('#confirmRestore').onclick=()=>{
    if (!pending || T.running || T.accumulated) return;
    try {
      Notebook.write(pending);
    } catch {
      $('#replaceInfo').textContent='浏览器可用空间不足，原数据保持不变。';
      return;
    }
    T.running=false;
    data=pending;
    location.reload();
  };
}
