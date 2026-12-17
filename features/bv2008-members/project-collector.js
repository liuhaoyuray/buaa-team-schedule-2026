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
    <main><article class="card">
      <h2>选择采集范围</h2>
      <div class="row">
        <label>范围 <select data-project="scope"><option value="">本级和二级团体</option><option value="own">联合会本级</option><option value="junior">二级团体</option></select></label>
        <label>状态 <select data-project="state"><option value="">本级全部 · 二级运行中和已结项</option><option value="both">运行中和已结项</option><option>运行中</option><option>已结项</option></select></label>
      </div>
      <label>采集方式 <select data-project="mode"><option value="increment">增量更新</option><option value="full">强制全量</option></select></label>
      <p class="hint" data-project="hint"></p>
    </article><article class="card">
      <h2>更新台账</h2>
      <div class="row">
        <button type="button" class="primary" data-project="collect">开始增量更新</button>
        <button type="button" data-project="resume" hidden>继续上次采集</button>
        <button type="button" data-project="pause" disabled>暂停</button>
      </div>
      <p data-project="status" role="status"></p>
      <details><summary>补全已有台账</summary><button type="button" data-project="retry">补采缺失日期和详情</button></details>
      <details><summary>按活动反查时长</summary>
        <p class="hint">仅核对本机台账内的已结项活动。最多读取两个岗位首页，抽查三人。不会录入、保存或同步明细。</p>
        <div class="row">
          <input type="text" inputmode="numeric" data-project="probeId" aria-label="已结项活动 ID" placeholder="已结项活动 ID" maxlength="24">
          <button type="button" data-project="probe">只读反查</button>
        </div>
        <p data-project="probeResult" role="status" class="hint"></p>
      </details>
    </article><article class="card">
      <h2>保存结果</h2>
      <div class="row">
        <button type="button" data-project="export">导出台账 Excel</button>
        <button type="button" data-project="sync">同步到监控平台</button>
        <a data-project="publish" target="_blank" rel="noopener noreferrer" hidden>打开监控发布页</a>
      </div>
    </article></main>`;
  const get = key=>element.querySelector('[data-project="'+key+'"]');
  const status = value=>{get('status').textContent = value;};
  const storage = createCatalogStorage();
  let running = false, stopped = false;
  const selection = ()=>catalogSelection(get('scope').value,get('state').value);
  const runKey = ()=>'api-v2:'+JSON.stringify(selection());
  const legacyKey = ()=>'api-v1:'+JSON.stringify(catalogLegacySelection(get('scope').value,get('state').value));
  const baselineKey = tag=>'api-v2:complete:'+tag;
  async function refreshOptions() {
    const full = get('mode').value==='full';
    get('collect').textContent = full?'开始强制全量':'开始增量更新';
    get('hint').textContent = full?'重新读取全部所选列表和详情，已有数据保留到更新成功。':
      '运行中、待审批每次读完。已结项连续两页与历史一致且通过总数和尾页核对后停止。只补新增和变动项的详情。';
    const key = runKey();
    const run = await storage.progress(key);
    if (key!==runKey()) return;
    get('resume').hidden = !run || run.finished || !run.mode;
    get('resume').textContent = run?.mode==='full'?'继续上次全量':'继续上次增量';
  }
  const chosen = row=>selection().some(item=>item.scope===row.scope && item.status===row.status);
  const idsFor = run=>new Set(Object.values(run.lists).flatMap(list=>list.ids));
  const issuesFor = run=>Object.values(run?.lists || {}).flatMap(list=>list.issues || []);
  function setBusy(value) {
    running = value;
    for (const key of ['collect','scope','state','mode','resume','retry','export','sync','probe','probeId']) get(key).disabled = value;
    get('pause').disabled = !value;
  }
  async function selectedRows() {
    const rows = await storage.load();
    const run = await storage.progress(runKey());
    const ids = run?.listComplete && idsFor(run);
    return rows.filter(row=>chosen(row) && (!ids || ids.has(row.id)));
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
  const hasDates=row=>{
    const period=projectPeriod(row);
    return !!(period.serviceStart && period.serviceEnd);
  };
  async function fill(site,rows,refreshSince=0) {
    const missing = rows.filter(row=>!row.detailsAt || !hasDates(row) || Date.parse(row.detailsAt)<refreshSince);
    if (!missing.length) return;
    status('列表已保存 · '+rows.length+' 项 · 正在读取服务分类');
    const dict = await site.dictionaries();
    let incomplete = 0;
    for (const [index,item] of missing.entries()) {
      let row = item;
      status('列表已保存 · '+rows.length+' 项 · 读取详情 '+(index+1)+' / '+missing.length);
      if (!row.basicAt || Date.parse(row.basicAt)<refreshSince) {
        const info = await site.request('detail',{iid:row.id});
        if (projectActivityId(info.dataMap?.details?.iid)!==row.id) {
          incomplete++;
          continue;
        }
        row = catalogDetail(row,info.dataMap,dict);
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
      if(item.detailsAt && !refreshSince && hasDates(row))continue;
      const data = await site.request('content',{iid:row.id});
      if (!data.dataMap || (data.dataMap.activityId!=null && projectActivityId(data.dataMap.activityId)!==row.id)) {
        incomplete++;
        continue;
      }
      const text = description(data.dataMap.content);
      const normalized = normalizeCatalogProject({...row,description:text});
      if (!normalized || /[*＊●•]{2,}/.test(data.dataMap.content || '')) {
        incomplete++;
        continue;
      }
      if(!hasDates(normalized))incomplete++;
      await storage.save([{...normalized,listTime:row.listTime,detailsAt:new Date().toISOString()}]);
    }
    return incomplete;
  }
  async function retryDetails() {
    const rows = await selectedRows();
    if (!rows.some(row=>!row.detailsAt || !hasDates(row))) return status('当前范围没有待补采的活动。');
    const left = await fill(await connect(),rows);
    status('已核对 '+rows.length+' 项，'+left+' 项详情待补采。');
  }

  async function collect(resume=false) {
    const site = await connect();
    const key = runKey();
    const run = resume ? await storage.progress(key) : {lists:{},started:Date.now(),mode:get('mode').value};
    if (!run || run.finished) throw Error('上次采集已结束，请开始新一轮。');
    const full = run.mode==='full';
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
      const progress = message=>status(label+' · '+message+' · 已保存 '+idsFor(run).size+' 项'+issueText());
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
    get('export').disabled = false;
    const changes = new Set(Object.values(run.lists).flatMap(list=>list.changed));
    const skipped = Object.values(run.lists).reduce((n,list)=>n+(list.skipped||0),0);
    const targets = full ? rows : rows.filter(row=>changes.has(row.id));
    const left = await fill(site,targets,full?run.started:0) || 0;
    const pending = left+(full?0:rows.filter(row=>!changes.has(row.id) && (!row.detailsAt || !hasDates(row))).length);
    run.finished = true;
    await save([]);
    status((full?'全量采集完成':'增量更新完成')+' · '+summary+' · 新增或变化 '+changes.size+' 项'+
      (skipped?' · 复用历史 '+skipped+' 页':'')+(pending?' · '+pending+' 项详情待补采':''));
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
      location.origin+officialActivityPath+row.id,row.detailsAt ? '已采集' : '待补采',row.projectName,row.subprojectName,row.organizationId,row.serviceStart,row.serviceEnd,row.registrationStart,row.registrationEnd,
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
  function run(task,resume=false) {
    if (running) return;
    stopped = false;
    setBusy(true);
    void (async()=>{
      try {
        if (task!==collect && task!==retryDetails) return await task();
        await navigator.locks.request('buaa-project-catalog', {ifAvailable:true}, async lock=>{
          if (!lock) throw Error('另一个志愿北京标签正在采集活动台账。');
          await task(resume);
        });
      } catch (error) {
        const message = error.message || '官网读取失败。';
        if (task===collect || task===retryDetails) {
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
  refresh();
  get('probe').addEventListener('click',()=>run(async()=>{
    let step='核对本机活动台账';
    const show=text=>{get('probeResult').textContent=text;};
    const notify=text=>{step=text.replace(/…$/,'');show(text);};
    show(step+'…');
    try{
      const id=projectActivityId(get('probeId').value);
      if(!id)throw Error('请粘贴完整的数字活动 ID。');
      await navigator.locks.request('buaa-project-catalog',{ifAvailable:true},async catalogLock=>{
        if(!catalogLock)throw Error('活动台账正在更新，请稍后反查。');
        await navigator.locks.request('buaa-volunteer-detail-sync',{ifAvailable:true},async lock=>{
          if(!lock)throw Error('正在读取个人明细，请稍后反查。');
          const project=(await storage.load()).find(p=>p.id===id);
          if(!project)throw Error('本机台账未收录这个活动 ID。');
          notify('连接当前团体…');
          show(await probePostHours(await connect(),project,notify));
        });
      });
    }catch(error){ show(stopped?'反查已停止，未修改任何记录。':step+'未完成。'+(error.message||'反查失败。')); }
  }));
  get('resume').addEventListener('click',()=>run(collect,true));
  get('collect').addEventListener('click',()=>run(collect));
  get('pause').addEventListener('click',()=>{stopped = true;status('正在保存采集进度…');});
  get('retry').addEventListener('click',()=>run(retryDetails));
  get('export').addEventListener('click',async()=>{
    if (!running) return run(exportWorkbook);
    get('export').disabled = true;
    try { await exportWorkbook(); } catch (error) {status(error.message);}
    finally { get('export').disabled = false; }
  });
  get('sync').addEventListener('click',()=>run(()=>publish((Date.now()+1800000)+'-'+crypto.randomUUID())));
  return {element,busy:()=>running,refresh:()=>{}};
}
