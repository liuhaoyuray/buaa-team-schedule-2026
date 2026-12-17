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
