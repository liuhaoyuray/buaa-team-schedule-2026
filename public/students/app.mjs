import {findStudents, validateRoster} from './model.mjs';
import {readMonitorData, unlockMonitorData} from '../volunteer-monitor/access.mjs';

const $ = id => document.getElementById(id);
const filters = ['query', 'year', 'stage', 'source'];
const pageSize = 25;
const dateFormat = new Intl.NumberFormat('zh-CN');
const privateDialog = $('student-private');
let activeStudent = null;
let privateRequest = 0;
let privateKey;
const privateBuckets = new Map();
let roster = null;
let matches = [];
let page = 1;
const ownPage = window.self === window.top;

function renderPage() {
  const count = matches.length;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  $('notice').textContent = count ? '共 ' + dateFormat.format(count) + ' 名学生' : '没有找到符合条件的学生记录。';
  $('results').hidden = !count;
  $('pager').hidden = count <= pageSize;
  $('page-info').textContent = '第 ' + page + ' / ' + totalPages + ' 页';
  $('prev').disabled = page === 1;
  $('next').disabled = page === totalPages;
  const rows = document.createDocumentFragment();
  for (const [id, name, college, year, stage, source] of matches.slice((page - 1) * pageSize, page * pageSize)) {
    const tr = document.createElement('tr');
    const nameCell = tr.insertCell();
    if (source === 'current') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'student-name';
      button.textContent = name;
      button.setAttribute('aria-haspopup','dialog');
      button.addEventListener('click',()=>openPrivateDetails(id,name));
      nameCell.append(button);
    } else nameCell.textContent = name;
    const [major,sex,mode] = roster.profiles?.[id] || [];
    for (const value of [id,college,year,stage,major,sex,mode]) tr.insertCell().textContent = value || '—';
    rows.append(tr);
  }
  $('rows').replaceChildren(rows);
}

function refreshQuery() {
  page = 1;
  matches = roster ? findStudents(roster.records, Object.fromEntries(filters.map(id => [id, $(id).value]))) : [];
  renderPage();
}

function setRoster(value, message) {
  roster = value;
  for (const id of filters) {
    $(id).value = '';
    $(id).disabled = !value;
  }
  $('source').value = value ? 'current' : '';
  const years = [...new Set(value?.records.map(row => row[3]) ?? [])].sort((a, b) => b - a);
  $('year').replaceChildren(new Option('全部年份', ''), ...years.map(year => new Option(year, year)));
  $('query-panel').hidden = !value;
  $('source-status').textContent = message;
  refreshQuery();
}

function loadedLabel(value) {
  const current = value.records.filter(row => row[5] === 'current').length;
  return value.date + ' 整理 · ' + dateFormat.format(current) + ' 条在校名录 · ' +
    dateFormat.format(value.records.length - current) + ' 条历史补充';
}

async function privateFile(id) {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id));
  const bucket = (new Uint8Array(digest)[0] & 63).toString(16).padStart(2,'0');
  return 'protected/'+bucket+'.bin';
}

function clearPrivateFields() {
  $('private-fields').hidden = true;
  for (const field of ['cert','birth','phone']) $('private-'+field).textContent = '';
}

async function fillPrivateDetails(password) {
  const request = ++privateRequest;
  const id = activeStudent;
  if (!id) return;
  $('private-unlock').disabled = true;
  $('private-status').textContent = '正在读取资料…';
  try {
    const file = await privateFile(id);
    let rows = privateBuckets.get(file);
    if (!rows && password) {
      const result = await unlockMonitorData(import.meta.url,file,password);
      if (request !== privateRequest) return;
      privateKey = result.key;
      rows = result.value;
    } else if (!rows) {
      rows = await readMonitorData(import.meta.url,file,privateKey,{cache:'no-cache'});
    }
    if (request !== privateRequest) return;
    const records = rows instanceof Map ? rows : new Map(rows.map(([key,...fields])=>[key,fields]));
    privateBuckets.set(file,records);
    const values = records.get(id);
    if (!values) throw Error('这名学生的资料暂不可用。');
    for (const [index,field] of ['cert','birth','phone'].entries()) {
      $('private-'+field).textContent = values[index] || '未提供';
    }
    $('private-password').value = '';
    $('private-auth').hidden = true;
    $('private-status').textContent = '';
    $('private-fields').hidden = false;
  } catch (error) {
    if (request !== privateRequest) return;
    if (error.name === 'OperationError') {
      privateKey = undefined;
      privateBuckets.clear();
      $('private-auth').hidden = false;
      $('private-status').textContent = password ? '密码不正确。' : '请重新输入访问密码。';
      $('private-password').select();
    } else {
      $('private-status').textContent = error.message || '资料暂不可用。';
    }
  } finally {
    if (request === privateRequest) $('private-unlock').disabled = false;
  }
}

function openPrivateDetails(id,name) {
  activeStudent = id;
  $('private-name').textContent = name;
  $('private-id').textContent = id;
  $('private-auth').hidden = Boolean(privateKey);
  $('private-status').textContent = '';
  $('private-password').value = '';
  $('private-unlock').disabled = false;
  clearPrivateFields();
  privateDialog.showModal();
  if (privateKey) void fillPrivateDetails();
  else $('private-password').focus();
}

$('private-auth').addEventListener('submit',event=>{
  event.preventDefault();
  if (!$('private-unlock').disabled) void fillPrivateDetails($('private-password').value);
});
privateDialog.addEventListener('close',()=>{
  privateRequest++;
  activeStudent = null;
  $('private-password').value = '';
  clearPrivateFields();
});

for (const id of filters) $(id).addEventListener(id === 'query' ? 'input' : 'change', refreshQuery);
$('prev').onclick = () => { page--; renderPage(); };
$('next').onclick = () => { page++; renderPage(); };
async function loadDirectory() {
  $('reload').hidden = true;
  $('source-status').textContent = '正在加载名录…';
  try {
    const response = await fetch(new URL('roster.json', import.meta.url), {cache: 'no-cache'});
    if (!response.ok) throw new Error('读取名录失败。');
    const value = validateRoster(await response.json());
    setRoster(value, loadedLabel(value));
  } catch {
    $('source-status').textContent = '暂时无法加载名录，请重试。';
    $('reload').hidden = false;
  }
}

$('reload').onclick = loadDirectory;

if (!ownPage) new ResizeObserver(() => {
  parent.postMessage({type:'student-directory-height',height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)+8},location.origin);
}).observe(document.querySelector('main'));
$('back').hidden = !ownPage;

// Remove fragments left by links generated for the previous access flow.
if (new URLSearchParams(location.hash.slice(1)).has('access')) {
  history.replaceState(null, '', location.pathname + location.search);
}
for (const storage of ['sessionStorage', 'localStorage']) {
  try { window[storage].removeItem('buaa-office-student-directory-access'); } catch {}
}
loadDirectory();
