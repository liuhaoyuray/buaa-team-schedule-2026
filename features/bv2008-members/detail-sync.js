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

  const onRoster = () => location.hostname === hostName &&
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
    });
  }

  async function readPages({prefix,size,load,label,signature=JSON.stringify,accept,done}) {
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
    for (let page=pages.length+1;page<=count && !done?.();page++) {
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
      rosterExport: operation('exportMemberOptimize'),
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

  const formalNumber = value => String(value ?? '').normalize('NFKC').trim().toUpperCase();
  const memberIndexKey = site => 'formal-member-index:'+site.groupId;
  const memberLookupPrefix = site => memberIndexKey(site)+':lookup:';

  function saveFormalIndex(site,members) {
    return writeStores(['state'],tx=>{
      const store = tx.objectStore('state');
      store.put({members},memberIndexKey(site));
      store.delete(checkpointRange(memberLookupPrefix(site)));
    });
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

  const memberAge = value => {
    const text = String(value ?? '').trim();
    const match = text.match(/^(\d{1,3})(?:岁)?$/);
    return match ? Number(match[1]) : null;
  };

  async function largeFormalRoster(site,first,{wanted,ages} = {}) {
    const members = new Map();
    const remaining = new Set(wanted);
    function accept(items) {
      for (const member of items) {
        if (!member.uid) throw Error('正式成员页返回了缺少内部 ID 的记录。');
        members.set(member.uid,member);
        remaining.delete(member.number);
      }
    }
    const saved = await savedUnfilteredMembers(site,first);
    accept(saved);
    accept(first.items);
    status('团体有 '+first.total+' 人，正在按官网条件分段读取。已保留 '+saved.length+' 人的名单进度。');

    function needed(minAge,maxAge) {
      if (!wanted) return true;
      if (!remaining.size) return false;
      if (!ages?.size) return true;
      for (const number of remaining) {
        const age = ages.get(number);
        if (age==null || (age>=minAge && age<=maxAge)) return true;
      }
      return false;
    }

    function inRange(member,minAge,maxAge,gender) {
      const age = memberAge(member.age);
      return age!==null && age>=minAge && age<=maxAge &&
        (!gender || String(member.gender)===gender);
    }

    async function collect(minAge,maxAge,gender) {
      if (!needed(minAge,maxAge)) return;
      const filters = {minAge,maxAge,...(gender ? {gender} : {})};
      async function load(page) {
        const result = await formalMemberPage(site,page,filters);
        if (result.items.some(member=>!inRange(member,minAge,maxAge,gender))) {
          throw Error('官网条件查询返回了范围外的记录，已保留此前进度。');
        }
        return result;
      }
      const start = await load(1);
      if (!start.total) return;
      if (exceedsRosterLimit(start.total)) {
        if (minAge<maxAge) {
          const middle = Math.floor((minAge+maxAge)/2);
          await collect(minAge,middle,gender);
          await collect(middle+1,maxAge,gender);
          return;
        }
        if (!gender) {
          for (const code of ['1','2','3']) await collect(minAge,maxAge,code);
          return;
        }
        if (wanted) return;
        throw Error('官网一个查询分段仍超过分页上限，请下载最新正式成员表后重试。');
      }
      // A verified unfiltered checkpoint can already cover an entire filtered segment.
      const found = [...members.values()].filter(member=>inRange(member,minAge,maxAge,gender)).length;
      if (found===start.total && start.items.every(member=>members.has(member.uid))) return;
      const prefix = filteredRosterCheckpoint(site)+minAge+':'+maxAge+':'+(gender || 'all')+':';
      await readPages({
        prefix,size:rosterSize,signature:formalMemberSignature,
        load:page=>page===1 ? start : load(page),
        accept,done:()=>!needed(minAge,maxAge),
        label:() => {
          const progress = wanted
            ? (wanted.size-remaining.size)+' / '+wanted.size+' 人'
            : members.size+' / '+first.total+' 人';
          status('按年龄分段读取正式成员（'+minAge+'–'+maxAge+' 岁）。已找到 '+progress+'。');
        },
      });
    }

    // Registration ages cover the roster; outliers in the download can be looked up by number.
    const ranges = [[0,17],[18,19],[20,21],[22,23],[24,26],[27,34],[35,49],[50,79],[80,150]];
    for (const [minAge,maxAge] of ranges) await collect(minAge,maxAge);
    if (wanted && remaining.size) {
      for (const number of [...remaining]) {
        const result = await formalMemberPage(site,1,{userNumber:number});
        accept(result.items.filter(member=>member.number===number));
      }
    }
    if (!wanted) {
      const latest = await formalMemberPage(site,1);
      if (members.size!==first.total || latest.total!==first.total ||
          formalMemberSignature(latest.items)!==formalMemberSignature(first.items)) {
        throw Error('已按条件读取 '+members.size+' 人，官网当前显示 '+latest.total+
          ' 人。数据尚未覆盖全团，请在官网生成最新正式成员表后继续。');
      }
    }
    return [...members.values()];
  }

  async function listMembers(site,{first,wanted,ages} = {}) {
    first ||= await formalMemberPage(site,1);
    if (exceedsRosterLimit(first.total)) return largeFormalRoster(site,first,{wanted,ages});
    const prefix = rosterCheckpoint(site);
    const remaining = new Set(wanted);
    const members = await readPages({
      prefix,size:rosterSize,
      signature:formalMemberSignature,
      load:page=>page===1 ? first : formalMemberPage(site,page),
      accept:items=>{
        for (const member of items) if (member.uid) remaining.delete(member.number);
      },
      done:()=>Boolean(wanted) && !remaining.size,
      label(read,total,resumed) {
        if (wanted) {
          status('正在从正式成员页补查 ID，找到 '+(wanted.size-remaining.size)+' / '+wanted.size+' 人。');
        } else {
          status((resumed?'继续读取正式成员名单：':'读取正式成员名单：')+read+' / '+total);
        }
      },
    });
    const ids = new Set(members.map(member=>member.uid));
    if (ids.has('') || ids.size!==members.length) {
      await clearCheckpoint(prefix);
      throw Error('正式成员名单出现缺失或重复编号，请重新读取名单。');
    }
    return members;
  }

  function indexFormalMembers(rows) {
    const index = new Map();
    const ambiguous = new Set();
    for (const member of rows) {
      const number = formalNumber(member.number);
      if (!number || !member.uid || ambiguous.has(number)) continue;
      const known = index.get(number);
      if (known && known.uid!==member.uid) {
        index.delete(number);
        ambiguous.add(number);
      } else {
        const {uid,name,gender,age,role,region,joinedAt,groupHours,groupYearHours} = member;
        index.set(number,{uid,number,name,gender,age,role,region,joinedAt,groupHours,groupYearHours});
      }
    }
    return index;
  }

  async function savedFormalMembers(site) {
    const [stored,group,target,lookups] = await Promise.all([
      getState(memberIndexKey(site)),loadRun('group'),loadRun('target'),
      dbRequest('state',store=>store.getAll(checkpointRange(memberLookupPrefix(site)))),
    ]);
    return indexFormalMembers([
      ...(stored?.members || []),
      ...(group?.groupId===site.groupId ? group.members : []),
      ...(target?.groupId===site.groupId ? target.members : []),
      ...lookups,
    ]);
  }

  async function supplementFormalIds(site,official,first,numbers) {
    const index = await savedFormalMembers(site);
    const wanted = new Set(numbers);
    const previousPages = exceedsRosterLimit(first.total) ? await savedUnfilteredMembers(site,first) : [];
    for (const member of indexFormalMembers([...previousPages,...first.items]).values()) index.set(member.number,member);
    const missing = new Set([...wanted].filter(number=>{
      const member = index.get(number);
      const entry = official.get(number);
      return !member || (cleanDetailField(entry.name) && cleanDetailField(member.name) && !fullDetailName(member,entry));
    }));
    const reused = wanted.size-missing.size;
    if (missing.size) {
      status('已下载官网正式成员表，找到 '+reused+' 人的内部 ID，补查 '+missing.size+' 人。');
      const pageTotal = Math.ceil(first.total/rosterSize);
      if (missing.size<pageTotal) {
        for (const number of [...missing]) {
          try {
            // This is the exact search field used by the site's formal-member page.
            const result = await formalMemberPage(site,1,{userNumber:number});
            const member = indexFormalMembers(result.items).get(number);
            if (!member) break;
            index.set(number,member);
            missing.delete(number);
            await putState(memberLookupPrefix(site)+encodeURIComponent(number),member);
          } catch (error) {
            if (stop) throw error;
            break;
          }
        }
      }
      if (missing.size) {
        const ages = new Map([...missing].map(number=>[number,memberAge(official.get(number)?.age)]));
        const discovered = await listMembers(site,{first,wanted:missing,ages});
        for (const member of indexFormalMembers(discovered).values()) {
          index.set(member.number,member);
          missing.delete(member.number);
        }
      }
    }
    const current = [...index.values()].filter(member=>official.has(member.number));
    await saveFormalIndex(site,current);
    for (const number of missing) index.delete(number);
    return {index,reused};
  }

  async function prepareRoster(site,targets) {
    status('正在使用官网下载正式成员表…');
    let downloaded = await preferredOfficialWorkbook(site);
    const first = await formalMemberPage(site,1);
    const coversCurrent = workbook => workbook.entries.size===first.total &&
      first.items.every(member=>member.number && workbook.entries.has(member.number));
    if (downloaded.entries.size && exceedsRosterLimit(first.total) && !coversCurrent(downloaded)) {
      status('官网上次下载的名单范围较小，正在申请新版正式成员表…');
      const refreshed = await refreshOfficialRoster(site,downloaded.taskId);
      if (refreshed) downloaded = refreshed;
    }
    const {entries,warning} = downloaded;
    const current = entries.size && coversCurrent(downloaded);
    if (current) {
      // A downloaded volunteer number is only a matching key. The detail call always uses a verified internal UID.
      const catalog = [...entries].map(([number,entry])=>({uid:number,number,name:entry.name}));
      const result = targets ? matchDetailTargets(targets,catalog,entries) : {matches:catalog,issues:[]};
      const {index,reused} = await supplementFormalIds(site,entries,first,result.matches.map(member=>member.number));
      const matches = [];
      for (const record of result.matches) {
        const member = index.get(record.number);
        const official = entries.get(record.number);
        if (!member || (cleanDetailField(member.name) && cleanDetailField(official.name) && !fullDetailName(member,official))) {
          result.issues.push({row:record.targetRow,name:record.name,id:record.number,
            reason:'官网下载表与正式成员页的身份未能核实'});
          continue;
        }
        matches.push({...record,...member,verifiedName:record.verifiedName || fullDetailName(member,official)});
      }
      if (targets || matches.length===catalog.length) {
        return {members:matches,issues:result.issues,note:'已使用官网正式成员下载表，直接找到 '+reused+' 人的内部 ID。'};
      }
    }
    if (first && !current) status('官网下载表与当前团体范围有差异，正在读取正式成员页…');
    const members = await listMembers(site,{first});
    await saveFormalIndex(site,[...indexFormalMembers(members).values()]);
    if (!targets) return {members,issues:[],note:warning || ''};
    const team = entries.size ? await preferredOfficialWorkbook(site,members) : downloaded;
    const matched = matchDetailTargets(targets,members,team.entries);
    return {members:matched.matches,issues:matched.issues,note:team.warning || warning || ''};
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
          return {name:row.activity_name ?? '',date:row.time ?? '',hours:Number(value),notes:row.notes ?? ''};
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
  const manualResumeKey = 'capture-manual-pending';
  const scopeSessionKey = 'buaa-detail-scope-v1';
  const publishSessionKey = 'buaa-detail-queued-publish-v1';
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
  let queuedPublish = null;
  const priorPublish = readSession(publishSessionKey);
  if (validMonitorTransfer(priorPublish?.id) && monitorTransferExpiry(monitorTransferKey(priorPublish.id))>Date.now()) {
    queuedPublish = {...priorPublish,ready:Promise.resolve()};
    field('publish-next').querySelector('a').href = monitorPublishPage+'#auto-'+queuedPublish.id;
    field('publish-next').hidden = false;
  }
  function rememberPublish() {
    writeSession(publishSessionKey,queuedPublish && {id:queuedPublish.id,runId:queuedPublish.runId});
  }
  function status(text) { message.textContent = text; }
  function controls(run, done, draft) {
    const pageReady = onRoster();
    const target = currentScope() === 'target';
    const matchRequired = target && (targetFileChanged || draft);
    buttons.go.hidden = pageReady;
    buttons.pause.disabled = !active || stop;
    buttons.match.disabled = active || !pageReady || (!selectedFile && !draft);
    buttons.match.textContent = draft && !selectedFile ? '继续匹配名单' : '读取并匹配名单';
    buttons.start.disabled = active || !pageReady || (target && (!run?.members.length || matchRequired)) ||
      (run != null && done === run.members.length && !queuedPublish);
    buttons.start.textContent = queuedPublish && done > 0 && done===run?.members.length
      ? '同步已采集明细' : '开始或继续采集';
    buttons.export.disabled = active || !pageReady || !run || matchRequired;
    buttons['prepare-publish'].hidden = Boolean(queuedPublish);
    buttons['prepare-publish'].disabled = active || !pageReady;
    buttons['cancel-publish'].hidden = !queuedPublish;
    buttons['cancel-publish'].disabled = Boolean(queuedPublish?.staging);
    buttons.publish.disabled = active || !pageReady || !done || matchRequired || Boolean(queuedPublish);
    buttons.review.disabled = active || !pageReady || !run?.members.length || matchRequired;
    buttons.new.disabled = active || !pageReady || !run || done !== run.members.length;
    field('file').disabled = field('sheet').disabled = field('mode').disabled = active;
    for (const el of panel.querySelectorAll('[data-target-only]')) el.hidden = !target;
    for (const el of panel.querySelectorAll('[data-group-only]')) el.hidden = target;
  }
  async function info() {
    const scope = currentScope();
    const [run,draft] = await Promise.all([loadRun(scope),scope==='target' && getState(targetDraftKey)]);
    const done = run ? (await completed(run)).length : 0;
    if (scope !== currentScope()) return null;
    controls(run,done,draft);
    const issues = scope === 'target' && !targetFileChanged && !draft ? run?.issues || [] : [];
    const source = field('saved-target');
    source.textContent = draft ? '已保留待匹配名单《'+draft.inputName+'》。' :
      run?.inputName ? '当前已匹配名单《'+run.inputName+'》。' : '';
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
    return {run,done};
  }

  async function prepareTarget(site) {
    let draft = await getState(targetDraftKey);
    if (selectedFile) {
      const sheet = selectedFile.sheets[Number(field('sheet').value)];
      draft = {groupId:site.groupId,inputName:selectedFile.name,sheet:sheet.name,targets:sheet.read()};
      await putState(targetDraftKey,draft);
    }
    if (!draft || draft.groupId!==site.groupId) throw Error('请先上传当前团体的目标名单。');
    await putState(manualResumeKey,{at:Date.now()});
    const previous = await loadRun('target');
    const {members:matches,issues,note} = await prepareRoster(site,draft.targets);
    const previousIds = new Set(previous?.groupId===site.groupId ? previous.members.map(member=>member.uid) : []);
    const overlap = matches.filter(member=>previousIds.has(member.uid)).length;
    const same = overlap===previousIds.size && overlap===matches.length;
    const reuse = overlap>0 && (same || (await completed(previous)).length<previous.members.length);
    const run = {id:reuse ? previous.id : crypto.randomUUID(),groupId:site.groupId,scope:'target',
      startedAt:reuse ? previous.startedAt : new Date().toISOString(),
      inputName:draft.inputName,sheet:draft.sheet,members:matches,issues,listed:draft.targets.length};
    await writeStores(['state'],tx=>{
      const store = tx.objectStore('state');
      store.put(run,runKey('target'));
      store.delete(targetDraftKey);
      store.delete(checkpointRange(rosterCheckpoint(site)));
      store.delete(checkpointRange(filteredRosterCheckpoint(site)));
    });
    targetFileChanged = false;
    status('匹配完成。已匹配 ' + matches.length + ' 人，待核对 ' + issues.length + ' 条。' +
      (note ? ' '+note : ''));
  }

  async function sync(site, refresh) {
    const scope = currentScope();
    let run = await loadRun(scope);
    if (scope === 'target' && !run?.members.length) throw Error('请先匹配目标名单。');
    if (run && run.groupId !== site.groupId) throw Error('本地进度所属团体与当前团体不一致。');
    await putState(manualResumeKey,{at:Date.now()});
    if (!run || refresh) {
      if (refresh && run && (await completed(run)).length !== run.members.length) {
        throw Error('请先完成当前同步。');
      }
      const {members} = await prepareRoster(site);
      run = {id: crypto.randomUUID(), groupId: site.groupId, startedAt: new Date().toISOString(), members};
      await saveRun(run);
      await clearRosterCheckpoints(site);
    }
    if (queuedPublish?.runId && queuedPublish.runId!==run.id) await cancelQueuedPublish();
    if (queuedPublish) {
      queuedPublish.runId = run.id;
      rememberPublish();
    }
    const existing = new Set(await completed(run));
    const jobs = run.members.filter(member => !existing.has(member.uid));
    const failures = [];
    let done = existing.size;
    let next = 0;
    let firstFailure;
    let fatal;
    status('正在同步个人时长：' + done + ' / ' + run.members.length);
    async function worker() {
      while (!stop && next < jobs.length) {
        const member = jobs[next++];
        try {
          const records = await readMember(site,member.uid,run);
          if (stop) return;
          await saveDetail({uid: member.uid, runId: run.id, records, checkedAt: new Date().toISOString()},run);
          done += 1;
        } catch (error) {
          if (!stop) {
            failures.push(member.uid);
            firstFailure ||= error.message;
            if (failures.length >= 12) {
              stop = true;
              pauseReason = '本轮多次读取失败，已暂停并保存成功记录。';
              fatal = error;
            }
          }
        }
        status('已保存 ' + done + ' / ' + run.members.length + ' 人；本轮失败 ' + failures.length + ' 人');
      }
    }
    await Promise.all(Array.from({length: concurrency}, () => worker()));
    if (fatal) status(pauseReason + ' ' + firstFailure);
    else if (stop) status(pauseReason + ' 已保存 ' + done + ' / ' + run.members.length + ' 人。');
    else status('已保存 ' + done + ' / ' + run.members.length + ' 人。' +
      (failures.length ? '有 '+failures.length+' 人读取失败，可继续补采。'+firstFailure : '可以导出。'));
    if (!stop && done===run.members.length) {
      await removeState(manualResumeKey);
      if (queuedPublish) await handOffQueuedBatch(site,run);
    }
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

  let requestedRoster = null;
  let recentWorkbook;
  async function queueOfficialRoster(site,taskId) {
    const recent = requestedRoster?.groupId === site.groupId && requestedRoster.taskId === taskId &&
      Date.now()-requestedRoster.at < 90000;
    if (!recent) {
      await request(site,'rosterExport',{ids:[]});
      requestedRoster = {groupId:site.groupId,taskId,at:Date.now()};
    }
  }

  async function requestNewOfficialRoster(site,taskId) {
    await queueOfficialRoster(site,taskId);
    throw Error('已申请生成最新正式成员表。文件就绪后，请再次点击当前操作。');
  }

  async function refreshOfficialRoster(site,previousId) {
    try {
      await queueOfficialRoster(site,previousId);
      for (let attempt=0;attempt<3;attempt++) {
        await new Promise(resolve=>setTimeout(resolve,1800));
        const task = await request(site,'rosterStatus',{});
        if (task?.taskId && String(task.taskId)!==String(previousId) && String(task.status)==='2') {
          return await officialWorkbook(site,[],task);
        }
      }
    } catch (error) {
      if (stop) throw error;
    }
    return null;
  }

  async function officialWorkbook(site, expected = [], readyTask) {
    if (!site.rosterStatus || !site.rosterDownload || !site.rosterExport) throw Error('官网的正式成员导出入口有变化。');
    const missingNames = entries => expected.some(member=>
      member.number && !entries.has(member.number) && !cleanDetailField(member.name));
    if (!readyTask && recentWorkbook?.groupId===site.groupId && Date.now()-recentWorkbook.at<300000 &&
        !missingNames(recentWorkbook.entries)) {
      site.check();
      return recentWorkbook;
    }
    const task = readyTask || await request(site,'rosterStatus',{});
    if (!task?.taskId) return requestNewOfficialRoster(site,'');
    if (String(task.status) !== '2') throw Error('官网正式成员表正在生成，文件就绪后请重试。');
    const blob = await request(site,'rosterDownload',{});
    if (blob.size > 20*1024*1024) throw Error('官网正式成员表超过 20 MB。');
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(await blob.arrayBuffer());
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
    sheet.eachRow((row,index)=>{
      if (index === 1) return;
      const number = formalNumber(field(row,'志愿者编号'));
      if (!number) return;
      if (entries.has(number)) throw Error('官网成员表出现重复编号。');
      entries.set(number,{
        name:field(row,'姓名'),login:field(row,'用户名'),sex:field(row,'性别'),age:field(row,'年龄'),
        phone:field(row,'电话'),mobile:field(row,'手机'),email:field(row,'邮件'),
        hours:field(row,'用户总时长'),inGroup:field(row,'本团体时长'),
      });
    });
    recentWorkbook = {entries,taskId:String(task.taskId),groupId:site.groupId,at:Date.now()};
    if (missingNames(entries)) return requestNewOfficialRoster(site,recentWorkbook.taskId);
    return recentWorkbook;
  }

  async function preferredOfficialWorkbook(site,expected) {
    try {
      return await officialWorkbook(site,expected);
    } catch (error) {
      if (stop) throw error;
      const cached = recentWorkbook?.groupId===site.groupId && Date.now()-recentWorkbook.at<300000;
      return {entries:cached ? recentWorkbook.entries : new Map(),
        taskId:cached ? recentWorkbook.taskId : undefined,warning:error.message};
    }
  }


  const exportHeaders = {
    members:['志愿者编号','姓名','学号（目标名单）','性别','年龄','本团体时长（小时）','本团体本年时长（小时）','平台总时长（小时）','手机','电话','邮箱','成员加入时间','明细采集状态','明细条数','明细合计（小时）','目标原表行号','学院（目标名单）','姓名来源','角色代码','区域代码','平台用户名','来源成员 ID'],
    details:['志愿者编号','姓名','活动名称','参与日期','时长（小时）','备注','明细序号','采集时间','来源成员 ID'],
    issues:['目标原表行号','姓名','志愿者编号','待核对原因'],
  };
  const numberOrBlank = value => cleanDetailField(value) !== '' && Number.isFinite(Number(value)) ? Number(value) : '';

  function verifiedNameForExport(member,official) {
    const priorName = !cleanDetailField(official?.name) && !cleanDetailField(member.name)
      ? cleanDetailField(member.verifiedName) : '';
    return fullDetailName(member,official) || priorName;
  }

  async function stageMonitorBatch(id,run,site,expectedState) {
    if (!run || run.groupId !== site.groupId) throw Error('请先完成本团体的明细采集。');
    const snapshots = await dbRequest(storeFor(run),store=>store.index('runId').getAll(sameRun(run.id)));
    const results = new Map(snapshots.map(snapshot=>[snapshot.uid,snapshot]));
    if (!results.size) throw Error('本轮还没有已采集的明细。');
    const unresolved = run.members.some(member=>results.has(member.uid) && !verifiedNameForExport(member));
    const {entries,warning} = unresolved ? await preferredOfficialWorkbook(site) : {entries:new Map()};
    const members = [];
    let unverified = 0;
    for (const member of run.members) {
      const result = results.get(member.uid);
      if (!result) continue;
      const name = verifiedNameForExport(member,entries.get(member.number));
      if (!name) {
        unverified++;
        continue;
      }
      members.push([member.uid,name,result.checkedAt,result.records.map(row=>[row.name,row.date,row.hours])]);
    }
    site.check();
    if (!members.length) throw Error('已采集人员的完整姓名尚未核实。'+(warning ? ' '+warning : ''));
    const json = new Blob([JSON.stringify({group:groupName,members,unverified})]);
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
    const site = await siteApi();
    if (run.groupId !== site.groupId) throw Error('本地名单与当前团体不同。');
    status('正在核验姓名并整理导出文件。');
    const [{entries,warning},snapshots,review] = await Promise.all([
      run.members.length ? preferredOfficialWorkbook(site) : {entries:new Map()},
      dbRequest(storeFor(run),store=>store.index('runId').getAll(sameRun(run.id))),
      reviewEntries(run.groupId),
    ]);
    const byId = new Map(snapshots.map(result=>[result.uid,result]));
    const profiles = new Map(review.map(result=>[result.uid,result]));
    const members = [exportHeaders.members], details = [exportHeaders.details];
    const issues = [exportHeaders.issues,...(run.issues || []).map(({row,name,id,reason})=>[row,name,id,reason])];
    const extras = Object.entries(reviewColumns);
    const supplement = [['志愿者编号','姓名','来源成员 ID',...extras.flatMap(([slot,columns])=>
      [slot+'采集时间',...Object.values(columns)])]];
    let completedCount = 0;
    for (const member of run.members) {
      const official = entries.get(member.number);
      const name = verifiedNameForExport(member,official);
      const nameSource = cleanDetailField(official?.name) ? '官网正式成员表' :
        cleanDetailField(member.name) ? '官网成员页' : '此前已核验';
      if (!name) {
        issues.push([member.targetRow || '','',member.number,'官网完整姓名无法核实，未纳入导出明细']);
        continue;
      }
      const snapshot = byId.get(member.uid);
      const rows = snapshot?.records ?? [];
      if (snapshot) completedCount++;
      members.push([member.number,name,cleanDetailField(member.studentId),cleanDetailField(official?.sex || member.gender),
        numberOrBlank(official?.age || member.age),numberOrBlank(official?.inGroup || member.groupHours),
        numberOrBlank(member.groupYearHours),numberOrBlank(official?.hours),
        cleanDetailField(official?.mobile),cleanDetailField(official?.phone),cleanDetailField(official?.email),
        member.joinedAt,snapshot?'已采集':'未完成',snapshot?rows.length:'',
        snapshot?rows.reduce((total,row)=>total+row.hours,0):'',member.targetRow || '',
        cleanDetailField(member.school),nameSource,cleanDetailField(member.role),cleanDetailField(member.region),
        cleanDetailField(official?.login),member.uid]);
      rows.forEach((row,i)=>details.push([member.number,name,row.name,row.date,row.hours,row.notes,i+1,snapshot.checkedAt,member.uid]));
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
        if (title==='个人时长明细') sheet.getColumn(3).width=38;
        if (title==='采集概况') sheet.getColumn(2).width=47;
        if (title!=='采集概况') sheet.autoFilter = {from:{row:1,column:1},to:{row:1,column:rows[0].length}};
      }
      blob = new Blob([await workbook.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      filename = label+'.xlsx';
    } else {
      const zip = new JSZip();
      for (const [title,rows] of tables) zip.file(title+'.csv','\uFEFF'+rows.map(row=>row.map(csvValue).join(',')).join('\r\n'));
      zip.file('打开说明.txt','CSV 使用 UTF-8。用 Excel 从文本导入时，把志愿者编号、学号、手机和电话列设为文本。\r\n');
      blob = await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:3}});
      filename = label+'.zip';
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    panel.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    status('已导出 '+(members.length-1)+' 人，'+(details.length-1)+' 条时长明细，'+(issues.length-1)+' 条待核对。' +
      (warning ? ' '+warning+' 已在「采集概况」中注明。' : ''));
  }

  async function locked(task, collect = false) {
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
      status(error.message || '操作失败。');
    } finally {
      manual = active = false;
      await info().catch(error => status(error.message));
    }
  }

  function showPublishPage(id,automatic) {
    const url = monitorPublishPage+'#'+(automatic?'auto-':'')+id;
    const next = field('publish-next');
    next.querySelector('a').href = url;
    next.hidden = false;
    window.open(url,'_blank','noopener,noreferrer');
  }

  async function initializePublishDraft(id,state) {
    const keys = await GM.listValues();
    await Promise.all(keys.filter(key=>key.startsWith(monitorTransferPrefix) &&
      monitorTransferExpiry(key)<Date.now()).map(key=>GM.deleteValue(key)));
    await GM.setValue(monitorTransferKey(id),{state});
  }

  async function cancelQueuedPublish() {
    const job = queuedPublish;
    if (!job || job.staging) return;
    queuedPublish = null;
    rememberPublish();
    field('publish-next').hidden = true;
    await job.ready.catch(()=>{});
    await GM.deleteValue(monitorTransferKey(job.id));
  }

  async function handOffQueuedBatch(site,run) {
    const job = queuedPublish;
    job.staging = true;
    buttons.pause.disabled = buttons['cancel-publish'].disabled = true;
    try {
      await job.ready;
      if (monitorTransferExpiry(monitorTransferKey(job.id))<Date.now() ||
          (await GM.getValue(monitorTransferKey(job.id)))?.state!=='waiting') {
        status('明细已保存。本次自动同步已取消或过期，可手动同步。');
        return;
      }
      status('采集已完成，正在为自动同步准备明细…');
      const count = await stageMonitorBatch(job.id,run,site,'waiting');
      status(count ? '已把 '+count+' 人的明细交给发布页。可在发布页查看结果。' :
        '明细已保存。本次自动同步已取消，可手动同步。');
    } catch (error) {
      const key = monitorTransferKey(job.id);
      if ((await GM.getValue(key))?.state==='waiting') {
        await GM.setValue(key,{state:'error',message:error.message});
      }
      status('明细已保存。自动同步准备失败：'+error.message);
    } finally {
      queuedPublish = null;
      rememberPublish();
    }
  }

  buttons['prepare-publish'].addEventListener('click',()=>{
    if (queuedPublish) return;
    buttons['prepare-publish'].hidden = true;
    buttons['cancel-publish'].hidden = false;
    const id = (Date.now()+8*60*60000)+'-'+crypto.randomUUID();
    const job = {id,ready:initializePublishDraft(id,'waiting')};
    queuedPublish = job;
    rememberPublish();
    showPublishPage(id,true);
    status('请先在发布页授权，再回到这里开始或继续采集。');
    void job.ready.catch(error=>{
      if (queuedPublish===job) {
        queuedPublish = null;
        rememberPublish();
      }
      status(error.message);
    }).finally(()=>info().catch(error=>status(error.message)));
  });
  buttons['cancel-publish'].addEventListener('click',async ()=>{
    try {
      await cancelQueuedPublish();
      status('已取消自动同步。已采集的明细仍可导出或手动同步。');
      await info();
    } catch (error) {
      status(error.message);
    }
  });

  field('mode').addEventListener('change',()=>{
    writeSession(scopeSessionKey,currentScope());
    field('publish-next').hidden = true;
    status('');
    void cancelQueuedPublish().then(info).catch(error=>status(error.message));
  });
  field('file').addEventListener('change',async ()=>{
    const readId = ++targetReadId;
    if (!queuedPublish) field('publish-next').hidden = true;
    selectedFile = null;
    field('sheet-label').hidden = true;
    targetFileChanged = Boolean(field('file').files[0]);
    const file = field('file').files[0];
    try {
      await info();
      if (!file) return;
      if (!/\.xlsx$/i.test(file.name) || file.size > 8*1024*1024) throw Error('请选择不超过 8 MB 的 .xlsx 文件。');
      const sheets = await readDetailTargetSheets(await file.arrayBuffer(),ExcelJS);
      if (readId !== targetReadId) return;
      selectedFile = {name:file.name,sheets};
      field('sheet').replaceChildren(...sheets.map((sheet,index)=>new Option(sheet.name,String(index))));
      field('sheet-label').hidden = sheets.length < 2;
      status('已读取目标名单，请点击「读取并匹配名单」。');
      await info();
    } catch (error) {
      if (readId === targetReadId) status(error.message);
    }
  });
  field('sheet').addEventListener('change',()=>{targetFileChanged=true;void info().catch(error=>status(error.message));});
  buttons.go.addEventListener('click',()=>{location.hash='/volunteerManage/myMembers';});
  buttons.match.addEventListener('click',()=>locked(async ()=>prepareTarget(await siteApi()),true));
  buttons.start.addEventListener('click',()=>locked(async ()=>sync(await siteApi(),false),true));
  buttons.new.addEventListener('click',()=>locked(async ()=>sync(await siteApi(),true),true));
  buttons.pause.addEventListener('click',()=>{
    stop = true;
    pauseReason = '已暂停。';
    buttons.pause.disabled = true;
    status('正在保存已完成的记录并暂停。');
  });
  buttons.export.addEventListener('click',()=>locked(exportDetails));
  buttons.publish.addEventListener('click',()=>{
    const id = (Date.now()+1800000)+'-'+crypto.randomUUID();
    showPublishPage(id,false);
    void locked(async ()=>{
      status('正在核验姓名并准备同步批次…');
      try {
        await initializePublishDraft(id,'pending');
        const site = await siteApi();
        const run = await loadRun(currentScope());
        const count = await stageMonitorBatch(id,run,site,'pending');
        status(count ? '已准备 '+count+' 人的时长明细。请在监控发布页确认同步。' :
          '已取消本次同步。');
      } catch (error) {
        await GM.setValue(monitorTransferKey(id),{state:'error',message:error.message});
        throw error;
      }
    });
  });

  buttons.review.addEventListener('click',()=>locked(async ()=>captureReview(await siteApi()),true));

  const autoInterval = 3 * 60 * 1000;
  const autoBatchSize = 240;
  const rosterInterval = 24 * 60 * 60 * 1000;
  const rosterVersion = run => run.id + ':' + (run.rosterAt || run.startedAt);
  const rosterIdentityCheck = 2 * 60 * 1000;
  const rosterExportCooldown = 30 * 60 * 1000;
  const named = value => value && !/[＊*×•]/.test(value);

  async function rosterNames(run, site) {
    if (!site.rosterStatus || !site.rosterDownload || !site.rosterExport ||
        run.members.every(member => named(member.name))) return null;
    const base = rosterVersion(run);
    return navigator.locks.request('buaa-volunteer-roster-names', {ifAvailable: true}, async lock => {
      const old = await dbRequest('state', store => store.get('rosterNames'));
      if (!lock || (old?.base === base && (old.complete || old.nextCheck > Date.now()))) {
        return old?.base === base ? old : null;
      }
      const state = {
        base, entries: old?.entries ?? [], complete: false,
        taskId: old?.taskId ?? '', requested: old?.requested || 0,
        nextCheck: Date.now() + rosterIdentityCheck,
      };
      try {
        const task = await request(site, 'rosterStatus', {});
        const taskId = String(task?.taskId || '');
        const expected = new Set(run.members.map(member => member.number).filter(Boolean));
        if (task?.status === '2' && taskId && taskId !== state.taskId) {
          site.check();
          const blob = await request(site,'rosterDownload',{});
          if (!blob?.arrayBuffer || blob.size > 20 * 1024 * 1024) throw Error('正式成员导出格式异常。');
          const workbook = new ExcelJS.Workbook();
          await workbook.xlsx.load(await blob.arrayBuffer());
          const sheet = workbook.worksheets[0];
          const headers = new Map();
          sheet.getRow(1).eachCell((cell, column) => headers.set(cell.text.trim(), column));
          const nameColumn = headers.get('姓名');
          const idColumn = headers.get('志愿者编号');
          if (!nameColumn || !idColumn) throw Error('正式成员导出缺少姓名或志愿者编号。');
          const found = new Map();
          const conflicts = new Set();
          sheet.eachRow((row, index) => {
            if (index === 1) return;
            const number = row.getCell(idColumn).text.trim();
            const name = row.getCell(nameColumn).text.trim();
            if (!expected.has(number) || !named(name)) return;
            if (found.has(number) && found.get(number) !== name) conflicts.add(number);
            found.set(number, name);
          });
          for (const id of conflicts) found.delete(id);
          site.check();
          state.entries = [...found];
          state.taskId = taskId;
        }
        const available = new Set(state.entries.map(([number]) => number));
        state.complete = run.members.every(member => named(member.name) || available.has(member.number));
        if (!state.complete && !['0', '1'].includes(task?.status) &&
            Date.now() - state.requested > rosterExportCooldown) {
          state.requested = Date.now();
          await request(site, 'rosterExport', {ids: []});
        }
      } catch (error) {
        if (stop) throw error;
        state.nextCheck = Date.now() + rosterIdentityCheck;
      }
      await dbRequest('state', store => store.put(state, 'rosterNames'), 'readwrite');
      return state;
    });
  }

  async function announceRoster(run, site) {
    const identities = await rosterNames(run, site);
    const names = new Map(identities?.entries || []);
    const revision = rosterVersion(run) + ':' + (identities?.taskId || 'base');
    const prior = await GM.getValue(monitorKeys.roster);
    if (prior?.revision !== revision) {
      const members = run.members.map(({uid, name, number}) => ({uid, name: names.get(number) || name, number}));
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
    if (!onRoster() || active || queuedPublish || !canAutoSync()) return;
    const [enabled,pendingManual] = await Promise.all([GM.getValue(monitorKeys.scope),getState(manualResumeKey)]);
    if (!enabled?.enabled || pendingManual?.at>=Date.now()-checkpointLimit || active || !canAutoSync()) return;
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
            status('自动同步本批：' + done + ' / ' + total);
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
