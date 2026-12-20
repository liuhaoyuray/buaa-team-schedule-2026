import {cleanProjectText,projectActivityId,projectCatalogGroup,projectPeriod,projectRegistration,projectDateKind} from '../volunteer-monitor/project-catalog.mjs';
import {detailApiEnvelope,detailApiError} from './detail-response.mjs';

const catalogMethods = {
  junior:'findSubordinateOrgActivityList', directories:'queryProjectList',
  own:'findListByActivityIdAndName', detail:'findDetailsByIid', content:'findContentByIid', schedule:'getServerTimeByActivityId',
};
const catalogStates = {'已结项':'3','运行中':'2','待审批':'1'};
const catalogPageSize = 50;
const catalogDelay = ms=>new Promise(resolve=>setTimeout(resolve,ms));
const catalogValue = (s,limit)=>typeof s==='string' && !/[*＊●•]{2,}/.test(s) ? cleanProjectText(s,limit) : '';

export function catalogSelection(scope,state) {
  const result = [];
  if (scope!=='own') {
    for (const status of !state || state==='both'?['运行中','已结项']:[state]) result.push({scope:'junior',status});
  }
  if (scope!=='junior') {
    for (const status of !state?Object.keys(catalogStates):state==='both'?['已结项','运行中']:[state]) result.push({scope:'own',status});
  }
  return result;
}

// 0.21 kept its completed list checkpoints even while details were still being fetched.
export function catalogLegacySelection(scope,state) {
  const items = catalogSelection(scope,state);
  if (scope==='own') return items;
  if (!state) return items.slice(1);
  if (state==='both') return [items[1],items[0],...items.slice(2)];
  return items;
}


// Refresh new and changed rows first. Retry old gaps at most once per day.
// A resumed run skips completed attempts, including dates the site didn't supply.
export function catalogDetailPlan(rows,changes,run) {
  const full=run.mode==='full', priority=[], backlog=[];
  for(const row of rows){
    if(row.detailAttemptAt>=run.started)continue;
    const period=projectPeriod(row);
    const complete=row.detailsAt && period.serviceStart && period.serviceEnd;
    if (full) {
      if (!complete || !(Date.parse(row.detailsAt)>=run.started))priority.push(row);
    } else if(!complete) {
      if (changes.has(row.id)) priority.push(row);
      else if (!(row.detailAttemptAt>run.started-86400000)) backlog.push(row);
    }
  }
  return priority.concat(backlog);
}

export function catalogListKey({scope,status,dir}) {
  return JSON.stringify([scope,status,dir?.id]);
}

export function catalogUnchanged(old,row) {
  return Boolean(old && old.id===row.id && old.scope===row.scope && old.status===row.status &&
    row.name && row.name===old.name && row.organization && row.organization===old.organization &&
    (!row.organizationId || !old.organizationId || row.organizationId===old.organizationId) &&
    (old.listTime===undefined || old.listTime===row.serviceTime));
}

// A complete list is an ordered snapshot. Invalid IDs still occupy positions in that list.
export function catalogBaseline(previous,task,projects) {
  if (task.status!=='已结项' || !previous?.done || !previous.ids?.length) return null;
  const known = new Set(previous.ids);
  const issues = previous.issues || [];
  if (known.size!==previous.ids.length || known.size+issues.length!==previous.total) return null;
  for (const id of known) {
    const row = projects.get(id);
    if (!row || row.scope!==task.scope || row.status!==task.status) return null;
  }
  const order = previous.ids.slice();
  const position = issue=>(issue.pageNo-1)*catalogPageSize+issue.index-1;
  for (const issue of [...issues].sort((a,b)=>position(a)-position(b))) {
    const index = position(issue);
    if (!Number.isInteger(index) || index<0 || index>order.length || order[index]===null) return null;
    order.splice(index,0,null);
  }
  return {order,known,issues,position};
}

export function catalogAlignedPage(base,data,page,projects) {
  if (!base || data.issues.length || !data.rows.length) return false;
  const offset = (page-1)*catalogPageSize-(data.total-base.order.length);
  return offset>=0 && data.rows.every((row,i)=>base.order[offset+i]===row.id &&
    catalogUnchanged(projects.get(row.id),row));
}

