import {batchKey, readPaste, readSheets, recoverJob, resultCsv, rowState, runQueue, statusLabels} from './queue.mjs';

import {clearMemberProgress, createMemberProgress, memberHistoryLock} from './member-progress.mjs';
import {environment} from './environment.mjs';

const get = id => environment.root.getElementById(id);
const parameters = environment.parameters;
if (environment.version) get('member-tool-version').textContent += ' · ' + environment.version;
const mode = parameters.get('mode') === 'activity' ? 'activity' : 'member';
const forActivity = mode === 'activity';
const sitePage = forActivity
  ? 'https://www.bv2008.cn/#/projectActivityManage/myProject/index'
  : 'https://www.bv2008.cn/#/volunteerManage/myMembers';
const labels = forActivity ? {...statusLabels, existing: '已在活动', rejected: '未添加'} : statusLabels;
const scope = target => target?.id && (forActivity
  ? 'activity:' + JSON.stringify([target.id, target.activityId, target.postId])
  : target.id);
const problemStates = new Set(['unknown', 'invalid', 'rejected']);
let target = null;
let source = null;
let batch = null;
let running = false;
let loading = false;
let pause = false;
let activeRow = null;
let reviewRows = [];
const selectedReview = new Set();
let resultPage = 0;
const resultPageSize = 50;
const progress = createMemberProgress(environment.storage);

const notice = text => { get('notice').textContent = text; };
const mask = cert => cert.length > 7 ? cert.slice(0, 3) + '••••' + cert.slice(-4) : (cert ? '••••' : '—');
const message = environment.message;

for (const option of ['member', 'activity']) {
  const url = new URL(location.href);
  url.searchParams.set('mode', option);
  const link = get('mode-' + option);
  if (!link) continue;
  link.href = url.href;
  if (option === mode) link.setAttribute('aria-current', 'page');
}
const hoursLink = get('mode-hours');
if (hoursLink && environment.parameters.get('tab')) {
  const hoursUrl = new URL(hoursLink.href);
  hoursUrl.searchParams.set('tab', environment.parameters.get('tab'));
  hoursLink.href = hoursUrl.href;
}
if (forActivity) {
  document.title = '志愿北京 · 活动岗位';
  get('mode-title').textContent = '活动岗位志愿者';
  get('mode-description').textContent = '打开活动的一个岗位，从当前团体成员中匹配并添加名单里的志愿者。';
  get('target-title').textContent = '1. 核对活动与岗位';
  get('target-hint').textContent = '在官网打开「活动管理 → 我的活动」，展开目标活动，在对应岗位点「招募」。进入「已录用」后点扩展图标。';
  get('roster-hint').textContent = '请选择含「姓名」与「志愿者编号」或「证件号码」表头的 Excel。两列都有时优先使用志愿者编号。';
  get('sheet-hint').prepend('每批最多 500 人。');
  get('paste-label').textContent = '粘贴名单，保留表头';
  get('confirm-label').textContent = '我已在官网核对团体、活动和岗位，并确认将名单添加到这个岗位。';
  get('retry').textContent = '重跑未添加项';
  get('queue-hint').textContent = '每次提交最多等 90 秒，结果不明时会暂停并保留进度。';
  get('existing-option').textContent = '已在活动';
  get('id-heading').textContent = '匹配依据';
  get('review-unregistered').hidden = true;
  get('review-invalid-identity').hidden = true;
  get('review-hint').textContent = '请先在目标岗位的「已录用」名单核对，再选下面对应的结果。';
}

async function withJob(key, action) {
  return navigator.locks.request(memberHistoryLock, {mode: 'shared', ifAvailable: true}, history => {
    if (!history) throw Error('另一个面板正在清除添加历史，请稍后重试。');
    return navigator.locks.request(key, {ifAvailable: true}, async lock => {
      if (!lock) throw Error('这份名单正在另一个录入面板处理，请在那个面板继续。');
      const saved = await progress.read(key);
      const legacy = saved ? undefined : (await environment.storage.get(key))[key];
      const interrupted = saved?.inFlight;
      const job = recoverJob(saved || legacy);
      if (legacy) await progress.write(key, job, Object.keys(job.results).map(Number));
      else if (interrupted != null) await progress.write(key, job, [interrupted]);
      return action(job);
    });
  });
}

