const projectListRoutes = {
  own:'#/projectActivityManage/myProject/index',
  junior:'#/projectActivityManage/juniorActivityReview',
};
const projectStatuses = ['运行中','已结项'];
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

function createCatalogStorage() {
  let ready;
  const connect = ()=>ready ||= new Promise((resolve,reject)=>{
    const request = indexedDB.open('buaa-project-catalog',1);
    request.onupgradeneeded = ()=>{
      request.result.createObjectStore('projects',{keyPath:'id'});
      request.result.createObjectStore('progress');
    };
    request.onsuccess = ()=>resolve(request.result);
    request.onerror = ()=>reject(request.error);
  }).catch(error=>{ready = null;throw error;});
  async function transaction(names,mode,action) {
    const db = await connect();
    return new Promise((resolve,reject)=>{
      const tx = db.transaction(names,mode);
      const store = names.map(name=>tx.objectStore(name));
      tx.onabort = tx.onerror = ()=>reject(tx.error || Error('本机未能保存活动台账。'));
      const request = action(...store);
      tx.oncomplete = ()=>resolve(request?.result);
    });
  }
  const projects = ()=>transaction(['projects'],'readonly',store=>store.getAll());
  const progress = key=>transaction(['progress'],'readonly',store=>store.get(key));
  const save = (rows,key,value)=>transaction(['projects','progress'],'readwrite',(items,state)=>{
    for (const row of rows) items.put(row);
    if (key) state.put(value,key);
  });
  async function load() {
    let rows = await projects();
    if (!(await progress('imported-v1'))) {
      const old = await GM.getValue('buaa-project-catalog-v1');
      const existing = new Map(rows.map(row=>[row.id,row]));
      const imported = (old?.projects || []).filter(row=>projectActivityId(row.id) && !existing.has(row.id));
      await save(imported,'imported-v1',true);
      rows = rows.concat(imported);
    }
    return rows;
  }
  return {load,progress,save};
}

