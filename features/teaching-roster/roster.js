const search = document.querySelector('#search');
const cohort = document.querySelector('#cohort');
const province = document.querySelector('#province');
const locality = document.querySelector('#locality');
const filters = [search, cohort, province, locality];
const exportButton = document.querySelector('#export');
const exportStatus = document.querySelector('#export-status');
const status = document.querySelector('#status');
const tbody = document.querySelector('#members');
const pagination = document.querySelector('.pagination');
const prev = document.querySelector('#prev');
const next = document.querySelector('#next');
const reset = document.querySelector('#reset');
let roster = [];
let page = 1;
let exporting = false;

function normalize(value) {
  return (value ?? '').toLowerCase().replace(/[\s·・]+/g, '');
}

function dispatchYearLabel(member) {
  return member.planned ? `计划${member.year}年派出` : `${member.year}年`;
}

function filteredRoster() {
  const query = normalize(search.value);
  return roster.filter(member =>
    (!cohort.value || member.cohort === Number(cohort.value)) &&
    (!province.value || member.province === province.value) &&
    (!locality.value || member.locality === locality.value) &&
    (!query || [member.name, member.volunteerId, member.college, place(member), member.organization]
      .some(value => normalize(value).includes(query)))
  );
}

const fmt = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
const panel = document.querySelector('#service-panel');
const yearFilter = panel.querySelector('#activity-year');
const activitySearch = panel.querySelector('#activity-search');
const activityRows = panel.querySelector('#activities');
const activityPrev = panel.querySelector('#activity-prev');
const activityNext = panel.querySelector('#activity-next');
const activityPageSize = 20;
let serviceData;
let currentMember;
let records = [];
let activityPage = 1;

function loadServices() {
  if (!serviceData) {
    serviceData = fetch(new URL('service-hours.json?v=20261220', import.meta.url))
      .then(response => {
        if (!response.ok) throw new Error('时长明细加载失败');
        return response.json();
      }).catch(error => {
        serviceData = null;
        throw error;
      });
  }
  return serviceData;
}

function text(selector, value) {
  document.querySelector(selector).textContent = value;
}

function place(member) {
  return [member.province, member.locality].filter(Boolean).join('') || '待定';
}

function cell(row, value, label, className) {
  const td = row.insertCell();
  td.textContent = value || '—';
  if (label) td.dataset.label = label;
  if (className) td.className = className;
  return td;
}

function activityMessage(message) {
  text('#empty', message);
  text('.service-stats', '');
  activityRows.replaceChildren();
  panel.querySelector('#empty').hidden = false;
  panel.querySelector('.service-list').hidden = true;
  panel.querySelector('.service-pager').hidden = true;
}

function renderActivities() {
  const query = normalize(activitySearch.value);
  const result = records.filter(([date, name, , unit]) =>
    date.startsWith(yearFilter.value) && (!query || [name, unit].some(v => normalize(v).includes(query)))
  );
  if (!result.length) return activityMessage('暂无匹配记录');
  const hours = result.reduce((sum, r) => sum + r[2], 0);
  const start = (activityPage - 1) * activityPageSize;
  const items = result.slice(start, start + activityPageSize);
  text('.service-stats', result.length + ' 条　' + fmt.format(hours) + ' 小时');
  activityRows.replaceChildren(...items.map(([date, title, duration, unit]) => {
    const row = document.createElement('tr');
    cell(row, date);
    cell(row, title);
    cell(row, unit, '立项单位（推定）', unit ? '' : 'no-unit');
    cell(row, fmt.format(duration), '', 'number');
    return row;
  }));
  panel.querySelector('#empty').hidden = true;
  const list = panel.querySelector('.service-list');
  list.hidden = false;
  list.scrollTop = 0;
  panel.querySelector('.service-pager').hidden = result.length <= activityPageSize;
  text('#activity-count', (start + 1) + '–' + (start + items.length) + ' / ' + result.length);
  activityPrev.disabled = start === 0;
  activityNext.disabled = start + items.length >= result.length;
}

function filterActivities() {
  activityPage = 1;
  renderActivities();
}
yearFilter.addEventListener('change', filterActivities);
activitySearch.addEventListener('input', filterActivities);
activityPrev.addEventListener('click', () => { activityPage--; renderActivities(); });
activityNext.addEventListener('click', () => { activityPage++; renderActivities(); });

