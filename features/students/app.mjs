import {findStudents, validateRoster} from './model.mjs';

const $ = id => document.getElementById(id);
const filters = ['query', 'year', 'stage', 'source'];
const pageSize = 25;
const dateFormat = new Intl.NumberFormat('zh-CN');
const sourceLabel = {current:'在校名录', historical:'历史名录'};
let roster = null;
let matches = [];
let page = 1;
let db;

function openDirectory() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('buaa-office-student-directory', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('local');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function stored(mode, action) {
  if (!db) return Promise.reject(new Error('无法使用浏览器存储。'));
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('local', mode);
    const request = action(transaction.objectStore('local'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function renderPage() {
  const count = matches.length;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  $('notice').textContent = !roster ? '导入名录后即可查询。' : $('query').value.trim().length < 2
    ? '输入至少两个字或数字查询。' : count ? '共找到 ' + dateFormat.format(count) + ' 条记录' : '没有找到符合条件的学生记录。';
  $('results').hidden = !count;
  $('pager').hidden = count <= pageSize;
  $('page-info').textContent = '第 ' + page + ' / ' + totalPages + ' 页';
  $('prev').disabled = page === 1;
  $('next').disabled = page === totalPages;
  const rows = document.createDocumentFragment();
  for (const [id, name, college, year, stage, source] of matches.slice((page - 1) * pageSize, page * pageSize)) {
    const tr = document.createElement('tr');
    for (const value of [name, id, college, year, stage, sourceLabel[source]]) tr.insertCell().textContent = value;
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
  const years = [...new Set(value?.records.map(row => row[3]) ?? [])].sort((a, b) => b - a);
  $('year').replaceChildren(new Option('全部年份', ''), ...years.map(year => new Option(year, year)));
  $('forget').disabled = !value;
  $('source-status').textContent = message;
  refreshQuery();
}

function loadedLabel(value) {
  const current = value.records.filter(row => row[5] === 'current').length;
  return value.date + ' 整理 · ' + dateFormat.format(current) + ' 条在校名录 · ' +
    dateFormat.format(value.records.length - current) + ' 条历史补充';
}

for (const id of filters) $(id).addEventListener(id === 'query' ? 'input' : 'change', refreshQuery);
$('prev').onclick = () => { page--; renderPage(); };
$('next').onclick = () => { page++; renderPage(); };
$('roster-file').onchange = async event => {
  const file = event.currentTarget.files[0];
  event.currentTarget.value = '';
  if (!file) return;
  const upload = event.currentTarget;
  upload.disabled = true;
  $('forget').disabled = true;
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error('名录文件过大，请核对文件。');
    const value = validateRoster(JSON.parse(await file.text()));
    let fallback = '';
    try { await stored('readwrite', store => store.put(value, 'roster')); }
    catch { fallback = ' · 仅本页可用'; }
    setRoster(value, loadedLabel(value) + fallback);
    $('query').focus();
  } catch (error) {
    $('source-status').textContent = error instanceof SyntaxError ? '无法读取此文件，请选择学生名录 JSON。' : error.message;
  } finally {
    upload.disabled = false;
    $('forget').disabled = !roster;
  }
};

$('forget').onclick = async () => {
  try {
    if (db) await stored('readwrite', store => store.delete('roster'));
    setRoster(null, '当前浏览器暂无名录。');
  } catch { $('source-status').textContent = '清除失败，请重试。'; }
};

if (window.self !== window.top) new ResizeObserver(() => {
  parent.postMessage({type:'student-directory-height',height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)+8},location.origin);
}).observe(document.querySelector('main'));
try {
  db = await openDirectory();
  const prior = await stored('readonly', store => store.get('roster'));
  if (prior) {
    validateRoster(prior);
    setRoster(prior, loadedLabel(prior));
  } else setRoster(null, '当前浏览器暂无名录。');
} catch { setRoster(null, '可导入名录进行本地查询。'); }
finally { $('roster-file').disabled = false; }
