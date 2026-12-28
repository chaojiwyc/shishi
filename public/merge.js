/*
 * 拾时离线同步 v1（无网络、DOM、存储依赖）。
 * 每条逻辑记录一个带因果上下文的多值寄存器。冲突裁决只用于显示，
 * 合并时保留所有并发候选，避免先合并哪两台设备会影响最终结果。
 *
 * 首次接入以 capture(remote || empty(), data, deviceId, Date.now(), true)
 * 补入原站数据，再将 apply 的结果及其对应 doc 一起保存。后续只对
 * 上次已物化的 doc 捕获本机增量，然后与远端合并，再物化。请求期间
 * 有本地新操作时，先捕获它们再合并响应，不能直接覆盖本机状态。
 * 每个独立写入者使用不同 deviceId。并发修改以整条为单位，删除优先，
 * 另一设备若已观察到墓碑再进行新增则可恢复。墓碑及因果上下文不可剪除。
 */
(function (root) {
  'use strict';

  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function isObject(x) {
    if (x === null || typeof x !== 'object' || Array.isArray(x)) return false;
    // 也接受另一窗口或独立测试上下文中的普通 JSON 对象。
    const proto = Object.getPrototypeOf(x);
    return proto === null || Object.getPrototypeOf(proto) === null;
  }
  const requireValid = condition => {
    if (!condition) throw new TypeError('拾时同步数据格式不正确或版本不兼容');
  };
  const exact = (obj, keys) => isObject(obj) && Object.keys(obj).length === keys.length &&
    keys.every(key => own(obj, key));
  const byKey = (a, b) => (a > b) - (a < b);
  const str = x => typeof x === 'string';
  const name = x => str(x) && x.trim().length > 0;
  const device = x => name(x) && x.length <= 256;
  const time = x => Number.isSafeInteger(x) && x >= 0 && x < 253402300800000;
  const day = x => x === null || (str(x) && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(x) &&
    x >= '0001-01-01' && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x);
  const minutes = x => Number.isInteger(x) && x >= 0 && x <= 1440;
  const identity = x => (name(x) || Number.isSafeInteger(x));
  const defaults = {goal: 120, examDate: null};
  // A title, date and visibility describe one goal. Resolve them together so
  // concurrent edits cannot pair a title with the other device's date.
  function countdown(nameValue,date,visible) {
    requireValid(name(nameValue) && nameValue===nameValue.trim() && nameValue.length<=24 &&
      !/[\u0000-\u001f\u007f]/u.test(nameValue) && !nameValue.endsWith('倒计时') &&
      typeof visible==='boolean' && day(date) && (date!==null || nameValue==='考研'));
    // Original clients stored just the date. Keep that representation for the default goal.
    return nameValue==='考研' && visible ? date : {name:nameValue,date,visible};
  }
  const lists = ['sessions', 'tasks', 'subjects', 'subjectSettings'];
  const scalar = kind => own(defaults, kind);
  const keyFor = (kind, v) => kind === 'subjects' ? v :
    kind === 'subjectSettings' ? v.name : String(v.id);
  const idOf = (kind, key) => kind + ':' + key;
  const order = (a,b) => byKey(a.kind,b.kind) || byKey(a.key,b.key);
  const empty = () => ({version: 1, records: []});

  // 只接纳已知字段。返回新对象并固定字段顺序，保证比较和序列化稳定。
  function valueFor(kind, v) {
    switch (kind) {
      case 'goal':
        requireValid(minutes(v) && v > 0);
        return v;
      case 'examDate':
        if (exact(v,['name','date','visible'])) return countdown(v.name,v.date,v.visible);
        requireValid(day(v));
        return v;
      case 'subjects':
        requireValid(name(v));
        return v;
      case 'sessions': {
        requireValid(exact(v, ['id','start','end','duration','subject']) && identity(v.id) &&
          time(v.start) && time(v.end) && v.end >= v.start && Number.isSafeInteger(v.duration) &&
          v.duration > 0 && v.duration <= v.end && name(v.subject));
        return {id:v.id, subject:v.subject, start:v.start, end:v.end, duration:v.duration};
      }
      case 'tasks': {
        requireValid(exact(v, ['id','text','date','priority','done','createdAt']) &&
          identity(v.id) && name(v.text) && day(v.date) && ['high','med','low'].includes(v.priority) &&
          typeof v.done === 'boolean' && time(v.createdAt));
        return {id:v.id, text:v.text, date:v.date, priority:v.priority, done:v.done, createdAt:v.createdAt};
      }
      case 'subjectSettings': {
        requireValid(exact(v, ['name','color','minutes']) && name(v.name) &&
          str(v.color) && /^#[0-9a-fA-F]{6}$/.test(v.color) && minutes(v.minutes));
        return {name:v.name, color:v.color, minutes:v.minutes};
      }
      default: throw new TypeError('未知的拾时同步字段');
    }
  }

  // seen = [[设备, 此键已见序号], ...]，heads = [[设备, 毫秒时间, 值], ...]。
  // 每个 heads 项的序号就是 seen 中同一设备的序号。数组键可安全包含 __proto__ 等名称。
  function read(doc) {
    requireValid(exact(doc, ['version','records']) && doc.version === 1 && Array.isArray(doc.records));
    const records = new Map();
    for (const row of doc.records) {
      requireValid(exact(row, ['kind','key','seen','heads']));
      const {kind,key} = row;
      requireValid(str(kind) && (scalar(kind) ? key === '' : lists.includes(kind) && name(key)));
      const id = idOf(kind,key);
      requireValid(!records.has(id) && Array.isArray(row.seen) && Array.isArray(row.heads) &&
        row.heads.length > 0 && row.heads.length <= row.seen.length);
      const seen = new Map(), heads = new Map();
      for (const pair of row.seen) {
        requireValid(Array.isArray(pair) && pair.length === 2);
        const [actor, seq] = pair;
        requireValid(device(actor) && !seen.has(actor) && Number.isSafeInteger(seq) && seq > 0);
        seen.set(actor,seq);
      }
      for (const item of row.heads) {
        requireValid(Array.isArray(item) && item.length === 3);
        const [actor, ms, raw] = item;
        requireValid(seen.has(actor) && !heads.has(actor) && time(ms));
        const value = raw === null && !scalar(kind) ? null : valueFor(kind,raw);
        requireValid(value === null || scalar(kind) || keyFor(kind,value) === key);
        heads.set(actor,[actor,ms,value]);
      }
      records.set(id,{kind,key,seen,heads});
    }
    return records;
  }
  function validate(doc) {
    read(doc);
    return true;
  }
  function encode(records) {
    const byActor = (a,b) => byKey(a[0], b[0]);
    return {version:1, records:Array.from(records.values()).sort(order).map(({kind,key,seen,heads}) =>
      ({kind,key,seen:Array.from(seen).sort(byActor),heads:Array.from(heads.values()).sort(byActor)}))};
  }

  // 并发删除胜过编辑。相互独立的更改按时间、设备、值裁决，系统时钟不用于判定因果。
  function pick(kind, a, b) {
    if (!a || !b) return a || b;
    const deletion = scalar(kind) ? 0 : Number(a[2] === null) - Number(b[2] === null);
    const compare = deletion || byKey(a[1],b[1]) || byKey(a[0],b[0]) ||
      byKey(JSON.stringify(a[2]),JSON.stringify(b[2]));
    return compare >= 0 ? a : b;
  }
  function winner(record) {
    let chosen;
    for (const h of record.heads.values()) chosen = pick(record.kind, chosen, h);
    return chosen[2];
  }

  function join(a,b) {
    const seen = new Map(), heads = new Map();
    for (const actor of new Set([...a.seen.keys(),...b.seen.keys()])) {
      const x = a.seen.get(actor) || 0, y = b.seen.get(actor) || 0;
      const u = a.heads.get(actor), v = b.heads.get(actor);
      seen.set(actor,Math.max(x,y));
      // 一方已见某个版本却没有保留它，表示它已被后续操作取代。
      const survivor = x > y ? u : y > x ? v : u && v && pick(a.kind,u,v);
      if (survivor) heads.set(actor,survivor);
    }
    requireValid(heads.size > 0);
    return {kind:a.kind,key:a.key,seen,heads};
  }
  function merge(a,b) {
    const records = read(a);
    for (const [id,other] of read(b)) {
      records.set(id,records.has(id) ? join(records.get(id),other) : other);
    }
    return encode(records);
  }

  function capture(doc,data,deviceId,now,firstJoin=false) {
    requireValid(device(deviceId) && time(now) && typeof firstJoin === 'boolean' && isObject(data));
    const records = read(doc);
    function change(kind,key,value) {
      const id = idOf(kind,key);
      const prior = records.get(id);
      if (prior && firstJoin) return;
      const old = prior ? winner(prior) : defaults[kind];
      if (JSON.stringify(old) === JSON.stringify(value)) return;
      const seen = prior ? prior.seen : new Map();
      const count = (seen.get(deviceId) || 0) + 1;
      requireValid(Number.isSafeInteger(count));
      seen.set(deviceId,count);
      records.set(id,{kind,key,seen,heads:new Map([[deviceId,[deviceId,now,value]]])});
    }
    change('goal','',valueFor('goal',data.goal));
    change('examDate','',countdown(own(data,'countdownName')?data.countdownName:'考研',
      data.examDate,own(data,'countdownVisible')?data.countdownVisible:true));
    for (const kind of lists) {
      const values = data[kind];
      requireValid(Array.isArray(values));
      const present = new Set();
      for (const raw of values) {
        const value = valueFor(kind,raw);
        const key = keyFor(kind,value);
        requireValid(!present.has(key) || kind === 'subjects');
        present.add(key);
        change(kind,key,value);
      }
      if (!firstJoin) for (const row of records.values()) {
        if (row.kind === kind && !present.has(row.key)) change(kind,row.key,null);
      }
    }
    return encode(records);
  }

  function apply(doc,data) {
    requireValid(isObject(data));
    const output = {...data, ...defaults};
    if (own(data,'countdownName')) output.countdownName='考研';
    if (own(data,'countdownVisible')) output.countdownVisible=true;
    for (const kind of lists) output[kind] = [];
    // 物化新的同步字段，原始计时器和其他设备专有引用不变。
    for (const row of Array.from(read(doc).values()).sort(order)) {
      const value = winner(row);
      if (row.kind==='examDate' && isObject(value)) {
        output.examDate=value.date;
        output.countdownName=value.name;
        output.countdownVisible=value.visible;
      } else if (scalar(row.kind)) output[row.kind] = value;
      else if (value !== null) output[row.kind].push(value);
    }
    output.sessions.sort((a,b)=>a.start-b.start || byKey(String(a.id),String(b.id)));
    output.tasks.sort((a,b)=>b.createdAt-a.createdAt || byKey(String(a.id),String(b.id)));
    return output;
  }
  root.StudyMerge = Object.freeze({empty,capture,merge,apply,validate});
})(globalThis);
