import {compareDirectoryStudents, departmentText, matchesStudentPrivate, queryStudentIndex, studentSourceLabels, unpackDirectoryStudents, volunteerNumberLabel} from './directory-model.mjs?v=8';
import {createPrivateDirectory,privateStudentFields,privateStudentLabels} from './private-directory.mjs?v=2';

const $ = id => document.getElementById(id);
import {studentSiteMatches} from './site-scope.mjs?v=1';
const selectorIds = ['query','site','unit','stage','year','major','sex','mode','source','discipline','degreeType','training','programYears','admissionMonth'];
const numberFormat = new Intl.NumberFormat('zh-CN');
const privateDirectory = createPrivateDirectory(import.meta.url);
const graduateLabels = [
  ['专业代码','majorCode'],['学科门类','discipline'],['学制','programYears'],
  ['入学年月','admissionMonth'],['学位类型','degreeType'],['培养方式','training'],
];
const graduateValue = (student,key) => key==='programYears' && student.programYears
  ? student.programYears+' 年' : student[key];
const ownPage = window.self === window.top;
const modal = $('student-detail');
const table = $('results');
const main = document.querySelector('main');
const dataVersion = new URL($('directory-data').href).search;
const studentsById = new Map();
const directoryRequests = new Map();
let firstCurrentId;
let initialCount;
let matches = [];
let page = 1;
let queryRevision = 0;
let pageRevision = 0;
let detailRevision = 0;
let searchTimer;
let activeStudent;
let returnToStudent;

function currentPageSize() { return Number($('page-size').value); }
function matchCount() { return initialCount ?? matches.length; }
function pageCount() { return Math.max(1,Math.ceil(matchCount()/currentPageSize())); }
function accessStatus(text, error = false) {
  $('access-status').textContent = text;
  $('access-status').toggleAttribute('data-error',error);
}

function cell(row,value,className = '',missingLabel = '未提供') {
  const element = row.insertCell();
  element.textContent = value || missingLabel;
  if (className) element.classList.add(className);
  if (!value) element.classList.add('missing');
  return element;
}

function updateProtectedUi() {
  const unlocked = privateDirectory.unlocked;
  $('access-form').hidden = unlocked;
  $('lock').hidden = !unlocked;
  $('private-filters').hidden = !unlocked;
  main.toggleAttribute('data-unlocked',unlocked);
  for (const head of table.querySelectorAll('[data-protected]')) head.hidden = !unlocked;
}

