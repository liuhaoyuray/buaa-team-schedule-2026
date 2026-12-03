import {validateRoster} from '../students/model.mjs';
import {chinaDate, dayKey, sharedMatches, sharedFindings, sharedRecord, recordRange} from './shared-model.mjs';

const root = document.getElementById('volunteer-monitorView');
if (root) init(root);

function init(root) {
  const get = name => root.querySelector('#vm-' + name);
  const format = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 3});
  const stamp = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', year:'numeric', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'});
  const yearNow = Number(chinaDate().slice(0,4));
  const statuses = {
    confirmed:'已批量关联学号', candidate:'身份资料不足', ambiguous:'同名冲突',
    'age-conflict':'年龄冲突', historical:'历史候选', unmatched:'未匹配',
  };
  const monitored = new Set(['confirmed','candidate']);
  const methodLabels = {
    'cup-number':'理纯杯志愿者编号匹配', 'cup-college':'理纯杯编号与学院匹配',
    'campus-account':'学校账户匹配', 'auto-age-sex':'姓名、性别与年级自动匹配',
    'auto-age':'唯一姓名与年级自动匹配',
  };
  const identityLabel = member => methodLabels[member.identityMethod] || statuses[member.match];
  const limits = {
    activity:'按所选日期范围累计。同名项目缺少活动编号时列为待核查，录入团体按明细来源展示。',
    day:'按参与日期累计。平台个人明细未提供实际录入日期。',
    changes:'显示两份已发布快照之间发现的变化，时间为同步发现时间。',
    identity:'优先按理纯杯材料中的志愿者编号关联学号，剩余一对一记录按姓名、性别和入学年龄批量匹配。仅保留证据不足或冲突的记录待复核。',
  };
  let view = 'activity';
  let page = 0;
  let loadTask;
  let snapshot;
  let matches = [];
  let index = new Map();
  let cachedRange = '';
  let cache;
  const size = 20;

  function node(tag, text, css) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (css) el.className = css;
    return el;
  }
  function td(row, text) {
    const cell = node('td');
    if (text instanceof Node) cell.append(text);
    else cell.textContent = text || '—';
    row.append(cell);
    return cell;
  }
  function setYear(year) {
    get('start').value = year + '-01-01';
    get('end').value = year + '-12-31';
  }
  function time(value) {
    return Number.isFinite(Date.parse(value)) ? stamp.format(new Date(value)) : '—';
  }
  function textGroup(values) { return values.length ? values.join('、') : '未提供'; }
  function details(records) {
    const item = node('details');
    item.append(node('summary', '查看 ' + records.length + ' 条'));
    const list = node('ul',null,'vm-detail');
    for (const row of records) {
      const line = node('li', [row.date,row.name,format.format(row.hours) + ' 小时'].join(' · '));
      line.append(node('small','录入团体 ' + (row.recordingGroup || '未提供') + ' ｜ 项目发布团体 ' + (row.publisher || '未核实'),'muted vm-small'));
      list.append(line);
    }
    item.append(list);
    return item;
  }
  function compile(range) {
    const key = range.start + '/' + range.end;
    if (key === cachedRange) return cache;
    const result = {activity:[],day:[],observed:0};
    for (const member of matches) {
      if (!monitored.has(member.match)) continue;
      const records = member.records.filter(row=>recordRange(row,range));
      if (!records.length) continue;
      result.observed += 1;
      for (const kind of ['activity','day']) {
        result[kind].push(...sharedFindings(records, range, kind).map(hit=>({...hit,member})));
      }
    }
    for (const kind of ['activity','day']) result[kind].sort((a,b)=>b.hours-a.hours || a.label.localeCompare(b.label,'zh-CN'));
    cache = result;
    cachedRange = key;
    return result;
  }

  function filters(member, hit, group) {
    const q = get('search').value.trim().toLowerCase();
    const college = get('college').value;
    if (college && member.student?.college !== college && !member.candidates.some(candidate=>candidate.college === college)) return false;
    if (group && (group === 'unknown' ? !hit?.unknownRecording : !hit?.recordingGroups?.includes(group))) return false;
    return [member.name, member.student?.id, member.student?.college, hit?.label, ...(hit?.recordingGroups || []),
      ...(hit?.publishers || []), ...member.candidates.map(candidate=>candidate.id)].some(value=>String(value ?? '').toLowerCase().includes(q));
  }

  function showIdentity(row, member) {
    td(row, member.name);
    td(row, typeof member.age === 'number' ? member.age + ' 岁' : '未提供');
    td(row, identityLabel(member)).classList.toggle('vm-conflict', member.match === 'age-conflict');
    const candidateCell = td(row, node('span', member.student && member.match === 'confirmed' ? '已关联学号 '+member.student.id :
      member.candidates.length ? '校内同名记录' : '未找到在校同名'));
    const visible = member.match === 'confirmed' && member.student ? [member.student] : member.candidates;
    for (const candidate of visible) {
      const conflict = member.conflicts.find(item=>item.id === candidate.id);
      const reference = [candidate.college,candidate.year + ' 级',candidate.stage].join(' · ');
      const label = conflict ? reference + ' ｜ 年龄冲突，不关联学号' :
        member.match==='confirmed' ? reference : reference + ' ｜ 候选学号 ' + candidate.id;
      candidateCell.append(node('small',label,conflict?'vm-small vm-conflict':'vm-small muted'));
    }
    td(row,time(member.checkedAt));
  }
  function showMember(row, member) {
    const name = td(row, member.name);
    name.append(node('small',identityLabel(member),'vm-small muted'));
    td(row, member.match === 'confirmed' ? member.student?.id : '未关联');
    td(row, member.match === 'confirmed' ? member.student?.college :
      member.student?.college ? '候选 ' + member.student.college : '未关联');
  }

  function render() {
    get('rule').textContent = limits[view];
    const range = {start:get('start').value,end:get('end').value};
    const valid = Boolean(dayKey(range.start) && dayKey(range.end) && range.start <= range.end);
    const period = snapshot && valid ? compile(range) : {activity:[],day:[],observed:0};
    get('observed').textContent = snapshot ? format.format(period.observed) : '—';
    get('activity').textContent = snapshot ? format.format(period.activity.length) : '—';
    get('day').textContent = snapshot ? format.format(period.day.length) : '—';
    get('age').textContent = snapshot ? format.format(matches.filter(item=>item.match==='age-conflict').length) : '—';
    let items = [];
    const group = get('group').value;
    if (view === 'identity') {
      items = matches.filter(member=>filters(member)).sort((a,b)=>
        Number(b.match === 'age-conflict') - Number(a.match === 'age-conflict') || a.name.localeCompare(b.name,'zh-CN')).map(member=>({member}));
    } else if (valid && view === 'changes') {
      items = (snapshot?.changes || []).flatMap(([uid,name,date,hours,seenAt,type,count])=>{
        const member = index.get(uid);
        return member && monitored.has(member.match) && recordRange({date},range) &&
          filters(member,{label:name}) ? [{member,name,date,hours,seenAt,type,count}] : [];
      });
    } else if (valid) items = period[view].filter(hit=>filters(hit.member,hit,group));

    const columns = view === 'identity' ? ['志愿北京姓名','平台年龄','身份状态','校内名册核对','采集时间'] :
      view === 'changes' ? ['姓名','学号','学院','活动','参与日期','变化','发现时间'] :
      ['姓名','学号','学院',view==='activity'?'活动':'参与日期','累计时长','时长录入团体','项目发布团体','明细'];
    const header = node('tr');
    for (const label of columns) { const cell = node('th',label);cell.scope='col';header.append(cell); }
    get('head').replaceChildren(header);
    page = Math.max(0,Math.min(page,Math.ceil(items.length/size)-1));
    get('rows').replaceChildren(...items.slice(page*size,(page+1)*size).map(item=>{
      const row = node('tr');
      if (view==='identity') showIdentity(row,item.member);
      else {
        showMember(row,item.member);
        if (view==='changes') {
          td(row,item.name);td(row,item.date);td(row,item.type + ' ' + format.format(item.hours) + ' 小时' + (item.count>1?' × '+item.count:''));td(row,time(item.seenAt));
        } else {
          const cell = td(row,item.label);
          if (view==='activity' && !item.idsKnown) cell.append(node('small','按活动名称归并','vm-small muted'));
          td(row,format.format(item.hours) + ' 小时');
          const org = td(row,textGroup(item.recordingGroups));
          if (item.recordingGroups.length && item.unknownRecording) org.append(node('small',item.unknownRecording+' 条未提供','vm-small muted'));
          td(row,item.publishers.length ? textGroup(item.publishers) : '未核实');
          td(row,details(item.records));
        }
      }
      return row;
    }));
    get('empty').hidden = Boolean(items.length);
    get('empty').textContent = !snapshot ? '发布结果加载后将在这里显示。'
      : !valid && view!=='identity' ? '请选择有效的日期区间。'
      : view==='changes' ? '所选范围暂无两次发布之间可核对的变化。' : '没有符合当前条件的记录。';
    get('count').textContent = '共 ' + format.format(items.length) + ' 条' + (items.length ? ' · 第 ' + (page+1) + ' 页' : '');
    get('prev').disabled = page===0;
    get('next').disabled = (page+1)*size >= items.length;
    get('group').disabled = view==='identity' || view==='changes';
  }

  async function load() {
    try {
      const [published, school] = await Promise.all([
        fetch(new URL('snapshot.json',import.meta.url),{cache:'no-cache'}),
        fetch(new URL('../students/roster.json',import.meta.url),{cache:'no-cache'}),
      ]);
      if (!published.ok || !school.ok) throw Error('数据发布暂不可用。');
      const [source, dir] = await Promise.all([published.json(),school.json()]);
      if (source.schema!==1 || !Array.isArray(source.members) || !Array.isArray(source.changes)) throw Error('发布格式异常。');
      validateRoster(dir);
      const members = source.members.map(([uid,name,age,checkedAt,records])=>
        ({uid,name,age,checkedAt,records:records.map(sharedRecord)}));
      matches = sharedMatches(dir.records,members,source.capturedAt,source.links || []);
      index = new Map(matches.map(member=>[member.uid,member]));
      snapshot = source;
      const years = new Set([yearNow]);
      const colleges = new Set();
      const groups = new Set();
      for (const member of matches) {
        for (const candidate of member.candidates) colleges.add(candidate.college);
        for (const row of member.records) {
          const day = dayKey(row.date);
          if (day) years.add(Number(day.slice(0,4)));
          if (row.recordingGroup) groups.add(row.recordingGroup);
        }
      }
      get('year').replaceChildren(...[...years].sort((a,b)=>b-a).map(year=>new Option(year+' 年',String(year))),
        new Option('自定义区间','custom'));
      get('year').value = String(yearNow);
      for (const college of [...colleges].sort((a,b)=>a.localeCompare(b,'zh-CN'))) get('college').add(new Option(college,college));
      for (const group of [...groups].sort((a,b)=>a.localeCompare(b,'zh-CN'))) get('group').add(new Option(group,group));
      get('status').textContent = '共享快照 · ' + time(source.capturedAt) + ' 发布 · 团体已采 ' +
        format.format(source.completedGroup) + ' / ' + format.format(source.groupSize) + ' 人 · 学号已关联 ' +
        format.format(matches.filter(member=>member.match==='confirmed').length) + ' / ' + format.format(matches.length) + ' 人 · 在校名册 ' + dir.date;
      render();
    } catch (error) {
      get('status').textContent = error.message || '共享数据暂不可读。';
    }
  }

  get('year').append(new Option(yearNow+' 年',String(yearNow)),new Option('自定义区间','custom'));
  setYear(yearNow);
  get('year').addEventListener('change',()=>{
    if (get('year').value!=='custom') setYear(get('year').value);
    page=0;
    render();
  });
  for (const name of ['start','end','college','group','search']) get(name).addEventListener('input',()=>{
    if (name==='start' || name==='end') get('year').value='custom';
    page=0;
    render();
  });
  for (const button of root.querySelectorAll('[data-vm-tab]')) button.addEventListener('click',()=>{
    view=button.dataset.vmTab;
    page=0;
    root.querySelectorAll('[data-vm-tab]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)));
    render();
  });
  get('prev').addEventListener('click',()=>{page--;render();});
  get('next').addEventListener('click',()=>{page++;render();});
  render();
  const enter = () => {
    if (location.hash==='#volunteer-monitor' || root.classList.contains('active')) loadTask ||= load();
  };
  window.addEventListener('hashchange', enter);
  new MutationObserver(enter).observe(root,{attributes:true,attributeFilter:['class']});
  enter();
}
