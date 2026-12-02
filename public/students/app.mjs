import {findStudents, validateRoster} from './model.mjs';

const $ = id => document.getElementById(id);
const filters = ['query', 'year', 'stage', 'source'];
const pageSize = 25;
const dateFormat = new Intl.NumberFormat('zh-CN');
const sourceLabel = {current:'在校名录', historical:'历史名录'};
let roster = null;
let matches = [];
let page = 1;
const ownPage = window.self === window.top;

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
