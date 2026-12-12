const projectListRoutes = {
  own:'#/projectActivityManage/myProject/index',
  junior:'#/projectActivityManage/juniorActivityReview',
};
const catalogRowId = /(?:活动\s*(?:ID|编号)|项目\s*ID)\s*[:：]\s*(\d{5,24})(?!\d)/i;
const catalogMask = /[*＊●•]{2,}/;
const catalogLabels = {
  organization:['活动团体','发布团体','立项单位','发起团体','团体名称'],
  name:['活动名称','项目名称'],
  location:['活动地点','服务地点','活动地址','详细地址','服务地址'],
  region:['所在区域','活动区域','所属区域','区域'],
  serviceTime:['服务时间','服务日期','活动起止日期','活动时间'],
  category:['服务类别'],beneficiaries:['服务对象'],description:['活动描述','活动简介','项目描述'],
};
const catalogPause = ms=>new Promise(resolve=>setTimeout(resolve,ms));
const catalogText = element=>(element?.innerText || element?.textContent || '').trim();
const catalogShown = element=>Boolean(element && element.getClientRects().length && !element.closest('[hidden],[aria-hidden="true"]'));
const catalogInteractive = 'button,a,[role="button"],[role="tab"],.ant-tabs-tab,.el-tabs__item,.ivu-tabs-tab';
const catalogEye = 'button[aria-label*="显示"],[title*="点击查看"],.anticon-eye-invisible,.el-icon-view,.ivu-icon-ios-eye,img[src*="/ttqx/eye"]';

function revealCatalogField(holder) {
  const eye = holder?.querySelector(catalogEye);
  if (!eye || eye.dataset.buaaProjectRevealed || !catalogShown(eye)) return false;
  eye.dataset.buaaProjectRevealed = '1';
  (eye.closest('button,a,[role=button]') || eye).click();
  return true;
}

function catalogLabelValue(text, labels) {
  const compact = text.replace(/[\r\n]+/g,' ').trim();
  const marker = labels.join('|');
  return compact.match(new RegExp('(?:'+marker+')\\s*[:：]\\s*(.*?)(?=\\s+(?:活动ID|项目ID|区域|活动团体|活动名称|分享)\\s*[:：]?|$)','i'))?.[1].trim() || '';
}

function catalogTable(doc) {
  const tables = [...doc.querySelectorAll('table')].filter(catalogShown);
  const header = tables.find(table=>/活动信息|活动名称/.test(catalogText(table.tHead)));
  if (!header) return null;
  // A table with fixed columns may render its header separately from its rows.
  return header.tBodies.length ? header :
    [...(header.closest('.ant-table-wrapper') || header.parentElement.parentElement).querySelectorAll('table')]
      .find(table=>catalogShown(table) && table.tBodies.length) || header;
}

function catalogListRows(doc, scope, status, group) {
  const table = catalogTable(doc);
  if (!table) return [];
  const rows = new Map();
  const headers = [...(table.tHead?.rows[0]?.cells || [])].map(catalogText);
  const dateColumn = headers.findIndex(text=>text==='活动起止日期');
  for (const row of table.querySelectorAll('tbody tr')) {
    if (!catalogShown(row)) continue;
    const source = [...row.cells].find(cell=>catalogRowId.test(catalogText(cell)));
    const first = catalogText(source);
    if (!first) continue;
    const match = catalogRowId.exec(first);
    const id = projectActivityId(match[1]);
    const name = first.slice(0,match.index).replace(/(?:活动团体|发布团体|立项单位|发起团体|团体名称)\s*[:：][\s\S]*$/,'').trim();
    let rawOrganization = scope==='own' ? group : catalogLabelValue(first,catalogLabels.organization);
    if (catalogMask.test(rawOrganization) && revealCatalogField(source)) {
      rawOrganization = catalogLabelValue(catalogText(source),catalogLabels.organization);
    }
    const organization = catalogMask.test(rawOrganization) ? '' : rawOrganization;
    if (!name || !id) continue;
    const region = catalogLabelValue(first,catalogLabels.region);
    const serviceTime = dateColumn<0 ? '' : catalogText(row.cells[dateColumn]);
    rows.set(id,{id,name,organization,status,scope,region,serviceTime,observedAt:new Date().toISOString()});
  }
  return [...rows.values()];
}

