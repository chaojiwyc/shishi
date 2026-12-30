'use strict';

/* ==================== 工具函数 ==================== */
const $ = (sel) => document.querySelector(sel);
const pad2 = (n) => String(n).padStart(2, '0');
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const formatHMS = (ms) => {
  const t = Math.floor(ms / 1000);
  return `${pad2(Math.floor(t / 3600))}:${pad2(Math.floor((t % 3600) / 60))}:${pad2(t % 60)}`;
};

const formatCountdown = (ms) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
};

const formatMin = (ms) => {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} 分钟`;
  return `${Math.floor(min / 60)} 小时 ${min % 60} 分钟`;
};

const DAY_START_HOUR = 4; // 一天从凌晨 4 点开始：熬夜学习算在前一天

// 自然日（日历）日期键
const calendarDayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

// 学习日日期键：凌晨 4 点之前归入前一天
const studyDayKey = (ts) => {
  const d = new Date(ts);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  return calendarDayKey(d.getTime());
};

const todayKey = () => studyDayKey(Date.now());      // 当前学习日
const calendarTodayKey = () => calendarDayKey(Date.now());

// 当前学习日的起点（凌晨 4 点）
const startOfToday = () => {
  const d = new Date();
  d.setHours(DAY_START_HOUR, 0, 0, 0);
  if (d.getTime() > Date.now()) d.setDate(d.getDate() - 1); // 还没到 4 点：学习日从昨天 4 点开始
  return d.getTime();
};
const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, parseInt(v, 10) || lo));

/* ==================== 数据存储 ==================== */
const STORAGE_KEY = 'study-supervisor-v1';

const defaultData = () => ({
  examDate: null,
  countdownName: '考研',
  countdownVisible: true,
  subjectSettings: [],
  reminderDays: 7,
  backupSince: Date.now(),
  lastBackup: 0,
  remindAfter: 0,
  sessions: [], // { id, subject, start, end, duration }
  tasks: [],    // { id, text, date, priority, done, createdAt }
  goal: 120,          // 每日目标（分钟）
  subjects: [],       // 科目名（用于自动补全）
  timer: null,        // 计时器持久化状态
  quotePool: [],      // 在线更新的名言库（缓存）
  quoteUpdatedAt: 0,  // 名言库上次更新时间戳
  todayQuote: null,   // { date, text } 今天展示的名言
});

let data = defaultData();

function saveData() {
  return Notebook.write(data);
}

/* ==================== 名言警句 ==================== */
const QUOTES = [
  // —— 中国经典 ——
  { text: '业精于勤，荒于嬉；行成于思，毁于随。', author: '韩愈' },
  { text: '书山有路勤为径，学海无涯苦作舟。', author: '韩愈' },
  { text: '勤能补拙是良训，一分辛劳一分才。', author: '华罗庚' },
  { text: '宝剑锋从磨砺出，梅花香自苦寒来。', author: '《警世贤文》' },
  { text: '少壮不努力，老大徒伤悲。', author: '汉乐府《长歌行》' },
  { text: '天行健，君子以自强不息。', author: '《周易》' },
  { text: '不积跬步，无以至千里；不积小流，无以成江海。', author: '荀子' },
  { text: '锲而舍之，朽木不折；锲而不舍，金石可镂。', author: '荀子' },
  { text: '三更灯火五更鸡，正是男儿读书时。', author: '颜真卿' },
  { text: '黑发不知勤学早，白首方悔读书迟。', author: '颜真卿' },
  { text: '千里之行，始于足下。', author: '老子' },
  { text: '玉不琢，不成器；人不学，不知道。', author: '《礼记·学记》' },
  { text: '一寸光阴一寸金，寸金难买寸光阴。', author: '《增广贤文》' },
  { text: '读书破万卷，下笔如有神。', author: '杜甫' },
  { text: '只要功夫深，铁杵磨成针。', author: '民间谚语' },
  { text: '水滴石穿，绳锯木断。', author: '《鹤林玉露》' },
  { text: '有志者，事竟成。', author: '《后汉书》' },
  { text: '读书百遍，其义自见。', author: '三国·董遇' },
  { text: '学如逆水行舟，不进则退。', author: '《增广贤文》' },
  { text: '千淘万漉虽辛苦，吹尽狂沙始到金。', author: '刘禹锡' },
  { text: '及时当勉励，岁月不待人。', author: '陶渊明' },
  // —— 外国名言（附原文）——
  { text: '天才是 1% 的灵感加上 99% 的汗水。', original: 'Genius is one percent inspiration and ninety-nine percent perspiration.', author: '爱迪生' },
  { text: '早起的鸟儿有虫吃。', original: 'The early bird catches the worm.', author: '英语谚语' },
  { text: '学问没有捷径。', original: 'There is no royal road to learning.', author: '英语谚语' },
  { text: '有志者，事竟成。', original: 'Where there is a will, there is a way.', author: '英语谚语' },
  { text: '熟能生巧。', original: 'Practice makes perfect.', author: '英语谚语' },
  { text: '一分耕耘，一分收获。', original: 'You reap what you sow.', author: '英语谚语' },
  { text: '好的开始是成功的一半。', original: 'Well begun is half done.', author: '英语谚语' },
  { text: '今日事，今日毕。', original: 'Never put off till tomorrow what you can do today.', author: '英语谚语' },
  { text: '天才是永恒的耐心。', original: 'Genius is eternal patience.', author: '米开朗基罗' },
  { text: '精力和坚持可以征服一切。', original: 'Energy and persistence conquer all things.', author: '本杰明·富兰克林' },
  { text: '成功的秘诀，是开始行动。', original: 'The secret of getting ahead is getting started.', author: '马克·吐温' },
  { text: '成功是日复一日微小努力的积累。', original: 'Success is the sum of small efforts, repeated day in and day out.', author: '罗伯特·科利尔' },
  { text: '只要不停下脚步，慢一点也没关系。', original: 'It does not matter how slowly you go as long as you do not stop.', author: '相传孔子言' },
  { text: '知识就是力量。', original: 'Knowledge is power.', author: '弗朗西斯·培根' },
  { text: '坚持不是一场长跑，而是一场接一场的短跑。', original: 'Perseverance is not a long race; it is many short races one after the other.', author: '沃尔特·艾略特' },
  { text: '天赋不努力，赢不过努力的普通人。', original: "Hard work beats talent when talent doesn't work hard.", author: '蒂姆·诺特克' },
  { text: '成就伟大事业的唯一途径，是热爱你所做的事。', original: 'The only way to do great work is to love what you do.', author: '史蒂夫·乔布斯' },
  { text: '在你所在的地方开始，用你拥有的东西，做你能做的事。', original: 'Start where you are. Use what you have. Do what you can.', author: '亚瑟·阿什' },
  { text: '天才，就是无止境刻苦勤奋的能力。', original: 'Genius is an infinite capacity for taking pains.', author: '托马斯·卡莱尔' },
];

// 本地版沿用过去已缓存的句子和随网页附带的名言。每天轮换，无需联网。
function allQuotes() {
  return [...data.quotePool, ...QUOTES];
}

let quoteShownFor = ''; // 今天已展示过的日期，保证每天只换一次

// 按日期选一句：同一天内每次打开看到的都是同一句
function dailyQuoteIndex() {
  const now = new Date();
  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now - startOfYear) / 86400000);
  return dayOfYear % allQuotes().length;
}

function showDailyQuote() {
  const key = calendarTodayKey(); // 名言仍按自然日更换（0 点）
  if (key === quoteShownFor) return; // 今天已经展示过
  quoteShownFor = key;

  const pool = allQuotes();
  let idx;
  if (data.todayQuote && data.todayQuote.date === key) {
    idx = pool.findIndex((q) => q.text === data.todayQuote.text); // 沿用今天选过的
    if (idx < 0) idx = dailyQuoteIndex();
  } else {
    idx = dailyQuoteIndex();
    data.todayQuote = { date: key, text: pool[idx].text };
    saveData();
  }

  const q = pool[idx];
  $('#quoteText').textContent = q.original ? q.original : q.text; // 内置英文名言显示原文
  $('#quoteAuthor').textContent = q.author;

  const sub = $('#quoteSub');
  if (q.original) {
    sub.textContent = q.text; // 配一小行中文翻译
    sub.style.display = '';
  } else {
    sub.textContent = '';
    sub.style.display = 'none';
  }

  const body = $('#quoteBody');
  body.classList.remove('anim');
  void body.offsetWidth; // 重新触发淡入动画
  body.classList.add('anim');
}

/* ==================== 计时器 ==================== */
const T = {
  running: false,
  mode: 'stopwatch',
  phase: 'work',
  startedAt: null,     // 当前连续运行的起点
  sessionStart: null,  // 整次专注的起点，暂停和继续不改变学习日
  planId: null,
  recordId: null,
  accumulated: 0,
  phaseTotal: 25 * 60000,
  workMs: 25 * 60000,
  breakMs: 5 * 60000,
};
const currentSubject = () => $('#subjectInput').value.trim() || '未分类';
const timerId = () => globalThis.crypto?.randomUUID?.() || Date.now() + Math.random().toString(36).slice(2, 10);
const validTimerId = id => (typeof id === 'string' && id.length > 0) || Number.isSafeInteger(id);
const positiveTimerMs = ms => Number.isSafeInteger(ms) && ms > 0;
const phaseLimit = ms => T.mode === 'pomodoro' ? Math.min(ms, T.phaseTotal) : ms;

// 浏览器休眠期间定时回调可能停摆。真实时差补足这段时间，单调时钟防止系统时间回拨吞掉进度。
let clockBase = 0, clockStart = 0;
const timerClock = () => globalThis.performance?.now?.() ?? Date.now();
function anchorTimer(elapsed) {
  clockBase = elapsed;
  clockStart = timerClock();
}
function liveElapsed() {
  if (!T.running || T.startedAt == null) return 0;
  const elapsed = Math.max(0, Date.now() - T.startedAt, clockBase + Math.floor(timerClock() - clockStart));
  return phaseLimit(T.accumulated + elapsed) - T.accumulated;
}

function currentUnsavedMs() {
  return T.phase === 'break' ? 0 : phaseLimit(T.accumulated + liveElapsed());
}

// 更改计时状态时已检查过锁屏/休眠。周期或离开页面的存档则需在落盘前再检查。
function checkTimerGap() {
  return T.running && globalThis.StudyGuard?.check();
}
function persistTimer(transition = false) {
  if (!transition && checkTimerGap()) return;
  const previous = data.timer;
  if (T.running || T.recordId == null || T.pauseInfo?.id !== T.recordId) delete T.pauseInfo;
  data.timer = { ...T, subject: currentSubject(), savedAt: Date.now(), elapsedAtSave: liveElapsed() };
  try {
    saveData();
  } catch (error) {
    data.timer = previous;
    throw error;
  }
  document.dispatchEvent?.(new CustomEvent('shishi:timer-changed', { detail: data.timer }));
}

function changeTimer(changes) {
  const previous = { ...T };
  Object.assign(T, changes);
  try {
    persistTimer(true);
  } catch (error) {
    Object.assign(T, previous);
    throw error;
  }
}

// 直接调用会立即保存。结算时由调用方传入提交函数，把记录和已停止的计时器写在同一份快照里。
function addSession(duration, start, commit = saveData, recordId = null, planId = null) {
  if (!positiveTimerMs(duration) || !positiveTimerMs(start) || !Number.isSafeInteger(start + duration)) {
    throw new RangeError('学习记录的开始时间或时长无效');
  }
  const id = recordId ?? timerId();
  if (data.sessions.some(item => String(item.id) === String(id))) return null;
  const subject = currentSubject();
  const session = { id, subject, start, end: start + duration, duration };
  if (planId != null) session.planId = planId;
  const newSubject = subject !== '未分类' && !data.subjects.includes(subject);
  data.sessions.push(session);
  if (newSubject) data.subjects.push(subject);
  try {
    commit();
  } catch (error) {
    data.sessions.pop();
    if (newSubject) data.subjects.pop();
    throw error;
  }
  return session;
}

function stoppedTimer(mode, phase) {
  return {
    running: false, startedAt: null, accumulated: 0,
    sessionStart: null, recordId: null, planId: null,
    mode, phase, phaseTotal: phase === 'work' ? T.workMs : T.breakMs,
  };
}

// 休息不计入时长。只在持久化成功之后通知计划页，不让旧计时器和新记录共存。
function archiveTimer(total) {
  const work = T.phase === 'work';
  const phase = T.mode === 'pomodoro' && work ? 'break' : 'work';
  const stop = () => changeTimer(stoppedTimer(T.mode, phase));
  const session = work && total >= 1000
    ? addSession(total, T.sessionStart || Date.now() - total, stop, T.recordId, T.planId)
    : null;
  if (!session) stop();
  if (session) document.dispatchEvent?.(new CustomEvent('shishi:session-saved', { detail: session }));
}

// 兼容旧快照。重开超过一分钟时只恢复已确认的进度，不把关机时间算成学习。
function restoreTimer() {
  const saved = data.timer;
  if (!saved) return;
  const now = Date.now();
  T.mode = saved.mode === 'pomodoro' ? 'pomodoro' : 'stopwatch';
  T.phase = T.mode === 'pomodoro' && saved.phase === 'break' ? 'break' : 'work';
  if (positiveTimerMs(saved.workMs)) T.workMs = saved.workMs;
  if (positiveTimerMs(saved.breakMs)) T.breakMs = saved.breakMs;
  T.phaseTotal = positiveTimerMs(saved.phaseTotal) ? saved.phaseTotal : T.phase === 'work' ? T.workMs : T.breakMs;
  T.accumulated = phaseLimit(positiveTimerMs(saved.accumulated) ? saved.accumulated : 0);
  T.running = saved.running === true && positiveTimerMs(saved.startedAt);
  T.startedAt = T.running ? saved.startedAt : null;
  const savedAt = positiveTimerMs(saved.savedAt) ? saved.savedAt : T.startedAt || now;
  // 刚开始就进入休眠时，第一次心跳前的待核对间隔仍需保留。
  const active = T.running || T.accumulated > 0 || (validTimerId(saved.recordId) && saved.pauseInfo?.id === saved.recordId);
  T.sessionStart = active ? (positiveTimerMs(saved.sessionStart) ? saved.sessionStart : (T.startedAt || savedAt) - T.accumulated) : null;
  T.recordId = active ? (validTimerId(saved.recordId) ? saved.recordId : timerId()) : null;
  T.planId = active && T.phase === 'work' && validTimerId(saved.planId) ? saved.planId : null;
  const recent = now >= savedAt && now - savedAt <= 60000;
  const confirmed = Number.isSafeInteger(saved.elapsedAtSave) ? saved.elapsedAtSave : savedAt - T.startedAt;
  const elapsed = T.running ? Math.max(0, confirmed) + (recent ? now - savedAt : 0) : 0;
  const total = phaseLimit(T.accumulated + elapsed);
  if (T.mode === 'pomodoro' && total >= T.phaseTotal) {
    archiveTimer(T.phaseTotal);
  } else if (T.running && !recent) {
    changeTimer({ accumulated: total, running: false, startedAt: null });
  } else if (T.running) {
    anchorTimer(elapsed);
  }
}

function startTimer() {
  if (T.running) return;
  if (T.mode === 'pomodoro' && window.Notification?.permission === 'default') {
    try { Notification.requestPermission()?.catch?.(() => {}); } catch {}
  }
  const now = Date.now();
  anchorTimer(0);
  changeTimer({
    running: true, startedAt: now,
    sessionStart: T.accumulated && T.sessionStart ? T.sessionStart : now,
    recordId: T.accumulated && T.recordId != null ? T.recordId : timerId(),
    planId: T.phase === 'work' ? T.planId : null,
  });
  renderAll();
}

function pauseTimer(at) {
  // 普通点击传递 MouseEvent。只有锁屏/休眠保护传入明确的毫秒截止时间。
  const cutoff = Number.isFinite(at);
  if (!T.running || (!cutoff && checkTimerGap())) return;
  const elapsed = cutoff ? Math.max(0, Math.min(Date.now(), Math.trunc(at)) - T.startedAt) : liveElapsed();
  const total = phaseLimit(T.accumulated + elapsed);
  if (settlePhase(total)) return;
  changeTimer({ accumulated: total, running: false, startedAt: null });
  renderAll();
}

function finishTimer() {
  if ((!T.running && !T.accumulated) || checkTimerGap()) return;
  const total = T.accumulated + liveElapsed();
  if (settlePhase(total)) return;
  archiveTimer(total);
  renderAll();
}

// 原生确认框会阻塞本页的计时回调。区分用户阅读提示和真正的计时中断。
function timerPrompt(message, show = window.confirm) {
  const opened = Date.now();
  try { return show.call(window,message); }
  finally { globalThis.StudyGuard?.afterPrompt?.(opened); }
}

function resetTimer() {
  if ((!T.running && !T.accumulated) || checkTimerGap() || settlePhase()) return;
  if (!timerPrompt('确定要重置当前计时吗？未保存的时间会被丢弃。') || checkTimerGap() || settlePhase()) return;
  changeTimer(stoppedTimer(T.mode, T.phase));
  renderAll();
}

function switchMode(mode) {
  if (mode === T.mode || checkTimerGap()) return;
  settlePhase();
  if (T.running || T.accumulated > 0) {
    if (!timerPrompt('切换模式会丢弃当前未保存的计时，确定吗？') || checkTimerGap()) return;
    settlePhase();
  }
  changeTimer(stoppedTimer(mode, 'work'));
  renderAll();
}

function settlePhase(total) {
  if (!T.running || T.mode !== 'pomodoro' || (total ?? T.accumulated + liveElapsed()) < T.phaseTotal) return false;
  completePhase();
  return true;
}

// 先结算再渲染，避免长时间挂起后把超过本轮上限的分钟数显示为已达标。
function completePhase() {
  if (T.mode !== 'pomodoro' || !T.running) return;
  const wasWork = T.phase === 'work';
  archiveTimer(T.phaseTotal);
  beep();
  notify(wasWork ? '🍅 番茄钟完成！' : '☕ 休息结束', wasWork ? '辛苦啦，休息一下吧～' : '开始新一轮专注吧！');
  renderAll();
}

function tick() {
  if (globalThis.Notebook?.blocked) return;
  if (checkTimerGap()) return;
  settlePhase();
  showDailyQuote();
  if (!T.running) return;
  renderTimer();
  // 后台只更新标签页时间。回到拾时时再刷新图表，不以可见性判断有没有学习。
  if (document.hidden) return;
  renderHeader();
  renderGoal();
  checkGoal();
  renderStatNumbers();
}

/* ==================== 提示音与通知 ==================== */
let audioCtx = null;

// 番茄钟铃声
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.connect(g);
    g.connect(audioCtx.destination);
    o.type = 'sine';
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.25, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.5);
    o.start();
    o.stop(audioCtx.currentTime + 0.5);
  } catch (e) { /* 忽略音频错误 */ }
}

function notify(title, body) {
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body }); } catch (e) { /* 忽略 */ }
  }
}

/* ==================== 渲染：计时器 ==================== */
function renderTimer() {
  const disp = $('#timerDisplay');
  if (T.mode === 'stopwatch') {
    disp.textContent = formatHMS(T.accumulated + liveElapsed());
    disp.classList.remove('pomo');
    $('#phaseLabel').textContent = T.running ? '正在专注' : T.accumulated ? '已暂停' : '准备开始';
  } else {
    const remaining = Math.max(0, T.phaseTotal - T.accumulated - liveElapsed());
    disp.textContent = formatCountdown(remaining);
    disp.classList.add('pomo');
    $('#phaseLabel').textContent = (T.phase === 'work' ? '专注' : '休息') + (T.running ? '中' : T.accumulated ? ' · 已暂停' : ' · 待开始');
  }

  document.title = T.running ? `${disp.textContent} · 拾时` : '拾时';

  $('#startBtn').hidden = T.running;
  $('#pauseBtn').hidden = !T.running;
  $('.timer-card').classList.toggle('timing',T.running);
  $('#startBtn').disabled = T.running;
  $('#startBtn').textContent = T.running ? '进行中…' : T.accumulated > 0 ? '继续' : '开始';
  $('#pauseBtn').disabled = !T.running;
  const hasProgress = T.running || T.accumulated > 0;
  $('#finishBtn').disabled = !hasProgress;
  $('#resetBtn').disabled = !hasProgress;
  globalThis.Desktop?.updateTrim?.();

  if ($('#focusView').open) refreshFocus();
  $('#pomoSettings').classList.toggle('hidden', T.mode !== 'pomodoro');
  $('#modeStopwatchBtn').classList.toggle('active', T.mode === 'stopwatch');
  $('#modePomodoroBtn').classList.toggle('active', T.mode === 'pomodoro');
}

/* ==================== 渲染：头部与统计 ==================== */
const sessionsInRange = (from) => {
  const next = new Date(startOfToday());
  next.setDate(next.getDate()+1);
  const until = next.getTime();
  return data.sessions.filter(s=>s.start>=from && s.start<until);
};
const sumDuration = (list) => list.reduce((a, s) => a + (s.duration || 0), 0);

let streakCache;
function calcStreak() {
  const day=todayKey();
  const liveDay=currentUnsavedMs()>=1000 && T.sessionStart ? studyDayKey(T.sessionStart) : '';
  // 已保存记录只会追加，编辑、撤销和删除均替换数组。计时跳秒时复用连续天数。
  if (streakCache?.rows===data.sessions && streakCache.count===data.sessions.length &&
      streakCache.day===day && streakCache.liveDay===liveDay) return streakCache.value;
  const days = new Set(data.sessions.map((s) => studyDayKey(s.start)));
  if (liveDay) days.add(liveDay);
  let streak = 0;
  const d = new Date();
  if (!days.has(studyDayKey(d.getTime()))) d.setDate(d.getDate() - 1); // 今天还没学就从昨天开始算
  while (days.has(studyDayKey(d.getTime()))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  streakCache={rows:data.sessions,count:data.sessions.length,day,liveDay,value:streak};
  return streak;
}

function durationSince(from) {
  const live = currentUnsavedMs();
  return sumDuration(sessionsInRange(from)) + ((T.sessionStart || Date.now()-live) >= from ? live : 0);
}

function goalPercent(value, target) {
  const percent = Math.round(value / target * 1000) / 10;
  return value < target ? Math.min(99.9, percent) : percent;
}

function renderHeader() {
  $('#streakBadge').textContent = `连续 ${calcStreak()} 天`;
  $('#todayBadge').textContent = `今日 ${briefTime(durationSince(startOfToday()))}`;
}

function renderStatNumbers() {
  const unsaved = currentUnsavedMs();
  $('#todayTotal').textContent = briefTime(durationSince(startOfToday()));
  $('#weekTotal').textContent = briefTime(durationSince(new Date(shiftDay(todayKey(),-6)+'T04:00:00').getTime()));
  $('#allTotal').textContent = formatMin(sumDuration(data.sessions) + unsaved);
  $('#sessionCount').textContent = data.sessions.length;
}

function renderGoal() {
  const todayMs = durationSince(startOfToday());
  const goalMin = data.goal || 0;
  $('#homeTime').textContent = briefTime(todayMs);
  const left = goalMin * 60000 - todayMs;
  $('#goalRemaining').textContent = goalMin ? (left > 0 ? '还差 ' + remainingTime(left) : '今日目标已达成') : '';
  const bar = $('#goalBar');
  const text = $('#goalText');
  if (goalMin <= 0) {
    bar.style.width = '0%';
    text.textContent = '先设置一个每日目标吧';
  } else {
    const todayMin = Math.floor(todayMs / 60000);
    const pct = goalPercent(todayMs,goalMin * 60000);
    bar.style.width = Math.min(pct,100) + "%";
    text.textContent = `今天已学习 ${todayMin} / ${goalMin} 分钟（${pct}%）`;
  }
}



// 统计范围使用学习日字符串，日期加减不受本地夏令时影响。
const pieDate = $('#pieDate');
let period = 'day';
let anchor = '';
let customRange;
let taskFilter = 'all';
let historyLimit = 10;
const shiftDay = (key, n) => new Date(Date.parse(key) + n * 86400000).toISOString().slice(0,10);
const dayCount = (a,b) => (Date.parse(b) - Date.parse(a)) / 86400000 + 1;
const shortDay = key => key.slice(5).replace('-', '/');
const monthStart = key => key.slice(0,7) + '-01';
function moveDate(key, n) {
  if (period === 'month') {
    const date = new Date(monthStart(key));
    date.setUTCMonth(date.getUTCMonth() + n);
    return date.toISOString().slice(0,10);
  }
  return shiftDay(key, n * (period === 'week' ? 7 : 1));
}

function dateRange() {
  const today = todayKey();
  let from = anchor || today;
  let to = from;
  if (period === 'week') {
    from = shiftDay(from, -((new Date(from).getUTCDay()+6)%7));
    to = shiftDay(from, 6);
  } else if (period === 'month') {
    from = monthStart(from);
    to = shiftDay(moveDate(from,1),-1);
  } else if (period === 'custom') {
    // 计时刷新可能遇到正在输入的半个日期。统计只读取已确认的完整区间。
    from = customRange.from;
    to = customRange.to;
  }
  if (to > today) to = today;
  const length = dayCount(from, to);
  const prevEnd = shiftDay(from,-1);
  const prevStart = period === 'month' ? monthStart(prevEnd) : shiftDay(from,period === 'week' ? -7 : -length);
  const matched = shiftDay(prevStart,length-1);
  const partialMonth = period === 'month' && shiftDay(to,1).slice(-2) !== '01';
  const previous = (period === 'week' || partialMonth) && matched < prevEnd ? matched : prevEnd;
  return {from,to,length,prevStart,previous};
}

function setDates({keepHeatYear=false}={}) {
  if (period === 'day' && !keepHeatYear) heatYear = Number((anchor || todayKey()).slice(0,4));
  const today = todayKey();
  const {from,to} = dateRange();
  pieDate.max = today;
  pieDate.value = anchor || today;
  $('#rangeEnd').max = today;
  $('#rangeStart').max = customRange.to;
  $('#rangeEnd').min = customRange.from;
  const custom = period === 'custom';
  $('#customDates').hidden = !custom;
  for (const sel of ['#previous','.date-select','#next']) $(sel).hidden = custom;
  $('#periodLabel').textContent = period === 'day' ? from.replaceAll('-','.') :
    from.replaceAll('-','.') + ' – ' + (from.slice(0,4) === to.slice(0,4) ? shortDay(to) : to);
  $('#previous').disabled = moveDate(from,-1) < pieDate.min;
  $('#next').disabled = to >= today;
  $('#pieToday').textContent = ({day:'今天',week:'本周',month:'本月',custom:'今天'})[period];
  document.querySelectorAll('[data-period]').forEach(btn => btn.setAttribute('aria-pressed',btn.dataset.period === period));
  historyLimit = 10;
  $('#historySubject').value='';
  heatFocus='';
  renderReport();
  renderHistory();
}

function showPage() {
  const id = ['plans','stats'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  document.querySelectorAll('.page').forEach(page => page.hidden = page.id !== id);
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#' + id) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  if (id === 'home') renderToday();
  if (id === 'stats') setDates();
  if (id === 'plans') renderTasks();
  window.scrollTo(0,0);
}

function defaultCustomRange(today) {
  customRange={from:shiftDay(today,-6),to:today,edited:false};
  $('#rangeStart').value = customRange.from;
  $('#rangeEnd').value = customRange.to;
}

function setupPages() {
  window.addEventListener('hashchange',showPage);
  defaultCustomRange(todayKey());
  $('#periods').onclick = e => {
    if (!e.target.dataset.period) return;
    period = e.target.dataset.period;
    setDates();
  };
  for (const [selector,n] of [['#previous',-1],['#next',1]]) {
    $(selector).onclick = () => {
      anchor = moveDate(dateRange().from,n);
      if (anchor >= todayKey()) anchor = '';
      setDates();
    };
  }
  pieDate.onchange = () => {
    if (!pieDate.value || !pieDate.validity.valid) return setDates();
    anchor = pieDate.value === todayKey() ? '' : pieDate.value;
    setDates();
  };
  $('.date-select').onclick = e => {
    if (e.target !== pieDate && pieDate.showPicker) {
      e.preventDefault();
      pieDate.showPicker();
    }
  };
  $('#pieToday').onclick = () => {
    anchor = '';
    if (period === 'custom') period = 'day';
    setDates();
  };
  for (const [input,field] of [[$('#rangeStart'),'from'],[$('#rangeEnd'),'to']]) {
    input.onchange = () => {
      if (!input.value || !input.validity.valid) {
        input.value=customRange[field];
        return;
      }
      customRange[field]=input.value;
      customRange.edited=true;
      setDates();
    };
  }
  $('#historyMode').onchange = $('#historySubject').onchange = () => {historyLimit = 10; renderHistory();};
  $('#moreHistory').onclick = () => {historyLimit += 20; renderHistory();};
  $('#filters').onclick = e => {
    if (!e.target.dataset.filter) return;
    taskFilter = e.target.dataset.filter;
    renderTasks();
  };
  showPage();
}


function pieTime(ms) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return (hours ? hours + '小时' : '') + (minutes ? minutes + '分' : '') +
    (seconds % 60 || !seconds ? seconds % 60 + '秒' : '');
}

// 扇区两侧各向内平移半个间隙。窄扇区按弧长缩小间隙和圆角。
function pieShape(start, end) {
  const r = 86;
  if (end - start >= Math.PI * 2) return 'M0 -86 A86 86 0 1 1 0 86 A86 86 0 1 1 0 -86 Z';
  const span = end - start;
  const halfGap = Math.min(2, r * span * 0.065);
  const corner = Math.min(5, r * span * 0.12);
  const inset = Math.asin(halfGap / r);
  const a = start + inset;
  const b = end - inset;
  const arcStart = a + corner / r;
  const arcEnd = b - corner / r;
  const mid = (start + end) / 2;
  const point = (angle, radius = r) => [Math.sin(angle) * radius, -Math.cos(angle) * radius];
  // 大于半圆时，两条平移后的边在圆心背面相交。
  const tip = point(mid, Math.min(12, halfGap / Math.sin(span / 2)));
  const along = (angle, distance) => point(angle, distance).map((v, i) => tip[i] + v);
  const outer = Math.sqrt(r * r - halfGap * halfGap);
  const edge = (angle, side) => point(angle, outer - corner).map((v,i) =>
    v + point(angle + side * Math.PI / 2, halfGap)[i]);
  const d = [
    'M', along(start, corner), 'L', edge(start, 1),
    'Q', point(a), point(arcStart),
    'A', r, r, 0, arcEnd - arcStart > Math.PI ? 1 : 0, 1, point(arcEnd),
    'Q', point(b), edge(end, -1),
    'L', along(end, corner), 'Q', tip, along(start, corner), 'Z'
  ].join(' ');
  return d;
}

function drawDailyPie(chart,slices) {
  if (!slices.length) {
    chart.replaceChildren();
    chart.lastSlices = null;
    return;
  }
  // 实时计时只更新路径，保留悬停状态。
  if (chart.querySelectorAll('.pie-slice').length !== slices.length) {
    chart.innerHTML = '<svg viewBox="-176 -115 352 230" focusable="false">' +
    '<defs><linearGradient id="' + chart.id + 'Light" x1="15%" y1="0%" x2="75%" y2="100%">' +
    '<stop stop-color="white" stop-opacity=".26"/>' +
    '<stop offset=".48" stop-color="white" stop-opacity=".025"/>' +
    '<stop offset="1" stop-color="#022d34" stop-opacity=".16"/>' +
    '</linearGradient></defs>' + slices.map((_, i) => {
      const ref = chart.id + 'Face' + i;
      return '<g class="pie-slice"><title></title>' +
        '<defs><path id="' + ref + '"/></defs>' +
        '<g transform="translate(0 3)"><use href="#' + ref + '"/>' +
        '<use href="#' + ref + '" fill="#082e35" opacity=".29"/></g>' +
        '<use href="#' + ref + '"/><use href="#' + ref + '" fill="url(#' + chart.id + 'Light)"/></g>';
    }).join('') + '</svg>';
  }
  chart.querySelectorAll('.pie-slice').forEach((group, i) => {
    const {color, label} = slices[i];
    group.dataset.index = i;
    group.setAttribute('fill', color);
    group.querySelector('title').textContent = label;
  });
  animateSlices(chart,slices);
}

function briefTime(ms) {
  if (ms < 60000) return ms ? Math.max(1,Math.floor(ms/1000)) + '秒' : '0分';
  const minutes = Math.floor(ms/60000);
  return (minutes >= 60 ? Math.floor(minutes/60) + '小时' : '') +
    (minutes%60 ? minutes%60 + '分' : '');
}

// 已学时长只显示完整的分钟数。尚缺时长向上取整，最后一分钟按秒提示。
function remainingTime(ms) {
  const unit = ms>=60000 ? 60000 : 1000;
  return briefTime(Math.ceil(Math.max(0,ms)/unit)*unit);
}

function renderToday() {
  if ($('#home').hidden) return;
  const start = startOfToday();
  const current = sessionsInRange(start);
  const live = currentUnsavedMs();
  const includeLive = live > 0 && (T.sessionStart || Date.now()-live) >= start;
  if (includeLive) current.push({subject:currentSubject(),duration:live,live:true});
  const total = sumDuration(current);
  $('#todayDuration').textContent = briefTime(total);
  $('#todaySessions').textContent = '专注 ' + current.length + ' 次';
  $('#todayNote').classList.toggle('live',includeLive);
  $('#todayNote').textContent = includeLive ?
    (T.running ? '计时中' : '已暂停') + ' · 含本次未保存的学习时间' :
    '每天凌晨 4 点换日，按计时开始时间归属。';
  renderSubjectGoals(current);
  renderDistribution($('.today-analysis'),current,total);
}

// 已保存记录只追加，编辑、删除、撤销会替换原数组。未保存计时单独合入，不能写进缓存。
let reportCache;
function savedReportRows() {
  const source=data.sessions, offset=new Date().getTimezoneOffset();
  if (source!==reportCache?.source || source.length!==reportCache.rows.length || reportCache.offset!==offset) {
    const rows=source.map(row=>({...row,day:studyDayKey(row.start)}));
    reportCache={source,rows,offset};
  }
  return reportCache.rows;
}

function renderReport() {
  renderToday();
  if ($('#stats').hidden) return;
  const {from,to,length,prevStart,previous} = dateRange();
  const live = currentUnsavedMs();
  const saved = savedReportRows();
  const start = T.sessionStart || Date.now()-live;
  const rows = live ? saved.concat({subject:currentSubject(),duration:live,start,day:studyDayKey(start),live:true}) : saved;
  const current = rows.filter(s => s.day >= from && s.day <= to);
  const last = rows.filter(s => s.day >= prevStart && s.day <= previous);
  const total = sumDuration(current);
  const target = data.goal * length * 60000;
  const label = ({day:'前一天',week:'上周',month:'上月',custom:'上一时段'})[period];
  const comparison = '较' + label + (previous < shiftDay(from,-1) ? '同期' : '') + ' ';
  const change = (n,format) => !n ? '持平' : (n>0 ? '多 ' : '少 ') + format(Math.abs(n));
  $('#periodTime').innerHTML = briefTime(total).replace(/(小时|分|秒)/g,'<em>$1</em>');
  $('#periodCount').innerHTML = current.length + '<em>次</em>';
  $('#deltaTime').textContent = comparison + change(total-sumDuration(last),briefTime);
  $('#deltaCount').textContent = comparison + change(current.length-last.length,n=>n+'次');
  $('#completion').innerHTML = target ? goalPercent(total,target) + '<em>%</em>' : '—';
  $('#remaining').textContent = !target ? '尚未设置每日目标' : total >= target ?
    '已达成 ' + briefTime(target) + ' 目标' : '还差 ' + remainingTime(target-total);
  $('#dayNote').textContent = '凌晨 4 点换日，按开始时间归属。目标按当前每日设置计算。' +
    (current.some(s=>s.live) ? ' 含本次未保存的专注时间。' : '');
  renderDistribution($('.daily-card'),current,total,reportColors);
  StudyRhythm.draw(current,from,to);
  renderWeek(rows,to);
  renderHeat(rows);
}

function groupSubjects(list) {
  const map = new Map();
  for (const session of list) {
    const name = session.subject || '未分类';
    map.set(name,(map.get(name)||0) + session.duration);
  }
  return [...map].sort((a,b)=>b[1]-a[1]);
}

// 内部标注放得下的科目，外侧引导线按左右分组并避让。
function drawLabels(chart,slices) {
  const svg = chart.querySelector('svg');
  if (!svg) return;
  const labels = slices.slice(0,8).map(({angle,span,name,ms,color}) => {
    const [red,green,blue] = color.slice(1).match(/../g).map(v=>parseInt(v,16));
    const ink = red*.299+green*.587+blue*.114 > 156 ? "#123832" : "white";
    const x = slices.length === 1 ? 1 : Math.sin(angle), y = slices.length === 1 ? 0 : -Math.cos(angle);
    const radius = slices.length === 1 ? 0 : span >= Math.PI ? 40 : 56;
    const short = Array.from(name);
    const limit = Math.min(5,Math.floor(2*radius*Math.sin(Math.min(span,Math.PI)/2)/10));
    const inside = slices.length === 1 || (span > .49 && short.length <= limit && (short.length <= 3 || span > 1.1 || Math.abs(x) < .6));
    return {x,y,ink,side:x>=0?1:-1,position: y*94,inside,radius,
      name:escapeHtml(short.length > 6 ? short.slice(0,3).join('')+'…'+short.slice(-2).join('') : name),time:briefTime(ms)};
  });
  let markup = '';
  for (const side of [-1,1]) {
    const items = labels.filter(p=>p.side===side).sort((a,b)=>a.position-b.position);
    let bottom = -99;
    items.forEach((p,i)=>{
      const remaining = items.length-i-1;
      const cy = Math.min(98-remaining*26,Math.max(bottom,p.position));
      bottom = cy+26;
      const end = side*109;
      if (p.inside) {
        markup += '<text class="slice-name" style="fill:'+p.ink+'" text-anchor="middle" x="'+p.x*p.radius+'" y="'+p.y*p.radius+'">'+p.name+'</text>';
      }
      markup += '<path d="M'+ p.x*82 +' '+p.y*82+' L'+side*99+' '+cy+' H'+end+'" />' +
        '<circle cx="'+p.x*82+'" cy="'+p.y*82+'" r="1.6"/>';
      const tag = '<text text-anchor="'+(side===1?'start':'end')+'" x="'+(end+side*4)+'" y="';
      if (!p.inside) markup += tag+(cy-6)+'">'+p.name+'</text>';
      markup += tag+(p.inside ? cy : cy+6)+'">'+p.time+'</text>';
    });
  }
  let layer = svg.querySelector('.callouts');
  if (!layer) {
    layer = document.createElementNS('http://www.w3.org/2000/svg','g');
    layer.setAttribute('class','callouts');
    svg.appendChild(layer);
  }
  if (layer.rendered!==markup) {
    layer.innerHTML=markup;
    layer.rendered=markup;
  }
}

const reportColors = new Map();
function renderDistribution(card,current,total,colors) {
  const chart = card.querySelector('.subject-pie');
  if (!card.matches(':hover')) card.dataset.active='';
  colors?.clear();
  const rows = groupSubjects(current);
  card.querySelector('.subject-count').textContent = rows.length + ' 个科目';
  card.querySelector('.daily-body').hidden = !rows.length;
  card.querySelector('.empty-state').hidden = !!rows.length;
  const savedNames=new Set(current.filter(s=>!s.live && s.id!=null).map(s=>s.subject||'未分类'));
  const slices = [];
  let cursor = 0;
  const list=card.querySelector('.pie-list');
  // 数值变化时复用科目行，避免一秒一次的刷新打断点击、键盘焦点或滚动位置。
  const focused=list.contains(document.activeElement) ? document.activeElement.dataset.name : null;
  const existing=new Map(Array.from(list.children,li=>[li.dataset.name,li]));
  rows.forEach(([name,ms],i) => {
    const color = subjectColor(name);
    colors?.set(name,color);
    const start = cursor/total*2*Math.PI;
    cursor += ms;
    const end = cursor/total*2*Math.PI;
    const pct = ms/total*100;
    const percent = pct < .05 ? '<0.1%' : Number(pct.toFixed(1))+'%';
    slices.push({name,ms,color,start,end,angle:(start+end)/2,span:end-start,
      label:name+' · '+pieTime(ms)+' · '+percent});
    let item=existing.get(name);
    if (!item) {
      item=document.createElement('li');
      item.dataset.name=name;
      item.innerHTML='<span><i></i></span><span></span><b></b>';
      item.firstChild.append(name);
    }
    existing.delete(name);
    if (list.children[i]!==item) list.insertBefore(item,list.children[i]||null);
    if (item.dataset.index!==String(i)) item.dataset.index=i;
    if (item.hasAttribute('role')!==savedNames.has(name)) {
      if (savedNames.has(name)) {
        item.setAttribute('role','button');item.tabIndex=0;item.title='查看该科目的已保存记录';
      } else {
        for (const attr of ['role','tabindex','title']) item.removeAttribute(attr);
      }
    }
    item.style.setProperty('--slice',color);
    item.style.setProperty('--width',pct+'%');
    const [,duration,ratio]=item.children;
    const label=briefTime(ms),exact=pieTime(ms);
    if (duration.title!==exact) duration.title=exact;
    if (duration.textContent!==label) duration.textContent=label;
    if (ratio.textContent!==percent) ratio.textContent=percent;
  });
  for (const item of existing.values()) item.remove();
  if (focused!=null && !list.contains(document.activeElement))
    Array.from(list.children).find(item=>item.dataset.name===focused)?.focus({preventScroll:true});
  drawDailyPie(chart,slices);
  chart.querySelectorAll('.pie-slice').forEach((group,i)=>group.toggleAttribute('data-saved',savedNames.has(slices[i].name)));
  drawLabels(chart,slices);
  syncHighlight(card);
}

function renderWeek(rows,end) {
  const start = shiftDay(end,-6);
  const week = rows.filter(s=>s.day>=start && s.day<=end);
  const dates = shortDay(start)+' – '+shortDay(end);
  $('#trendDates').textContent = $('#subjectDates').textContent = dates;
  const days = Array.from({length:7},(_,i)=>{
    const day = shiftDay(start,i);
    return {day,ms:sumDuration(week.filter(s=>s.day===day))};
  });
  const peak = Math.max(...days.map(d=>d.ms),1);
  $('#trend').innerHTML = days.map(({day,ms}) =>
    '<div title="'+day+' · '+pieTime(ms)+'"><span>'+ (ms>=3600000 ? +(ms/3600000).toFixed(1)+'h' : briefTime(ms)) +
    '</span><i style="height:'+(ms ? Math.max(3,ms/peak*108) : 2)+'px"></i>'+shortDay(day)+'</div>').join('');
  $('#trendSummary').textContent = '七天合计 '+briefTime(sumDuration(week))+'　·　日均 '+briefTime(sumDuration(week)/7);
  const entries = groupSubjects(week);
  $('#subjectChart').innerHTML = entries.map(([name,ms])=>
    '<div class="chart-row"><span class="chart-name" title="'+escapeHtml(name)+'">'+escapeHtml(name)+'</span>' +
    '<div class="chart-bar-bg"><div class="chart-bar" style="background:'+subjectColor(name)+';width:'+ms/entries[0][1]*100+'%"></div></div>' +
    '<span class="chart-val">'+ briefTime(ms)+'</span></div>').join('') || '<p class="empty">这七天还没有学习记录</p>';
}

function renderHistory() {
  Desktop.renderHistory();
}

/* ---- 科目下拉框：只保留你输入过的科目，可输入筛选 ---- */
let subjectActiveIndex = -1;

function subjectOptions() {
  return [...new Set(data.subjects)];
}

function renderSubjectMenu(filter = '') {
  const menu = $('#subjectMenu');
  const kw = filter.trim().toLowerCase();
  const options = subjectOptions().filter((s) => !kw || s.toLowerCase().includes(kw));
  subjectActiveIndex = -1;
  if (options.length) {
    menu.innerHTML = options
      .map((s) => `<li class="subject-option" role="option" data-subject="${escapeHtml(s)}">${escapeHtml(s)}</li>`)
      .join('');
  } else if (kw) {
    menu.innerHTML = `<li class="subject-option" role="option" data-subject="${escapeHtml(filter.trim())}">使用「${escapeHtml(filter.trim())}」</li>`;
  } else {
    menu.innerHTML = '<li class="subject-empty">输入过的科目会自动记在这里</li>';
  }
}

function openSubjectMenu(filter) {
  renderSubjectMenu(filter);
  const menu=$('#subjectMenu');
  menu.classList.remove('hidden');
  const room = $('#subjectPicker').getBoundingClientRect().top - 14;
  menu.classList.toggle('above', room>=80);
  menu.style.maxHeight = (room>=80 ? Math.min(224,room) : 224)+'px';
  $('#subjectInput').setAttribute('aria-expanded', 'true');
  $('#subjectArrow').classList.add('open');
}

function closeSubjectMenu() {
  $('#subjectMenu').classList.add('hidden');
  $('#subjectInput').setAttribute('aria-expanded', 'false');
  $('#subjectArrow').classList.remove('open');
  subjectActiveIndex = -1;
}

function moveSubjectHighlight(delta) {
  const items = [...document.querySelectorAll('#subjectMenu .subject-option')];
  if (!items.length) return;
  subjectActiveIndex = (subjectActiveIndex + delta + items.length) % items.length;
  items.forEach((el, i) => el.classList.toggle('highlight', i === subjectActiveIndex));
  items[subjectActiveIndex].scrollIntoView({ block: 'nearest' });
}

function selectSubject(value) {
  const input = $('#subjectInput');
  input.value = value;
  if (currentUnsavedMs()) renderToday();
  if (T.running || T.accumulated) persistTimer();
  if (value && !data.subjects.includes(value)) {
    data.subjects.push(value);
    saveData();
  }
  closeSubjectMenu();
  input.focus();
}

function rememberSubject() {
  const v = $('#subjectInput').value.trim();
  if (!v || data.subjects.includes(v)) return;
  data.subjects.push(v);
  saveData();
}

function renderSubjects() {
  // 刷新科目菜单（renderAll 会调用；菜单开着时保留当前筛选）
  if ($('#subjectMenu').classList.contains('hidden')) renderSubjectMenu('');
  else renderSubjectMenu($('#subjectInput').value);
}

function renderStats() {
  renderStatNumbers();
  renderGoal();
  renderReport();
  renderHistory();
}

/* ==================== 渲染：学习计划 ==================== */
function renderTasks() {
  Desktop.renderPlans();
  const list = $('#taskList');
  const active = data.tasks.filter((t) => !t.done);
  const done = data.tasks.filter((t) => t.done);
  const prio = { high: 3, med: 2, low: 1 };
  active.sort(
    (a, b) =>
      prio[b.priority] - prio[a.priority] ||
      (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99')
  );
  done.sort((a, b) => b.createdAt - a.createdAt);
  const all = [...active, ...done].filter(t => taskFilter === 'all' ||
    (taskFilter === 'today' && t.date === todayKey()) ||
    (taskFilter === 'active' && !t.done) || (taskFilter === 'done' && t.done));
  document.querySelectorAll('[data-filter]').forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.filter===taskFilter));
  $('#planDay').textContent = todayKey().replaceAll('-','.');
  $('#planSummary').textContent = active.length + ' 项待完成 · ' + done.length + ' 项已完成';

  $('#taskStats').textContent = `进行中 ${active.length} · 已完成 ${done.length}`;

  if (all.length === 0) {
    list.innerHTML = '<li class="empty">' + (data.tasks.length ? '这里暂时没有计划' : '写下第一项学习计划吧') + '</li>';
    return;
  }

  const tk = todayKey();
  list.innerHTML = all
    .map((t) => {
      let dateBadge = '';
      if (t.date) {
        if (t.date === tk) dateBadge = '<span class="tag today">今天</span>';
        else if (t.date < tk) dateBadge = `<span class="tag overdue">${t.date.replaceAll('-', '/')}</span>`;
        else dateBadge = `<span class="tag">${t.date.replaceAll('-', '/')}</span>`;
      }
      return `
        <li class="task-item ${t.done ? 'done' : ''}">
          <button class="check ${t.done ? 'checked' : ''}" data-toggle-task="${escapeHtml(t.id)}" title="标记完成 / 取消">${t.done ? '✓' : ''}</button>
          <div class="task-main">
            <span class="task-text">${escapeHtml(t.text)}</span>
            <div class="task-tags">
              <span class="prio prio-${t.priority}" title="${t.priority === 'high' ? '高优先级' : t.priority === 'med' ? '中优先级' : '低优先级'}"></span>
              ${dateBadge}
            </div>
          </div>
          <button class="icon-btn" data-del-task="${escapeHtml(t.id)}" title="删除计划">✕</button>
        </li>`;
    })
    .join('');
}

function addTask() {
  const input = $('#taskInput');
  const text = input.value.trim();
  if (!text) {
    input.focus();
    return;
  }
  taskFilter = 'all';
  data.tasks.unshift({
    id: Date.now() + Math.random().toString(36).slice(2, 8),
    text,
    date: $('#taskDate').value || null,
    priority: $('#taskPriority').value,
    done: false,
    createdAt: Date.now(),
  });
  input.value = '';
  saveData();
  renderTasks();
}

/* ==================== 事件委托 ==================== */
document.addEventListener('click', (e) => {
  const delTask = e.target.closest('[data-del-task]');
  if (delTask) {
    const id = delTask.getAttribute('data-del-task');
    data.tasks = data.tasks.filter((t) => String(t.id) !== String(id));
    saveData();
    renderTasks();
    return;
  }

  const tglTask = e.target.closest('[data-toggle-task]');
  if (tglTask) {
    const id = tglTask.getAttribute('data-toggle-task');
    const task = data.tasks.find((t) => String(t.id) === String(id));
    if (task) {
      task.done = !task.done;
      saveData();
      renderTasks();
    }
  }
});

/* ==================== 总渲染 ==================== */
// 只比较日历日期，避免学习日偏移和夏令时影响。
const tentativeExam = '2027-12-18';
const countdownLabel = value => value.trim().replace(/(?:倒计时\s*)+$/u, '').trim();
const countdownDays = date => (Date.parse(date) - Date.parse(calendarTodayKey())) / 86400000;
function countdownMessage(name,days) {
  if (days > 0) return String(days);
  const exam=['考研','高考','考公','四六级'].includes(name);
  if (days===0) return exam?'今天考试':'就是今天';
  return exam?'考试已结束':'目标日已过';
}

function renderExam() {
  const name=data.countdownName || '考研';
  const hidden=data.countdownVisible===false;
  $('#countdownCard').hidden=hidden;
  $('#restoreCountdown').hidden=!hidden;
  const target=data.examDate || tentativeExam;
  const days=countdownDays(target);
  $('#countdownText').textContent=name+'倒计时';
  $('#countdownCard').classList.toggle('wide-title',name.length>6);
  $('.days').classList.toggle('long',days>=10000);
  $('#daysLeft').textContent=countdownMessage(name,days);
  $('#dayUnit').textContent=days>0?'天':'';
  $('.days').classList.toggle('message',days<=0);
  const prefix=!data.examDate?'暂定 ':name==='考研'?'初试 ':'';
  $('#examLabel').textContent=prefix+target.replaceAll('-', '.');
  $('#editExam').setAttribute('aria-label','编辑倒计时，'+$('#examLabel').textContent);
}

function setupExam() {
  const dialog=$('#examDialog'), input=$('#examDate'), title=$('#countdownName');
  const visible=$('#countdownVisible'), warning=$('#countdownError');
  const choices=Array.from(document.querySelectorAll('#countdownChoices button'));
  const known=name=>choices.some(c=>c.dataset.preset && c.dataset.preset===name);
  const signature=()=>JSON.stringify([data.examDate,data.countdownName,data.countdownVisible]);
  let openedWith, draftName='', usingTentative=false;

  function preview() {
    const name=countdownLabel(title.value);
    title.setCustomValidity(!name?'请输入目标名称':/[\u0000-\u001f\u007f]/u.test(name)?'请使用单行文字':'');
    $('#countdownSuffix').hidden=title.value.trim().endsWith('倒计时');
    const selected=known(name)?name:'';
    choices.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset===selected)));
    if (!selected) draftName=title.value;
    // The tentative graduate exam date must not turn into another exam's date.
    if (usingTentative) input.value=name==='考研'?tentativeExam:'';
    const days=countdownDays(input.value);
    $('#previewTitle').textContent=(name||'我的目标')+'倒计时';
    $('#previewDays').textContent=Number.isFinite(days)?
      (days>0?'还有 '+days+' 天':countdownMessage(name,days)):'请选择目标日期';
    $('#previewDays').classList.toggle('needs-date',!Number.isFinite(days));
  }
  function open() {
    openedWith=signature();
    title.value=data.countdownName||'考研';
    draftName=known(title.value)?'':title.value;
    usingTentative=!data.examDate;
    const today=calendarTodayKey();
    input.min=data.examDate && data.examDate<today?data.examDate:today;
    input.value=data.examDate || tentativeExam;
    visible.checked=true; // Opening via the restore shortcut offers to show the card again.
    warning.hidden=true;
    preview();
    dialog.showModal();
    dialog.scrollTop=0;
  }
  $('#editExam').onclick=$('#countdownTitle').onclick=$('#restoreCountdown').onclick=open;
  $('#closeExam').onclick=$('#cancelExam').onclick=()=>dialog.close();
  title.oninput=preview;
  input.oninput=input.onchange=()=>{usingTentative=false;preview();};
  choices.forEach(button=>{
    button.onclick=()=>{
      const preset=button.dataset.preset;
      title.value=preset||draftName;
      preview();
      if(!preset){title.focus();title.select();}
    };
  });
  $('#examForm').onsubmit=event=>{
    event.preventDefault();
    if(openedWith!==signature()){
      warning.textContent='倒计时已更新。请重新打开，核对后再保存。';
      warning.hidden=false;
      return;
    }
    const name=countdownLabel(title.value);
    if(!name || !input.value) return;
    const old={examDate:data.examDate,countdownName:data.countdownName,countdownVisible:data.countdownVisible};
    data.countdownName=name;
    data.countdownVisible=visible.checked;
    data.examDate=usingTentative && name==='考研' && input.value===tentativeExam?null:input.value;
    try {
      saveData();
    } catch {
      Object.assign(data,old);
      warning.textContent='未能保存，请检查本机存储空间后重试。';
      warning.hidden=false;
      return;
    }
    renderExam();
    dialog.close();
    if(!data.countdownVisible) $('#restoreCountdown').focus({preventScroll:true});
    else if(!old.countdownVisible) $('#countdownTitle').focus({preventScroll:true});
  };
  function refresh() {
    renderExam();
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    setTimeout(refresh, Math.max(1, next - Date.now()));
  }
  refresh();
  document.addEventListener('visibilitychange', renderExam);
}

function renderAll() {
  renderExam();
  updateReminder();
  renderHeader();
  renderTimer();
  renderTasks();
  renderSubjects();
  renderStats();
  checkGoal();
}

/* ==================== 初始化 ==================== */
function init() {
  setupExam();
  $('#goalInput').value = data.goal || '';
  $('#subjectInput').value = data.timer?.subject || '';
  setupPages();
  restoreTimer();
  $('#workMin').value = Math.round(T.workMs / 60000);
  $('#breakMin').value = Math.round(T.breakMs / 60000);
  $('#taskDate').value = todayKey();
  globalThis.StudyGuard?.install();

  $('#startBtn').addEventListener('click', startTimer);
  $('#pauseBtn').addEventListener('click', pauseTimer);
  $('#finishBtn').addEventListener('click', finishTimer);
  $('#resetBtn').addEventListener('click', resetTimer);
  $('#modeStopwatchBtn').addEventListener('click', () => switchMode('stopwatch'));
  $('#modePomodoroBtn').addEventListener('click', () => switchMode('pomodoro'));

  $('#addTaskBtn').addEventListener('click', addTask);
  $('#taskInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addTask();
  });

  const subjectInput = $('#subjectInput');
  subjectInput.addEventListener('focus', () => openSubjectMenu(''));
  subjectInput.addEventListener('click', () => openSubjectMenu(''));
  subjectInput.addEventListener('blur', () => {
    rememberSubject();
    if ((T.running || T.accumulated) && currentSubject()!==data.timer?.subject) persistTimer();
  });
  subjectInput.addEventListener('input', () => {
    if (currentUnsavedMs()) renderToday();
    if ($('#subjectMenu').classList.contains('hidden')) return;
    renderSubjectMenu(subjectInput.value);
  });
  subjectInput.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if ($('#subjectMenu').classList.contains('hidden')) openSubjectMenu('');
      moveSubjectHighlight(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if ($('#subjectMenu').classList.contains('hidden')) openSubjectMenu('');
      moveSubjectHighlight(-1);
    } else if (e.key === 'Enter') {
      if ($('#subjectMenu').classList.contains('hidden')) return;
      const items = [...document.querySelectorAll('#subjectMenu .subject-option')];
      const pick = subjectActiveIndex >= 0 ? items[subjectActiveIndex] : null;
      if (pick) {
        e.preventDefault();
        selectSubject(pick.dataset.subject);
      } else {
        e.preventDefault();
        rememberSubject();
        closeSubjectMenu();
      }
    } else if (e.key === 'Escape') {
      closeSubjectMenu();
    }
  });
  $('#subjectArrow').addEventListener('mousedown', (e) => e.preventDefault());
  $('#subjectArrow').addEventListener('click', () => {
    if ($('#subjectMenu').classList.contains('hidden')) {
      subjectInput.focus();
      openSubjectMenu('');
    } else {
      closeSubjectMenu();
    }
  });
  $('#subjectMenu').addEventListener('mousedown', (e) => e.preventDefault());
  $('#subjectMenu').addEventListener('click', (e) => {
    const opt = e.target.closest('.subject-option');
    if (opt) selectSubject(opt.dataset.subject);
  });
  document.addEventListener('pointerdown', (e) => {
    if ($('#subjectMenu').classList.contains('hidden')) return;
    if (!e.target.closest('#subjectPicker')) closeSubjectMenu();
  });
  document.addEventListener('focusin', (e) => {
    if ($('#subjectMenu').classList.contains('hidden')) return;
    if (!e.target.closest('#subjectPicker')) closeSubjectMenu();
  });

  $('#goalSaveBtn').addEventListener('click', () => {
    const v = parseInt($('#goalInput').value, 10);
    if (!v || v <= 0 || v > 1440) {
      timerPrompt('请输入有效的目标分钟数', window.alert);
      return;
    }
    data.goal = v;
    saveData();
    renderGoal();
  });
  $('#goalInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('#goalSaveBtn').click();
  });

  $('#workMin').addEventListener('change', () => {
    T.workMs = clampInt($('#workMin').value, 1, 180) * 60000;
    $('#workMin').value = Math.round(T.workMs / 60000);
    if (T.mode === 'pomodoro' && T.phase === 'work' && T.accumulated === 0 && !T.running) {
      T.phaseTotal = T.workMs;
    }
    persistTimer();
    renderTimer();
  });
  $('#breakMin').addEventListener('change', () => {
    T.breakMs = clampInt($('#breakMin').value, 1, 60) * 60000;
    $('#breakMin').value = Math.round(T.breakMs / 60000);
    if (T.mode === 'pomodoro' && T.phase === 'break' && T.accumulated === 0 && !T.running) {
      T.phaseTotal = T.breakMs;
    }
    persistTimer();
    renderTimer();
  });

  $('#clearDataBtn').addEventListener('click', () => {
    if (!timerPrompt('确定要清空所有数据吗？此操作不可恢复！')) return;
    Object.assign(T, { workMs:1500000, breakMs:300000 });
    Object.assign(T,stoppedTimer('stopwatch','work'));
    delete T.pauseInfo;
    $('#subjectInput').value = '';
    $('#workMin').value=25;
    $('#breakMin').value=5;
    $('#historySubject').value='';
    Desktop.clear();
    StudyGuard.reset();
    data = defaultData();
    $('#goalInput').value = data.goal;
    saveData();
    renderAll();
  });

  showDailyQuote();

  renderAll();
  let lastDay = todayKey();
  setInterval(tick, 500);
  setInterval(() => {
    if (Notebook.blocked || checkTimerGap()) return;
    const today=todayKey();
    if (lastDay !== today) {
      if ($('#taskDate').value === lastDay) $('#taskDate').value = today;
      // 只移动默认视图。用户查看的历史年份、已选日期或正在编辑的区间保持不变。
      if (customRange) {
        const editing = document.activeElement===$('#rangeStart') || document.activeElement===$('#rangeEnd');
        if (!customRange.edited && !editing) defaultCustomRange(today);
        const follow = period==='custom' ? customRange.to===today : !anchor;
        if (follow && heatYear===Number(lastDay.slice(0,4))) heatYear=Number(today.slice(0,4));
      }
      lastDay = today;
      updateReminder();
      renderHeader();
      renderGoal();
      renderStatNumbers();
      checkGoal();
      renderTasks();
      setDates({keepHeatYear:true});
    } else if (T.running && !document.hidden && !$('#focusView').open) renderReport();
  }, 1000);
  window.addEventListener('pagehide', () => { if (!Notebook.blocked && T.running) persistTimer(); });
  setInterval(() => {
    if (!Notebook.blocked && T.running) persistTimer();
  }, 30000);
}

window.addEventListener('DOMContentLoaded', () => {
  Notebook.boot(() => { setupGrowth(); setupBackup(); init(); });
});