function renderPage({resetScroll=false} = {}) {
  const currentRender = ++pageRevision;
  const size = currentPageSize();
  page = Math.min(Math.max(page,1),pageCount());
  const start = (page-1)*size;
  const rows = matches.slice(start,start+size);
  const includeSource = $('source').value!=='current';
  $('notice').textContent = matchCount()
    ? numberFormat.format(matchCount())+' 名学生 · 第 '+numberFormat.format(start+1)+'–'+numberFormat.format(start+rows.length)+' 条'
    : '没有符合当前筛选条件的学生。';
  $('pager').hidden = matchCount()<=size;
  $('page-info').textContent = '第 '+page+' / '+pageCount()+' 页';
  $('prev').disabled = page<=1;
  $('next').disabled = page>=pageCount();
  $('page-number').max = pageCount();
  $('page-number').value = page;
  table.hidden = $('mobile-table-hint').hidden = !rows.length;
  table.removeAttribute('aria-busy');
  for (const head of table.querySelectorAll('[data-source]')) head.hidden = !includeSource;

  const list = document.createDocumentFragment();
  const privateCells = new Map();
  let lastUnit;
  for (const student of rows) {
    const row = document.createElement('tr');
    if (lastUnit && lastUnit!==student.unit) row.classList.add('campus-group-start');
    lastUnit = student.unit;
    const nameCell = row.insertCell();
    nameCell.className = 'campus-name-column';
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'student-name campus-name-link';
    link.textContent = student.name;
    link.dataset.student = student.id;
    link.setAttribute('aria-haspopup','dialog');
    nameCell.append(link);
    cell(row,student.id,'student-id');
    cell(row,departmentText(student.code),'unit-code');
    cell(row,student.college);
    cell(row,student.stage);
    cell(row,student.year+'级');
    cell(row,volunteerNumberLabel(student),'volunteer-number','—');
    cell(row,student.major);
    cell(row,student.sex);
    cell(row,student.mode);
    for (const [,key] of graduateLabels) cell(row,graduateValue(student,key) || '—');
    if (includeSource) cell(row,studentSourceLabels[student.source]);
    if (privateDirectory.unlocked) {
      const sensitive = student.source==='current'?'读取中…':'未提供';
      const cells = privateStudentLabels.map(()=>cell(row,sensitive,'secret-number'));
      if (student.source==='current') privateCells.set(student.id,cells);
    }
    list.append(row);
  }
  $('rows').replaceChildren(list);
  if (resetScroll) table.scrollTop = 0;
  if (!privateCells.size) return;
  void privateDirectory.forStudents([...privateCells.keys()]).then(({fields,failed})=>{
    if (currentRender!==pageRevision || !privateDirectory.unlocked) return;
    for (const [id,cells] of privateCells) {
      const values = fields.get(id);
      for (const [i,element] of cells.entries()) {
        element.textContent = failed.has(id) ? '暂不可用' : values?.[i] || '未提供';
        element.classList.toggle('missing',!values?.[i]);
      }
    }
  }).catch(()=>{
    if (currentRender!==pageRevision || !privateDirectory.unlocked) return;
    for (const cells of privateCells.values()) cells.forEach(element=>{element.textContent = '暂不可用';});
  });
}

function readScope(source) {
  if (!directoryRequests.has(source)) {
    const loading = source ? readJson('directory-'+source+'.json').then(payload=>{
      const rows = unpackDirectoryStudents(payload,source);
      for (const row of rows) studentsById.set(row.id,row);
      return rows;
    }) : Promise.all([readScope('current'),readScope('historical')])
      .then(parts=>parts.flat().sort(compareDirectoryStudents));
    const request = loading.catch(error=>{
      directoryRequests.delete(source);
      throw error;
    });
    directoryRequests.set(source,request);
  }
  return directoryRequests.get(source);
}

async function refreshQuery(targetPage = 1) {
  const revision = ++queryRevision;
  const filters = Object.fromEntries(selectorIds.map(id=>[id,$(id).value]));
  $('reload').hidden = true;
  table.setAttribute('aria-busy','true');
  $('notice').textContent = filters.source==='current' ? '正在筛选…' : '正在读取所选名录…';
  let candidates;
  try {
    const rows = await readScope(filters.source);
    if (revision!==queryRevision) return;
    candidates = queryStudentIndex(rows,filters).filter(r=>studentSiteMatches(r.college,filters.site));
  } catch {
    if (revision!==queryRevision) return;
    table.removeAttribute('aria-busy');
    $('notice').textContent = '暂时无法读取所选名录，请重新加载。';
    $('reload').hidden = false;
    return;
  }
  const privateQuery = $('private-query').value.trim();
  const birthMonth = $('birth-month').value;
  if (privateDirectory.unlocked && (privateQuery || birthMonth) && candidates.length) {
    table.setAttribute('aria-busy','true');
    $('notice').textContent = '正在检索敏感资料…';
    try {
      const {fields,failed} = candidates.length<=100
        ? await privateDirectory.forStudents(candidates.filter(row=>row.source==='current').map(row=>row.id))
        : await privateDirectory.all();
      if (revision!==queryRevision) return;
      if (failed?.size) throw Error('部分资料暂不可用。');
      matches = candidates.filter(row=>matchesStudentPrivate(fields.get(row.id),privateQuery,birthMonth));
    } catch {
      if (revision!==queryRevision) return;
      matches = [];
      initialCount = undefined;
      page = 1;
      renderPage();
      $('notice').textContent = '暂时无法检索敏感资料，请重试。';
      return;
    }
  } else {
    matches = candidates;
  }
  if (revision!==queryRevision) return;
  initialCount = undefined;
  page = targetPage;
  renderPage({resetScroll:true});
}

