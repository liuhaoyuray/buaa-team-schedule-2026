import {cleanProjectText,projectActivityId,projectCatalogGroup} from '../volunteer-monitor/project-catalog.mjs';
import {detailApiEnvelope,detailApiError} from './detail-response.mjs';

const catalogMethods = {
  junior:'findSubordinateOrgActivityList', directories:'queryProjectList',
  own:'findListByActivityIdAndName', detail:'findDetailsByIid', content:'findContentByIid',
};
const catalogStates = {'已结项':'3','运行中':'2','待审批':'1'};
const catalogPageSize = 50;
const catalogDelay = ms=>new Promise(resolve=>setTimeout(resolve,ms));
const catalogValue = (s,limit)=>typeof s==='string' && !/[*＊●•]{2,}/.test(s) ? cleanProjectText(s,limit) : '';

export function catalogSelection(scope,state) {
  const result = [];
  if (scope!=='own') {
    for (const status of state==='both'?['已结项','运行中']:[state || '已结项']) result.push({scope:'junior',status});
  }
  if (scope!=='junior') {
    for (const status of !state?Object.keys(catalogStates):state==='both'?['已结项','运行中']:[state]) result.push({scope:'own',status});
  }
  return result;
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
  return {request,orgId,dictionaries};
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

export function catalogRecord(raw,scope,status) {
  const id = projectActivityId(raw?.iid);
  const name = catalogValue(raw?.activityName);
  if (!id) throw Error('活动 ID 无法核实。');
  const organization = scope==='own'?projectCatalogGroup:catalogValue(raw.orgName);
  const organizationId = scope==='own'?'3474710':projectActivityId(raw.orgId);
  const serviceTime = catalogValue(raw.serverTime,800) ||
    [...new Set([raw.serverMinTime,raw.serverMaxTime].filter(Boolean).map(v=>catalogValue(v)))].join(' 至 ');
  return {id,name,organization,organizationId,serviceTime,status,scope,observedAt:new Date().toISOString()};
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
  return {...row,name:catalogValue(d.activityName) || row.name,organization:row.organization || org,
    organizationId:row.organizationId || orgId,location:catalogValue(d.address),
    serviceTime:catalogValue(d.serverTime,800).replaceAll(',','、') || row.serviceTime,
    category:labels(d.serverClassify,8),beneficiaries:labels(d.serverObj,10),
    projectName:catalogValue(map.proOneIdName),subprojectName:catalogValue(map.proTwoIdName),
    basicAt:new Date().toISOString()};
}
