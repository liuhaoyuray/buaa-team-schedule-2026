import {matchStudents, volunteerFindings, volunteerChanges, readMonitorCsv} from './model.mjs';
import {validateRoster} from '../students/model.mjs';

const byId = id => document.getElementById(id);
const format = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 3});
const timeFormat = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'});
const timeText = value => value && Number.isFinite(Date.parse(value)) ? timeFormat.format(new Date(value)) : '—';
const labels = {confirmed:'已确认在校', candidate:'唯一同名待核验', ambiguous:'同名冲突', historical:'历史候选', unmatched:'未匹配'};
const monitored = new Set(['confirmed', 'candidate']);
const liveNotes = {
  changes:'按本机首次发现时间显示变化，参与日期保留在明细中。实际录入时间待平台核实。',
  activity:'同一志愿者、同一活动名称累计严格超过 50 小时。活动同名时请核对实际项目。',
  day:'同一志愿者在同一参与日期的总时长严格超过 10 小时。',
  matching:'仅以平台在校名录为监控范围。核对身份后确认对应学号，同名冲突需要人工选择。',
};
let school;
let roster;
let report;
let progress;
let manual;
let confirmed = {};
let matched = [];
let matchByUid = new Map();
let enabled = true;
let connected = false;
let view = 'changes';
let page = 0;
let scopeKey = '';
let importNote = '';
const pageSize = 25;
try { confirmed = JSON.parse(localStorage.getItem('buaa-monitor-confirmed-v1') || '{}'); } catch {}

function bridge(type, data = {}) {
  return new Promise(resolve => {
    const id = crypto.randomUUID();
    const eventType = 'buaa-volunteer-monitor-result';
    function receive(event) {
      let reply;
      try { reply = JSON.parse(event.detail); } catch { return; }
      if (reply?.id !== id) return;
      clearTimeout(timer);
      document.removeEventListener(eventType, receive);
      resolve(reply);
    }
    const timer = setTimeout(() => {
      document.removeEventListener(eventType, receive);
      resolve(null);
    }, 2000);
    document.addEventListener(eventType, receive);
    document.dispatchEvent(new CustomEvent('buaa-volunteer-monitor-request', {detail:JSON.stringify({id, type, ...data})}));
  });
}

function updateMatches() {
  const active = manual?.roster || roster;
  matched = school && active ? matchStudents(school.records, active.members, confirmed) : [];
  matchByUid = new Map(matched.map(member => [member.uid, member]));
  const colleges = [...new Set(matched.flatMap(member => member.candidates.map(row => row.college)))].sort((a,b) => a.localeCompare(b,'zh-CN'));
  const form = byId('college');
  const selected = form.value;
  form.replaceChildren(new Option('全部学院',''), ...colleges.map(college => new Option(college,college)));
  if (colleges.includes(selected)) form.value = selected;
}

async function setScope(force = false) {
  if (!connected || !school || !roster) return;
  const uids = (manual ? matchStudents(school.records, roster.members, confirmed) : matched)
    .filter(member => monitored.has(member.match)).map(member => member.uid);
  const key = JSON.stringify([school.date, roster.revision, enabled, uids, confirmed]);
  if (!force && key === scopeKey) return;
  const result = await bridge('scope', {revision: roster.revision, enabled, uids, confirmed});
  if (result && !result.error) scopeKey = key;
}

function currentReport() {
  return manual?.report || (report?.rosterRevision === roster?.revision ? report : null);
}