function updateSiteUnits(){
  for(const opt of $('unit').options){
    opt.hidden=!!opt.value && !studentSiteMatches(opt.textContent,$('site').value);
    if(opt.hidden && opt.selected)$('unit').value='';
  }
}
function clearFilters() {
  for (const id of selectorIds) $(id).value = '';
  $('source').value = 'current';
  updateSiteUnits();
  $('private-query').value = $('birth-month').value = '';
}

function details(list,entries) {
  list.replaceChildren(...entries.map(([label,value])=>{
    const item = document.createElement('div');
    const term = document.createElement('dt');
    const meaning = document.createElement('dd');
    term.textContent = label;
    meaning.textContent = value || '未提供';
    item.append(term,meaning);
    return item;
  }));
}

async function showDetailPrivate(student) {
  const revision = ++detailRevision;
  const status = $('detail-private-status');
  $('detail-private-fields').replaceChildren();
  $('detail-private-fields').hidden = true;
  $('detail-unlock').hidden = privateDirectory.unlocked || student.source!=='current';
  if (student.source!=='current') {
    status.textContent = '历史名录未提供敏感资料。';
    return;
  }
  if (!privateDirectory.unlocked) {
    status.textContent = '解锁后可查看完整身份证号、出生日期和联系电话。';
    return;
  }
  status.textContent = '正在读取敏感资料…';
  try {
    const values = await privateDirectory.forStudent(student.id);
    if (revision!==detailRevision || !modal.open) return;
    if (!values) {
      status.textContent = '在校名录暂未找到该学号的敏感资料。';
      return;
    }
    details($('detail-private-fields'),privateStudentFields(values));
    $('detail-private-fields').hidden = false;
    status.textContent = '';
  } catch {
    if (revision===detailRevision && modal.open) status.textContent = '暂时无法读取敏感资料。';
  }
}

function openDetail(student) {
  activeStudent = student;
  $('detail-name').textContent = student.name;
  $('detail-id').textContent = '学号 '+student.id;
  const volunteerNumber = volunteerNumberLabel(student);
  details($('detail-fields'),[
    ...(volunteerNumber ? [['志愿者编号',volunteerNumber]] : []),
    ['系号', departmentText(student.code)],['学院／书院',student.college],
    ['培养层次',student.stage],['入学年级',student.year+'级'],['专业',student.major],
    ['性别',student.sex],['学习方式',student.mode],['名录来源',studentSourceLabels[student.source]],
    ...(student.stage==='本科生' ? [] : graduateLabels.map(([label,key])=>[label,graduateValue(student,key)])),
  ]);
  modal.showModal();
  void showDetailPrivate(student);
}

$('rows').addEventListener('click',event=>{
  const id = event.target.closest('button[data-student]')?.dataset.student;
  if (studentsById.has(id)) openDetail(studentsById.get(id));
});
$('close-detail').addEventListener('click',()=>modal.close());
modal.addEventListener('close',()=>{
  detailRevision++;
  activeStudent = undefined;
  $('detail-private-fields').replaceChildren();
});
$('detail-unlock').addEventListener('click',()=>{
  returnToStudent = activeStudent;
  modal.close();
  $('password').focus();
});

$('access-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if (!firstCurrentId || $('unlock').disabled) return;
  $('unlock').disabled = true;
  $('password').disabled = true;
  accessStatus('正在验证密码…');
  try {
    if (!await privateDirectory.unlock(firstCurrentId,$('password').value)) return;
    $('password').value = '';
    updateProtectedUi();
    accessStatus('已解锁，可查看和筛选敏感资料。');
    renderPage();
    if (returnToStudent) openDetail(returnToStudent);
    returnToStudent = undefined;
  } catch (error) {
    accessStatus(error.name==='OperationError'?'密码不正确，请重试。':'暂时无法读取敏感资料，请重试。',true);
  } finally {
    $('unlock').disabled = false;
    $('password').disabled = false;
    if (!privateDirectory.unlocked) { $('password').focus(); $('password').select(); }
  }
});