// Only reuse the suffix after accounting for every net addition. Spot-check the last
// page too. A change of order, removals or missing local records can require a full scan.
export async function catalogTail(base,list,projects,readPage) {
  if (!base || list.streak<2 || list.issues.length) return null;
  const delta = list.total-base.order.length;
  const lastPage = Math.ceil(list.total/catalogPageSize);
  if (delta<0 || list.page+1>=lastPage) return null;
  const seen = new Set(list.ids);
  const start = seen.size-delta;
  if (start<0 || list.ids.filter(id=>!base.known.has(id)).length!==delta) return null;
  const tail = base.order.slice(start).filter(Boolean);
  if (tail.some(id=>seen.has(id))) return null;
  const issues = base.issues.filter(issue=>base.position(issue)>=start).map(issue=>{
    const offset = base.position(issue)+delta;
    return {...issue,pageNo:Math.floor(offset/catalogPageSize)+1,index:offset%catalogPageSize+1};
  });
  if (seen.size+tail.length+issues.length!==list.total) return null;
  const last = await readPage(lastPage);
  if (last.total!==list.total) throw Error('官网活动总数有变化，请继续采集以重新核对。');
  if (!catalogAlignedPage(base,last,lastPage,projects)) return null;
  return {ids:list.ids.concat(tail),issues,done:true,skipped:lastPage-list.page-1};
}

// Use the same read operations as the current group's own and subordinate activity screens.
export function catalogSite(api, stopped, wait=catalogDelay) {
  const exports = Object.values(api).filter(value=>typeof value==='function');
  const user = exports.find(fn=>fn.$id==='core-user');
  const current = ()=>user?.()?.userInfo?.currOrgInfoActive;
  const group = current();
  if (group?.orgName!==projectCatalogGroup || String(group.orgId)!=='3474710') {
    throw Error('请先登录并切换到北京航空航天大学志愿者联合会。');
  }
  const orgId = group.orgId;
  const check = ()=>{
    if (stopped()) throw Error('已暂停，进度已保存。');
    const active = current();
    if (active?.orgName!==projectCatalogGroup || String(active.orgId)!==String(orgId)) {
      throw Error('当前团体或登录状态已变化，采集已暂停。');
    }
  };
  const operations = new Map();
  let lastEnd = 0;
  async function request(method,params) {
    const marker = catalogMethods[method];
    if (!operations.has(method)) {
      const fn = exports.find(fn=>{
        const body = Function.prototype.toString.call(fn);
        return body.includes('interface_id:"'+marker+'"') || body.includes('/'+marker+'"');
      });
      if (!fn) throw Error('官网活动读取入口已变化，采集已暂停。');
      operations.set(method,fn);
    }
    check();
    await wait(Math.max(0,lastEnd+1800-Date.now()));
    check();
    let timer,response,failure;
    try {
      const timeout = new Promise((_,reject)=>{
        timer = setTimeout(()=>reject(Error('官网响应超时')),45000);
      });
      response = await Promise.race([operations.get(method)(params),timeout]);
    } catch (error) { failure = error; }
    finally { clearTimeout(timer); lastEnd = Date.now(); }
    const body = detailApiEnvelope(response);
    if (failure || ![true,'true'].includes(body?.success)) {
      const error = detailApiError(method,params,response,failure);
      if (error.limited || /频繁|限流|请求过多|操作过快|验证码|安全验证/.test(error.message)) {
        throw Error('官网限制访问，已暂停并保存进度。请等待官网恢复后再继续。');
      }
      if (error.authorization) throw Error('登录已失效或当前团体无权读取，采集已暂停。');
      throw error;
    }
    check();
    if (!body.data?.resultData) throw Error('官网没有返回活动数据，未将此项计为完成。');
    return body.data.resultData;
  }
  const dict = exports.find(fn=>fn.$id==='dict')?.();
  async function dictionaries() {
    if (!dict?.dictionaryFindByTypeFun) return {};
    check();
    await wait(Math.max(0,lastEnd+1800-Date.now()));
    check();
    // This store action swallows transport errors. Require both dictionaries before continuing.
    let timer;
    try {
      await Promise.race([dict.dictionaryFindByTypeFun([8,10]),new Promise((_,reject)=>{
        timer = setTimeout(()=>reject(Error('官网服务分类读取超时。')),45000);
      })]);
    } finally {clearTimeout(timer);lastEnd=Date.now();}
    if (![8,10].every(k=>Object.keys(dict.dictDataMap?.[k] || {}).length)) throw Error('官网未返回服务分类，已暂停。');
    return dict.dictDataMap;
  }
  const schedule=exports.some(fn=>Function.prototype.toString.call(fn).includes('/getServerTimeByActivityId"'));
  return {request,orgId,dictionaries,schedule};
}