function renderStatus() {
  const current = currentReport();
  const watched = matched.filter(member => monitored.has(member.match));
  const confirmedCount = watched.filter(member => member.match === 'confirmed').length;
  const affected = new Set((current?.findings ?? []).filter(row => monitored.has(matchByUid.get(row.uid)?.match)).map(row => row.uid));
  const phrases = {
    roster:'正在读取正式成员名单', matching:'正在匹配在校名册',
    syncing:'正在同步在校范围的明细', scheduled:'自动同步已启用',
    disabled:'自动同步已暂停', paused:'同步暂时暂停',
  };
  let status = connected ? '等待已登录的志愿北京成员页面' : '等待本机篡改猴连接，可用旧版 ZIP 查看';
  if (progress) {
    status = Date.now() - Date.parse(progress.time) > 8 * 60000
      ? '志愿北京页面一段时间未响应，显示上次保存结果'
      : [phrases[progress.state], progress.description].filter(Boolean).join('。');
  }
  byId('source-status').textContent = importNote || (manual ? '正在查看导入的本机 ZIP' : status);
  byId('school-count').textContent = school ? format.format(school.records.filter(row => row[5] === 'current').length) : '—';
  byId('school-date').textContent = school ? school.date + ' 校内名单' : '';
  byId('watch-count').textContent = matched.length ? format.format(watched.length) : '—';
  byId('match-count').textContent = matched.length ? '已确认 ' + confirmedCount + ' · 唯一同名待核验 ' + (watched.length - confirmedCount) : '';
  const covered = manual && current ? watched.filter(member => current.checkedIds.includes(member.uid)).length : current?.checked;
  byId('coverage').textContent = current ? format.format(covered ?? 0) + ' / ' + format.format(watched.length) : '—';
  byId('last-sync').textContent = current?.latest ? '最近读取 ' + timeText(current.latest) : '';
  byId('flagged-count').textContent = current ? format.format(affected.size) : '—';
  byId('auto-toggle').disabled = !connected;
  byId('auto-toggle').textContent = enabled ? '暂停自动同步' : '开启自动同步';
  byId('return-live').hidden = !manual;
}

function td(row, content) {
  const cell = document.createElement('td');
  if (content instanceof Node) cell.append(content);
  else cell.textContent = content ?? '—';
  row.append(cell);
  return cell;
}
function identity(row, member) {
  td(row, member.name || '—');
  td(row, member.student?.id || '—');
  td(row, member.student?.college || '—');
  td(row, labels[member.match] || '—');
}
function textMatch(member, row) {
  const search = byId('search').value.trim().toLowerCase();
  const college = byId('college').value;
  const status = byId('match').value;
  return (!college || member.student?.college === college || member.candidates?.some(item => item.college === college)) &&
    (!status || member.match === status) &&
    [member.name, member.student?.id, member.student?.college, member.number, row?.label, row?.name, row?.date,
      ...(member.candidates || []).flatMap(item => [item.id,item.college])].some(value =>
      String(value ?? '').toLowerCase().includes(search));
}
function detailsCell(rows) {
  const details = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = '查看 ' + rows.length + ' 条明细';
  const list = document.createElement('ul');
  for (const row of rows) {
    const line = document.createElement('li');
    line.textContent = [row.date, row.name, format.format(row.hours) + ' 小时', row.notes].filter(Boolean).join(' · ');
    list.append(line);
  }
  details.append(heading, list);
  return details;
}
function reviewCell(member) {
  const wrap = document.createElement('div');
  const candidates = member.candidates || [];
  if (!candidates.length) { wrap.textContent = '—'; return wrap; }
  if (member.match === 'confirmed') {
    const undo = document.createElement('button');
    undo.textContent = '撤销确认';
    undo.addEventListener('click', () => updateConfirmed(member.uid, null));
    wrap.append(undo);
    return wrap;
  }
  const select = document.createElement('select');
  select.setAttribute('aria-label', '选择核验学号');
  select.append(new Option('选择核对后的学号', ''), ...candidates.map(student =>
    new Option([student.id,student.college,student.stage].join(' · '), student.id)));
  const confirm = document.createElement('button');
  confirm.textContent = '确认身份';
  confirm.disabled = true;
  select.addEventListener('change', () => { confirm.disabled = !select.value; });
  confirm.addEventListener('click', () => updateConfirmed(member.uid, select.value));
  wrap.append(select, document.createTextNode(' '), confirm);
  return wrap;
}
function updateConfirmed(uid, id) {
  importNote = '';
  if (id && Object.entries(confirmed).some(([other, student]) => other !== uid && student === id)) {
    importNote = '该学号已绑定另一条志愿者记录，请先核对。';
    renderStatus();
    return;
  }
  if (id) confirmed = {...confirmed, [uid]:id}; else delete confirmed[uid];
  localStorage.setItem('buaa-monitor-confirmed-v1', JSON.stringify(confirmed));
  updateMatches(); render(); setScope().catch(() => {});
}

