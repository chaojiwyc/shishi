'use strict';

// 按学习日起点排列。单日只展示各次开始时间和净时长，不把休息算作学习。
globalThis.StudyRhythm = (() => {
  const hour = 3600000;
  const wrap=$('#rhythm'), plot=$('#rhythmPlot'), detail=$('#rhythmDetail');
  const at=i=>pad2((i+DAY_START_HOUR)%24)+':00';
  const time=stamp=>new Date(stamp).toTimeString().slice(0,5);
  const ticks=Array.from({length:7},(_,n)=>'<span>'+at(n*4)+'</span>').join('');
  let key='', hint='', picked=null;
  function read(button) {
    detail.textContent=button?.getAttribute('aria-label')||hint;
  }
  plot.addEventListener('pointerover',e=>read(e.target.closest('button')||picked));
  plot.addEventListener('pointerleave',()=>read(picked));
  plot.addEventListener('focusin',e=>read(e.target));
  plot.addEventListener('focusout',()=>read(picked));
  plot.addEventListener('click',e=>{
    const btn=e.target.closest('button');
    if(!btn) return;
    if (picked) picked.setAttribute('aria-pressed','false');
    picked=btn===picked?null:btn;
    picked?.setAttribute('aria-pressed','true');
    read(picked);
  });
  function bars(rows) {
    const hours=Array.from({length:24},()=>({ms:0,n:0}));
    for (const row of rows) {
      const i=(new Date(row.start).getHours()+24-DAY_START_HOUR)%24;
      hours[i].ms+=row.duration;
      hours[i].n++;
    }
    const peak=Math.max(...hours.map(bin=>bin.ms));
    const best=hours.findIndex(bin=>bin.ms===peak);
    $('#rhythmSummary').textContent=at(best)+' – '+at(best+1)+' 开始的专注累计最长';
    hint='按开始时间汇总每次学习的净时长，可点柱形查看。';
    plot.className='period-rhythm';
    return hours.map(({n,ms},i)=>({
      label:at(i)+' – '+at(i+1)+' 开始　·　'+n+' 次　·　'+pieTime(ms),
      style:'--bar:'+(ms?Math.max(5,ms/peak*100):0)+'%;',
      className:ms===peak?'peak':'',
      disabled:!n
    }));
  }
  function sessions(rows) {
    const ordered=[...rows].sort((a,b)=>a.start-b.start);
    const bounds=[];
    let clipped=false, longest=0;
    const list=ordered.map(row=>{
      const day=new Date(row.start);
      const minute=((day.getHours()+24-DAY_START_HOUR)%24)*60+day.getMinutes()+day.getSeconds()/60;
      const start=minute/1440;
      const width=Math.min(1-start,row.duration/(hour*24));
      if (start+row.duration/(hour*24)>1) clipped=true;
      longest=Math.max(row.duration,longest);
      let lane=bounds.findIndex(end=>end<=start);
      if(lane<0) lane=bounds.length;
      bounds[lane]=start+Math.max(width,.009);
      return {
        label:time(row.start)+' 开始　·　'+(row.subject||'未分类')+'　·　'+pieTime(row.duration)+(row.live?'（未保存）':''),
        style:'--x:'+start*100+'%;--span:'+width*100+'%;--lane:'+lane+';--session:'+subjectColor(row.subject||'未分类'),
        className:row.live?'rhythm-live':''
      };
    });
    plot.style.setProperty('--rows',bounds.length);
    $('#rhythmSummary').textContent='首次开始 '+time(ordered[0].start)+'　·　单次最长 '+briefTime(longest);
    hint=clipped?'超过次日 04:00 的部分未展开，统计保留完整时长。':'色块从开始时刻起，按净学习时长绘制。点色块看详情。';
    plot.className='day-rhythm';
    return list;
  }
  function draw(rows,from,to) {
    wrap.hidden=!rows.length;
    if (!rows.length) {key='';return;}
    const day=period==='day';
    $('#rhythmTitle').textContent=day?'专注时间轴':'学习开始时段';
    const entries=day?sessions(rows):bars(rows);
    // 计时中复用相同的按钮，保留焦点与当前选中。
    const next=[period,from,to,entries.length].join('/');
    if (next!==key) {
      key=next;picked=null;
      plot.innerHTML='<div class="rhythm-band">'+entries.map(()=>'<button type="button" aria-pressed="false"><i></i></button>').join('')+
        '</div><div class="rhythm-axis" aria-hidden="true">'+ticks+'</div>';
    }
    const buttons=plot.querySelectorAll('button');
    entries.forEach((entry,i)=>{
      const button=buttons[i];
      button.disabled=!!entry.disabled;
      button.setAttribute('aria-label',entry.label);
      button.className=entry.className;
      button.style.cssText=entry.style;
    });
    const current=plot.querySelector('button:focus-visible,button:hover:enabled');
    read(current||picked);
  }
  return {draw};
})();