// The workspace sizes the iframe to its content. Center within the visible part.
function positionPanel() {
  if (!panel.open) return;
  const frame = window.frameElement;
  const rect = frame?.getBoundingClientRect();
  const top = rect ? Math.max(0, -rect.top) : 0;
  const inset = frame && parent.innerWidth <= 760 ? 76 : 0;
  const bottom = rect ? Math.min(innerHeight, parent.innerHeight - inset - rect.top) : innerHeight;
  const height = Math.max(200, bottom - top);
  panel.style.setProperty('--visible', height + 'px');
  panel.style.top = top + height / 2 + 'px';
}
window.addEventListener('resize', positionPanel);
if (window.frameElement) {
  parent.addEventListener('scroll', positionPanel, true);
  parent.addEventListener('resize', positionPanel);
}
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    panel.close();
  }
});
panel.addEventListener('close', () => { currentMember = null; });
panel.addEventListener('click', e => {
  if (e.target !== panel) return;
  const r = panel.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) panel.close();
});

async function showMember(member) {
  currentMember = member;
  text('#service-title', member.name + '的志愿服务明细');
  text('#profile-cohort', '第' + member.cohort + '届');
  text('#profile-id', member.volunteerId);
  text('#profile-college', member.college || '—');
  text('#profile-site', place(member));
  text('#profile-total', fmt.format(member.serviceHours) + ' 小时');
  yearFilter.length = 1;
  activitySearch.value = '';
  records = [];
  activityMessage('加载中…');
  panel.showModal();
  panel.scrollTop = 0;
  positionPanel();
  try {
    const data = await loadServices();
    if (!panel.open || currentMember !== member) return;
    records = data[member.volunteerId].records;
    for (const year of new Set(records.map(r => r[0].slice(0, 4)))) {
      yearFilter.add(new Option(year + '年', year));
    }
    filterActivities();
  } catch (error) {
    console.error(error);
    if (currentMember === member) activityMessage('加载失败，请重新打开');
  }
}

function memberRow(member) {
  const row = document.createElement('tr');
  row.className = 'member';
  const name = cell(row, member.name);
  if (member.serviceHours != null) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'campus-name-link service-name';
    button.textContent = member.name;
    button.title = '查看志愿服务明细';
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => showMember(member));
    name.replaceChildren(button);
  }
  cell(row, member.college, '学院');
  cell(row, member.volunteerId, '志愿者编号');
  cell(row, member.organization, '服务单位', 'assignment');
  cell(row, member.period, '服务时间', 'assignment');
  cell(row, member.serviceHours == null ? null : fmt.format(member.serviceHours), '', member.serviceHours == null ? 'number unavailable' : 'number');
  return row;
}

function render() {
  const matches = filteredRoster();
  const known = matches.filter(m => m.serviceHours != null);
  const hours = known.reduce((sum, m) => sum + m.serviceHours, 0);
  text('#total', matches.length);
  text('#observed', known.length);
  text('#hours', known.length ? fmt.format(hours) : '—');
  text('#average', known.length ? fmt.format(hours / known.length) : '—');
  exportButton.disabled = exporting || !matches.length;
  exportStatus.hidden = true;
  const cohorts = [...new Set(matches.map(m => m.cohort))];
  page = Math.max(1, Math.min(page, cohorts.length));
  const selected = matches.filter(m => m.cohort === cohorts[page - 1]);
  const first = selected[0];
  status.textContent = first ? '第' + first.cohort + '届' : '未找到成员';
  if (first) {
    const meta = document.createElement('small');
    meta.textContent = dispatchYearLabel(first) + '　' + selected.length + ' 人';
    status.append(meta);
  }
  const wrapper = document.querySelector('.table-wrap');
  wrapper.hidden = !first;
  wrapper.scrollTop = 0;
  wrapper.scrollLeft = 0;
  pagination.hidden = cohorts.length < 2;
  text('#page-label', page + ' / ' + cohorts.length);
  prev.disabled = page === 1;
  next.disabled = page >= cohorts.length;
  prev.title = prev.disabled ? '' : '第' + cohorts[page - 2] + '届';
  next.title = next.disabled ? '' : '第' + cohorts[page] + '届';
  const pending = Boolean(first?.planned && !first.locality);
  document.querySelector('#roster-table').classList.toggle('pending', pending);
  const teams = new Map();
  for (const member of selected) {
    const key = place(member);
    if (!teams.has(key)) teams.set(key, []);
    teams.get(key).push(member);
  }
  const rows = [];
  for (const [site, members] of teams) {
    const row = document.createElement('tr');
    row.className = 'team';
    const heading = document.createElement('th');
    heading.colSpan = pending ? 4 : 6;
    heading.textContent = pending ? '服务地待定' : site;
    if (!pending) {
      const size = document.createElement('small');
      size.textContent = members.length + ' 人';
      heading.append(size);
    }
    row.append(heading);
    rows.push(row, ...members.map(memberRow));
  }
  tbody.replaceChildren(...rows);
}