export async function catalogDirectories(site) {
  const result = new Map();
  async function read(parentId) {
    const data = await site.request('directories',{orgId:site.orgId,...(parentId ? {parentId} : {})});
    if (!Array.isArray(data.dataList) || (Number(data.totalCount)>data.dataList.length)) {
      throw Error('本级项目目录返回不完整，已暂停。');
    }
    return data.dataList.map(raw=>{
      const id = typeof raw.iid==='number' && !Number.isSafeInteger(raw.iid) ? '' : String(raw.iid ?? '').trim();
      if (!id || result.has(id)) throw Error('项目目录编号重复或不完整，已暂停。');
      result.set(id,{id,name:catalogValue(raw.proName) || '本级项目'});
      return id;
    });
  }
  for (const id of await read()) await read(id);
  return [...result.values()];
}

export function catalogTimes(raw,prior={}) {
  // On BV2008 startTime/endTime are registration times, not the service period.
  const from=catalogValue(raw.serverMinTime), to=catalogValue(raw.serverMaxTime);
  const serviceTime=catalogValue(raw.serverTime,800).replaceAll(',','、') ||
    (from && to ? from+' 至 '+to : prior.serviceTime || '');
  const range=projectPeriod({serviceTime,serviceStart:from,serviceEnd:to});
  const reg=projectRegistration({registrationStart:raw.startTime,registrationEnd:raw.endTime});
  const result={serviceTime,...reg};
  const kind=projectDateKind(prior.serviceTime===serviceTime?prior:{},range);
  if(kind)result.serviceDateKind=kind;
  for(const key of ['serviceStart','serviceEnd']){
    const old=prior[key],fresh=range[key];
    if(fresh)result[key]=old && old.startsWith(fresh) ? old : fresh;
    else if(!serviceTime && old)result[key]=old;
  }
  return result;
}

export function catalogRecord(raw,scope,status) {
  const id = projectActivityId(raw?.iid);
  const name = catalogValue(raw?.activityName);
  if (!id) throw Error('活动 ID 无法核实。');
  const organization = scope==='own'?projectCatalogGroup:catalogValue(raw.orgName);
  const organizationId = scope==='own'?'3474710':projectActivityId(raw.orgId);
  return {id,name,organization,organizationId,...catalogTimes(raw),status,scope,observedAt:new Date().toISOString()};
}

export async function catalogPage(site,task,pageNo) {
  const {scope,status,dir} = task;
  const params = {pageNo,pageSize:catalogPageSize,state:catalogStates[status],
    ...(scope==='junior'?{orgId:site.orgId}:{projectId:dir.id})};
  const data = await site.request(scope,params);
  const total = Number(data.totalCount);
  const items = data.dataList;
  const expected = Math.min(catalogPageSize,Math.max(0,total-(pageNo-1)*catalogPageSize));
  if (data.totalCount==null || data.totalCount==='' || !Number.isSafeInteger(total) || total<0 ||
      !Array.isArray(items) || items.length!==expected) throw Error('官网活动数量与分页不符，已保留进度。');
  const rows = [], issues = [];
  for (const [index,raw] of items.entries()) {
    if (projectActivityId(raw?.iid)) {
      rows.push(catalogRecord(raw,scope,status));
    } else {
      const reason = raw?.iid==null || raw.iid==='' ? '缺少活动 ID' :
        typeof raw.iid==='number' && !Number.isSafeInteger(raw.iid) ? '数字超出精确范围' : '活动 ID 格式异常';
      issues.push({scope,status,dir:dir?.name,pageNo,index:index+1,reason,
        name:catalogValue(raw?.activityName),organization:scope==='own'?projectCatalogGroup:catalogValue(raw?.orgName)});
    }
  }
  if (new Set(rows.map(row=>row.id)).size!==rows.length) throw Error('官网本页出现重复活动，已暂停。');
  return {rows,total,issues};
}

export function catalogDetail(row,map,dict) {
  const d = map?.details;
  if (projectActivityId(d?.iid)!==row.id) throw Error('活动详情 ID 未通过核对，已暂停。');
  const labels = (value,kind)=>String(value ?? '').split(',').map(key=>dict?.[kind]?.[key]).filter(Boolean).join('、');
  const org = catalogValue(d.orgName);
  const orgId = projectActivityId(d.orgId);
  if (orgId && row.organizationId && orgId!==row.organizationId) throw Error('活动立项单位编号不一致，已暂停。');
  const {serviceDateKind,serviceDates,...base}=row;
  return {...base,name:catalogValue(d.activityName) || row.name,organization:row.organization || org,
    organizationId:row.organizationId || orgId,location:catalogValue(d.address),
    ...catalogTimes(d,row),
    category:labels(d.serverClassify,8),beneficiaries:labels(d.serverObj,10),
    projectName:catalogValue(map.proOneIdName),subprojectName:catalogValue(map.proTwoIdName),
    basicAt:new Date().toISOString()};
}
