import {validateRoster} from '../students/model.mjs';
import {chinaDate, dayKey, sharedMatches, sharedFindings, sharedRecord, recordRange} from './shared-model.mjs';

const root = document.getElementById('volunteer-monitorView');
if (root) init(root);

function init(root) {
  const get = name => root.querySelector('#vm-' + name);
  const format = new Intl.NumberFormat('zh-CN', {maximumFractionDigits:3});
  const stamp = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const yearNow = Number(chinaDate().slice(0,4));
  const limits = {
    students:'',
    activity:'统计所选日期范围内同一活动累计超过 50 小时的记录。',
    day:'按参与日期累计，单日超过 10 小时。',
    changes:'时间为同步发现时间。',
  };
  let view = 'students', page = 0, loadTask, snapshot;
  let matches = [], index = new Map(), cachedRange = '', cache;
  let student, studentPage = 0;
  const pageSize = 20, detailPageSize = 25;
  const sum = records => records.reduce((hours,row)=>hours+row.hours,0);
  const time = value => Number.isFinite(Date.parse(value)) ? stamp.format(new Date(value)) : '—';

  function node(tag, text, css) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (css) el.className = css;
    return el;
  }
  function td(row, value) {
    const cell = node('td');
    if (value instanceof Node) cell.append(value);
    else cell.textContent = value == null || value === '' ? '—' : value;
    row.append(cell);
    return cell;
  }
  function setYear(year) {
    get('start').value = year + '-01-01';
    get('end').value = year + '-12-31';
  }
  function recordsDetails(records) {
    const details = node('details');
    details.append(node('summary','查看 ' + records.length + ' 条'));
    const list = node('ul',null,'vm-detail');
    for (const row of records) list.append(node('li',[row.date,row.name || '—',format.format(row.hours)+' 小时'].join(' · ')));
    details.append(list);
    return details;
  }
  function renderStudent() {
    if (!student) return;
    const year = get('student-year').value;
    const records = year ? student.records.filter(row=>dayKey(row.date).startsWith(year+'-')) : student.records;
    studentPage = Math.max(0,Math.min(studentPage,Math.ceil(records.length/detailPageSize)-1));
    get('student-total').textContent = format.format(sum(records)) + ' 小时 · ' + format.format(records.length) + ' 条';
    get('student-rows').replaceChildren(...records.slice(studentPage*detailPageSize,(studentPage+1)*detailPageSize).map(record=>{
      const row = node('tr');
      td(row,record.date);td(row,record.name);td(row,format.format(record.hours));
      return row;
    }));
    get('student-empty').hidden = records.length > 0;
    get('student-count').textContent = records.length ? '第 '+(studentPage+1)+' / '+Math.ceil(records.length/detailPageSize)+' 页' : '';
    get('student-prev').disabled = studentPage === 0;
    get('student-next').disabled = (studentPage+1)*detailPageSize >= records.length;
  }
  function openStudent(member) {
    const records = [...member.records].sort((a,b)=>dayKey(b.date).localeCompare(dayKey(a.date)));
    student = {...member,records};
    studentPage = 0;
    get('student-name').textContent = member.name;
    get('student-meta').textContent = [member.student.id,member.student.college].join(' · ');
    const years = [...new Set(records.map(row=>dayKey(row.date).slice(0,4)).filter(Boolean))].sort((a,b)=>b.localeCompare(a));
    get('student-year').replaceChildren(new Option('全部年份',''),...years.map(year=>new Option(year+' 年',year)));
    renderStudent();
    const dialog = get('student');
    if (!dialog.open) dialog.showModal();
  }
  function studentCells(row, member) {
    const button = node('button',member.name,'vm-name');
    button.type = 'button';
    button.setAttribute('aria-haspopup','dialog');
    button.addEventListener('click',()=>openStudent(member));
    td(row,button);td(row,member.student.id);td(row,member.student.college);
  }
  function compile(range) {
    const key = range.start+'/'+range.end;
    if (key === cachedRange) return cache;
    const result = {activity:[],day:[],observed:0};
    for (const member of matches) {
      const records = member.records.filter(row=>recordRange(row,range));
      if (!records.length) continue;
      result.observed++;
      for (const kind of ['activity','day']) result[kind].push(...sharedFindings(records,range,kind).map(hit=>({...hit,member})));
    }
    for (const kind of ['activity','day']) result[kind].sort((a,b)=>b.hours-a.hours || a.label.localeCompare(b.label,'zh-CN'));
    cache = result;
    cachedRange = key;
    return result;
  }
  function filters(member, label) {
    const q = get('search').value.trim().toLowerCase();
    const college = get('college').value;
    return (!college || member.student.college === college) &&
      [member.name,member.student.id,member.student.college,label].some(text=>String(text ?? '').toLowerCase().includes(q));
  }

  function render() {
    const directory = view === 'students';
    get('stats').hidden = directory;
    for (const item of root.querySelectorAll('[data-vm-period]')) item.hidden = directory;
    get('search').placeholder = directory ? '姓名、学号或学院' : '姓名、学号或活动';
    get('rule').textContent = limits[view];
    get('rule').hidden = !limits[view];
    const range = {start:get('start').value,end:get('end').value};
    const valid = Boolean(dayKey(range.start) && dayKey(range.end) && range.start <= range.end);
    const period = !directory && snapshot && valid ? compile(range) : null;
    for (const kind of ['observed','activity','day']) {
      get(kind).textContent = period ? format.format(kind === 'observed' ? period.observed : period[kind].length) : '—';
    }
    let items = [];
    if (directory) {
      items = matches.filter(member=>filters(member)).map(member=>({member}));
    } else if (valid && view === 'changes') {
      items = (snapshot?.changes || []).flatMap(([uid,name,date,hours,seenAt,type,count])=>{
        const member = index.get(uid);
        return member && recordRange({date},range) && filters(member,name)
          ? [{member,name,date,hours,seenAt,type,count}] : [];
      });
    } else if (period) items = period[view].filter(hit=>filters(hit.member,hit.label));
    const columns = directory ? ['姓名','学号','学院','明细条数','累计时长（小时）'] :
      view === 'changes' ? ['姓名','学号','学院','活动','参与日期','变化','发现时间'] :
      ['姓名','学号','学院',view==='activity'?'活动':'参与日期','累计时长','明细'];
    const heading = node('tr');
    for (const name of columns) {
      const cell = node('th',name);cell.scope='col';heading.append(cell);
    }
    get('head').replaceChildren(heading);
    page = Math.max(0,Math.min(page,Math.ceil(items.length/pageSize)-1));
    get('rows').replaceChildren(...items.slice(page*pageSize,(page+1)*pageSize).map(item=>{
      const row = node('tr');
      studentCells(row,item.member);
      if (directory) {
        td(row,format.format(item.member.records.length));td(row,format.format(item.member.hours));
      } else if (view==='changes') {
        td(row,item.name);td(row,item.date);td(row,item.type+' '+format.format(item.hours)+' 小时'+(item.count>1?' × '+item.count:''));td(row,time(item.seenAt));
      } else {
        td(row,item.label);td(row,format.format(item.hours)+' 小时');td(row,recordsDetails(item.records));
      }
      return row;
    }));
    get('empty').hidden = Boolean(items.length);
    get('empty').textContent = !snapshot ? '正在加载数据。' : !directory && !valid ? '请选择有效的日期区间。' :
      directory ? '没有符合条件的学生。' : '没有符合条件的记录。';
    get('count').textContent = '共 ' + format.format(items.length) + (directory?' 人':' 条') +
      (items.length?' · 第 '+(page+1)+' 页':'');
    get('prev').disabled = page===0;
    get('next').disabled = (page+1)*pageSize >= items.length;
  }

  async function load() {
    try {
      const [published, school] = await Promise.all([
        fetch(new URL('snapshot.json',import.meta.url),{cache:'no-cache'}),
        fetch(new URL('../students/roster.json',import.meta.url),{cache:'no-cache'}),
      ]);
      if (!published.ok || !school.ok) throw Error('数据暂不可用。');
      const [source, dir] = await Promise.all([published.json(),school.json()]);
      if (source.schema!==1 || !Array.isArray(source.members) || !Array.isArray(source.changes)) throw Error('发布格式异常。');
      validateRoster(dir);
      const members = source.members.map(([uid,name,age,checkedAt,records])=>
        ({uid,name,age,checkedAt,records:records.map(sharedRecord)}));
      matches = sharedMatches(dir.records,members,source.capturedAt,source.links || [])
        .filter(member=>member.match==='confirmed' && member.student)
        .map(member=>({...member,hours:sum(member.records)}))
        .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN') || a.student.id.localeCompare(b.student.id));
      index = new Map(matches.map(member=>[member.uid,member]));
      snapshot = source;
      const years = new Set([yearNow]);
      const colleges = new Set(matches.map(member=>member.student.college));
      for (const member of matches) for (const row of member.records) {
        const day = dayKey(row.date);
        if (day) years.add(Number(day.slice(0,4)));
      }
      get('year').replaceChildren(...[...years].sort((a,b)=>b-a).map(year=>new Option(year+' 年',String(year))),
        new Option('自定义区间','custom'));
      get('year').value = String(yearNow);
      for (const college of [...colleges].sort((a,b)=>a.localeCompare(b,'zh-CN'))) get('college').add(new Option(college,college));
      get('status').textContent = '更新于 ' + time(source.capturedAt);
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
  for (const name of ['start','end','college','search']) get(name).addEventListener('input',()=>{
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
  get('student-year').addEventListener('change',()=>{studentPage=0;renderStudent();});
  get('student-prev').addEventListener('click',()=>{studentPage--;renderStudent();});
  get('student-next').addEventListener('click',()=>{studentPage++;renderStudent();});
  render();
  const enter = () => {
    if (location.hash==='#volunteer-monitor' || root.classList.contains('active')) loadTask ||= load();
  };
  window.addEventListener('hashchange',enter);
  new MutationObserver(enter).observe(root,{attributes:true,attributeFilter:['class']});
  enter();
}
