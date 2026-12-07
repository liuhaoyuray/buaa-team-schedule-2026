import {chinaDate, dayKey, sharedRecord, recordRange} from './shared-model.mjs';
import {readMonitorData, unlockMonitorData} from './access.mjs';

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
  let view = 'students', page = 0, directoryData, accessKey;
  let matches = [], index = new Map(), cachedRange = '', cache, worker, requestId = 0, findingError = '';
  let student, studentPage = 0, studentRequest = 0;
  const detailFiles = new Map();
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
  async function readStudentRecords(member) {
    const file = directoryData.chunks[member.uid[0]];
    let pending = detailFiles.get(file);
    if (!pending) {
      pending = readMonitorData(import.meta.url,'records/'+file,accessKey)
        .then(rows=>new Map(rows)).catch(error=>{detailFiles.delete(file);throw error;});
      detailFiles.set(file,pending);
    }
    const records = (await pending).get(member.uid);
    if (!records) throw Error('个人明细暂不可用，请重新打开。');
    return records.map(sharedRecord);
  }
  async function openStudent(member) {
    const request = ++studentRequest;
    student = null;
    studentPage = 0;
    get('student-name').textContent = member.name;
    get('student-meta').textContent = [member.student.id,member.student.college].join(' · ');
    get('student-year').replaceChildren(new Option('全部年份',''));
    get('student-rows').replaceChildren();
    get('student-empty').hidden = true;
    get('student-count').textContent = '';
    get('student-total').textContent = '正在加载个人明细…';
    get('student-prev').disabled = get('student-next').disabled = true;
    const dialog = get('student');
    if (!dialog.open) dialog.showModal();
    try {
      const records = await readStudentRecords(member);
      if (request !== studentRequest) return;
      records.sort((a,b)=>dayKey(b.date).localeCompare(dayKey(a.date)));
      student = {...member,records};
      const years = [...new Set(records.map(row=>dayKey(row.date).slice(0,4)).filter(Boolean))].sort((a,b)=>b.localeCompare(a));
      get('student-year').replaceChildren(new Option('全部年份',''),...years.map(year=>new Option(year+' 年',year)));
      renderStudent();
    } catch (error) {
      if (request === studentRequest) get('student-total').textContent = error.message;
    }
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
    cachedRange = key;
    cache = null;
    findingError = '';
    if (!worker) {
      worker = new Worker(new URL('findings-worker.mjs?v=2',import.meta.url),{type:'module'});
      worker.addEventListener('message',({data})=>{
        if (data.id !== requestId) return;
        cache = data.result;
        findingError = data.error || '';
        render();
      });
      worker.addEventListener('error',()=>{
        findingError = '统计暂不可用，请刷新页面。';
        render();
      });
    }
    worker.postMessage({id:++requestId,range,key:accessKey,files:Object.values(directoryData.chunks)});
    return null;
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
    const period = !directory && directoryData && valid ? compile(range) : null;
    for (const kind of ['observed','activity','day']) {
      get(kind).textContent = period ? format.format(kind === 'observed' ? period.observed : period[kind].length) : '—';
    }
    let items = [];
    if (directory) {
      items = matches.filter(member=>filters(member)).map(member=>({member}));
    } else if (valid && view === 'changes') {
      items = (directoryData?.changes || []).flatMap(([uid,name,date,hours,seenAt,type,count])=>{
        const member = index.get(uid);
        return member && recordRange({date},range) && filters(member,name)
          ? [{member,name,date,hours,seenAt,type,count}] : [];
      });
    } else if (period) {
      items = period[view].map(hit=>({...hit,member:index.get(hit.uid)}))
        .filter(hit=>hit.member && filters(hit.member,hit.label));
    }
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
        td(row,format.format(item.member.count));td(row,format.format(item.member.hours));
      } else if (view==='changes') {
        td(row,item.name);td(row,item.date);td(row,item.type+' '+format.format(item.hours)+' 小时'+(item.count>1?' × '+item.count:''));td(row,time(item.seenAt));
      } else {
        td(row,item.label);td(row,format.format(item.hours)+' 小时');td(row,recordsDetails(item.records));
      }
      return row;
    }));
    get('empty').hidden = Boolean(items.length);
    get('empty').textContent = !directoryData ? '正在加载数据。' : !directory && !valid ? '请选择有效的日期区间。' :
      directory ? '没有符合条件的学生。' : view !== 'changes' && !period ?
        findingError || '正在计算异常…' : '没有符合条件的记录。';
    get('count').textContent = '共 ' + format.format(items.length) + (directory?' 人':' 条') +
      (items.length?' · 第 '+(page+1)+' 页':'');
    get('prev').disabled = page===0;
    get('next').disabled = (page+1)*pageSize >= items.length;
  }

  async function load(password) {
    const {key,value:source} = await unlockMonitorData(import.meta.url,'directory.bin',password);
    if (source.version!==1 || !Array.isArray(source.students) || !Array.isArray(source.changes) ||
        !Array.isArray(source.years) || !source.chunks) throw Error('发布格式异常。');
    accessKey = key;
    matches = source.students.map(([uid,name,id,college,count,hours])=>({uid,name,count,hours,student:{id,college}}));
    index = new Map(matches.map(member=>[member.uid,member]));
    directoryData = source;
    const years = new Set([yearNow,...source.years]);
    const colleges = new Set(matches.map(member=>member.student.college));
    get('year').replaceChildren(...[...years].sort((a,b)=>b-a).map(year=>new Option(year+' 年',String(year))),
      new Option('自定义区间','custom'));
    get('year').value = String(yearNow);
    for (const college of [...colleges].sort((a,b)=>a.localeCompare(b,'zh-CN'))) get('college').add(new Option(college,college));
    get('status').textContent = '时长更新于 ' + time(source.capturedAt) + (source.schoolDate ? ' · 在校名录 ' + source.schoolDate : '');
    render();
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
  get('access-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const field = get('password');
    const button = get('unlock');
    if (button.disabled) return;
    button.disabled = true;
    get('access-status').textContent = '正在打开看板…';
    try {
      await load(field.value);
      field.value = '';
      get('access').hidden = true;
      get('content').hidden = false;
      get('search').focus();
    } catch (error) {
      get('access-status').textContent = error.name === 'OperationError' ? '密码不正确。' : (error.message || '暂时无法打开看板。');
      field.select();
    } finally {
      button.disabled = false;
    }
  });
}