function catalogDetailFields(doc, id) {
  const root = doc.querySelector('#app') || doc.body;
  const items = [...root.querySelectorAll('label,dt,th,span,p,div, h2,h3,h4')].filter(element=>
    catalogShown(element) && element.childElementCount===0 && catalogText(element).length<30);
  function locate(labels) {
    const label = items.find(element=>labels.includes(catalogText(element).replace(/\s*[:：]$/,'').trim()));
    if (!label) return {};
    let holder = label;
    for (let depth=0; depth<3 && holder && holder!==root; depth++,holder=holder.parentElement) {
      const value = holder.nextElementSibling;
      if (!value || !catalogShown(value)) continue;
      const text = catalogText(value);
      if (text && !/^(?:活动|服务|招募|打卡|报名)[^\n]{0,10}[：:]$/.test(text)) {
        return {text,value};
      }
    }
    return {};
  }
  const fieldId = locate(['活动ID','活动编号','项目ID']).text?.match(/^\d{5,24}$/)?.[0];
  const name = locate(catalogLabels.name).text;
  if (fieldId!==id || !name) return null;
  const result = {id,name};
  for (const [field,labels] of Object.entries(catalogLabels)) {
    if (field==='name') continue;
    const {text,value} = locate(labels);
    if (text && catalogMask.test(text) && ['organization','location','description'].includes(field)) {
      if (revealCatalogField(value) || revealCatalogField(value?.parentElement)) return null;
      continue;
    }
    if (text) result[field] = text;
  }
  return result;
}

function projectCollectorGroup() {
  let active;
  const type = 'buaa-volunteer-group-result';
  const receive = event=>{try {active = JSON.parse(event.detail);} catch {}};
  document.addEventListener(type,receive,{once:true});
  document.dispatchEvent(new CustomEvent('buaa-volunteer-read-group'));
  document.removeEventListener(type,receive);
  return active?.name || '';
}