function showReview(rows, text) {
  reviewRows = rows;
  get('review-text').textContent = text;
  get('review').returnValue = 'cancel';
  get('review').showModal();
}

function render() {
  environment.setBusy?.(running);
  const rows = batch?.rows || [];
  const counts = {};
  let numbered=0;
  for (const row of rows) {
    const {status,volunteerNumber} = rowState(batch.job, row);
    if(volunteerNumber) numbered++;
    counts[status] = (counts[status] || 0) + 1;
  }
  const locked = running || loading;
  const confirmed = get('confirm').checked && !!target;
  const reviewBlocks = forActivity && Boolean(counts.unknown);
  get('start').disabled = locked || !confirmed || !counts.pending || reviewBlocks;
  get('retry').disabled = locked || !confirmed || !counts.rejected || reviewBlocks;
  get('pause').disabled = !running || pause;
  get('download').disabled = locked || !rows.length;
  const exportNumbers=get('download-numbers');
  if(exportNumbers){
    exportNumbers.hidden=!counts.added;
    exportNumbers.disabled=locked || !numbered;
    exportNumbers.textContent='导出编号 '+numbered+'/'+(counts.added||0);
    exportNumbers.title='仅导出这次新增且已核实编号的学生，编号按文本保存';
  }
  get('clear-history').disabled = locked;
  for (const id of ['workbook', 'sheet', 'paste', 'read-paste', 'confirm', 'connect']) get(id).disabled = locked;
  get('counts').textContent = rows.length
    ? ['共 ' + rows.length + ' 条', ...Object.entries(labels)
      .filter(([key]) => counts[key]).map(([key, label]) => label + ' ' + counts[key])].join(' · ')
    : '';
  const meter = get('member-progress');
  if (meter) {
    meter.hidden = !rows.length;
    meter.max = rows.length || 1;
    meter.value = rows.length - (counts.pending || 0);
  }
  const filter = get('filter').value;
  const visibleRows = filter === 'all' ? rows : rows.filter(row => {
    const {status} = rowState(batch.job, row);
    return filter === 'problem' ? problemStates.has(status) : filter === status;
  });
  const pageCount = Math.ceil(visibleRows.length / resultPageSize);
  resultPage = Math.min(resultPage, Math.max(0, pageCount - 1));
  get('result-pages').hidden = pageCount <= 1;
  get('result-page').textContent = '第 ' + (resultPage + 1) + ' / ' + pageCount + ' 页';
  get('result-prev').disabled = resultPage === 0;
  get('result-next').disabled = resultPage + 1 >= pageCount;
  const jump = get('result-jump-number');
  jump.max = Math.max(1, pageCount);
  if (environment.root.activeElement !== jump) jump.value = resultPage + 1;
  const rendered = [];
  const start = resultPage * resultPageSize;
  const pageRows = visibleRows.slice(start, start + resultPageSize);
  const awaiting = new Set(counts.unknown ? rows.filter(row => rowState(batch.job, row).status === 'unknown').map(row => row.row) : []);
  for (const row of selectedReview) if (!awaiting.has(row)) selectedReview.delete(row);
  get('review-actions').hidden = get('review-selection-heading').hidden = !awaiting.size;
  get('select-review-page').disabled = locked || !pageRows.some(row => awaiting.has(row.row));
  get('select-review-page').onclick = () => {
    for (const row of pageRows) if (awaiting.has(row.row)) selectedReview.add(row.row);
    render();
  };
  get('select-review-all').disabled = locked || !awaiting.size;
  get('select-review-all').onclick = () => {
    for (const row of awaiting) selectedReview.add(row);
    render();
  };
  get('review-selected-count').textContent = '已选 ' + selectedReview.size + ' 条';
  get('unselect-review').disabled = locked || !selectedReview.size;
  get('review-selected').disabled = locked || !target || !selectedReview.size;
  for (const row of pageRows) {
    const {status, reason, volunteerNumber} = rowState(batch.job, row);
    const tr = document.createElement('tr');
    tr.dataset.state = status;
    if (awaiting.size) {
      const cell = tr.insertCell();
      if (status === 'unknown') {
        const selection = document.createElement('input');
        selection.type = 'checkbox';
        selection.checked = selectedReview.has(row.row);
        selection.disabled = locked;
        selection.setAttribute('aria-label', '选择原表第 ' + row.row + ' 行');
        selection.addEventListener('change', () => {
          if (selection.checked) selectedReview.add(row.row);
          else selectedReview.delete(row.row);
          render();
        });
        cell.append(selection);
      }
    }
    const idDisplay = forActivity && row.cert
      ? (row.identifier === 'number' ? '编号 ' : '证件 ') + mask(row.cert)
      : mask(row.cert);
    for (const value of [row.row, row.name || '—', idDisplay, activeRow === row.row ? '正在处理' : labels[status], volunteerNumber || reason || '—']) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    }
    if (status === 'unknown') {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '记录核对结果';
      button.disabled = locked || !target;
      button.addEventListener('click', () =>
        showReview([row.row], '原表第 ' + row.row + ' 行 · ' + row.name + ' · ' + mask(row.cert)));
      tr.lastElementChild.append(' ', button);
    }
    rendered.push(tr);
  }
  get('results').replaceChildren(...rendered);
  environment.workbench?.members({counts,total:rows.length,running,pause,loading,reviewBlocks,visible:visibleRows.length});
}

