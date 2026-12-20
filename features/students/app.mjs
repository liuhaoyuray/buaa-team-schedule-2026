import {compareDirectoryStudents, departmentText, queryStudentIndex, studentSourceLabels, unpackDirectoryStudents, volunteerNumberLabel} from './directory-model.mjs?v=8';
const $ = id => document.getElementById(id);
import {studentSiteMatches} from './site-scope.mjs?v=1';
const selectorIds = ['query','site','unit','stage','year','major','sex','mode','source','discipline','degreeType','training','programYears','admissionMonth'];
const numberFormat = new Intl.NumberFormat('zh-CN');
const birthdays = new Map();
async function birthRequest(body) {
  const path='/vm-api/birthdays';
  const url=location.hostname==='liuhaoyuray.github.io'?'https://buaavolunteer.cpolar.top'+path:path;
  const response=await fetch(url,{method:'POST',credentials:'omit',cache:'no-store',
    body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('出生日期暂不可用');
  return response.json();
}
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
let searchTimer;
let activeStudent;

function currentPageSize() { return Number($('page-size').value); }
function matchCount() { return initialCount ?? matches.length; }
function pageCount() { return Math.max(1,Math.ceil(matchCount()/currentPageSize())); }
function cell(row,value,className = '',missingLabel = '未提供') {
  const element = row.insertCell();
  element.textContent = value || missingLabel;
  if (className) element.classList.add(className);
  if (!value) element.classList.add('missing');
  return element;
}

async function showBirthdays(cells,revision) {
  const ids=[...cells.keys()].filter(id=>!birthdays.has(id));
  if(!ids.length)return;
  try {
    const values=await birthRequest({ids});
    if(!Array.isArray(values)||values.length!==ids.length)throw Error();
    ids.forEach((id,i)=>birthdays.set(id,/^\d{4}-\d{2}-\d{2}$/.test(values[i])?values[i]:'—'));
  }catch{}
  if(revision!==pageRevision)return;
  for(const [id,cell] of cells)cell.textContent=birthdays.get(id)??'暂不可用';
  if(activeStudent&&modal.open&&cells.has(activeStudent.id))fillDetail(activeStudent);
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
  const birthCells = new Map();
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
    const current=student.source==='current';
    const dateCell=cell(row,current?(birthdays.get(student.id)??'…'):'—','birth-date');
    if(current)birthCells.set(student.id,dateCell);
    cell(row,student.mode);
    for (const [,key] of graduateLabels) cell(row,graduateValue(student,key) || '—');
    if (includeSource) cell(row,studentSourceLabels[student.source]);
    list.append(row);
  }
  $('rows').replaceChildren(list);
  if (resetScroll) table.scrollTop = 0;
  void showBirthdays(birthCells,currentRender);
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
  const extra=[...document.querySelectorAll('.advanced select,.advanced input')].filter(input=>
    input.id==='source'?input.value!=='current':!!input.value).length;
  $('more-count').textContent=extra?' · '+extra+' 项':'';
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
  matches=candidates;
  const month=$('birth-month').value;
  if(month && candidates.length){
    try{
      const ids=new Set(await birthRequest({month}));
      if(revision!==queryRevision)return;
      matches=candidates.filter(row=>row.source==='current' && ids.has(row.id));
    }catch{
      if(revision!==queryRevision)return;
      table.removeAttribute('aria-busy');
      $('notice').textContent='出生年月筛选暂不可用，请重试。';
      $('reload').hidden=false;
      return;
    }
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
  $('birth-month').value = '';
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

function fillDetail(student) {
  $('detail-name').textContent = student.name;
  $('detail-id').textContent = '学号 '+student.id;
  const volunteerNumber = volunteerNumberLabel(student);
  details($('detail-fields'),[
    ...(volunteerNumber ? [['志愿者编号',volunteerNumber]] : []),
    ['系号', departmentText(student.code)],['学院／书院',student.college],
    ['培养层次',student.stage],['入学年级',student.year+'级'],['专业',student.major],
    ['性别',student.sex],['出生日期',student.source==='current'?(birthdays.get(student.id)??'—'):'—'],['学习方式',student.mode],['名录来源',studentSourceLabels[student.source]],
    ...(student.stage==='本科生' ? [] : graduateLabels.map(([label,key])=>[label,graduateValue(student,key)])),
  ]);
}

function openDetail(student) {
  activeStudent=student;
  fillDetail(student);
  modal.showModal();
}

$('rows').addEventListener('click',event=>{
  const id = event.target.closest('button[data-student]')?.dataset.student;
  if (studentsById.has(id)) openDetail(studentsById.get(id));
});
$('close-detail').addEventListener('click',()=>modal.close());
modal.addEventListener('close',()=>{activeStudent=undefined;});
function queueQuery() {
  clearTimeout(searchTimer);
  queryRevision++;
  searchTimer = setTimeout(()=>void refreshQuery(),130);
}
$('query').addEventListener('input',queueQuery);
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
