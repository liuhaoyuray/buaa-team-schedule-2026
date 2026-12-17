import {projectActivityId,projectActivityIdFromUrl} from '../volunteer-monitor/project-catalog.mjs';
import {cleanDetailField} from './detail-target.mjs';

// Only copy individual service fields from an already authorized response.
export const serviceExtras = [
  ['记录 ID','record_id','recordId'],
  ['岗位名称','post_name','postName','position_name','positionName'],
  ['明细团体（官网）','org_name','orgName'],
  ['服务开始时间','service_start_time','serviceStartTime'],
  ['服务结束时间','service_end_time','serviceEndTime'],
  ['记录创建时间','create_time','createTime'],
  ['记录更新时间','update_time','updateTime'],
  ['审核时间','audit_time','auditTime'],
  ['培训时长','train_duration','trainDuration'],
];

export function detailServiceFields(row) {
  let extra;
  for (const [title,...aliases] of serviceExtras) {
    for (const alias of aliases) {
      const value = cleanDetailField(row[alias]);
      if (!value && value !== 0) continue;
      if (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value) && Math.abs(value)<=Number.MAX_SAFE_INTEGER)) continue;
      (extra ||= {})[title] = title==='记录 ID' ? String(value) : value;
      break;
    }
  }
  return extra;
}

export function detailAnnual(raw, columns) {
  const values = {};
  for (const key of Object.keys(columns)) {
    const value = cleanDetailField(raw?.[key]);
    if ((typeof value==='string' && value) || Number.isFinite(value)) values[key] = value;
  }
  return Object.keys(values).some(key=>key!=='activityCount') ? values : undefined;
}

export function reviewWithAnnual(profile,snapshot) {
  if (!snapshot?.annual || (profile?.annual && profile.annualAt>=snapshot.checkedAt)) return profile;
  return {...profile,annual:snapshot.annual,annualAt:snapshot.checkedAt};
}

export function linkedActivityRows(projects,counts,base) {
  const rows = [['台账活动 ID','活动名称','立项单位','立项单位 ID','层级','状态','项目','子项目','活动开始','活动结束',
    '报名开始','报名结束','类别','服务对象','区域','地点','简介','按 ID 关联条数','推定条数','官网链接']];
  for (const p of projects) {
    const id = String(p.id);
    const count = counts.get(id);
    if (!count) continue;
    rows.push([id,p.name,p.organization,p.organizationId,p.scope==='own'?'本级':p.scope==='junior'?'二级':'',p.status,
      p.projectName,p.subprojectName,p.serviceStart,p.serviceEnd,p.registrationStart,p.registrationEnd,
      p.category,p.beneficiaries,p.region,p.location,p.description,count.id,count.inferred,base+id]);
  }
  return rows;
}

// A row ID, a post ID or a parent project ID does not identify an activity.
export function detailActivityEvidence(row){
  const ids=new Map();
  let unsafe=false;
  function add(value,field){
    if(value==null || value==='')return;
    if(typeof value!=='string' && typeof value!=='number')return;
    const id=projectActivityId(value);
    if(id && !/^0+$/.test(id))ids.set(id,ids.get(id)||field);
    else unsafe=true;
  }
  for(const key of ['activity_id','activityId','activity_iid','activityIid','activityID','activityIID']){
    add(row[key],key);
  }
  for(const key of ['activity','activityInfo','activity_info']){
    const nested=row[key];
    if(!nested || typeof nested!=='object' || Array.isArray(nested))continue;
    for(const name of ['iid','activityId','activity_id','activityIid','activity_iid']){
      add(nested[name],key+'.'+name);
    }
  }
  for(const key of ['activity_url','activityUrl','activityLink','activity_link','activityDetailUrl','detailUrl','url']){
    if(row[key])add(projectActivityIdFromUrl(row[key]),key);
  }
  if(ids.size>1)return {activityId:'',activityIdIssue:'活动编号冲突'};
  if(ids.size===1){
    const [activityId,activityIdSource]=ids.entries().next().value;
    return {activityId,activityIdSource};
  }
  return unsafe ? {activityId:'',activityIdIssue:'活动编号无效或精度不足'} : {activityId:''};
}

// Local-only diagnostics. Never print response values, personal identifiers or titles.
export function detailProbeReport(pages,catalog){
  const projects=new Map(catalog.filter(p=>p.id&&p.name).map(p=>[String(p.id),p.name]));
  const same=(a,b)=>typeof a==='string' && a.trim() && !/[*＊]/.test(a) && a.trim().normalize('NFC')===b.trim().normalize('NFC');
  const rows=pages.flat(), counts=new Map(), keys=new Set(), sources=new Set();
  let valid=0, invalid=0, found=0, verified=0;
  function inspect(item,row,path='',depth=0){
    if(!item || typeof item!=='object'||Array.isArray(item))return;
    for(const [name,value] of Object.entries(item)){
      if(!/^[a-zA-Z_][a-zA-Z0-9_]{0,39}$/.test(name) || /\d{4}/.test(name))continue;
      const key=path+name;
      if(!depth || /id$|activity|link|url/i.test(name))keys.add(key);
      if(depth<2 && typeof value==='object')inspect(value,row,key+'.',depth+1);
      if(!/(?:id|code|number|no|key|link|url)$/i.test(name))continue;
      if(typeof value!=='number' && typeof value!=='string')continue;
      const id=projectActivityId(value)||projectActivityIdFromUrl(value);
      if(!id || /^0+$/.test(id))continue;
      const entry=counts.get(key)||[0,0,0];
      entry[0]++;
      if(projects.has(id)){
        entry[1]++;
        if(same(row.activity_name,projects.get(id)))entry[2]++;
      }
      counts.set(key,entry);
    }
  }
  for(const row of rows){
    const e=detailActivityEvidence(row);
    if(e.activityIdIssue)invalid++;
    if(e.activityId){
      valid++;sources.add(e.activityIdSource);
      if(projects.has(e.activityId)){
        found++;
        if(same(row.activity_name,projects.get(e.activityId)))verified++;
      }
    }
    inspect(row,row);
  }
  const lines=['抽查 '+pages.length+' 人，其中 '+pages.filter(p=>p.length).length+' 人有明细，共 '+rows.length+' 条。',
    '直接取得活动 ID '+valid+' 条，冲突或无效 '+invalid+' 条。'];
  if(!rows.length)return lines.join('\n')+'\n没有可见记录，不能判断官网是否提供编号。';
  if(sources.size)lines.push('来源字段为 '+[...sources].join('、')+'。');
  lines.push(projects.size?'本机台账 '+projects.size+' 项，按 ID 命中 '+found+' 条，其中名称一致 '+verified+' 条。':'本机没有可用台账，未核对活动名称。');
  lines.push('明细字段：'+[...keys].sort().join('、'));
  if(counts.size)lines.push((projects.size?'候选字段（格式有效 / 台账命中 / 同名）':'候选字段（格式有效）')+'，仅供核对\n'+
    [...counts].map(([k,a])=>k+'  '+(projects.size?a.join(' / '):a[0])).join('\n'));
  return lines.join('\n');
}