function createProjectCollector(ExcelJS) {
  const element = document.createElement('div');
  element.className = 'workbench-tool';
  element.innerHTML = `
    <article class="card">
      <h2>活动台账</h2>
      <div class="row">
        <label>范围 <select data-project="scope"><option value="">本级和二级团体</option><option value="own">联合会本级</option><option value="junior">二级团体</option></select></label>
        <label>状态 <select data-project="state"><option value="">运行中和已结项</option><option>运行中</option><option>已结项</option></select></label>
      </div>
      <p class="hint">按选择的范围和状态采集所有项目目录及分页。暂停或刷新后，点「开始或继续全量采集」接着跑。</p>
      <div class="row">
        <button type="button" class="primary" data-project="collect">开始或继续全量采集</button>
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
  const storage = createCatalogStorage();
  const groupRequired = ()=>{
    if (projectCollectorGroup()!==projectCatalogGroup) throw Error('请先切换到北京航空航天大学志愿者联合会。');
  };
  let running = false, stopped = false, detailFrame;
  function setBusy(value) {
    running = value;
    for (const key of ['collect','scope','state','retry','export','sync']) get(key).disabled = value;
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
  async function settle(message) {
    await catalogPause(380);
    return until(listReady,message);
  }
  async function openList(scope,activityStatus) {
    groupRequired();
    const route = projectListRoutes[scope];
    const changing = location.hash!==route;
    const priorTable = changing && location.hash.split('?')[0]!==route ? catalogTable(document) : null;
    if (changing) location.hash = route;
    const control = await until(()=>location.hash===route &&
      (!priorTable || !priorTable.isConnected) &&
      tab(activityStatus),'官网活动列表尚未打开。');
    if (!control || !await settle('活动列表没有加载完成。')) return;
    if (!isActive(control)) {
      tab(activityStatus)?.click();
      if (!await until(()=>isActive(tab(activityStatus)),'未能确认已切到所选活动状态。')) return;
      await settle('所选活动列表没有加载完成。');
    }
    const reset = [...document.querySelectorAll('button')].find(button=>catalogShown(button) &&
        catalogText(button).replace(/\s/g,'')==='重置');
    if (reset) {
      reset.click();
      await settle('清除活动筛选后，列表没有加载完成。');
    }
    const filters = [...document.querySelectorAll('input')].filter(input=>catalogShown(input) &&
      /(?:活动|联系人|开始时间|结束时间)/.test(input.placeholder || ''));
    if (filters.some(input=>input.value)) throw Error('官网仍有筛选条件，请先清除再继续。');
  }
  const pageNext = ()=>[...document.querySelectorAll(
    '.ant-pagination-next,.el-pagination .btn-next,.ivu-page-next,[aria-label="Next Page"],[title="下一页"]'
  )].find(item=>catalogShown(item) && !item.closest('[aria-disabled=true],.ant-pagination-disabled,.ivu-page-disabled,[disabled]') &&
    !(item.querySelector('button')?.disabled));
  const currentPage = ()=>Number(catalogText(document.querySelector(
    '.ant-pagination-item-active,.el-pager .is-active,.ivu-page-item-active,[aria-current="page"]'
  ))) || 1;
  const displayedTotal = ()=>{
    const total = [...document.querySelectorAll('.ant-pagination-total-text,.el-pagination__total,.ivu-page-total')]
      .find(catalogShown);
    const count = catalogText(total).match(/(?:总共|共计|共)\s*([\d,]+)\s*条/)?.[1];
    return count ? Number(count.replaceAll(',','')) : null;
  };
  const fingerprint = (scope,activityStatus)=>catalogListRows(document,scope,activityStatus,projectCatalogGroup)
    .map(row=>row.id).join(',');
  async function advance(scope,activityStatus) {
    const next = pageNext();
    if (!next) return false;
    const prior = fingerprint(scope,activityStatus);
    (next.querySelector('button,a') || next).click();
    return Boolean(await until(()=>{
      if (!listReady()) return false;
      const now = fingerprint(scope,activityStatus);
      return now && now!==prior;
    },'官网下一页没有返回新活动，当前进度已保存。'));
  }
  async function selectPage(number,scope,activityStatus) {
    if (currentPage()===number) return true;
    const before = fingerprint(scope,activityStatus);
    const button = [...document.querySelectorAll('.ant-pagination-item,.el-pager li,.ivu-page-item')]
      .find(item=>catalogShown(item) && Number(catalogText(item))===number);
    if (button) (button.querySelector('button,a') || button).click();
    else {
      const input = [...document.querySelectorAll('.ant-pagination-options-quick-jumper input')].find(catalogShown);
      if (!input) return false;
      input.value = number;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));
      input.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',bubbles:true}));
    }
    return Boolean(await until(()=>listReady() && currentPage()===number &&
      fingerprint(scope,activityStatus)!==before,'官网页码跳转没有返回预期数据。'));
  }
  function directoryNodes() {
    const tree = document.querySelector('.tree-box .ant-tree,.tree-box [role="tree"]');
    const levels = [];
    const duplicates = new Map();
    return [...(tree?.querySelectorAll('.ant-tree-treenode,[role="treeitem"]') || [])]
      .filter(node=>catalogShown(node) && node.querySelector(':scope > .ant-tree-node-content-wrapper'))
      .map(node=>{
        const title = node.querySelector(':scope > .ant-tree-node-content-wrapper');
        const name = catalogText(title.querySelector('.title-text,.ant-tree-title')) || catalogText(title);
        const level = node.hasAttribute('aria-level') ? Math.max(0,Number(node.getAttribute('aria-level'))-1) :
          node.querySelectorAll(':scope > .ant-tree-indent > .ant-tree-indent-unit').length;
        levels.length = level;
        const parent = levels[level-1] || '';
        const label = parent+' / '+name;
        const occurrence = (duplicates.get(label) || 0)+1;
        duplicates.set(label,occurrence);
        const key = node.getAttribute('data-key') || node.getAttribute('data-node-key') || label+' #'+occurrence;
        levels[level] = key;
        return {key,name,node,title,switcher:node.querySelector(':scope > .ant-tree-switcher_close')};
      }).filter(row=>row.name);
  }
  async function discoverDirectories() {
    const treeBox = await until(()=>document.querySelector('.tree-box'),'找不到本级项目目录，已保留进度。');
    if (!treeBox) return [];
    if (!treeBox.classList.contains('show') && catalogShown(treeBox.querySelector('.toggle-show'))) {
      treeBox.querySelector('.toggle-show').click();
    }
    const search = treeBox.querySelector('input[placeholder="请输入项目名称"]');
    if (search?.value) {
      search.value = '';
      search.dispatchEvent(new Event('input',{bubbles:true}));
      search.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));
    }
    await settle('本级项目目录没有加载完成。');
    const expanded = new Set();
    while (!stopped) {
      const branch = directoryNodes().find(row=>row.switcher && catalogShown(row.switcher) && !expanded.has(row.key));
      if (!branch) break;
      branch.switcher.click();
      expanded.add(branch.key);
      await catalogPause(280);
      await until(()=>!treeBox.querySelector('.ant-tree-switcher-loading,.ant-spin-spinning'),
        '官网没有返回「'+branch.name+'」的子目录，已保留进度。');
      if (directoryNodes().find(row=>row.key===branch.key)?.switcher) {
        throw Error('未能展开「'+branch.name+'」，已保留进度。');
      }
    }
    const nodes = directoryNodes();
    if (!stopped && !nodes.length && !treeBox.querySelector('.ant-empty')) {
      throw Error('无法确认本级项目目录是否完整，已保留进度。');
    }
    return nodes.map(({key,name})=>({key,name}));
  }
  async function selectDirectory(directory) {
    const found = directoryNodes().find(row=>row.key===directory.key);
    if (!found) throw Error('官网项目目录发生变化，请重新开始本轮采集。');
    const selected = row=>row && (row.title.matches('.ant-tree-node-selected,[aria-selected=true]') ||
      row.node.matches('.ant-tree-treenode-selected,[aria-selected=true]'));
    if (selected(found)) return;
    found.title.click();
    await until(()=>selected(directoryNodes().find(row=>row.key===directory.key)),
      '未能选中本级项目目录「'+directory.name+'」。');
    await settle('项目目录活动列表没有加载完成。');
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
    const missing = (await storage.load()).filter(row=>!row.detailsAt);
    let completed = 0;
    let attempted = 0;
    let failures = 0;
    for (const row of missing) {
      if (stopped) break;
      groupRequired();
      attempted++;
      status('正在补采缺失详情 '+attempted+' / '+missing.length+'。');
      const detail = await completeRow(row).catch(()=>null);
      if (!detail) {
        if (!stopped && ++failures===5) throw Error('官网连续未返回详情，已保留进度。稍后可继续补采。');
        continue;
      }
      failures = 0;
      await storage.save([{...row,...detail}]);
      completed++;
    }
    status((stopped ? '已暂停 · ' : '')+'补齐 '+completed+' 项详情，台账还有 '+(missing.length-completed)+' 项详情待补采。');
  }

  async function collect() {
    groupRequired();
    const scopes = get('scope').value ? [get('scope').value] : Object.keys(projectListRoutes);
    const statuses = get('state').value ? [get('state').value] : projectStatuses;
    const runKey = 'all:'+JSON.stringify([scopes,statuses]);
    let run = await storage.progress(runKey);
    if (!run || run.finished) run = {finished:false,lists:{},pages:0};
    const projects = new Map((await storage.load()).map(row=>[row.id,row]));
    const save = rows=>storage.save(rows,runKey,run);
    let consecutiveFailures = 0;
    const setProgress = message=>status(message+' · 已核对 '+run.pages+' 页 · 台账 '+projects.size+' 项。');

    function update(row) {
      const previous = projects.get(row.id);
      const refreshed = previous?.status===row.status ? previous : {...previous,detailsAt:undefined};
      const merged = {...refreshed,...Object.fromEntries(Object.entries(row).filter(([,value])=>value!==''))};
      projects.set(row.id,merged);
      return merged;
    }

    async function collectList(scope,activityStatus,directory) {
      const key = JSON.stringify([scope,activityStatus,directory?.key || '']);
      if (run.lists[key]?.done) return;
      if (directory) await selectDirectory(directory);
      if (stopped) return;
      if (currentPage()!==1 && !await selectPage(1,scope,activityStatus)) {
        throw Error('未能返回官网列表第一页，已保留进度。');
      }
      const first = fingerprint(scope,activityStatus);
      const total = displayedTotal();
      let list = run.lists[key];
      // Check both the start and the saved page before using a checkpoint after reload.
      let resume = list && list.first===first && list.total===total && list.lastPage>0;
      if (resume && list.lastPage>1) {
        if (!await selectPage(list.lastPage,scope,activityStatus)) resume = false;
      }
      if (stopped) return;
      if (resume && list.last!==fingerprint(scope,activityStatus)) resume = false;
      if (!resume) {
        if (currentPage()!==1 && !await selectPage(1,scope,activityStatus)) {
          throw Error('官网活动列表已变化，请返回第一页后继续。');
        }
        list = {first,total,lastPage:0,ids:[]};
        run.lists[key] = list;
      }
      const ids = new Set(list.ids);
      let page = list.lastPage+1;
      if (resume && !await advance(scope,activityStatus)) {
        if (stopped) return;
        if (total!=null && ids.size!==total) throw Error('官网列表已变化，需重新核对该目录。');
        list.done = true;
        await save([]);
        return;
      }
      const label = (directory?.name || (scope==='own'?'联合会本级':'二级团体'))+' · '+activityStatus;
      while (!stopped) {
        groupRequired();
        if (location.hash.split('?')[0]!==projectListRoutes[scope] || !isActive(tab(activityStatus))) {
          throw Error('官网活动页面已切换。已保留进度，重新点击即可继续。');
        }
        const rows = catalogListRows(document,scope,activityStatus,projectCatalogGroup);
        if (!rows.length) {
          const table = catalogTable(document);
          const empty = total===0 || table?.querySelector('.ant-table-placeholder,.ant-empty,.ant-empty-description') ||
            /暂无(?:数据|活动)|没有(?:数据|活动)/.test(catalogText(table?.tBodies[0]));
          if (total>0 || pageNext() || !empty) {
            throw Error('未能确认这页是否有活动。已保留进度，请稍后重试。');
          }
        }
        if (rows.some(row=>ids.has(row.id))) {
          run.lists[key] = undefined;
          await save([]);
          throw Error('官网分页中出现重复活动，恢复后将重新核对该目录。');
        }
        if (rows.length) {
          await storage.save(rows.map(update));
          setProgress(label+' · 第 '+page+' 页');
        }
        for (const row of rows) {
          if (stopped) break;
          const before = projects.get(row.id);
          if (before.detailsAt && Date.now()-Date.parse(before.detailsAt)<86400000) continue;
          try {
            const detail = await completeRow(row);
            if (!detail) break;
            consecutiveFailures = 0;
            await storage.save([update(detail)]);
          } catch {
            if (++consecutiveFailures===5) throw Error('官网连续未返回活动详情，已保留进度。稍后可继续采集。');
          }
        }
        if (stopped) return;
        for (const row of rows) ids.add(row.id);
        list.last = rows.map(row=>row.id).join(',');
        list.lastPage = page;
        list.ids = [...ids];
        if (rows.length) run.pages++;
        const hasMore = Boolean(pageNext());
        const liveTotal = displayedTotal();
        if (total!=null && liveTotal!=null && total!==liveTotal) {
          run.lists[key] = undefined;
          await save([]);
          throw Error(label+' · 官网活动总数在采集中发生变化，恢复后将重新核对该目录。');
        }
        list.done = !hasMore && (total==null || total===ids.size);
        await save([]);
        if (!hasMore) {
          if (!list.done) {
            run.lists[key] = undefined;
            await save([]);
            throw Error(label+' · 已核对 '+ids.size+' 项，官网显示 '+total+' 项，需重新核对该目录。');
          }
          return;
        }
        if (!await advance(scope,activityStatus)) return;
        page++;
      }
    }

    await save([]);
    for (const scope of scopes) {
      for (const activityStatus of statuses) {
        if (stopped) break;
        setProgress('正在打开'+(scope==='own'?'联合会本级':'二级团体')+'的'+activityStatus+'活动');
        await openList(scope,activityStatus);
        if (stopped) break;
        if (hasOfficialExport()) throw Error('此官网列表提供活动总表导出，可先下载官网总表。本轮进度已保存。');
        const directories = scope==='own' ? await discoverDirectories() : [null];
        for (const directory of directories) {
          if (stopped) break;
          await collectList(scope,activityStatus,directory);
        }
      }
    }
    if (stopped) {
      setProgress('已暂停，点「开始或继续全量采集」可接着跑');
      return;
    }
    run.finished = true;
    await save([]);
    const missing = [...projects.values()].filter(row=>!row.detailsAt).length;
    setProgress(missing ? '所有列表已读完，'+missing+' 项详情待补采' : '全量采集完成');
  }
  async function batch() {
    const projects = await storage.load();
    const records = projects.map(normalizeCatalogProject).filter(Boolean);
    if (!records.length) throw Error('请先采集含活动 ID 和立项单位的活动。');
    return {kind:projectCatalogKind,group:projectCatalogGroup,projects:records};
  }
  async function exportWorkbook() {
    const projects = await storage.load();
    if (!projects.length) throw Error('请先采集活动台账。');
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('活动台账',{views:[{state:'frozen',ySplit:1}]});
    sheet.addRow(['活动 ID','活动名称','立项单位','范围','状态','服务时间','地点','服务类别','服务对象','活动详情','志愿北京链接','详情采集状态']);
    for (const row of projects) sheet.addRow([row.id,row.name,row.organization,row.scope==='own'?'本级':'二级团体',
      row.status,row.serviceTime,row.location || row.region,row.category,row.beneficiaries,row.description,
      location.origin+officialActivityPath+row.id,row.detailsAt ? '已采集' : '待补采']);
    sheet.getColumn(1).numFmt = '@';
    sheet.columns.forEach((column,i)=>{column.width = i===9 ? 58 : i===1 || i===2 ? 33 : 22;});
    const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],{
      type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }));
    const anchor = document.createElement('a');
    anchor.href = url;anchor.download = '志愿北京活动台账.xlsx';anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
    const missing = projects.filter(row=>!row.detailsAt).length;
    status('已导出 '+projects.length+' 个活动，编号列按文本保存。'+(missing ? '其中 '+missing+' 项详情待补采。' : ''));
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
  get('collect').addEventListener('click',()=>run(collect));
  get('pause').addEventListener('click',()=>{stopped = true;status('正在保存采集进度…');});
  get('retry').addEventListener('click',()=>run(retryDetails));
  get('export').addEventListener('click',()=>run(exportWorkbook));
  get('sync').addEventListener('click',()=>run(()=>publish((Date.now()+1800000)+'-'+crypto.randomUUID())));
  return {element,busy:()=>running,refresh:()=>{}};
}
