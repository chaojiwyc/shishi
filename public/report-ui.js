'use strict';

// 仅扩展统计页的显示与导航，日期与学习数据仍由主应用维护。
(() => {
  const stats = document.getElementById('stats');
  if (!stats) return;
  const el = selector => stats.querySelector(selector);
  const grid = el('#heatGrid');
  const trend = el('#trend');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const scrollToReport = () => stats.scrollIntoView({block: 'start', behavior: reduced.matches ? 'auto' : 'smooth'});

  // 将颜色和区间组合在一起，窄屏换行时也能对齐。
  const scale = el('.scale');
  scale.replaceChildren();
  ['0', '<1h', '1–3h', '3–5h', '5–8h', '≥8h'].forEach((text, i) => {
    const pair = document.createElement('span');
    const swatch = document.createElement('i');
    swatch.dataset.level = i;
    pair.append(swatch, text);
    scale.append(pair);
  });
  el('.heat-help').textContent = '点月份看整月，点方格看当天 · 凌晨 4 点换日';

  // 切换年份时原应用会重建热力图，只在月份标签创建后补一次入口。
  function addMonths() {
    const year = grid.dataset.year;
    grid.querySelectorAll('span.month').forEach((label, i) => {
      const month = year + '-' + String(i + 1).padStart(2, '0');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'month';
      button.style.cssText = label.style.cssText;
      button.textContent = label.textContent;
      button.dataset.month = month;
      button.disabled = month > todayKey().slice(0,7);
      button.title = '查看 ' + year + ' 年 ' + label.textContent + ' 的学习统计';
      button.setAttribute('aria-label',button.title);
      label.replaceWith(button);
    });
  }

  function chooseDate(mode, day) {
    if (day > todayKey() || day < '1900-01-01') return;
    period = mode;
    anchor = day === todayKey() ? '' : day;
    heatFocus = '';
    el('#historyMode').value = 'period';
    setDates();
    scrollToReport();
  }

  addMonths();
  new MutationObserver(changes => {
    if (changes.some(change => [...change.addedNodes].some(node => node.matches?.('span.month')))) addMonths();
    if (changes.some(change => change.type === 'attributes')) {
      const current = todayKey().slice(0,7);
      grid.querySelectorAll('button.month').forEach(btn => btn.disabled = btn.dataset.month > current);
    }
  }).observe(grid, {childList:true, attributes:true, attributeFilter:['data-chosen']});
  grid.addEventListener('click', e => {
    const month = e.target.dataset.month;
    if (month) chooseDate('month', month + '-01');
  });

  // 计时中原始柱图每秒更新。保留一层固定的导航按钮，键盘焦点不会随柱图刷新丢失。
  const plot = document.createElement('div');
  plot.className = 'week-plot';
  trend.before(plot);
  plot.append(trend);
  const controls = document.createElement('div');
  controls.className = 'week-controls';
  plot.append(controls);
  const buttons = Array.from({length:7}, (_,i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.onclick = () => chooseDate('day',shiftDay(dateRange().to, i-6));
    controls.append(btn);
    return btn;
  });
  function labelWeek() {
    Array.from(trend.children).forEach((bar, i) => {
      const button = buttons[i];
      if (!button || button.title === bar.title) return;
      button.title = bar.title;
      button.setAttribute('aria-label','查看当天统计，' + bar.title);
      button.disabled = bar.title.slice(0,10) < '1900-01-01';
    });
  }
  labelWeek();
  new MutationObserver(labelWeek).observe(trend,{childList:true});
})();

