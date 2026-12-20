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
    <main class="ledger"><article class="card">
      <div class="ledger-heading"><strong>本机台账</strong><span class="hint" data-project="stamp"></span></div>
      <div class="ledger-metrics">
        <div>已保存<strong data-project="total">—</strong></div>
        <div>联合会本级<strong data-project="own">—</strong></div>
        <div>二级团体<strong data-project="junior">—</strong></div>
      </div>
      <p class="hint" data-project="coverage"></p>
      <details data-project="settings">
        <summary>更新设置<span data-project="selection"></span></summary>
        <div class="ledger-options">
          <label>团体<select data-project="scope"><option value="">本级和二级团体</option><option value="own">联合会本级</option><option value="junior">二级团体</option></select></label>
          <label>活动状态<select data-project="state"><option value="">默认范围</option><option value="both">运行中和已结项</option><option>运行中</option><option>已结项</option></select></label>
          <label>更新方式<select data-project="mode"><option value="increment">日常更新</option><option value="full">全量重查</option></select></label>
        </div>
        <p class="hint">范围同时用于更新、同步和导出。全量重查会逐项刷新所有详情，适合排查历史改动。</p>
        <button type="button" data-project="restart" hidden>从头检查列表</button>
      </details>
      <p class="hint" data-project="hint"></p>
      <div class="row">
        <button type="button" class="primary" data-project="collect" disabled>更新台账</button>
        <button type="button" data-project="pause" disabled>暂停</button>
      </div>
      <progress data-project="progress" aria-label="台账更新进度" hidden></progress>
      <p data-project="status" role="status"></p>
      <div class="ledger-footer">
        <button type="button" data-project="sync" disabled>同步到监控平台</button>
        <button type="button" data-project="export" disabled>导出 Excel</button>
        <a data-project="publish" target="_blank" rel="noopener noreferrer" hidden>打开监控发布页</a>
      </div>
    </article></main>`;
  const get = key=>element.querySelector('[data-project="'+key+'"]');
  const status = value=>{get('status').textContent = value;};
  const storage = createCatalogStorage();
  let running = false, stopped = false, generation=0, resumeNext=false;
  const selection = ()=>catalogSelection(get('scope').value,get('state').value);
  const runKey = ()=>'api-v2:'+JSON.stringify(selection());
  const legacyKey = ()=>'api-v1:'+JSON.stringify(catalogLegacySelection(get('scope').value,get('state').value));
  const baselineKey = tag=>'api-v2:complete:'+tag;
  const hasDates = row=>{
    const {serviceStart,serviceEnd}=projectPeriod(row);
    return !!(serviceStart && serviceEnd);
  };
  const incomplete = row=>!row.detailsAt || !hasDates(row);
  const idsFor = run=>new Set(Object.values(run.lists).flatMap(list=>list.ids));
  const issuesFor = run=>Object.values(run?.lists || {}).flatMap(list=>list.issues || []);
  const chosen = row=>selection().some(item=>item.scope===row.scope && item.status===row.status);
  async function selectedRows(run) {
    if (run===undefined) run=await storage.progress(runKey());
    const ids = run?.listComplete && idsFor(run);
    const allowed = new Set(selection().map(item=>item.scope+item.status));
    return (await storage.load()).filter(row=>allowed.has(row.scope+row.status) && (!ids || ids.has(row.id)));
  }
  function showTotals(rows) {
    const junior=rows.filter(row=>row.scope==='junior').length;
    for (const [key,n] of [['total',rows.length],['own',rows.length-junior],['junior',junior]]) get(key).textContent=n.toLocaleString('zh-CN');
    const gaps=rows.filter(incomplete).length;
    get('coverage').textContent=!rows.length ? '当前范围还没有活动。首次更新将建立本机台账。' :
      gaps ? gaps+' 项缺服务日期或详情。日常更新对同一缺项每天最多复查一次。' : '服务日期和详情均已读取。';
  }
  function setBusy(value,collecting=false) {
    running=value;
    ++generation;
    for (const key of ['collect','scope','state','mode','restart','export','sync']) get(key).disabled=value;
    get('pause').disabled=!collecting;
    get('progress').hidden=!collecting;
    get('progress').removeAttribute('value');
    if (collecting) get('collect').textContent='正在更新…';
  }
  async function refreshOptions() {
    if (running) return;
    const ticket=++generation;
    const scope=get('scope'),state=get('state'),mode=get('mode');
    state.options[1].hidden=scope.value==='junior';
    if (scope.value==='junior' && state.value==='both') state.value='';
    state.options[0].textContent=scope.value==='junior'?'运行中和已结项':scope.value==='own'?'全部状态':'本级全部、二级运行中和已结项';
    get('selection').textContent=scope.options[scope.selectedIndex].textContent+' · '+state.options[state.selectedIndex].textContent;
    for(const key of ['collect','restart','sync','export'])get(key).disabled=true;
    const run=await storage.progress(runKey());
    if(ticket!==generation)return;
    const rows=await selectedRows(run);
    if(ticket!==generation)return;
    showTotals(rows);
    resumeNext=Boolean(run?.mode && !run.finished);
    if(resumeNext)mode.value=run.mode;
    const full=mode.value==='full';
    get('stamp').textContent=resumeNext?'进度已保存':run?.finishedAt?'上次更新 '+new Date(run.finishedAt).toLocaleString('zh-CN',{hour12:false}):'';
    get('hint').textContent=resumeNext ? '上次'+(full?'全量重查':'更新')+'暂停在'+(run.listComplete?'活动详情':'活动列表')+'，可从断点继续。' :
      full?'将重新读取所选范围的每个活动及详情，耗时较长。':'先查新增和变动，再自动补缺。更新后可同步到监控平台。';
    get('restart').hidden=!resumeNext;
    get('restart').disabled=false;
    mode.disabled=resumeNext;
    get('collect').disabled=false;
    get('collect').textContent=resumeNext?'继续更新':full?'全量重查':rows.length?'更新台账':'建立台账';
    get('export').disabled=!rows.length && !issuesFor(run).length;
    get('sync').disabled=!rows.length;
  }
  async function connect() {
    return catalogSite(await globalThis.__buaaProjectNative.module(),()=>stopped);
  }
  function description(content) {
    if (typeof content!=='string') return '';
    const template = document.createElement('template');
    template.innerHTML = content.replace(/<br\s*\/?\s*>|<\/p>|<\/div>/gi,'\n');
    template.content.querySelectorAll('script,style,iframe,object').forEach(el=>el.remove());
    return catalogValue(template.content.textContent,3000);
  }
  async function fill(site,rows,run,changes) {
    const plan=catalogDetailPlan(rows,changes,run);
    let dict;
    const bar=get('progress');
    bar.max=Math.max(1,plan.length);
    bar.value=0;
    for (const [i,item] of plan.entries()) {
      if(stopped)throw Error('已暂停，进度已保存。');
      status((run.mode==='full'?'重查详情':changes.has(item.id)?'更新活动':'补全历史记录')+' · '+(i+1)+' / '+plan.length);
      let row=item;
      const saveAttempt=async candidate=>{
        // Keep the attempt marker even if the site has no date or the content is masked.
        const saved={...candidate,detailAttemptAt:Date.now()};
        await storage.save([saved]);
        Object.assign(item,saved);
        bar.value=i+1;
      };
      const refresh=run.mode==='full' && !(Date.parse(row.detailsAt)>=run.started);
      if ((!row.basicAt && (!row.detailsAt || !hasDates(row))) ||
          (refresh && !(Date.parse(row.basicAt)>=run.started))) {
        dict ||= await site.dictionaries();
        const info=await site.request('detail',{iid:row.id});
        if (projectActivityId(info.dataMap?.details?.iid)!==row.id) {
          await saveAttempt(row);
          continue;
        }
        row=catalogDetail(row,info.dataMap,dict);
        await storage.save([row]);
      }
      if(!hasDates(row) && site.schedule){
        const days=await site.request('schedule',{activityId:row.id});
        if(Array.isArray(days) && days.length && days.every(d=>typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d))){
          const time=[...new Set(days)].sort().join('、');
          row={...row,serviceTime:time,serviceDateKind:'schedule',...projectPeriod({serviceTime:time})};
          await storage.save([row]);
        }
      }
      if (!refresh && row.detailsAt) {
        await saveAttempt(row);
        continue;
      }
      const data=await site.request('content',{iid:row.id});
      const source=data.dataMap;
      if (!source || (source.activityId!=null && projectActivityId(source.activityId)!==row.id) ||
          /[*＊●•]{2,}/.test(source.content || '')) {
        await saveAttempt(row);
        continue;
      }
      const text=description(source.content);
      const normalized=normalizeCatalogProject({...row,description:text || row.description});
      await saveAttempt(normalized ? {...row,...normalized,detailsAt:new Date().toISOString()} : row);
    }
  }
  async function collect(resume=false) {
    const key = runKey();
    const run = resume ? await storage.progress(key) : {lists:{},started:Date.now(),mode:get('mode').value};
    if (!run || run.finished) throw Error('上次采集已结束，请开始新一轮。');
    const full = run.mode==='full';
    status('正在连接志愿北京…');
    const site = await connect();
    const legacy = await storage.progress(legacyKey());
    const projects = new Map((await storage.load()).map(row=>[row.id,row]));
    const save = rows=>storage.save(rows,key,run);
    const selectionList = selection();
    const issueCount = ()=>issuesFor(run).length;
    const issueText = ()=>issueCount() ? ' · '+issueCount()+' 条 ID 待核实' : '';
    async function readList(task) {
      const {dir,scope,status:state} = task;
      const tag = catalogListKey(task);
      let list = run.lists[tag];
      if (list?.done) return;
      const prior = !full && state==='已结项' && (await storage.progress(baselineKey(tag)) || legacy?.lists[tag]);
      const base = catalogBaseline(prior,task,projects);
      const label = (dir?.name || '二级团体')+' · '+state;
      const progress = message=>status(label+' · '+message+issueText());
      const fetchPage = page=>{
        progress('读取第 '+page+' 页');
        return catalogPage(site,task,page);
      };
      // Recheck the first and last saved page when resuming an unfinished list.
      const first = await fetchPage(1);
      const signature = data=>data.rows.map(r=>r.id).join(',')+
        (data.issues.length ? JSON.stringify(data.issues) : '');
      if (list && (list.total!==first.total || list.first!==signature(first) ||
          list.page>1 && list.last!==signature(await fetchPage(list.page)))) list = null;
      if (!list) list = run.lists[tag] = {page:0,total:first.total,first:signature(first),ids:[],changed:[],streak:0};
      const seen = new Set(list.ids);
      while (!list.done) {
        const page = list.page+1;
        const data = page===1 ? first : await fetchPage(page);
        if (data.total!==list.total || data.rows.some(row=>seen.has(row.id))) {
          delete run.lists[tag];
          await save([]);
          throw Error(label+'的活动数量或顺序变化，继续时将重新核对该目录。');
        }
        list.streak = catalogAlignedPage(base,data,page,projects) ? list.streak+1 : 0;
        const updates = [];
        for (const row of data.rows) {
          seen.add(row.id);
          const old = projects.get(row.id);
          if (old && old.scope!==row.scope && old.scope==='junior' && old.organization) continue;
          const same = catalogUnchanged(old,row);
          if (!same) list.changed.push(row.id);
          const merged = {...old,...row,listTime:row.serviceTime,
            name:row.name || old?.name || '',organization:row.organization || old?.organization || '',
            organizationId:row.organizationId || old?.organizationId || '',
            serviceTime:(same && old.serviceTime) || row.serviceTime || old?.serviceTime || ''};
          if (merged.serviceTime!==old?.serviceTime) {
            delete merged.serviceDates;
            if (!row.serviceDateKind) delete merged.serviceDateKind;
          } else if (old?.serviceDateKind==='schedule') {
            merged.serviceDateKind='schedule';
          }
          if (!same) {
            delete merged.detailsAt;
            delete merged.basicAt;
            delete merged.detailAttemptAt;
          }
          projects.set(row.id,merged);
          updates.push(merged);
        }
        list.issues = (list.issues || []).concat(data.issues);
        const accounted = seen.size+list.issues.length;
        Object.assign(list,{page,last:signature(data),ids:[...seen],done:accounted===list.total});
        if (!list.done && list.streak>=2 && !list.scanRest) {
          const tail = await catalogTail(base,list,projects,fetchPage);
          if (tail) Object.assign(list,tail);
          else list.scanRest = true;
        }
        await save(updates);
        progress(list.skipped?'复用历史 '+list.skipped+' 页':accounted+' / '+list.total);
      }
    }
    if (!run.listComplete) {
      await save([]);
      for (const item of selectionList.filter(item=>item.scope==='junior')) await readList(item);
      const own = selectionList.filter(item=>item.scope==='own');
      if (own.length) {
        if (!run.dirs) {
          status('正在读取本级项目和子项目目录 · 已保存 '+idsFor(run).size+' 项'+issueText());
          run.dirs = await catalogDirectories(site);
          await save([]);
        }
        for (const dir of run.dirs) for (const item of own) await readList({...item,dir});
      }
      for (const [tag,list] of Object.entries(run.lists)) {
        if (list.done && JSON.parse(tag)[1]==='已结项') await storage.save([],baselineKey(tag),list);
      }
      run.listComplete = true;
      await save([]);
    }
    const rows = [...idsFor(run)].map(id=>projects.get(id)).filter(row=>row && chosen(row));
    const total = rows.length;
    const junior = rows.filter(row=>row.scope==='junior').length;
    const summary = '本级 '+(total-junior)+' 项 · 二级团体 '+junior+' 项'+issueText();
    status('名单已保存 · '+summary);
    showTotals(rows);
    const changes = new Set(Object.values(run.lists).flatMap(list=>list.changed));
    const skipped = Object.values(run.lists).reduce((n,list)=>n+(list.skipped||0),0);
    await fill(site,rows,run,changes);
    const pending = rows.filter(incomplete).length;
    showTotals(rows);
    run.finishedAt = Date.now();
    run.finished = true;
    get('mode').value='increment';
    await save([]);
    status((full?'全量采集完成':'更新完成')+' · '+summary+' · 新增或变化 '+changes.size+' 项'+
      (skipped?' · 复用历史 '+skipped+' 页':'')+(pending?' · '+pending+' 项仍缺日期或详情，24 小时后再更新可复查':''));
  }
  async function batch() {
    const projects = await selectedRows();
    const records = projects.map(normalizeCatalogProject).filter(Boolean);
    if (!records.length) throw Error('请先采集含活动 ID 和立项单位的活动。');
    return {kind:projectCatalogKind,group:projectCatalogGroup,projects:records};
  }
  async function exportWorkbook() {
    const projects = (await selectedRows()).map(row=>({...row,...projectPeriod(row)}));
    const issues = issuesFor(await storage.progress(runKey()) || await storage.progress(legacyKey()));
    if (!projects.length && !issues.length) throw Error('请先采集活动台账。');
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('活动台账',{views:[{state:'frozen',ySplit:1}]});
    sheet.addRow(['活动 ID','活动名称','立项单位','范围','状态','服务时间','地点','服务类别','服务对象','活动详情','志愿北京链接','详情采集状态','项目名称','子项目名称','立项单位 ID','活动开始时间','活动结束时间','报名开始时间','报名结束时间','服务日期说明']);
    for (const row of projects) sheet.addRow([row.id,row.name,row.organization,row.scope==='own'?'本级':'二级团体',
      row.status,row.serviceTime,row.location || row.region,row.category,row.beneficiaries,row.description,
      location.origin+officialActivityPath+row.id,!row.detailsAt ? '缺详情' : hasDates(row) ? '已采集' : '缺服务日期',row.projectName,row.subprojectName,row.organizationId,row.serviceStart,row.serviceEnd,row.registrationStart,row.registrationEnd,
      projectDateKind(row)==='endpoints'?'仅列起止两日，期间服务日未核实':projectDateKind(row)==='schedule'?'官网服务日历':'']);
    if (issues.length) {
      const review = book.addWorksheet('ID 待核实');
      review.addRow(['范围','状态','项目目录','官网页码','页内序号','活动名称','立项单位','原因']);
      for (const item of issues) review.addRow([item.scope==='own'?'本级':'二级团体',item.status,item.dir,
        item.pageNo,item.index,item.name,item.organization,item.reason]);
      review.columns.forEach((column,i)=>{column.width=i===5 || i===6 ? 36 : 22;});
    }
    for(const col of [1,15,16,17,18,19])sheet.getColumn(col).numFmt='@';
    sheet.columns.forEach((column,i)=>{column.width = i===9 ? 58 : i===1 || i===2 ? 33 : 22;});
    const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],{
      type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }));
    const anchor = document.createElement('a');
    anchor.href = url;anchor.download = '志愿北京活动台账.xlsx';anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
    const missing = projects.filter(row=>!row.detailsAt || !hasDates(row)).length;
    status('已导出 '+projects.length+' 个活动，编号列按文本保存。'+(missing ? '其中 '+missing+' 项缺少日期或详情。' : ''));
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
  function run(task,resume=false) {
    if (running) return;
    stopped = false;
    setBusy(true,task===collect);
    get('publish').hidden=true;
    void (async()=>{
      try {
        if (task!==collect) return await task();
        await navigator.locks.request('buaa-project-catalog', {ifAvailable:true}, async lock=>{
          if (!lock) throw Error('另一个志愿北京标签正在采集活动台账。');
          await task(resume);
        });
      } catch (error) {
        const message = error.message || '官网读取失败。';
        if (task===collect) {
          const rows = await selectedRows().catch(()=>[]);
          status(message+' 当前范围已保存 '+rows.length+' 项，含 '+rows.filter(row=>row.detailsAt).length+' 项详情。');
        } else status(message);
      }
      finally {
        setBusy(false);
        void refreshOptions().catch(error=>status(error.message));
      }
    })();
  }
  const refresh = ()=>void refreshOptions().catch(error=>status(error.message));
  for (const key of ['mode','scope','state']) get(key).addEventListener('change',()=>{
    status('');
    get('publish').hidden = true;
    refresh();
  });
  get('collect').addEventListener('click',()=>run(collect,resumeNext));
  get('restart').addEventListener('click',()=>{
    if (confirm('重新开始本轮列表检查？已保存的活动仍会保留。')) run(collect,false);
  });
  get('pause').addEventListener('click',()=>{stopped=true;get('pause').disabled=true;status('正在保存采集进度…');});
  get('export').addEventListener('click',()=>run(exportWorkbook));
  get('sync').addEventListener('click',()=>run(()=>publish((Date.now()+1800000)+'-'+crypto.randomUUID())));
  return {element,busy:()=>running,refresh};
}