function render() {
  renderStatus();
  byId('rule-note').textContent = liveNotes[view];
  const current = currentReport();
  let rows = [];
  if (view === 'matching') {
    rows = matched.filter(member => textMatch(member))
      .sort((a,b) => (a.match === 'ambiguous' ? 0 : 1) - (b.match === 'ambiguous' ? 0 : 1))
      .map(member => ({member}));
  } else if (view === 'changes') {
    rows = (current?.changes ?? []).flatMap(item => {
      const member = matchByUid.get(item.uid);
      return member && monitored.has(member.match) && textMatch(member, item) ? [{...item, member}] : [];
    });
  } else {
    rows = (current?.findings ?? []).flatMap(item => {
      const member = matchByUid.get(item.uid);
      return member && monitored.has(member.match) ? item[view].filter(hit => textMatch(member, hit)).map(hit => ({...hit, member})) : [];
    }).sort((a,b) => b.hours - a.hours);
  }
  const extra = view === 'matching' ? ['志愿者编号','核对'] : view === 'changes'
    ? ['发现时间','变化','活动','参与日期','时长'] : [view === 'activity' ? '活动名称' : '参与日期','合计时长','证据明细'];
  const heading = document.createElement('tr');
  for (const name of ['姓名','学号','学院','身份状态', ...extra]) {
    const cell = document.createElement('th'); cell.scope = 'col'; cell.textContent = name; heading.append(cell);
  }
  byId('head').replaceChildren(heading);
  page = Math.max(0, Math.min(page, Math.ceil(rows.length / pageSize) - 1));
  const entries = rows.slice(page * pageSize, (page + 1) * pageSize).map(item => {
    const tr = document.createElement('tr');
    identity(tr, item.member);
    if (view === 'matching') { td(tr, item.member.number); td(tr, reviewCell(item.member)); }
    else if (view === 'changes') {
      td(tr,timeText(item.seenAt)); td(tr,item.type);
      td(tr,item.name); td(tr,item.date);
      td(tr, format.format(item.hours) + ' 小时' + (item.count > 1 ? ' × ' + item.count : ''));
    } else {
      td(tr,item.label); td(tr,format.format(item.hours) + ' 小时'); td(tr,detailsCell(item.records));
    }
    return tr;
  });
  byId('rows').replaceChildren(...entries);
  byId('empty').hidden = Boolean(rows.length);
  byId('empty').textContent = !school ? '正在加载校内在校名册。' :
    view === 'matching' && !matched.length ? '等待同步脚本读取正式成员名单。' :
    !current && view !== 'matching' ? '已同步的明细会显示在这里。' :
    view === 'changes' ? '此范围暂未发现新的明细变化。' : '此范围暂无符合条件的记录。';
  byId('result-count').textContent = rows.length ? '共 ' + format.format(rows.length) + ' 条 · 第 ' + (page+1) + ' 页' : '0 条';
  byId('prev').disabled = page === 0;
  byId('next').disabled = (page+1)*pageSize >= rows.length;
}

async function poll() {
  const result = await bridge('read', {roster: roster?.revision, report: report?.revision});
  if (!result || result.error) { connected = false; renderStatus(); return; }
  connected = true;
  enabled = result.enabled;
  progress = result.progress;
  if (result.roster) { roster = result.roster; if (!manual) updateMatches(); }
  if (result.report) report = result.report;
  if (!manual && (result.roster || result.report)) render(); else renderStatus();
  await setScope();
}