function filterChanged() {
  page = 1;
  render();
}

function addOptions(select, entries) {
  for (const [value, label] of entries) select.add(new Option(label, value));
}

function updateLocalities() {
  const previous = locality.value;
  const places = roster
    .filter(member => !province.value || member.province === province.value)
    .map(member => member.locality).filter(Boolean);
  const options = [...new Set(places)];
  locality.length = 1;
  addOptions(locality, options.map(value => [value, value]));
  locality.value = options.includes(previous) ? previous : '';
}

async function exportRoster() {
  const rows = filteredRoster();
  if (!rows.length || exporting) return;
  exporting = true;
  exportButton.disabled = true;
  exportStatus.hidden = false;
  exportStatus.textContent = '正在生成 Excel…';
  try {
    if (!window.ExcelJS) await import('../vendor/exceljs-4.4.0.min.js');
    const book = new window.ExcelJS.Workbook();
    const sheet = book.addWorksheet('研支团成员名单');
    sheet.columns = [
      {header: '届次', key: 'cohort', width: 11},
      {header: '派出年份', key: 'year', width: 13},
      {header: '姓名', key: 'name', width: 22},
      {header: '志愿者编号', key: 'volunteerId', width: 22, style: {numFmt: '@'}},
      {header: '学院', key: 'college', width: 38},
      {header: '服务省区', key: 'province', width: 14},
      {header: '服务地', key: 'locality', width: 21},
      {header: '服务单位', key: 'organization', width: 37},
      {header: '服务时间', key: 'period', width: 22},
      {header: '志愿北京累计时长（小时）', key: 'serviceHours', width: 29, style: {numFmt: '#,##0.0'}},
      {header: '平台汇总采集日', key: 'serviceAsOf', width: 20},
    ];
    sheet.addRows(rows.map(member =>
      member.planned ? {...member, year: dispatchYearLabel(member)} : member
    ));
    sheet.views = [{state: 'frozen', ySplit: 1}];
    sheet.autoFilter = 'A1:K' + sheet.rowCount;
    sheet.getRow(1).eachCell(cell => {
      cell.font = {bold: true, color: {argb: 'FFFFFFFF'}};
      cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF25455F'}};
    });
    const content = await book.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([content], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }));
    const link = document.createElement('a');
    link.href = url;
    link.download = '北航历届研支团成员名单（' + rows.length + '人）.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    exportStatus.textContent = '已导出 ' + rows.length + ' 条记录。';
  } catch (error) {
    console.error(error);
    exportStatus.textContent = '导出失败，请重试。';
  } finally {
    exporting = false;
    exportButton.disabled = !filteredRoster().length;
  }
}

async function load() {
  try {
    const response = await fetch(new URL('data.json?v=20261220b', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    roster = await response.json();
    const cohorts = [...new Map(roster.map(member => [member.cohort, member])).values()];
    addOptions(cohort, cohorts.map(member =>
      [String(member.cohort), `第${member.cohort}届`]
    ));
    const provinces = [...new Set(roster.map(member => member.province).filter(Boolean))];
    addOptions(province, provinces.map(value => [value, value]));
    search.addEventListener('input', filterChanged);
    cohort.addEventListener('change', filterChanged);
    updateLocalities();
    province.addEventListener('change', () => {
      updateLocalities();
      filterChanged();
    });
    locality.addEventListener('change', filterChanged);
    exportButton.addEventListener('click', exportRoster);
    reset.addEventListener('click', () => {
      for (const control of filters) control.value = '';
      updateLocalities();
      filterChanged();
    });
    prev.addEventListener('click', () => { page -= 1; render(); });
    next.addEventListener('click', () => { page += 1; render(); });
    render();
  } catch (error) {
    console.error(error);
    status.textContent = '名单加载失败，请刷新页面后重试。';
    document.querySelector('.table-wrap').hidden = true;
    for (const control of [...filters, reset]) control.disabled = true;
  }
}

if (window.parent !== window) {
  document.documentElement.classList.add('embedded');
  const container = document.querySelector('main');
  new ResizeObserver(() => {
    window.parent.postMessage({type: 'teaching-roster-height', height: container.offsetHeight}, location.origin);
  }).observe(container);
}

load();
