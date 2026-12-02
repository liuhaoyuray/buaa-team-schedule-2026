import {readCloudRoster} from './access.mjs';
import {findStudents, validateRoster} from './model.mjs';

const $ = id => document.getElementById(id);
const filters = ['query', 'year', 'stage', 'source'];
const pageSize = 25;
const dateFormat = new Intl.NumberFormat('zh-CN');
const sourceLabel = {current:'在校名录', historical:'历史名录'};
let roster = null;
let matches = [];
let page = 1;
const keyName = 'buaa-office-student-directory-access';
const ownPage = window.self === window.top;

function retrieve(storageName) {
  try { return window[storageName].getItem(keyName) ?? ''; }
  catch { return ''; }
}

function remember(storageName, key) {
  try {
    if (key) window[storageName].setItem(keyName, key);
    else window[storageName].removeItem(keyName);
    return true;
  } catch { return false; }
}

function renderPage() {
  const count = matches.length;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  $('notice').textContent = $('query').value.trim().length < 2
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
  $('lock').hidden = !value;
  $('access-form').hidden = Boolean(value);
  $('query-panel').hidden = !value;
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
async function unlock(key, persist) {
  $('unlock').disabled = true;
  $('access-key').disabled = true;
  $('source-status').textContent = '正在加载云端名录…';
  try {
    const value = validateRoster(await readCloudRoster(key));
    remember('sessionStorage', key);
    const saved = persist && remember('localStorage', key);
    setRoster(value, loadedLabel(value) + (persist && !saved ? ' · 当前浏览器无法记住授权' : ''));
    $('query').focus();
  } catch (error) {
    $('source-status').textContent = error.name === 'TypeError'
      ? '暂时无法连接云端名录，请稍后重试。' : error.message;
  } finally {
    $('access-key').disabled = false;
    $('unlock').disabled = false;
  }
}

$('access-form').onsubmit = event => {
  event.preventDefault();
  if ($('unlock').disabled) return;
  const value = $('access-key').value.trim();
  $('access-key').value = '';
  unlock(value, $('remember').checked);
};

$('lock').onclick = () => {
  remember('sessionStorage', '');
  remember('localStorage', '');
  $('remember').checked = false;
  setRoster(null, '请输入访问口令。');
  $('access-key').focus();
};

if (!ownPage) new ResizeObserver(() => {
  parent.postMessage({type:'student-directory-height',height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)+8},location.origin);
}).observe(document.querySelector('main'));
$('back').hidden = !ownPage;

const params = new URLSearchParams(location.hash.slice(1));
const shortcut = params.get('access');
if (shortcut) history.replaceState(null, '', location.pathname + location.search);
const key = shortcut || retrieve('sessionStorage') || retrieve('localStorage');
if (key) unlock(key, Boolean(shortcut) && params.get('remember') === '1');