byId('auto-toggle').addEventListener('click', async () => {
  enabled = !enabled;
  const result = await bridge('scope', {revision: roster?.revision || '', enabled, confirmed,
    uids: (school && roster ? matchStudents(school.records, roster.members, confirmed) : []).filter(member => monitored.has(member.match)).map(member => member.uid)});
  if (result?.enabled === enabled) scopeKey = '';
  renderStatus();
  await poll();
});
for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => {
  view = button.dataset.view; page = 0;
  for (const item of document.querySelectorAll('[data-view]')) item.setAttribute('aria-pressed', String(item === button));
  render();
});
for (const id of ['search','college','match']) byId(id).addEventListener('input', () => {page=0;render();});
byId('prev').addEventListener('click',()=>{page-=1;render();});
byId('next').addEventListener('click',()=>{page+=1;render();});
byId('return-live').addEventListener('click',()=>{manual=null;importNote='';updateMatches();render();});
byId('zip').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  importNote = '正在读取本机 ZIP…'; renderStatus();
  try {
    const zip = await JSZip.loadAsync(file);
    const read = filename => {
      const item = zip.file(filename);
      if (!item) throw Error('缺少文件：' + filename);
      return item.async('string');
    };
    const [rosterCsv, detailCsv, metaJson] = await Promise.all([
      read('正式成员.csv'), read('个人时长明细.csv'), read('采集状态.json'),
    ]);
    const meta = JSON.parse(metaJson);
    if (meta.group !== '北京航空航天大学志愿者联合会' || !meta.exportedAt) throw Error('请使用北航志联脚本导出的 ZIP。');
    const memberRows = readMonitorCsv(rosterCsv);
    const members = memberRows.map(row => ({uid:row['来源成员ID'],name:row['姓名'],number:row['志愿者编号']}));
    if (members.length !== meta.memberCount || members.some(row => !row.uid) ||
        new Set(members.map(row => row.uid)).size !== members.length) throw Error('名单人数或来源 ID 与采集状态不符。');
    const snapshots = new Map(memberRows.filter(row => row['个人明细核验状态'] === '已核验').map(row => [
      row['来源成员ID'],{uid:row['来源成员ID'],records:[],checkedAt:meta.exportedAt,expected:Number(row['个人明细条数'])},
    ]));
    const rows = readMonitorCsv(detailCsv);
    for (const row of rows) {
      const snapshot = snapshots.get(row['来源成员ID']);
      const hours = Number(row['活动时长（小时）']);
      if (!snapshot || !row['活动时长（小时）'] || !Number.isFinite(hours)) throw Error('存在无法核验的时长明细。');
      snapshot.records.push({name:row['活动名称'],date:row['参与日期'],hours,notes:row['备注']});
    }
    if (snapshots.size !== meta.completedCount || rows.length !== meta.recordCount ||
        [...snapshots.values()].some(snapshot => snapshot.records.length !== snapshot.expected)) throw Error('个人时长明细条数与采集状态不符。');
    const first = manual?.snapshots;
    if (manual && Date.parse(meta.exportedAt) < Date.parse(manual.report.latest)) throw Error('请按导出时间顺序导入，保留较新的快照。');
    const findings = [...snapshots.values()].map(volunteerFindings).filter(row => row.activity.length || row.day.length);
    const changes = [...snapshots.values()].flatMap(snapshot => volunteerChanges(first?.get(snapshot.uid),snapshot,meta.exportedAt));
    manual = {roster:{members},snapshots,report:{findings,changes,latest:meta.exportedAt,checkedIds:[...snapshots.keys()]}};
    importNote = ''; updateMatches(); render();
  } catch (error) { importNote = error.message; renderStatus(); }
  event.target.value = '';
});

if (window.parent !== window) {
  document.documentElement.classList.add('embedded');
  new ResizeObserver(() => {
    const height = Math.ceil(document.querySelector('main').getBoundingClientRect().height) + 2;
    window.parent.postMessage({type:'volunteer-monitor-height',height}, window.location.origin);
  }).observe(document.querySelector('main'));
}

render();
try {
  const response = await fetch('../students/roster.json', {cache:'no-cache'});
  if (!response.ok) throw Error('校内名册暂未加载。');
  school = validateRoster(await response.json());
  updateMatches(); render();
} catch (error) { importNote = error.message; renderStatus(); }
await poll().catch(error => {importNote=error.message;renderStatus();});
setInterval(()=>poll().catch(()=>{}), 15000);
