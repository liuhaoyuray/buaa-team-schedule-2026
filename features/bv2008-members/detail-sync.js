function createVolunteerDetailSync(JSZip, canAutoSync) {
  const hostName = 'www.bv2008.cn';
  const groupName = '北京航空航天大学志愿者联合会';
  const rosterSize = 50;
  const rosterPageLimit = 300;
  const detailSize = 200;
  const concurrency = 4;
  const minInterval = 250;
  let dbPromise;
  let active = false;
  let manual = false;
  let stop = false;
  let pauseReason = '';
  let nextStart = 0;
  let startQueue = Promise.resolve();

  const onRoster = () => [hostName,'bv2008.cn','test1.bv2008.cn'].includes(location.hostname) &&
    location.hash.split('?')[0] === '#/volunteerManage/myMembers';
  const sameRun = (runId) => IDBKeyRange.only(runId);

  function database() {
    dbPromise ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('buaa-volunteer-detail-sync-v1', 2);
      request.onupgradeneeded = ({oldVersion}) => {
        if (oldVersion === 0) {
          request.result.createObjectStore('state');
          request.result.createObjectStore('details', {keyPath: 'uid'}).createIndex('runId', 'runId');
        }
        if (oldVersion < 2) request.result.createObjectStore('targetDetails', {keyPath:'uid'}).createIndex('runId','runId');
      };
      let blocked = false;
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) {
          db.close();
          return;
        }
        db.onversionchange = () => { db.close(); dbPromise = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(Error('请刷新仍在运行旧脚本的志愿北京标签页，再重试。'));
      };
    }).catch(error => { dbPromise = undefined; throw error; });
    return dbPromise;
  }

  async function dbRequest(store, operation, mode = 'readonly') {
    const db = await database();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = operation(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || request.error);
    });
  }

  const runKey = scope => scope === 'target' ? 'targetRun' : 'run';
  const storeFor = run => run?.scope === 'target' ? 'targetDetails' : 'details';
  const loadRun = scope => dbRequest('state', store => store.get(runKey(scope)));
  const saveRun = run => dbRequest('state', store => store.put(run,runKey(run.scope)), 'readwrite');
  async function completed(run) {
    const present = new Set(run.members.map(member=>member.uid));
    const saved = await dbRequest(storeFor(run),store=>store.index('runId').getAllKeys(sameRun(run.id)));
    return saved.filter(uid=>present.has(uid));
  }

  const checkpointLimit = 12*60*60000;
  const rosterCheckpoint = site => 'capture:roster:'+encodeURIComponent(site.groupId)+':';
  const filteredRosterCheckpoint = site => 'capture:roster-filtered:'+encodeURIComponent(site.groupId)+':';
  const memberCheckpoint = (run,uid) => 'capture:member:'+run.id+':'+encodeURIComponent(uid)+':';
  const failurePrefix = run => 'capture:failure:'+run.id+':';
  const failureKey = (run,uid) => failurePrefix(run)+encodeURIComponent(uid);
  const checkpointRange = prefix => IDBKeyRange.bound(prefix,prefix+'\uffff');
  const getState = key => dbRequest('state',store=>store.get(key));
  const putState = (key,value) => dbRequest('state',store=>store.put(value,key),'readwrite');
  const removeState = key => dbRequest('state',store=>store.delete(key),'readwrite');
  const clearCheckpoint = prefix => removeState(checkpointRange(prefix));
  const clearRosterCheckpoints = site => Promise.all([
    clearCheckpoint(rosterCheckpoint(site)),clearCheckpoint(filteredRosterCheckpoint(site)),
  ]);
  const pageKey = (prefix,page) => prefix+'page:'+String(page).padStart(8,'0');

  async function writeStores(names,update) {
    const db = await database();
    return new Promise((resolve,reject)=>{
      const tx = db.transaction(names,'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = ()=>reject(tx.error || Error('本地采集进度保存失败。'));
      try {
        update(tx);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }

  function savePage(prefix,size,page,total,items) {
    return writeStores(['state'],tx=>{
      const store = tx.objectStore('state');
      store.put(items,pageKey(prefix,page));
      store.put({size,page,total,at:Date.now()},prefix+'meta');
    });
  }

  function saveDetail(result,run) {
    const name = storeFor(run);
    if (!run) return dbRequest(name,store=>store.put(result),'readwrite');
    return writeStores([name,'state'],tx=>{
      tx.objectStore(name).put(result);
      tx.objectStore('state').delete(checkpointRange(memberCheckpoint(run,result.uid)));
      tx.objectStore('state').delete(failureKey(run,result.uid));
    });
  }

  async function readPages({prefix,size,load,label,signature=JSON.stringify,accept}) {
    const first = await load(1);
    const meta = prefix && await getState(prefix+'meta');
    let pages = [];
    if (meta && meta.at>=Date.now()-checkpointLimit && meta.size===size && meta.total===first.total) {
      const saved = await dbRequest('state',store=>store.getAll(checkpointRange(prefix+'page:')));
      if (saved.length===meta.page && signature(saved[0])===signature(first.items)) {
        const last = meta.page===1 ? first : await load(meta.page);
        if (last.total===first.total && signature(last.items)===signature(saved.at(-1))) {
          saved[0] = first.items;
          saved[saved.length-1] = last.items;
          pages = saved;
        }
      }
    }
    if (prefix && meta && !pages.length) await clearCheckpoint(prefix);
    let read = pages.length ? Math.min(first.total,pages.length*size) : 0;
    const count = Math.max(1,Math.ceil(first.total/size));
    if (pages.length) {
      for (const items of pages) accept?.(items);
      label?.(read,first.total,true);
    }
    for (let page=pages.length+1;page<=count;page++) {
      const result = page===1 ? first : await load(page);
      if (result.total!==first.total) {
        if (prefix) await clearCheckpoint(prefix);
        throw Error('采集期间官网记录总数发生变化，继续采集时会重新读取这份名单或这名成员的明细。');
      }
      if (prefix && (count>1 || label)) await savePage(prefix,size,page,result.total,result.items);
      pages.push(result.items);
      accept?.(result.items);
      read += result.items.length;
      label?.(read,result.total,false);
    }
    return pages.flat();
  }

  function pause(reason) {
    stop = true;
    pauseReason ||= reason;
    throw Error(pauseReason);
  }

  async function siteApi() {
    if (!onRoster()) throw Error('请先进入「志愿者管理 → 我的成员 → 正式成员」。');
    const api = await globalThis.__buaaProjectNative.module();
    const exports = Object.values(api).filter(value => typeof value === 'function');
    const operation = marker => exports.find(fn => {
      const body = Function.prototype.toString.call(fn);
      return body.includes('/' + marker + '"') || body.includes('interface_id:"' + marker + '"');
    });
    const store = exports.find(fn => fn.$id === 'core-user');
    const roster = operation('findFormalMember');
    const details = operation('selUserDetailByUid');
    if (!store || !roster || !details) throw Error('官网接口有变化，需要重新核对。');
    const group = () => store().userInfo?.currOrgInfoActive;
    const current = group();
    if (current?.orgName !== groupName || !current.orgId) {
      throw Error('请切换到北京航空航天大学志愿者联合会的团体后台。');
    }
    const groupId = String(current.orgId);
    const check = () => {
      const selected = group();
      if (!onRoster() || selected?.orgName !== groupName || String(selected.orgId) !== groupId) {
        pause('当前页面或团体已切换。回到本团体「我的成员」可继续。');
      }
    };
    const remembered = await getState('detail-page-size:'+groupId);
    return {
      groupId, check, roster, details,
      detailSize:remembered?.size===rosterSize && remembered.at>=Date.now()-24*60*60000 ? rosterSize : detailSize,
      smallPageMatches:new Set(),
      rosterStatus: operation('getMemberExportTask'),
      rosterDownload: operation('downloadMemberExportTask'),
      memberProfile: operation('getUserExtendInfoByUid'),
      memberService: operation('userService'),
    };
  }

  function validatePage(value, listKey, countKey, page, size) {
    const total = Number(value?.[countKey]);
    const items = value?.[listKey] ?? [];
    const expected = Math.min(size, Math.max(0, total - (page - 1) * size));
    if (value?.[countKey] == null || !Number.isSafeInteger(total) || total < 0 ||
        !Array.isArray(items) || items.length !== expected) {
      throw Error('官网分页条数与公布的总数不一致。');
    }
    return {items, total};
  }

  function rejectSite(method,params,response,exception) {
    if (stop) throw Error(pauseReason);
    const error = detailApiError(method,params,response,exception);
    if (error.limited) pause('志愿北京限制了请求频率。进度已保留，请稍后继续。');
    if (error.authorization) pause('志愿北京登录或团体权限有变化。进度已保留，重新进入团体后台后可继续。');
    throw error;
  }

  async function request(site, method, params) {
    const turn = startQueue.then(async ()=>{
      if (stop) throw Error(pauseReason);
      const delay = nextStart-performance.now();
      if (delay>0) await new Promise(resolve=>setTimeout(resolve,delay));
      if (stop) throw Error(pauseReason);
      nextStart = performance.now()+minInterval;
    });
    startQueue = turn.catch(()=>{});
    await turn;
    site.check();
    let response;
    let timeout;
    try {
      const pending = site[method](params);
      if (method==='roster' || method==='details') {
        const expired = Error('官网响应超时。');
        const limit = new Promise((_,reject)=>{
          timeout = setTimeout(()=>reject(expired),45000);
        });
        response = await Promise.race([pending,limit]).catch(error=>{
          if (error===expired) {
            pause('官网长时间没有响应，已保存进度，请稍后继续采集。');
          }
          throw error;
        });
      } else {
        response = await pending;
      }
    } catch (error) {
      rejectSite(method,params,null,error);
    } finally {
      clearTimeout(timeout);
    }
    site.check();
    if (method==='rosterDownload') {
      const file = typeof response?.arrayBuffer==='function' ? response : response?.data;
      if (typeof file?.arrayBuffer!=='function') rejectSite(method,params,response);
      if (/json/i.test(file.type)) {
        const body = await file.text().then(text=>JSON.parse(text)).catch(()=>null);
        rejectSite(method,params,body);
      }
      if (!file.size || /text\/html/i.test(file.type)) throw Error('下载正式成员表失败。官网没有返回 Excel 文件。');
      return file;
    }
    const result = detailApiEnvelope(response);
    if (result?.success!==true && result?.success!=='true') rejectSite(method,params,response);
    return result.data?.resultData ?? (method==='memberService' ? result.data : undefined);
  }

  async function retry(action) {
    try {
      return await action();
    } catch (first) {
      if (stop) throw first;
      await new Promise(resolve => setTimeout(resolve, 850));
      return action();
    }
  }

  async function formalMemberPage(site,page,filters) {
    const params = {...filters,pageNo:page,pageSize:rosterSize};
    const result = await retry(async ()=>validatePage(
      await request(site,'roster',params),'dataList','totalCount',page,rosterSize,
    ));
    return {...result,items:result.items.map(row=>({
      uid:String(row.uid ?? ''),
      number:formalNumber(row.userNumber),
      name:String(row.name ?? ''),
      gender:row.gender ?? '',
      age:row.age ?? '',
      role:row.role ?? '',
      region:[row.city,row.district].filter(Boolean).join(' / '),
      joinedAt:row.createTime ?? '',
      groupHours:row.totalDuration ?? '',
      groupYearHours:row.thisYearTotalDuration ?? '',
    }))};
  }

  const formalMemberSignature = items => JSON.stringify(items.map(member=>member.uid));
  const exceedsRosterLimit = total => total>rosterSize*rosterPageLimit;

  async function savedUnfilteredMembers(site,first) {
    const prefix = rosterCheckpoint(site);
    const meta = await getState(prefix+'meta');
    if (!meta || meta.at<Date.now()-checkpointLimit || meta.total!==first.total ||
        meta.size!==rosterSize || !Number.isInteger(meta.page) || meta.page<1 || meta.page>rosterPageLimit) return [];
    const saved = await dbRequest('state',store=>store.getAll(checkpointRange(prefix+'page:')));
    if (saved.length!==meta.page || formalMemberSignature(saved[0])!==formalMemberSignature(first.items)) return [];
    const tail = meta.page===1 ? first : await formalMemberPage(site,meta.page);
    if (tail.total!==first.total || formalMemberSignature(saved.at(-1))!==formalMemberSignature(tail.items)) return [];
    return saved.flat();
  }

  async function largeFormalRoster(site,first,official) {
    const members = new Map();
    function accept(items) {
      for (const member of items) {
        if (!member.uid) throw Error('正式成员页返回了缺少内部 ID 的记录。');
        const prior = members.get(member.uid);
        if (prior?.number && member.number && prior.number!==member.number) {
          throw Error('官网同一成员的志愿者编号发生变化，请继续匹配以重新核对名单。');
        }
        if (prior?.number && !member.number) continue;
        members.set(member.uid,member);
      }
    }
    const saved = await savedUnfilteredMembers(site,first);
    accept(saved);
    accept(first.items);
    status('团体有 '+first.total+' 人，正在按官网条件分段读取。已保留 '+saved.length+' 人的名单进度。');

    const genders = ['1','2','3'];
    const cannotPage = error => !stop && error.code==='50001' && /条件查询|分页/.test(error.message);
    async function collect({minAge,maxAge,gender}) {
      if (members.size>=first.total) return;
      const byAge = minAge!==undefined;
      const filters = {...(byAge ? {minAge,maxAge} : {}),...(gender ? {gender} : {})};
      const load = page=>formalMemberPage(site,page,filters);
      let start;
      try {
        start = await load(1);
      } catch (error) {
        if (cannotPage(error)) return;
        throw error;
      }
      if (!start.total) return;
      accept(start.items);
      if (exceedsRosterLimit(start.total)) {
        // A filter that returns the unfiltered result cannot unlock later pages.
        if (start.total===first.total && formalMemberSignature(start.items)===formalMemberSignature(first.items)) return;
        if (byAge && minAge<maxAge) {
          const middle = Math.floor((minAge+maxAge)/2);
          await collect({minAge,maxAge:middle,gender});
          await collect({minAge:middle+1,maxAge,gender});
        } else if (byAge && !gender) {
          for (const code of genders) await collect({minAge,maxAge,gender:code});
        }
        return;
      }
      const label = byAge ? '年龄 '+minAge+'–'+maxAge+' 岁' : '性别 '+({1:'男',2:'女',3:'未知'}[gender]);
      const prefix = filteredRosterCheckpoint(site)+(byAge ? minAge+':'+maxAge : 'gender')+':'+(gender || 'all')+':';
      // Filters select a page stream. The returned rows can overlap or carry
      // a different display age. Coverage is determined across all streams.
      try {
        await readPages({
          prefix,size:rosterSize,signature:formalMemberSignature,
          load:page=>page===1 ? start : load(page),
          accept,
          label:(read,total) => status('按官网条件读取正式成员（'+label+'） · 本段 '+read+' / '+total+
            ' 人 · 全团已找到 '+members.size+' / '+first.total+' 人。'),
        });
      } catch (error) {
        if (!cannotPage(error)) throw error;
      }
    }

    const ranges = [[0,17],[18,19],[20,21],[22,23],[24,26],[27,34],[35,49],[50,79],[80,150]];
    for (const [minAge,maxAge] of ranges) await collect({minAge,maxAge});
    for (const gender of genders) await collect({gender});
    if (members.size<first.total && official?.size) {
      const prefix = filteredRosterCheckpoint(site)+'number:';
      const anchor = first.total+':'+formalMemberSignature(first.items);
      const checkpoint = await getState(prefix+'meta');
      if (checkpoint?.anchor===anchor && checkpoint.at>=Date.now()-checkpointLimit) {
        const saved = await dbRequest('state',store=>store.getAll(checkpointRange(prefix+'lookup:')));
        accept(saved.filter(member=>official.has(member.number)));
      } else {
        await clearCheckpoint(prefix);
      }
      await putState(prefix+'meta',{anchor,at:Date.now()});
      const present = new Set([...members.values()].map(member=>member.number));
      const remaining = [...official.keys()].filter(number=>!present.has(number));
      const fileCoversScope = official.size===first.total && first.items.every(member=>official.has(member.number));
      if (fileCoversScope || remaining.length<=160) {
        for (const [index,number] of remaining.entries()) {
          if (members.size>=first.total) break;
          status('正在按志愿者编号核对剩余成员 · '+(index+1)+' / '+remaining.length+
            ' 项 · 全团已找到 '+members.size+' / '+first.total+' 人。');
          const result = await formalMemberPage(site,1,{userNumber:number});
          if (result.total>rosterSize) throw Error('官网未按志愿者编号缩小查询范围，已保留目前读到的成员。');
          const exact = result.items.filter(member=>member.number===number);
          accept(exact);
          for (const member of exact) await putState(prefix+'lookup:'+encodeURIComponent(member.uid),member);
        }
      }
    }
    const latest = await formalMemberPage(site,1);
    if (members.size!==first.total || latest.total!==first.total ||
        formalMemberSignature(latest.items)!==formalMemberSignature(first.items)) {
      throw Error('按条件共找到 '+members.size+' 人，官网当前显示 '+latest.total+
        ' 人。正式成员名单尚未读全，已保存已读取的名单页。');
    }
    return [...members.values()];
  }

  function checkMemberIds(members) {
    const ids = new Set(members.map(member=>member.uid));
    if (ids.has('') || ids.size!==members.length) {
      throw Error('官网结果存在缺失或重复的内部成员 ID。');
    }
  }

  async function listMembers(site,first,official) {
    first ||= await formalMemberPage(site,1);
    if (exceedsRosterLimit(first.total)) return largeFormalRoster(site,first,official);
    const prefix = rosterCheckpoint(site);
    const members = await readPages({
      prefix,size:rosterSize,signature:formalMemberSignature,
      load:page=>page===1 ? first : formalMemberPage(site,page),
      label:(read,total,resumed)=>status((resumed?'继续读取正式成员名单 · ':'读取正式成员名单 · ')+read+' / '+total),
    });
    try {
      checkMemberIds(members);
    } catch (error) {
      await clearCheckpoint(prefix);
      throw error;
    }
    return members;
  }

  const lookupCheckpoint = draft => 'capture:target-lookup:'+draft.id+':';

  async function savedTargetMembers(site,queries) {
    const candidates = new Map();
    function add(member) {
      const key = 'number:'+member?.number;
      if (!member?.uid || !queries.has(key)) return;
      if (!candidates.has(key)) candidates.set(key,new Map());
      const found = candidates.get(key);
      if (!found.has(member.uid)) found.set(member.uid,member);
    }
    const current = Date.now()-checkpointLimit;
    const runs = await Promise.all([loadRun('target'),loadRun('group')]);
    for (const run of runs) if (run?.groupId===site.groupId && Date.parse(run.rosterAt || run.startedAt)>=current) {
      run.members.forEach(add);
    }
    const db = await database();
    for (const prefix of [rosterCheckpoint(site),filteredRosterCheckpoint(site)]) {
      const [keys,values] = await new Promise((resolve,reject)=>{
        const tx=db.transaction('state');
        const store=tx.objectStore('state');
        const range=checkpointRange(prefix);
        const names=store.getAllKeys(range), records=store.getAll(range);
        tx.oncomplete=()=>resolve([names.result,records.result]);
        tx.onabort=()=>reject(tx.error);
      });
      const saved=new Map(keys.map((key,index)=>[key,values[index]]));
      for (const [key,members] of saved) {
        if (!Array.isArray(members)) continue;
        const page = key.match(/^(.*?)(?:page|lookup):[^:]+$/);
        if (page && saved.get(page[1]+'meta')?.at>=current) members.forEach(add);
      }
    }
    return new Map([...candidates].flatMap(([key,members])=>members.size===1 ? [[key,{key,members:[...members.values()]}]] : []));
  }

  async function lookupTargets(site, draft, queries) {
    const prefix = lookupCheckpoint(draft);
    const previous = await getState(prefix+'meta');
    if (previous?.groupId!==site.groupId || previous.at<Date.now()-checkpointLimit) await clearCheckpoint(prefix);
    const saved = await dbRequest('state',store=>store.getAll(checkpointRange(prefix+'search:')));
    const results = await savedTargetMembers(site,queries);
    for (const lookup of saved) if (queries.has(lookup.key)) results.set(lookup.key,lookup);
    await putState(prefix+'meta',{groupId:site.groupId,at:Date.now()});
    const jobs = [...queries.values()].filter(({key})=>!results.has(key));
    let next = 0,done = results.size,failed = 0;
    status('核对目标名单 · '+done+' / '+queries.size+' 项。');
    async function check() {
      while (!stop && next<jobs.length) {
        const {key,params} = jobs[next++];
        try {
          const initial = await formalMemberPage(site,1,params);
          failed = 0;
          if (initial.total>initial.items.length) {
            results.set(key,{key,reason:'官网返回过多候选，请核实编号后重试。'});
            continue;
          }
          const members = params.userNumber ? initial.items.filter(member=>member.number===params.userNumber) : initial.items;
          checkMemberIds(members);
          const lookup = {key,members};
          await putState(prefix+'search:'+encodeURIComponent(key),lookup);
          results.set(key,lookup);
        } catch (error) {
          if (stop) return;
          results.set(key,{key,reason:'官网查询失败，可继续核对。'+error.message,retry:true});
          if (++failed>=5) {
            stop=true;
            pauseReason='连续查询失败，已保存进度。请稍后继续。';
          }
        } finally {
          if (!stop) status('核对目标名单 · '+(++done)+' / '+queries.size+' 项。');
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(concurrency,jobs.length)},check));
    if (stop) throw Error(pauseReason);
    return results;
  }

  async function prepareRoster(site, draft) {
    const {entries} = await localOfficialWorkbook(site.groupId);
    if (!draft) {
      status('正在核对官网正式成员范围…');
      const first = await formalMemberPage(site,1);
      rosterStatus('官网当前有 '+first.total+' 名正式成员。');
      const members = await listMembers(site,first,entries);
      return {members,issues:[]};
    }
    const queries = new Map();
    for (const target of draft.targets) {
      const query = detailTargetQuery(target);
      if (query) queries.set(query.key,query);
    }
    const lookups = await lookupTargets(site,draft,queries);
    const result = matchDetailTargets(draft.targets,[],entries,lookups);
    return {members:result.matches,issues:result.issues};
  }

  function readDetail(site,uid,size,prefix) {
    return readPages({
      prefix,size,
      async load(page) {
        const data = await request(site,'details',{uid,pageNo:page,pageSize:size});
        const result = validatePage(data,'userActivityList','activityCount',page,size);
        return {...result,items:result.items.map(row=>{
          const value = row.duration_hour;
          if (value == null || String(value).trim()==='' || !Number.isFinite(Number(value))) {
            throw Error('该成员有无法核对的时长值。');
          }
          const activityId = [row.activity_id,row.activityId,row.activity_iid,row.activityIid]
            .map(projectActivityId).find(Boolean) || projectActivityIdFromUrl(row.activity_url ?? row.activityUrl);
          return {name:row.activity_name ?? '',date:row.time ?? '',hours:Number(value),notes:row.notes ?? '',activityId};
        })};
      },
    });
  }

  async function readMember(site,uid,run) {
    const prefix = run && memberCheckpoint(run,uid);
    const meta = prefix && await getState(prefix+'meta');
    const hasPageSize = meta?.at>=Date.now()-checkpointLimit && [rosterSize,detailSize].includes(meta.size);
    const size = hasPageSize ? meta.size : site.detailSize;
    return retry(async ()=>{
      try {
        return await readDetail(site,uid,size,prefix);
      } catch (error) {
        if (stop || size===rosterSize || (error.code!=='50001' && !error.message.includes('分页条数'))) throw error;
        const records = await readDetail(site,uid,rosterSize,prefix);
        site.smallPageMatches.add(uid);
        if (site.smallPageMatches.size>=2 && site.detailSize!==rosterSize) {
          site.detailSize = rosterSize;
          await putState('detail-page-size:'+site.groupId,{size:rosterSize,at:Date.now()});
        }
        return records;
      }
    });
  }

  const panel = document.createElement('section');
  panel.innerHTML = /*__DETAIL_HTML__*/'';
  const field = id => panel.querySelector('#detail-'+id);
  const message = field('status');
  const buttons = Object.fromEntries([...panel.querySelectorAll('[data-action]')].map(button => [button.dataset.action,button]));
  const currentScope = () => field('mode').value;
  const targetDraftKey = 'capture-target-draft';
  const targetSourceKey = 'capture-target-source';
  const manualResumeKey = 'capture-manual-pending';
  const scopeSessionKey = 'buaa-detail-scope-v1';
  function readSession(key) {
    try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
  }
  function writeSession(key,value) {
    try {
      if (value) sessionStorage.setItem(key,JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch {}
  }
  if (readSession(scopeSessionKey)==='group') field('mode').value = 'group';
  let selectedFile = null;
  let targetFileChanged = false;
  let targetReadId = 0;
  function status(text) { message.textContent = text; }
  function rosterStatus(text) { field('roster-status').textContent = text; }
  function outputStatus(text) { field('output-status').textContent = text; }
  function controls(run, done, draft, savedSource) {
    const pageReady = onRoster();
    const target = currentScope() === 'target';
    const matchRequired = target && (targetFileChanged || draft);
    buttons.go.hidden = pageReady;
    buttons['download-roster'].disabled = buttons['import-roster'].disabled = active || !pageReady;
    buttons.pause.disabled = !active || stop;
    buttons.match.disabled = active || !pageReady || (!selectedFile && !draft && !savedSource);
    buttons.match.textContent = draft && !targetFileChanged ? '继续核对并采集' :
      savedSource && !targetFileChanged ? '重新核对并采集' : '按名单采集';
    buttons.start.hidden = target && (!run?.members.length || Boolean(matchRequired));
    buttons.start.disabled = active || !pageReady || (target && (!run?.members.length || matchRequired)) ||
      (run != null && done === run.members.length);
    buttons.export.disabled = active || !run || matchRequired;
    buttons.publish.disabled = active || !done || matchRequired;
    buttons.review.disabled = active || !pageReady || !run?.members.length || matchRequired;
    buttons.new.disabled = active || !pageReady || !run?.members.length || matchRequired || done !== run.members.length;
    field('skip-hz').disabled=active||!selectedFile;
    field('file').disabled = field('sheet').disabled = field('mode').disabled = active;
    field('auto-publish').disabled = active;
    for (const el of panel.querySelectorAll('[data-target-only]')) el.hidden = !target;
    buttons.new.textContent = target ? '重新采集这份名单' : '新一轮全团采集';
  }
  async function info() {
    const scope = currentScope();
    const [run,draft,savedSource] = await Promise.all([
      loadRun(scope),scope==='target' && getState(targetDraftKey),scope==='target' && getState(targetSourceKey),
    ]);
    const [finished,failures] = run ? await Promise.all([
      completed(run),dbRequest('state',store=>store.getAll(checkpointRange(failurePrefix(run)))),
    ]) : [[],[]];
    const done = finished.length;
    if (scope !== currentScope()) return null;
    controls(run,done,draft,savedSource);
    const issues = scope === 'target' && !targetFileChanged && !draft ? run?.issues || [] : [];
    const source = field('saved-target');
    source.textContent = draft ? '已保留待匹配名单《'+draft.inputName+'》。' :
      run?.inputName ? '《'+run.inputName+'》 · 找到正式成员 '+run.members.length+' / '+(run.listed ?? run.members.length)+' 行' : '';
    source.hidden = !source.textContent;
    field('progress').textContent = run && run.members.length && !(scope==='target' && (targetFileChanged || draft))
      ? '明细采集 ' + done + ' / ' + run.members.length + ' 人'
      : '';
    field('unmatched').hidden = !issues.length;
    field('unmatched-note').textContent = issues.length > 12
      ? '共 '+issues.length+' 条。导出文件包含完整记录。' : '共 '+issues.length+' 条。';
    field('unmatched-rows').replaceChildren(...issues.slice(0,12).map(item=>{
      const row = document.createElement('tr');
      for (const value of [item.row,item.name,item.id,item.reason]) row.insertCell().textContent = value || '—';
      return row;
    }));
    const incomplete = field('failed');
    const members = new Map(run?.members.map(member=>[member.uid,member]) || []);
    const currentFailures = failures.filter(failure=>members.has(failure.uid));
    incomplete.hidden = !currentFailures.length || (scope==='target' && Boolean(targetFileChanged || draft));
    field('failed-count').textContent = '有 '+currentFailures.length+' 人的明细读取失败';
    field('failed-rows').replaceChildren(...currentFailures.slice(0,12).map(({uid,reason})=>{
      const member = members.get(uid);
      const item = document.createElement('li');
      const label = cleanDetailField(member.verifiedName || member.name) || cleanDetailField(member.number) || '成员';
      item.textContent = label+' · '+reason;
      return item;
    }));
    return {run,done};
  }

  function scopedTargets(){
    const rows=selectedFile.sheets[Number(field('sheet').value)].read();
    const skip=field('skip-hz').checked;
    const targets=skip?rows.filter(row=>studentSiteMatches(row.school,'bj')):rows;
    const missing=rows.filter(r=>!r.school).length;
    field('site-hint').textContent='保留 '+targets.length+' 人，跳过杭州 '+(rows.length-targets.length)+' 人。'+
      (skip&&missing?missing+' 人缺学院，未排除。':'');
    return targets;
  }
  async function prepareTarget(site) {
    let draft = await getState(targetDraftKey);
    if (selectedFile && (targetFileChanged || !draft && !(await getState(targetSourceKey)))) {
      const sheet = selectedFile.sheets[Number(field('sheet').value)];
      const targets = scopedTargets();
      if(!targets.length)throw Error('名单全部属于杭州四个单位，无需采集。');
      if (draft?.id) await clearCheckpoint(lookupCheckpoint(draft));
      draft = {groupId:site.groupId,inputName:selectedFile.name,sheet:sheet.name,targets};
      targetFileChanged = false;
    }
    draft ||= await getState(targetSourceKey);
    if (!draft || draft.groupId!==site.groupId) throw Error('请先上传当前团体的目标名单。');
    draft = {...draft,id:draft.id || crypto.randomUUID()};
    await putState(targetDraftKey,draft);
    await putState(manualResumeKey,{at:Date.now()});
    const previous = await loadRun('target');
    const {members:matches,issues} = await prepareRoster(site,draft);
    const previousIds = new Set(previous?.groupId===site.groupId ? previous.members.map(member=>member.uid) : []);
    const overlap = matches.filter(member=>previousIds.has(member.uid)).length;
    const reuse = overlap>0;
    const run = {id:reuse ? previous.id : crypto.randomUUID(),groupId:site.groupId,scope:'target',
      startedAt:reuse ? previous.startedAt : new Date().toISOString(),
      inputName:draft.inputName,sheet:draft.sheet,targetSourceId:draft.id,members:matches,issues,listed:draft.targets.length};
    await writeStores(['state'],tx=>{
      const store = tx.objectStore('state');
      store.put(run,runKey('target'));
      store.put(draft,targetSourceKey);
      store.delete(targetDraftKey);
      store.delete(checkpointRange(lookupCheckpoint(draft)));
    });
    targetFileChanged = false;
    const pendingNames = matches.filter(member=>!member.verifiedName).length;
    const verified = matches.filter(member=>member.identityMethod).length;
    const schoolSummary = draft.targets.some(target=>target.studentId)
      ? ' 其中 '+verified+' 人已按编号或手机号核验，可随明细提交学号。' : '';
    status('找到正式成员 ' + matches.length + ' 人，未匹配 ' + issues.length + ' 条。' + schoolSummary +
      (pendingNames ? ' 有 '+pendingNames+' 人已核准编号，可采集明细，完整姓名待补。' : ''));
    return run;
  }

  async function sync(site, refresh) {
    const scope = currentScope();
    let run = await loadRun(scope);
    if (scope === 'target' && !run?.members.length) throw Error('请先匹配目标名单。');
    if (run && run.groupId !== site.groupId) throw Error('本地进度所属团体与当前团体不一致。');
    await putState(manualResumeKey,{at:Date.now()});
    if (!run || refresh) {
      if (refresh && run && (await completed(run)).length !== run.members.length) {
        throw Error('请先完成当前采集。');
      }
      if (scope==='group') run = {groupId:site.groupId,...(await prepareRoster(site))};
      run = {...run,id:crypto.randomUUID(),startedAt:new Date().toISOString()};
      await saveRun(run);
      await clearRosterCheckpoints(site);
    }
    const existing = new Set(await completed(run));
    const jobs = run.members.filter(member => !existing.has(member.uid));
    let failures = 0;
    let consecutiveFailures = 0;
    let done = existing.size;
    let next = 0;
    let firstFailure;
    let fatal = '';
    status('正在采集个人时长 · ' + done + ' / ' + run.members.length);
    async function worker() {
      while (!stop && next < jobs.length) {
        const member = jobs[next++];
        try {
          const records = await readMember(site,member.uid,run);
          if (stop) return;
          await saveDetail({uid: member.uid, runId: run.id, records, checkedAt: new Date().toISOString()},run);
          done += 1;
          consecutiveFailures = 0;
        } catch (error) {
          if (!stop) {
            failures += 1;
            firstFailure ||= error.message;
            consecutiveFailures += 1;
            try {
              await putState(failureKey(run,member.uid),{uid:member.uid,reason:error.message || '官网未返回所需的明细'});
            } catch (storageError) {
              stop = true;
              fatal = '本地进度写入失败，已暂停。'+storageError.message;
            }
            if (!stop && consecutiveFailures >= 12) {
              stop = true;
              fatal = '官网连续读取失败，已保存成功记录。'+firstFailure;
            }
          }
        }
        status('已保存 ' + done + ' / ' + run.members.length + ' 人 · 本轮失败 ' + failures + ' 人');
      }
    }
    await Promise.all(Array.from({length: concurrency}, () => worker()));
    if (fatal) status(fatal);
    else if (stop) status(pauseReason + ' 已保存 ' + done + ' / ' + run.members.length + ' 人。');
    else status('已保存 ' + done + ' / ' + run.members.length + ' 人。' +
      (failures ? '有 '+failures+' 人读取失败，可继续补采。'+firstFailure : '可以导出。'));
    if (!stop && done===run.members.length) await removeState(manualResumeKey);
  }

  function csvValue(value) {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }

  const reviewColumns = {
    profile: {
      userNumber:'档案志愿者编号', registerTime:'注册日期', createTime:'档案创建时间', updateTime:'档案更新时间',
      nationality:'民族代码', politics:'政治面貌代码', city:'城市代码', district:'区县代码', street:'街道代码',
      community:'社区代码', student:'是否在校学生', education:'最高学历代码', school:'填报学校',
      departments:'填报院系', stuNumber:'个人填报学号', graduateEdu:'毕业院校', graduateTime:'毕业时间',
      pub:'公开展示志愿经历', serverTime:'服务时间代码', serverClassify:'服务类别代码',
      serverSector:'服务区域代码', language:'母语代码', oneLang:'第一外语代码', oneLangLevel:'第一外语等级代码',
      twoLang:'第二外语代码', twoLangLevel:'第二外语等级代码', talent:'个人特长', experience:'志愿服务经历',
      jobCondition:'从业状况代码', positionLevel:'职称代码', position:'职务', workUnit:'工作单位',
    },
    annual: {
      qnActivityTimes:'去年参加活动次数', jnActivityTimes:'今年参加活动次数',
      qnServiceTime:'去年服务时长', jnServiceTime:'今年服务时长', qnTrainDuration:'去年培训时长',
      jnTrainDuration:'今年培训时长', participationRate:'参与率', activityCount:'平台明细条数',
    },
    service: {
      cyxm1:'履约次数', cyxm2:'爽约次数', addentActivity:'参加活动总次数', zytt:'参加团体总数',
      fwsc:'总服务时长', cypx:'总培训时长', sxcd:'守时程度', fwtd:'服务态度', zysp:'专业水平',
    },
  };
  let reviewDbPromise;
  function reviewDatabase() {
    reviewDbPromise ||= new Promise((resolve,reject) => {
      const open = indexedDB.open('buaa-volunteer-review-v1',1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore('profiles',{keyPath:['groupId','uid']}).createIndex('groupId','groupId');
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(Error('补采进度暂被浏览器占用。'));
    });
    return reviewDbPromise;
  }
  async function withReviewStore(action, mode = 'readonly') {
    const db = await reviewDatabase();
    return new Promise((resolve,reject) => {
      const tx = db.transaction('profiles',mode);
      const result = action(tx.objectStore('profiles'));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error || result.error);
    });
  }
  const reviewEntries = groupId =>
    withReviewStore(store => store.index('groupId').getAll(IDBKeyRange.only(groupId)));
  const reviewSave = value => withReviewStore(store => store.put(value), 'readwrite');

  async function captureReview(site) {
    const run = await loadRun(currentScope());
    if (!run || run.groupId !== site.groupId) throw Error('请先读取本团体的正式成员名单。');
    if (!site.memberProfile || !site.memberService) throw Error('官网个人资料入口有变化，请重新核对。');
    const cache = new Map((await reviewEntries(run.groupId)).map(item => [item.uid,item]));
    const variants = [
      ['profile','memberProfile', {}], ['annual','details',{pageNo:1,pageSize:5}], ['service','memberService',{}],
    ];
    const filled = item => item && variants.every(([slot]) => item[slot]);
    const jobs = run.members.filter(member => !filled(cache.get(member.uid)));
    let done = run.members.length - jobs.length;
    let next = 0;
    let failed = 0;
    status('正在后台补采：' + done + ' / ' + run.members.length + ' 人。');
    async function worker() {
      while (!stop && next < jobs.length) {
        const uid = jobs[next++].uid;
        const item = cache.get(uid) || {uid,groupId:run.groupId};
        for (const [slot,method,params] of variants) {
          if (stop) break;
          if (item[slot]) continue;
          try {
            const raw = await retry(() => request(site,method,{uid,...params}));
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('平台未返回所请求的资料。');
            const fields = Object.fromEntries(Object.keys(reviewColumns[slot])
              .filter(key => Object.hasOwn(raw,key)).map(key => [key,raw[key]]));
            if (!Object.keys(fields).length) throw Error('平台资料字段未返回。');
            const updated = {...item,[slot]:fields,[slot+'At']:new Date().toISOString()};
            await reviewSave(updated);
            Object.assign(item,updated);
          } catch {
            if (!stop && ++failed >= 12) {
              stop = true;
              pauseReason = '多个补采请求失败，已保存已有资料。';
            }
          }
        }
        if (filled(item)) done += 1;
        status('后台补采已完成 ' + done + ' / ' + run.members.length + ' 人，失败请求 ' + failed + ' 次。');
      }
    }
    await Promise.all(Array.from({length:concurrency},() => worker()));
    status((stop ? pauseReason + ' ' : '') + '补采已完成 ' + done + ' / ' + run.members.length +
      ' 人。已保存的基础资料和汇总可随 ZIP 导出。');
  }

  const officialRosterKey = groupId => 'official-member-workbook:' + groupId;

  async function localOfficialWorkbook(groupId) {
    return (await getState(officialRosterKey(groupId))) || {
      entries: new Map(),
      warning: '尚未载入官网成员表。可在官网生成后下载，或载入现有文件。',
    };
  }

  async function saveOfficialWorkbook(site, blob, label) {
    if (blob.size > 20*1024*1024) throw Error('官网正式成员表超过 20 MB。');
    let workbook;
    try {
      workbook = await loadDetailWorkbook(await blob.arrayBuffer(),ExcelJS,JSZip);
    } catch {
      throw Error('官网返回的正式成员表无法打开。');
    }
    const sheet = workbook.worksheets[0];
    if (!sheet) throw Error('官网返回的正式成员表为空。');
    const header = new Map();
    sheet.getRow(1).eachCell((cell,column)=>header.set(cell.text.trim(),column));
    if (!header.has('姓名') || !header.has('志愿者编号')) throw Error('官网正式成员表缺少志愿者编号或姓名。');
    const field = (row,name) => header.has(name) ? row.getCell(header.get(name)).text.trim() : '';
    const entries = new Map();
    const duplicates = new Set();
    sheet.eachRow((row,index)=>{
      if (index === 1) return;
      const number = formalNumber(field(row,'志愿者编号'));
      if (!number || duplicates.has(number)) return;
      if (entries.has(number)) {
        entries.delete(number);
        duplicates.add(number);
        return;
      }
      entries.set(number,{
        name:field(row,'姓名'),login:field(row,'用户名'),sex:field(row,'性别'),age:field(row,'年龄'),
        phone:field(row,'电话'),mobile:field(row,'手机'),email:field(row,'邮件'),
        hours:field(row,'用户总时长'),inGroup:field(row,'本团体时长'),
      });
    });
    if (!entries.size) throw Error('官网正式成员表没有可读取的志愿者编号。');
    site.check();
    const saved = {entries,label,duplicates:duplicates.size,revision:crypto.randomUUID()};
    await putState(officialRosterKey(site.groupId),saved);
    return saved;
  }

  async function downloadOfficialRoster(site) {
    if (!site.rosterStatus || !site.rosterDownload) throw Error('官网的正式成员下载入口有变化。');
    const task = await request(site,'rosterStatus',{});
    if (!task?.taskId) throw Error('官网暂时没有导出任务。请到「正式成员」点击「批量导出」。');
    if (String(task.status) === '0' || String(task.status) === '1') {
      throw Error('官网正在生成成员表，完成后可再次点击下载。');
    }
    if (String(task.status) !== '2') throw Error('官网导出任务没有完成，请在「正式成员」查看。');
    const blob = await request(site,'rosterDownload',{});
    const confirmed = await request(site,'rosterStatus',{});
    if (String(task.taskId) !== String(confirmed?.taskId) || String(confirmed?.status) !== '2') {
      throw Error('下载期间官网任务发生变化，请等新任务完成。');
    }
    const filename = '志愿北京-官网正式成员表.xlsx';
    const saved = await saveOfficialWorkbook(site,blob,filename);
    downloadFile(blob,filename);
    showLoadedRoster(saved,'已下载并载入官网成员表');
  }

  function showLoadedRoster(saved, label) {
    rosterStatus(label+'，共 '+saved.entries.size+' 个志愿者编号。'+
      (saved.duplicates ? ' 有 '+saved.duplicates+' 个重复编号，匹配时以官网查询核对。' : ''));
  }

  const exportHeaders = {
    members:['志愿者编号','姓名','学号（目标名单）','性别','年龄','本团体时长（小时）','本团体本年时长（小时）','平台总时长（小时）','手机','电话','邮箱','成员加入时间','明细采集状态','明细条数','明细合计（小时）','目标原表行号','学院（目标名单）','姓名来源','角色代码','区域代码','平台用户名','来源成员 ID'],
    details:['志愿者编号','姓名','活动名称','参与日期','时长（小时）','备注','明细序号','采集时间','来源成员 ID','活动 ID','立项单位','活动开始时间','活动结束时间','台账活动 ID','关联依据'],
    issues:['目标原表行号','姓名','志愿者编号','待核对原因'],
  };
  const numberOrBlank = value => cleanDetailField(value) !== '' && Number.isFinite(Number(value)) ? Number(value) : '';

  function verifiedNameForExport(member,official) {
    const live = cleanDetailField(member.name);
    const prior = cleanDetailField(member.verifiedName);
    const current = fullDetailName(member,official);
    if (live) return live;
    return prior && current && !sameDetailName(prior,current) ? '' : current || prior;
  }

  async function stageMonitorBatch(id,run,expectedState) {
    if (!run) throw Error('请先完成本团体的明细采集。');
    const [snapshots,{entries},source] = await Promise.all([
      dbRequest(storeFor(run),store=>store.index('runId').getAll(sameRun(run.id))),
      localOfficialWorkbook(run.groupId),
      run.scope==='target' ? getState(targetSourceKey) : undefined,
    ]);
    const results = new Map(snapshots.map(snapshot=>[snapshot.uid,snapshot]));
    if (!results.size) throw Error('本轮还没有已采集的明细。');
    const sameSource = source && source.groupId===run.groupId && source.inputName===run.inputName && source.sheet===run.sheet &&
      (!run.targetSourceId || source.id===run.targetSourceId);
    const targets = new Map(sameSource ? source.targets.map(target=>[target.row,target]) : []);
    const phoneOwners = indexDetailPhones(entries);
    const members = [];
    for (const member of run.members) {
      const result = results.get(member.uid);
      if (!result) continue;
      const name = verifiedNameForExport(member,entries.get(member.number));
      const identity = verifiedCampusTarget(member,targets.get(member.targetRow),name,phoneOwners) ||
        (member.targetNumberVerified && member.studentId && name ? {studentId:member.studentId,identityMethod:'roster-number'} : undefined);
      members.push([member.uid,name,result.checkedAt,result.records.map(row=>[row.name,row.date,row.hours,row.notes,row.activityId || '']),{
        number:member.number,age:member.age,gender:member.gender,joinedAt:member.joinedAt,
        groupHours:member.groupHours,...identity,
      }]);
    }
    if (!members.length) throw Error('当前名单还没有已采集的明细。');
    const json = new Blob([JSON.stringify({group:groupName,scope:run.scope,members})]);
    const compressed = new Uint8Array(await new Response(
      json.stream().pipeThrough(new CompressionStream('gzip')),
    ).arrayBuffer());
    const parts = [];
    for (let offset=0;offset<compressed.length;offset+=16384) {
      parts.push(String.fromCharCode(...compressed.subarray(offset,offset+16384)));
    }
    const key = monitorTransferKey(id);
    if ((await GM.getValue(key))?.state!==expectedState) return 0;
    await GM.setValue(key,{state:'ready',payload:btoa(parts.join(''))});
    return members.length;
  }

  async function exportDetails() {
    const run = await loadRun(currentScope());
    if (!run) throw Error('请先读取本团体名单。');
    outputStatus('正在核验姓名并整理导出文件。');
    const [{entries,warning},snapshots,review,failed] = await Promise.all([
      localOfficialWorkbook(run.groupId),
      dbRequest(storeFor(run),store=>store.index('runId').getAll(sameRun(run.id))),
      reviewEntries(run.groupId),
      dbRequest('state',store=>store.getAll(checkpointRange(failurePrefix(run)))),
    ]);
    const byId = new Map(snapshots.map(result=>[result.uid,result]));
    const profiles = new Map(review.map(result=>[result.uid,result]));
    const failures = new Map(failed.map(result=>[result.uid,result.reason]));
    const resolveProject=projectResolver(await createCatalogStorage().load().catch(()=>[]));
    const members = [exportHeaders.members], details = [exportHeaders.details];
    const issues = [exportHeaders.issues,...(run.issues || []).map(({row,name,id,reason})=>[row,name,id,reason])];
    const extras = Object.entries(reviewColumns);
    const supplement = [['志愿者编号','姓名','来源成员 ID',...extras.flatMap(([slot,columns])=>
      [slot+'采集时间',...Object.values(columns)])]];
    let completedCount = 0;
    for (const member of run.members) {
      const official = entries.get(member.number);
      const name = verifiedNameForExport(member,official);
      const nameSource = !name ? '' : cleanDetailField(member.name) ? '官网成员页' :
        cleanDetailField(official?.name) ? '官网正式成员表' : '此前已核验';
      if (!name) {
        issues.push([member.targetRow || '','',member.number,'完整姓名待核实，明细按志愿者编号保留']);
      }
      const failure = failures.get(member.uid);
      if (failure) issues.push([member.targetRow || '',name,member.number,'明细读取失败 · '+failure]);
      const snapshot = byId.get(member.uid);
      const rows = snapshot?.records ?? [];
      if (snapshot) completedCount++;
      members.push([member.number,name,name ? cleanDetailField(member.studentId) : '',cleanDetailField(official?.sex || member.gender),
        numberOrBlank(official?.age || member.age),numberOrBlank(official?.inGroup || member.groupHours),
        numberOrBlank(member.groupYearHours),numberOrBlank(official?.hours),
        cleanDetailField(official?.mobile),cleanDetailField(official?.phone),cleanDetailField(official?.email),
        member.joinedAt,snapshot?'已采集':failure?'读取失败':'未完成',snapshot?rows.length:'',
        snapshot?rows.reduce((total,row)=>total+row.hours,0):'',member.targetRow || '',
        name ? cleanDetailField(member.school) : '',nameSource,cleanDetailField(member.role),cleanDetailField(member.region),
        cleanDetailField(official?.login),member.uid]);
      rows.forEach((row,i)=>{
        const link=resolveProject(row.activityId,row.name,row.date);
        details.push([member.number,name,row.name,row.date,row.hours,row.notes,i+1,snapshot.checkedAt,member.uid,row.activityId || '',
          link?.organization||'',link?.serviceStart||'',link?.serviceEnd||'',link?.id||'',link?(link.method==='id'?'官网活动 ID':'名称和参与日期唯一对应（推定）'):'']);
      });
      const result = profiles.get(member.uid);
      if (result) supplement.push([member.number,name,member.uid,...extras.flatMap(([slot,columns])=>
        [result[slot+'At'],...Object.keys(columns).map(key=>{
          const value = result[slot]?.[key];
          return value && typeof value==='object'
            ? JSON.stringify(value,(_,fieldValue)=>typeof fieldValue==='string'?cleanDetailField(fieldValue):fieldValue)
            : cleanDetailField(value);
        })])]);
    }
    const overview = [
      ['项目','内容'],['团体',groupName],['范围',run.scope==='target'?'匹配目标名单':'全团正式成员'],
      ['目标文件',run.inputName || ''],['工作表',run.sheet || ''],['本轮开始时间',run.startedAt],
      ['导出时间',new Date().toISOString()],['名单条数',run.listed ?? run.members.length],
      ['匹配成员',run.members.length],['导出成员',members.length-1],['已采明细人数',completedCount],
      ['时长记录数',details.length-1],['待核对条数',issues.length-1],
      ['日期含义','明细中的参与日期由志愿北京提供。'],
    ];
    if (warning) overview.push(['官网正式成员表',warning+' 仅使用已核实的成员资料。']);
    const tables = [['采集概况',overview],['成员名单',members],['个人时长明细',details]];
    if (supplement.length>1) tables.push(['补采个人资料',supplement]);
    if (issues.length>1) tables.push(['待核对',issues]);
    const label = '志愿北京-'+(run.scope==='target'?'目标名单':'全团成员')+'-'+new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
    let blob;
    let filename;
    if (details.length <= 30000 && members.length <= 15000 && supplement.length <= 15000) {
      const workbook = new ExcelJS.Workbook();
      for (const [title,rows] of tables) {
        const sheet = workbook.addWorksheet(title,{views:[{state:'frozen',ySplit:1}]});
        for (const entry of rows) sheet.addRow(entry.map(value=>value ?? ''));
        const header = sheet.getRow(1);
        header.font = {bold:true,color:{argb:'FFFFFFFF'}};
        header.fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF173B52'}};
        header.height = 23;
        sheet.columns.forEach((column,index)=>{column.width = index===0 ? 22 : 24;});
        if (title==='待核对') sheet.getColumn(4).width=42;
        if (title==='个人时长明细') {
          sheet.getColumn(3).width=38;
          sheet.getColumn(10).numFmt='@';
        }
        if (title==='采集概况') sheet.getColumn(2).width=47;
        if (title!=='采集概况') sheet.autoFilter = {from:{row:1,column:1},to:{row:1,column:rows[0].length}};
      }
      blob = new Blob([await workbook.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      filename = label+'.xlsx';
    } else {
      const zip = new JSZip();
      for (const [title,rows] of tables) zip.file(title+'.csv','\uFEFF'+rows.map(row=>row.map(csvValue).join(',')).join('\r\n'));
      zip.file('打开说明.txt','CSV 使用 UTF-8。用 Excel 从文本导入时，把活动 ID、志愿者编号、学号、手机和电话列设为文本。\r\n');
      blob = await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:3}});
      filename = label+'.zip';
    }
    downloadFile(blob,filename);
    outputStatus('已导出 '+(members.length-1)+' 人，'+(details.length-1)+' 条时长明细，'+(issues.length-1)+' 条待核对。' +
      (warning ? ' '+warning+' 已在「采集概况」中注明。' : ''));
  }

  function downloadFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    panel.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }

  async function locked(task, collect = false, report = status) {
    if (active) return;
    manual = active = true;
    stop = false;
    pauseReason = '';
    nextStart = 0;
    startQueue = Promise.resolve();
    controls(null, 0);
    buttons.pause.disabled = !collect;
    try {
      await navigator.locks.request('buaa-volunteer-detail-sync', {ifAvailable: true}, async lock => {
        if (!lock) throw Error('另一个「我的成员」页面正在读取或导出。');
        await task();
      });
    } catch (error) {
      report(error.message || '操作失败。');
    } finally {
      manual = active = false;
      await info().catch(error => status(error.message));
    }
  }

  function showPublishPage(id) {
    const url = monitorPublishPage+'#'+id;
    const next = field('publish-next');
    next.querySelector('a').href = url;
    next.hidden = false;
    window.open(url,'_blank','noopener,noreferrer');
  }

  async function initializePublishDraft(id,state='pending') {
    const keys = await GM.listValues();
    await Promise.all(keys.filter(key=>key.startsWith(monitorTransferPrefix) &&
      monitorTransferExpiry(key)<Date.now()).map(key=>GM.deleteValue(key)));
    await GM.setValue(monitorTransferKey(id),{state});
  }

  function collectAndPublish(task) {
    if (active) return;
    const automatic = currentScope()==='target' && field('auto-publish').checked;
    const id = automatic ? (Date.now()+checkpointLimit)+'-'+crypto.randomUUID() : '';
    if (id) showPublishPage('auto-'+id);
    void locked(async ()=>{
      try {
        if (id) await initializePublishDraft(id,'waiting');
        const run = await task();
        if (!id) return;
        if (stop || !run?.members.length || (await completed(run)).length!==run.members.length) {
          throw Error('采集尚未完成，可用现有进度继续后再同步。');
        }
        const count = await stageMonitorBatch(id,run,'waiting');
        outputStatus(count ? '采集完成，发布页正在处理本次同步。' : '本次自动同步已取消。');
      } catch (error) {
        if (id && (await GM.getValue(monitorTransferKey(id)))?.state==='waiting') {
          await GM.setValue(monitorTransferKey(id),{state:'error',message:error.message});
        }
        throw error;
      }
    },true);
  }

  field('mode').addEventListener('change',()=>{
    writeSession(scopeSessionKey,currentScope());
    field('publish-next').hidden = true;
    status('');
    outputStatus('');
    void info().catch(error=>status(error.message));
  });
  field('file').addEventListener('change',async ()=>{
    const readId = ++targetReadId;
    field('publish-next').hidden = true;
    outputStatus('');
    selectedFile = null;
    field('site-hint').textContent='';
    field('sheet-label').hidden = true;
    targetFileChanged = Boolean(field('file').files[0]);
    const file = field('file').files[0];
    try {
      await info();
      if (!file) return;
      if (!/\.xlsx$/i.test(file.name) || file.size > 8*1024*1024) throw Error('请选择不超过 8 MB 的 .xlsx 文件。');
      const sheets = await readDetailTargetSheets(await file.arrayBuffer(),ExcelJS,JSZip);
      if (readId !== targetReadId) return;
      selectedFile = {name:file.name,sheets};
      field('sheet').replaceChildren(...sheets.map((sheet,index)=>new Option(sheet.name,String(index))));
      field('sheet-label').hidden = sheets.length < 2;
      scopedTargets();
      status('已读取目标名单。');
      await info();
    } catch (error) {
      if (readId === targetReadId) {
        targetFileChanged = false;
        status(error.message);
        await info();
      }
    }
  });
  for(const input of ['sheet','skip-hz'])field(input).addEventListener('change',()=>{if(!selectedFile)return;targetFileChanged=true;scopedTargets();void info().catch(error=>status(error.message));});
  buttons['download-roster'].addEventListener('click',()=>locked(async ()=>{
    rosterStatus('正在读取官网已完成的导出任务…');
    await downloadOfficialRoster(await siteApi());
  },false,rosterStatus));
  const rosterFile = field('roster-file');
  buttons['import-roster'].addEventListener('click',()=>rosterFile.click());
  rosterFile.addEventListener('change',()=>{
    const file = rosterFile.files[0];
    rosterFile.value = '';
    if (!file) return;
    void locked(async ()=>{
      if (!/\.xlsx$/i.test(file.name)) throw Error('请选择官网正式成员表（.xlsx）。');
      rosterStatus('正在载入官网成员表…');
      const saved = await saveOfficialWorkbook(await siteApi(),file,file.name);
      showLoadedRoster(saved,'已载入《'+saved.label+'》');
    },false,rosterStatus);
  });
  buttons.go.addEventListener('click',()=>{location.hash='/volunteerManage/myMembers';});
  buttons.match.addEventListener('click',()=>collectAndPublish(async ()=>{
    const site = await siteApi();
    const run = await prepareTarget(site);
    if (run.members.length && (await completed(run)).length!==run.members.length) await sync(site,false);
    return run;
  }));
  buttons.start.addEventListener('click',()=>collectAndPublish(async ()=>{
    await sync(await siteApi(),false);
    return loadRun(currentScope());
  }));
  buttons.new.addEventListener('click',()=>locked(async ()=>sync(await siteApi(),true),true));
  buttons.pause.addEventListener('click',()=>{
    stop = true;
    pauseReason = '已暂停。';
    buttons.pause.disabled = true;
    status('正在保存已完成的记录并暂停。');
  });
  buttons.export.addEventListener('click',()=>locked(exportDetails,false,outputStatus));
  buttons.publish.addEventListener('click',()=>{
    if (active) return;
    const id = (Date.now()+1800000)+'-'+crypto.randomUUID();
    showPublishPage(id);
    void locked(async ()=>{
      outputStatus('正在核验姓名并准备同步批次…');
      try {
        await initializePublishDraft(id);
        const run = await loadRun(currentScope());
        const count = await stageMonitorBatch(id,run,'pending');
        outputStatus(count ? '已准备 '+count+' 人的时长明细。请在监控发布页确认同步。' :
          '已取消本次同步。');
      } catch (error) {
        await GM.setValue(monitorTransferKey(id),{state:'error',message:error.message});
        throw error;
      }
    },false,outputStatus);
  });

  buttons.review.addEventListener('click',()=>locked(async ()=>captureReview(await siteApi()),true));

  const autoInterval = 3 * 60 * 1000;
  const autoBatchSize = 240;
  const rosterInterval = 24 * 60 * 60 * 1000;
  const rosterVersion = run => run.id + ':' + (run.rosterAt || run.startedAt);
  const named = value => value && !/[＊*×•]/.test(value);

  async function announceRoster(run, site) {
    const {entries, revision: source} = await localOfficialWorkbook(site.groupId);
    const revision = rosterVersion(run) + ':' + (source || 'base');
    const prior = await GM.getValue(monitorKeys.roster);
    if (prior?.revision !== revision) {
      const members = run.members.map(member => ({
        uid: member.uid, name: verifiedNameForExport(member,entries.get(member.number)), number: member.number,
      }));
      await GM.setValue(monitorKeys.roster, {revision, members});
    }
    return revision;
  }

  async function monitorScope(run, revision, previous) {
    if (previous?.enabled === false) return previous;
    if (previous?.revision === revision && Date.now() - (previous.schoolAt || 0) < rosterInterval) return previous;
    const available = await GM.getValue(monitorKeys.roster);
    if (available?.revision !== revision || !available.members.some(member => named(member.name))) return null;
    try {
      let cached = await dbRequest('state', store => store.get('schoolRoster'));
      if (!cached || Date.now() - cached.loadedAt >= rosterInterval) {
        const response = await fetch('https://liuhaoyuray.github.io/buaa-team-schedule-2026/students/roster.json', {credentials: 'omit'});
        if (!response.ok) throw Error('工作台在校名册暂未加载。');
        const value = validateMonitorSchool(await response.json());
        cached = {records: value.records, loadedAt: Date.now()};
        await dbRequest('state', store => store.put(cached,'schoolRoster'), 'readwrite');
      }
      const latest = await GM.getValue(monitorKeys.scope);
      if (latest?.enabled === false) return latest;
      const confirmed = latest?.confirmed || previous?.confirmed || {};
      const members = matchStudents(cached.records, available.members, confirmed);
      const uids = members.filter(member => member.match === 'confirmed' || member.match === 'candidate').map(member => member.uid);
      const scope = {revision, enabled: true, schoolAt: cached.loadedAt, confirmed, uids};
      await GM.setValue(monitorKeys.scope, scope);
      return scope;
    } catch {
      if (!previous) return null;
      const current = new Set(run.members.map(member => member.uid));
      return {...previous, revision, uids: previous.uids.filter(uid => current.has(uid))};
    }
  }


  async function autoReport(revision, scope, snapshots) {
    const wanted = new Set(scope.uids);
    const findings = [];
    const changes = [];
    let checked = 0;
    let latest = '';
    const cutoff = new Date(Date.now() - 7 * 86400000).toISOString();
    for (const snapshot of snapshots.values()) {
      if (!wanted.has(snapshot.uid)) continue;
      checked += 1;
      latest = snapshot.checkedAt > latest ? snapshot.checkedAt : latest;
      const result = volunteerFindings(snapshot);
      if (result.activity.length || result.day.length) findings.push(result);
      changes.push(...(snapshot.changes || []).filter(change => change.seenAt >= cutoff));
    }
    changes.sort((a, b) => b.seenAt.localeCompare(a.seenAt));
    await GM.setValue(monitorKeys.report, {
      revision: crypto.randomUUID(), rosterRevision: revision,
      watched: scope.uids.length, checked, latest, findings, changes: changes.slice(0, 600),
    });
  }

  async function automaticSync() {
    if (!onRoster() || currentScope()!=='group' || active || !canAutoSync()) return;
    const [enabled,pendingManual] = await Promise.all([GM.getValue(monitorKeys.scope),getState(manualResumeKey)]);
    if (!enabled?.enabled || pendingManual?.at>=Date.now()-checkpointLimit || currentScope()!=='group' || active || !canAutoSync()) return;
    const heartbeat = async (state, description = '') => GM.setValue(monitorKeys.progress, {
      time: new Date().toISOString(), state, description,
    });
    active = true;
    stop = false;
    pauseReason = '';
    nextStart = 0;
    startQueue = Promise.resolve();
    controls(null, 0);
    buttons.pause.disabled = false;
    try {
      await navigator.locks.request('buaa-volunteer-detail-sync', {ifAvailable: true}, async lock => {
        if (!lock) {
          await heartbeat('syncing','另一标签页正在处理采集。');
          return;
        }
        let run = await loadRun();
        const [previousScope, state] = await Promise.all([
          GM.getValue(monitorKeys.scope), dbRequest('state', store => store.get('auto')),
        ]);
        if (previousScope?.enabled === false) {
          if (run) await announceRoster(run, await siteApi());
          await heartbeat('disabled');
          return;
        }
        const site = await siteApi();
        if (run && run.groupId !== site.groupId) throw Error('本机同步状态与当前团体不同。');
        if (!run || Date.now() - Date.parse(run.rosterAt || run.startedAt) > rosterInterval) {
          await heartbeat('roster', '正在读取正式成员名单。');
          const members = await listMembers(site);
          const now = new Date().toISOString();
          run = {...(run || {id: crypto.randomUUID(), groupId: site.groupId, startedAt: now}), rosterAt: now, members};
          await saveRun(run);
          await clearRosterCheckpoints(site);
        }
        const revision = await announceRoster(run, site);
        const scope = await monitorScope(run, revision, previousScope);
        if (!scope || scope.revision !== revision) {
          await heartbeat('matching', '正在准备正式成员姓名和在校名册。');
          return;
        }
        if (!scope.uids.length) {
          await heartbeat('matching', '当前范围还没有可监控的成员。');
          return;
        }
        const scopeId = JSON.stringify(scope.uids);
        if (state?.revision === revision && state.scopeId === scopeId && state.due > Date.now()) {
          await heartbeat('scheduled');
          return;
        }
        const groupMembers = new Set(run.members.map(member => member.uid));
        const effectiveScope = {...scope, uids: scope.uids.filter(uid => groupMembers.has(uid))};
        const snapshots = new Map((await dbRequest('details', store => store.index('runId').getAll(sameRun(run.id))))
          .map(result => [result.uid, result]));
        const failedUntil = {...(state?.revision === revision ? state.failedUntil : {})};
        const pending = effectiveScope.uids.filter(uid => (failedUntil[uid] || 0) <= Date.now()).sort((a, b) =>
          (snapshots.get(a)?.checkedAt || '').localeCompare(snapshots.get(b)?.checkedAt || ''));
        const due = Date.now() + autoInterval;
        await autoReport(revision, effectiveScope, snapshots);
        await heartbeat('syncing', '正在读取本批在校范围的个人明细。');
        let next = 0;
        let failures = 0;
        let done = 0;
        const total = Math.min(autoBatchSize, pending.length);
        async function worker() {
          while (!stop && next < total) {
            const uid = pending[next++];
            try {
              const records = await readMember(site, uid);
              if (stop) return;
              const previous = snapshots.get(uid);
              const checkedAt = new Date().toISOString();
              const result = {uid, runId: run.id, records, checkedAt};
              result.changes = [...(previous?.changes || []), ...volunteerChanges(previous, result, checkedAt)].slice(-100);
              await saveDetail(result);
              snapshots.set(uid, result);
              delete failedUntil[uid];
              done += 1;
            } catch {
              if (!stop) failedUntil[uid] = Date.now() + 20 * 60 * 1000;
              if (!stop && ++failures >= 8) {
                stop = true;
                pauseReason = '官网多次读取失败，保留已同步内容，稍后重试。';
              }
            }
            status('后台巡检 · ' + done + ' / ' + total);
          }
        }
        await Promise.all(Array.from({length: concurrency}, () => worker()));
        await autoReport(revision, effectiveScope, snapshots);
        const nextDue = stop ? Date.now() + 10 * 60 * 1000 : Math.max(due, Date.now() + 20000);
        await dbRequest('state', store => store.put({revision, scopeId, due: nextDue, failedUntil}, 'auto'), 'readwrite');
        await heartbeat(stop ? 'paused' : 'scheduled', pauseReason || '本批已保存 ' + done + ' 人。');
      });
    } catch (error) {
      await heartbeat('paused', error.message || '同步暂不可用。').catch(() => {});
    } finally {
      active = false;
      await info().catch(error => status(error.message));
    }
  }

  if (typeof GM !== 'undefined' && location.hostname === hostName) {
    const tick = () => automaticSync().catch(() => {});
    setInterval(tick, 30000);
    setTimeout(tick, 3000);
  }

  return {
    element:panel,
    busy:()=>manual,
    refresh() {
      if (active && !manual) {
        stop = true;
        pauseReason = '已暂停旧版后台巡检，优先处理手动采集。';
      }
      if (!active) void info().catch(error=>status(error.message));
    },
  };
}