const readTarget = () => environment.readTarget(mode);

async function connect() {
  const current = await readTarget();
  const changed = scope(target) !== scope(current) || target?.name !== current.name;
  target = current.id ? current : null;
  get('target').textContent = target
    ? '当前团体 · ' + target.name + (forActivity
      ? ' ｜ 活动尾号 ' + target.activityId.slice(-8) + ' · 岗位尾号 ' + target.postId.slice(-8) : '')
    : current.reason;
  if (get('member-progress')) get('go-site').hidden = get('target-hint').hidden = Boolean(target);
  if (changed) {
    get('confirm').checked = false;
    batch = null;
  }
}

async function loadBatch() {
  batch = null;
  selectedReview.clear();
  get('filter').value = 'all';
  resultPage = 0;
  get('confirm').checked = false;
  if (!source) return;
  const rows = source.sheets ? source.sheets[Number(get('sheet').value)].read() : source.rows;
  if (!target) {
    batch = {rows, job: recoverJob()};
    notice('名单已读取。请先连接官网对应页面，再核对目标。');
    return;
  }
  const key = await batchKey(scope(target), source.sheets ? source.sheets[Number(get('sheet').value)].name : '', source.bytes);
  await withJob(key, job => { batch = {key, rows, job}; });
  notice(batch.rows.some(row => rowState(batch.job, row).status !== 'pending')
    ? '已读入名单。请检查预览里的异常与历史进度。' : '名单已读取，请核对后开始。');
}

async function load(action, {clearOnError = false} = {}) {
  if (loading || running) return;
  loading = true;
  render();
  try {
    await action();
  } catch (error) {
    if (clearOnError) batch = null;
    notice(error.message || '操作失败，请检查名单。');
  } finally {
    loading = false;
    render();
  }
}

