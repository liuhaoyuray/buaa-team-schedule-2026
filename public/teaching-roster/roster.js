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
const pageSize = 20;
const mobileLabels = ['', '', '志愿者编号', '累计时长', '学院', '服务地', '服务单位', '服务时间'];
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
    (!query || [member.name, member.volunteerId, member.college, member.province, member.locality, member.organization]
      .some(value => normalize(value).includes(query)))
  );
}

const fmt = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
const serviceTemplate = document.querySelector('#service-template');
let serviceData;
let expanded;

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

function collapseService(restoreFocus = true) {
  if (!expanded) return;
  const {button, row} = expanded;
  expanded = null;
  button.setAttribute('aria-expanded', 'false');
  button.removeAttribute('aria-controls');
  row.remove();
  if (restoreFocus) button.focus();
}

function totalHours(records) {
  return records.reduce((sum, record) => sum + record[2], 0);
}

function activityItem([date, title, hours, unit]) {
  const item = document.createElement('li');
  const time = document.createElement('time');
  time.dateTime = date;
  time.textContent = date;
  const activity = document.createElement('div');
  activity.textContent = title || '原表未列活动名称';
  if (unit) {
    const org = document.createElement('small');
    org.textContent = '立项单位（推定）　' + unit;
    activity.append(org);
  }
  const amount = document.createElement('strong');
  amount.textContent = fmt.format(hours) + ' 小时';
  item.append(time, activity, amount);
  return item;
}

async function toggleService(member, button) {
  if (expanded?.button === button) return collapseService();
  collapseService(false);
  const row = serviceTemplate.content.firstElementChild.cloneNode(true);
  expanded = {button, row};
  button.setAttribute('aria-expanded', 'true');
  button.setAttribute('aria-controls', 'service-panel');
  button.closest('tr').after(row);
  const get = selector => row.querySelector(selector);
  const title = get('h2');
  title.textContent = member.name + '的志愿服务明细';
  const summary = get('.service-summary');
  summary.textContent = '正在加载时长明细…';
  get('.close-service').addEventListener('click', () => collapseService());
  row.addEventListener('keydown', event => {
    if (event.key === 'Escape') collapseService();
  });
  title.focus({preventScroll:true});
  button.closest('tr').scrollIntoView({block:'start', inline:'nearest'});
  try {
    const entries = await loadServices();
    if (expanded?.row !== row) return;
    const {asOf, records} = entries[member.volunteerId];
    const hours = totalHours(records);
    summary.textContent = '志愿北京累计 ' + fmt.format(member.serviceHours) + ' 小时（' + member.serviceCount +
      ' 条）　已收录 ' + fmt.format(hours) + ' 小时（' + records.length + ' 条）';
    const missing = member.serviceCount - records.length;
    const difference = member.serviceHours - hours;
    if (missing || difference) {
      const gap = get('.service-gap');
      gap.hidden = false;
      gap.textContent = '平台汇总比本页明细多 ' + missing + ' 条，共 ' + fmt.format(difference) +
        ' 小时。明细和汇总采集日期不同，以下仅列出已采集的活动。';
    }
    const year = get('select');
    const query = get('input');
    const list = get('.service-list');
    const stats = get('.service-stats');
    for (const value of new Set(records.map(r => r[0].slice(0, 4)))) {
      year.add(new Option(value + '年', value));
    }
    function showActivities() {
      const term = normalize(query.value);
      const filtered = records.filter(([date, name, , unit]) =>
        date.startsWith(year.value) && (!term || [name, unit].some(value => normalize(value).includes(term)))
      );
      stats.textContent = filtered.length ? filtered.length + ' 条，合计 ' +
        fmt.format(totalHours(filtered)) + ' 小时' : '没有匹配的活动';
      list.hidden = !filtered.length;
      get('ol').replaceChildren(...filtered.map(activityItem));
      list.scrollTop = 0;
    }
    get('.service-filters').hidden = false;
    year.addEventListener('change', showActivities);
    query.addEventListener('input', showActivities);
    get('.service-source').textContent = '明细采集于 ' + asOf + '　平台汇总采集于 ' + member.serviceAsOf;
    showActivities();
  } catch (error) {
    console.error(error);
    summary.textContent = '时长明细暂时无法加载，请收起后重新打开。';
  }
}

function render() {
  collapseService(false);
  const matches = filteredRoster();
  exportButton.disabled = exporting || !matches.length;
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  page = Math.min(page, pageCount);
  const offset = (page - 1) * pageSize;
  const result = matches.slice(offset, offset + pageSize);
  const rows = result.map(member => {
    const row = document.createElement('tr');
    const cells = [
      `第${member.cohort}届 / ${dispatchYearLabel(member)}`,
      member.name,
      member.volunteerId,
      member.serviceHours == null ? null : fmt.format(member.serviceHours) + ' 小时',
      member.college,
      [member.province, member.locality].filter(Boolean).join(' '),
      member.organization,
      member.period,
    ];
    row.setAttribute('role', 'row');
    for (const [index, value] of cells.entries()) {
      const cell = row.insertCell();
      cell.setAttribute('role', 'cell');
      if (mobileLabels[index]) cell.dataset.label = mobileLabels[index];
      if (index === 1 && member.serviceHours != null) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'service-name';
        button.textContent = member.name;
        button.title = '查看志愿服务明细';
        button.setAttribute('aria-expanded', 'false');
        button.addEventListener('click', () => toggleService(member, button));
        cell.append(button);
      } else {
        if (index === 3 && value) cell.className = 'hour-column';
        cell.textContent = value || '—';
      }
    }
    return row;
  });
  tbody.replaceChildren(...rows);
  status.textContent = result.length
    ? `共 ${matches.length} 人，显示第 ${offset + 1}–${offset + result.length} 条`
    : '没有符合条件的成员。';
  document.querySelector('.table-wrap').hidden = !result.length;
  pagination.hidden = pageCount <= 1;
  document.querySelector('#page-label').textContent = `第 ${page} / ${pageCount} 页`;
  prev.disabled = page === 1;
  next.disabled = page === pageCount;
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
  const options = [...new Set(places)].sort((a, b) => a.localeCompare(b, 'zh-CN'));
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
    const response = await fetch(new URL('data.json?v=20261220', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    roster = await response.json();
    const cohorts = [...new Map(roster.map(member => [member.cohort, member])).values()];
    addOptions(cohort, cohorts.map(member =>
      [String(member.cohort), `第${member.cohort}届（${dispatchYearLabel(member)}）`]
    ));
    const provinces = [...new Set(roster.map(member => member.province).filter(Boolean))];
    addOptions(province, provinces.map(value => [value, value]));
    const [latest, earliest] = [cohorts[0], cohorts.at(-1)];
    document.querySelector('#coverage').textContent =
      `${earliest.year}—${latest.year}年 · 第${earliest.cohort}至${latest.cohort}届 · ${roster.length} 条记录`;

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