$('lock').addEventListener('click',()=>{
  queryRevision++;
  pageRevision++;
  privateDirectory.close();
  $('private-query').value = $('birth-month').value = '';
  updateProtectedUi();
  accessStatus('解锁后可查看完整身份证号、出生日期和联系电话。');
  void refreshQuery();
  $('password').focus();
});
function queueQuery() {
  clearTimeout(searchTimer);
  queryRevision++;
  searchTimer = setTimeout(()=>void refreshQuery(),130);
}
for (const id of ['query','private-query']) $(id).addEventListener('input',queueQuery);
for (const id of [...selectorIds.slice(1),'birth-month']) $(id).addEventListener('change',()=>{
  if(id==='site')updateSiteUnits();
  clearTimeout(searchTimer);
  void refreshQuery();
});
$('reset').addEventListener('click',()=>{
  clearTimeout(searchTimer);
  clearFilters();
  void refreshQuery();
});
function goToPage(target) {
  if (initialCount!==undefined) {
    void refreshQuery(target);
    return;
  }
  page = target;
  renderPage({resetScroll:true});
}
$('prev').addEventListener('click',()=>goToPage(page-1));
$('next').addEventListener('click',()=>goToPage(page+1));
$('page-size').addEventListener('change',()=>goToPage(1));
$('jump').addEventListener('submit',event=>{
  event.preventDefault();
  const target = $('page-number').valueAsNumber;
  if (Number.isInteger(target)) goToPage(target);
});

async function readJson(file) {
  const response = await fetch(new URL(file+dataVersion,import.meta.url));
  if (!response.ok) throw Error('读取名录失败。');
  return response.json();
}
async function loadDirectory() {
  $('reload').hidden = true;
  $('source-status').textContent = '正在读取学生名录…';
  try {
    const snapshot = await readJson('directory-start.json');
    matches = unpackDirectoryStudents(snapshot,'current');
    firstCurrentId = matches[0]?.id;
    initialCount = snapshot.count;
    for (const row of matches) studentsById.set(row.id,row);
    for (const [id,options] of Object.entries(snapshot.filters)) {
      $(id).replaceChildren(...options.map(([label,value])=>new Option(label,value)));
    }
    clearFilters();
    $('page-size').value = '50';
    $('source-status').textContent = snapshot.date+' 更新 · '+numberFormat.format(initialCount)+' 名在校生';
    $('query-panel').hidden = false;
    renderPage();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      void document.fonts.ready.then(()=>readScope('current')).catch(()=>{});
    }));
  } catch {
    $('source-status').textContent = '暂时无法加载名录，请重试。';
    $('reload').hidden = false;
  }
}
$('reload').addEventListener('click',()=>{void (firstCurrentId ? refreshQuery() : loadDirectory());});

if (!ownPage) new ResizeObserver(()=>{
  parent.postMessage({type:'student-directory-height',height:Math.ceil(main.getBoundingClientRect().height)+8},location.origin);
}).observe(main);
if (!ownPage && parent.location.origin===location.origin) {
  const parentBody = parent.document.body;
  const syncTheme = ()=>{document.body.dataset.platformTheme = parentBody.dataset.platformTheme || 'day';};
  new MutationObserver(syncTheme).observe(parentBody,{attributes:true,attributeFilter:['data-platform-theme']});
  syncTheme();
}
$('back').hidden = !ownPage;

if (new URLSearchParams(location.hash.slice(1)).has('access')) {
  history.replaceState(null,'',location.pathname+location.search);
}
for (const storage of ['sessionStorage','localStorage']) {
  try { window[storage].removeItem('buaa-office-student-directory-access'); } catch {}
}
loadDirectory();