get('connect').addEventListener('click', () => load(async () => {
  await connect();
  await loadBatch();
}, {clearOnError: true}));
get('go-site').addEventListener('click', () => environment.openTarget(sitePage));
get('workbook').addEventListener('change', () => load(async () => {
  source = null;
  get('sheet-label').hidden = true;
  const file = get('workbook').files[0];
  if (!file) return loadBatch();
  if (!/\.xlsx$/i.test(file.name) || file.size > 8 * 1024 * 1024) {
    throw Error('请选择不超过 8 MB 的 .xlsx 文件。');
  }
  const bytes = await file.arrayBuffer();
  let sheets;
  try {
    sheets = await readSheets(bytes, environment.ExcelJS || globalThis.ExcelJS, mode);
  } catch (error) {
    throw Error(/没有找到/.test(error.message) ? error.message : '无法读取这份 Excel，请检查文件或改用粘贴。');
  }
  const selector = get('sheet');
  selector.replaceChildren(...sheets.map(({name}, index) => new Option(name, index)));
  get('sheet-label').hidden = sheets.length < 2;
  source = {sheets, bytes};
  get('paste').value = '';
  await loadBatch();
}, {clearOnError: true}));
get('sheet').addEventListener('change', () => load(loadBatch, {clearOnError: true}));
get('read-paste').addEventListener('click', () => load(async () => {
  source = null;
  get('workbook').value = '';
  get('sheet-label').hidden = true;
  const text = get('paste').value;
  const rows = readPaste(text, mode);
  source = {rows, bytes: new TextEncoder().encode(text.replace(/\r\n/g, '\n'))};
  get('paste').value = '';
  await loadBatch();
  get('paste').closest('details').open = false;
}, {clearOnError: true}));

async function run(retry) {
  if (running || loading || !batch?.key || !target || !get('confirm').checked) return;
  running = true;
  pause = false;
  render();
  try {
    await navigator.locks.request('member-import-running', {ifAvailable: true}, async lock => {
      if (!lock) throw Error('另一个录入面板正在添加成员，请先结束那批。');
      await runBatch(retry);
    });
  } catch (error) {
    get('confirm').checked = false;
    notice(error.message || '无法保存进度，已暂停。');
  } finally {
    running = false;
    activeRow = null;
    render();
  }
}

async function runBatch(retry) {
  await withJob(batch.key, async job => {
    batch.job = job;
    const current = await readTarget();
    if (scope(current) !== scope(target) || current.name !== target.name) {
      get('confirm').checked = false;
      notice('官网目标已变化，请重新检查并核对目标。');
      return;
    }
    if (current.busy) {
      notice('官网上一条提交还在处理中，请稍后再继续。');
      return;
    }
    notice('正在处理，官网加载较慢时会自动等待，请保持页面打开。');
    const result = await runQueue({
      job,
      rows: batch.rows,
      retry,
      continueUnknown: !forActivity,
      afterAdded: environment.numberReader && (row=>{
        notice('原表第 '+row.row+' 行已添加，正在核对志愿者编号…');
        return environment.numberReader.after(row);
      }),
      save: (updated, row) => progress.write(batch.key, updated, row == null ? [] : [row]),
      submit: (row,retrySpinner = false) => message({type: mode + '-submit', orgId: target.id, target, retrySpinner,
        name: row.name, cert: row.cert, identifier: row.identifier}),
      stopped: () => pause,
      update: (row, retrying) => {
        activeRow = row;
        if(row!=null && !retrying) environment.numberReader?.begin(target.id);
        if (!forActivity && !pause && row != null) {
          notice('原表第 '+row+' 行 · '+(retrying ? '官网持续加载，已取消。正在重试一次。' : '正在添加成员…'));
        }
        render();
      },
    });
    notice(result);
  });
}
get('start').addEventListener('click', () => run(false));
get('retry').addEventListener('click', () => run(true));
get('pause').addEventListener('click', () => {
  pause = true;
  notice('当前这条处理完成后暂停。');
  render();
});