function createProjectCollector(ExcelJS) {
  const element = document.createElement('div');
  element.className = 'workbench-tool';
  element.innerHTML = `
    <article class="card">
      <h2>活动台账</h2>
      <div class="row">
        <label>范围 <select data-project="scope"><option value="own">联合会本级</option><option value="junior">二级团体</option></select></label>
        <label>状态 <select data-project="state"><option>运行中</option><option selected>已结项</option></select></label>
        <label>每批页数 <select data-project="pages"><option>1</option><option selected>3</option><option>5</option><option>10</option></select></label>
      </div>
      <p class="hint">从官网当前页开始。本级按左侧项目目录分批采集。切换目录后可以继续，台账会按活动 ID 合并。</p>
      <div class="row">
        <button type="button" data-project="go">打开官网列表</button>
        <button type="button" class="primary" data-project="collect">采集本批</button>
        <button type="button" data-project="pause" disabled>暂停</button>
        <button type="button" data-project="retry">补采缺失详情</button>
      </div>
      <p data-project="status" role="status"></p>
      <div class="row">
        <button type="button" data-project="export">导出台账 Excel</button>
        <button type="button" data-project="sync">同步到监控平台</button>
        <a data-project="publish" target="_blank" rel="noopener noreferrer" hidden>打开监控发布页</a>
      </div>
    </article>`;
  const get = key=>element.querySelector('[data-project="'+key+'"]');
  const status = value=>{get('status').textContent = value;};
  const savedKey = 'buaa-project-catalog-v1';
  const groupRequired = ()=>{
    if (projectCollectorGroup()!==projectCatalogGroup) throw Error('请先切换到北京航空航天大学志愿者联合会。');
  };
  let running = false, stopped = false, detailFrame;
  const lookup = async()=>(await GM.getValue(savedKey)) || {projects:[]};
  const scope = ()=>get('scope').value;
  const selectedStatus = ()=>get('state').value;
  function setBusy(value) {
    running = value;
    for (const key of ['go','collect','scope','state','pages','retry','export','sync']) get(key).disabled = value;
    get('pause').disabled = !value;
  }
  async function until(test,message,ms=12000) {
    const deadline = Date.now()+ms;
    while (Date.now()<deadline && !stopped) {
      const value = test();
      if (value) return value;
      await catalogPause(180);
    }
    if (stopped) return null;
    throw Error(message);
  }
  const tab = label=>[...document.querySelectorAll(catalogInteractive)]
    .find(item=>catalogShown(item) && catalogText(item)===label &&
      (item.matches('[role=tab],.ant-tabs-tab,.el-tabs__item,.ivu-tabs-tab') ||
       item.closest('.ant-tabs-nav,.el-tabs__nav,.ivu-tabs-nav,.ant-tabs-nav-list')));
  const isActive = item=>item && (item.matches('[aria-selected="true"],.ant-tabs-tab-active,.ivu-tabs-tab-active,.is-active') ||
    item.closest('.ant-tabs-tab-active,.ivu-tabs-tab-active,.is-active'));
  const listReady = ()=>catalogTable(document) && ![...document.querySelectorAll(
    '.ant-spin-spinning,.el-loading-mask,[aria-busy=true]'
  )].some(item=>catalogShown(item) && !element.contains(item));
  async function openList() {
    groupRequired();
    const route = projectListRoutes[scope()];
    const changing = location.hash.split('?')[0]!==route;
    const priorTable = changing ? catalogTable(document) : null;
    if (changing) location.hash = route;
    const control = await until(()=>location.hash.split('?')[0]===route &&
      (!priorTable || !priorTable.isConnected) && tab(selectedStatus()),'官网活动列表尚未打开。');
    if (!control) return;
    if (!isActive(control)) {
      control.click();
      await until(()=>isActive(tab(selectedStatus())),'未能确认已切到所选活动状态。');
      await catalogPause(420);
    }
    await until(listReady,'活动列表没有加载完成。');
  }
  const pageNext = ()=>[...document.querySelectorAll(
    '.ant-pagination-next,.el-pagination .btn-next,.ivu-page-next,[aria-label="Next Page"],[title="下一页"]'
  )].find(item=>catalogShown(item) && !item.closest('[aria-disabled=true],.ant-pagination-disabled,.ivu-page-disabled,[disabled]'));
  const fingerprint = ()=>catalogListRows(document,scope(),selectedStatus(),projectCatalogGroup).map(row=>row.id).join(',');
  async function advance() {
    const next = pageNext();
    if (!next) return false;
    const prior = fingerprint();
    (next.querySelector('button,a') || next).click();
    return Boolean(await until(()=>listReady() && fingerprint() && fingerprint()!==prior,
      '官网下一页没有返回新活动，当前进度已保存。'));
  }
  async function readDetails(row) {
    detailFrame?.remove();
    detailFrame = document.createElement('iframe');
    detailFrame.title = '志愿北京活动详情';
    detailFrame.setAttribute('aria-hidden','true');
    detailFrame.tabIndex = -1;
    detailFrame.style.cssText = 'position:fixed;left:-12000px;top:0;width:1200px;height:900px;pointer-events:none';
    detailFrame.src = location.origin+officialActivityPath+row.id;
    document.body.append(detailFrame);
    return until(()=>{
      const doc = detailFrame?.contentDocument;
      const detail = doc && catalogDetailFields(doc,row.id);
      if (detail && (detail.description || detail.serviceTime || detail.location)) return detail;
      return null;
    },'官网活动详情暂未返回。',7500);
  }
  function hasOfficialExport() {
    return [...document.querySelectorAll(catalogInteractive)].some(item=>catalogShown(item) &&
      /^(?:批量导出活动|导出活动(?:总表|列表|清单)|导出项目(?:总表|列表|清单)|下载活动清单)$/.test(catalogText(item).replace(/\s/g,'')));
  }
  async function completeRow(row) {
    const detail = await readDetails(row);
    if (!detail) return null;
    const organization = row.organization || detail.organization;
    const sanitized = normalizeCatalogProject({...row,...detail,organization});
    if (!sanitized) throw Error('活动的立项单位或详情仍未完整显示。');
    return {...sanitized,detailsAt:new Date().toISOString()};
  }

  async function retryDetails() {
    groupRequired();
    const saved = await lookup();
    const missing = saved.projects.filter(row=>!row.detailsAt);
    let completed = 0;
    let attempted = 0;
    for (const row of missing.slice(0,25)) {
      if (stopped) break;
      attempted++;
      status('正在补采缺失详情 '+attempted+' / '+Math.min(missing.length,25)+'。');
      const detail = await completeRow(row).catch(()=>null);
      if (!detail) continue;
      Object.assign(row,detail);
      await GM.setValue(savedKey,saved);
      completed++;
    }
    status('补齐 '+completed+' 项详情，台账还有 '+(missing.length-completed)+' 项详情待补采。');
  }
  async function collect() {
    await openList();
    if (stopped) return;
    if (hasOfficialExport()) {
      status('官网列表提供活动导出，请优先下载官网活动总表。');
      return;
    }
    const selectedPages = Number(get('pages').value);
    const saved = await lookup();
    const projects = new Map(saved.projects.map(row=>[row.id,row]));
    let unavailable = 0, read = 0, pages = 0, hasMore = false;
    function update(row) {
      const previous = projects.get(row.id);
      const refreshed = previous?.status===row.status ? previous : {...previous,detailsAt:undefined};
      projects.set(row.id,{...refreshed,...Object.fromEntries(Object.entries(row).filter(([,value])=>value!==''))});
    }
    for (let page=0; page<selectedPages && !stopped; page++) {
      groupRequired();
      const rows = catalogListRows(document,scope(),selectedStatus(),projectCatalogGroup);
      if (!rows.length) {
        status('官网当前范围没有可读取的活动。已保存 '+projects.size+' 个活动。');
        return;
      }
      rows.forEach(update);
      await GM.setValue(savedKey,{projects:[...projects.values()]});
      pages++;
      for (const row of rows) {
        if (stopped) break;
        const before = projects.get(row.id);
        if (before.detailsAt && before.status===row.status && Date.now()-Date.parse(before.detailsAt)<86400000) continue;
        status('第 '+pages+' 页 · 正在读取活动详情 '+(++read)+' 项 · 本机已有 '+projects.size+' 个活动。');
        try {
          const detail = await completeRow(row);
          if (!detail) break;
          update(detail);
        } catch {
          unavailable++;
        }
        await GM.setValue(savedKey,{projects:[...projects.values()]});
        if (stopped) break;
      }
      hasMore = Boolean(pageNext());
      if (!hasMore || stopped) break;
      if (!(await advance())) break;
    }
    status((stopped ? '已暂停' : '本批已完成')+' · '+pages+' 页 · 本机共 '+projects.size+' 个活动。'+
      (unavailable ? ' '+unavailable+' 项详情暂不可用，可重跑这些页。' : '')+
      (hasMore && !stopped ? ' 已前往下一页，可继续采集。' : ''));
  }
  async function batch() {
    const {projects} = await lookup();
    const records = projects.map(normalizeCatalogProject).filter(Boolean);
    if (!records.length) throw Error('请先采集含活动 ID 和立项单位的活动。');
    return {kind:projectCatalogKind,group:projectCatalogGroup,projects:records};
  }
  async function exportWorkbook() {
    const {projects} = await batch();
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('活动台账',{views:[{state:'frozen',ySplit:1}]});
    sheet.addRow(['活动 ID','活动名称','立项单位','范围','状态','服务时间','地点','服务类别','服务对象','活动详情','志愿北京链接']);
    for (const row of projects) sheet.addRow([row.id,row.name,row.organization,row.scope==='own'?'本级':'二级团体',
      row.status,row.serviceTime,row.location || row.region,row.category,row.beneficiaries,row.description,
      location.origin+officialActivityPath+row.id]);
    sheet.getColumn(1).numFmt = '@';
    sheet.columns.forEach((column,i)=>{column.width = i===9 ? 58 : i===1 || i===2 ? 33 : 22;});
    const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],{
      type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }));
    const anchor = document.createElement('a');
    anchor.href = url;anchor.download = '志愿北京活动台账.xlsx';anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
    status('已导出 '+projects.length+' 个活动，编号列按文本保存。');
  }
  async function publish(id) {
    const data = await batch();
    const compressed = new Uint8Array(await new Response(new Blob([JSON.stringify(data)]).stream()
      .pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    const parts = [];
    for (let start=0;start<compressed.length;start+=16384) {
      parts.push(String.fromCharCode(...compressed.subarray(start,start+16384)));
    }
    await GM.setValue(monitorTransferKey(id),{state:'ready',payload:btoa(parts.join(''))});
    const link = get('publish');
    link.href = monitorPublishPage+'#'+id;
    link.hidden = false;
    status('已准备 '+data.projects.length+' 个活动，请在监控发布页确认同步。');
    link.click();
  }
  function run(task) {
    if (running) return;
    stopped = false;
    setBusy(true);
    void (async()=>{
      try {
        if (task!==collect && task!==retryDetails) return await task();
        await navigator.locks.request('buaa-project-catalog', {ifAvailable:true}, async lock=>{
          if (!lock) throw Error('另一个志愿北京标签正在采集活动台账。');
          await task();
        });
      } catch (error) { status(error.message); }
      finally {
        detailFrame?.remove();
        detailFrame = null;
        setBusy(false);
      }
    })();
  }
  get('go').addEventListener('click',()=>run(openList));
  get('collect').addEventListener('click',()=>run(collect));
  get('pause').addEventListener('click',()=>{stopped = true;status('正在保存本批进度…');});
  get('retry').addEventListener('click',()=>run(retryDetails));
  get('export').addEventListener('click',()=>run(exportWorkbook));
  get('sync').addEventListener('click',()=>run(()=>publish((Date.now()+1800000)+'-'+crypto.randomUUID())));
  return {element,busy:()=>running,refresh:()=>{}};
}