get('unselect-review').addEventListener('click', () => { selectedReview.clear(); render(); });
get('review-selected').addEventListener('click', () => {
  showReview([...selectedReview], '将同一个核对结果应用到已选的 ' + selectedReview.size + ' 条记录。');
});
get('review').addEventListener('close', () => {
  const decision = get('review').returnValue;
  const rows = reviewRows;
  reviewRows = [];
  if (!['pending', 'added', ...(!forActivity ? ['unregistered','invalid-identity'] : [])].includes(decision) || !rows.length || !batch?.key) return;
  load(async () => {
    await withJob(batch.key, async job => {
      const current = await readTarget();
      if (scope(current) !== scope(target) || current.name !== target?.name || current.busy) {
        throw Error('请确认官网仍在原目标页面，且上一条提交已结束。');
      }
      const changed = rows.filter(row => job.results[row]?.status === 'unknown');
      for (const row of changed) {
        if (decision === 'pending') delete job.results[row];
        else if (decision === 'unregistered') {
          job.results[row] = {status: 'rejected', code: 'not-registered', reason: '管理员已核对尚未注册为志愿者'};
        } else if (decision === 'invalid-identity') {
          job.results[row] = {status: 'rejected', code: 'invalid-identity', reason: '管理员已核对官网提示输入信息有误'};
        } else job.results[row] = {status: 'added', reason: '管理员已在官网核对'};
      }
      if (changed.length) await progress.write(batch.key, job, changed);
      batch.job = job;
      notice(changed.length ? '已记录 ' + changed.length + ' 条核对结果。' : '所选记录的状态已更新。');
    });
  });
});

get('clear-history').addEventListener('click', () => {
  get('clear-current-history').disabled = !batch?.key;
  get('history-dialog').returnValue = 'cancel';
  get('history-dialog').showModal();
});
get('history-dialog').addEventListener('close', () => {
  const selection = get('history-dialog').returnValue;
  if (selection !== 'all' && !(selection === 'current' && batch?.key)) return;
  load(async () => {
    await navigator.locks.request(memberHistoryLock, {ifAvailable: true}, async lock => {
      if (!lock) throw Error('有面板正在处理添加名单，请暂停后再清除历史。');
      await clearMemberProgress(environment.storage, selection === 'current' ? batch.key : undefined);
    });
    if (batch) batch.job = recoverJob();
    selectedReview.clear();
    get('confirm').checked = false;
    get('filter').value = 'all';
    resultPage = 0;
    notice('已清除' + (selection === 'current' ? '本批' : '全部') + '本地添加历史。');
  });
});

function downloadMemberFile(blob,filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  (environment.root.body || environment.root).append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
get('download').addEventListener('click', () => {
  if (!batch) return;
  downloadMemberFile(new Blob([resultCsv(batch.job, batch.rows, labels)], {type: 'text/csv;charset=utf-8'}),
    forActivity ? '志愿北京活动志愿者添加结果.csv' : '志愿北京成员添加结果.csv');
});
get('download-numbers')?.addEventListener('click', async () => {
  if (!batch || running || loading || forActivity) return;
  try {
    const book=new environment.ExcelJS.Workbook();
    const sheet=book.addWorksheet('新增成员',{views:[{state:'frozen',ySplit:1}]});
    sheet.columns=[{header:'姓名',width:25},{header:'志愿者编号',width:28,style:{numFmt:'@'}},{header:'原表行号',width:14}];
    sheet.getRow(1).font={bold:true};
    for(const row of batch.rows){
      const result=rowState(batch.job,row);
      if(result.status==='added' && result.volunteerNumber) sheet.addRow([row.name,String(result.volunteerNumber),row.row]);
    }
    if(sheet.rowCount<2)return;
    sheet.autoFilter='A1:C1';
    const bytes=await book.xlsx.writeBuffer();
    downloadMemberFile(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'志愿北京新增成员编号.xlsx');
  }catch{ notice('编号表导出失败。已保存进度，可重试导出。'); }
});
get('confirm').addEventListener('change', render);
get('filter').addEventListener('change', () => { resultPage = 0; render(); });
get('result-prev').addEventListener('click', () => { resultPage--; render(); });
get('result-next').addEventListener('click', () => { resultPage++; render(); });
get('result-jump').addEventListener('submit', event => {
  event.preventDefault();
  const jump = get('result-jump-number');
  if (!jump.checkValidity()) return;
  resultPage = jump.valueAsNumber - 1;
  render();
});
window.addEventListener('beforeunload', event => {
  if (!running) return;
  event.preventDefault();
  event.returnValue = true;
}, environment.signal ? {signal: environment.signal} : undefined);
load(connect);
