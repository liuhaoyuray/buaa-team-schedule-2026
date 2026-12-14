import {onCampus,linkGrade,linkReason} from './activity-scope.mjs?v=3';

export function reviewMatch(link,{area,org}){
  if(area&&(area==='inside')!==onCampus(link))return false;
  if(!org)return true;
  if(org==='__uncertain')return linkGrade(link)==='uncertain';
  return !!link&&linkGrade(link)!=='uncertain'&&link.organization===org;
}

export function resolveFinding(item,catalog){
  for(const row of item.records){
    if(row.project===undefined)row.project=catalog.resolve(row.activityId,row.name,row.date,row.hours,item.uid);
  }
  return item;
}

export function detailUnit(link){
  return link?.organization||'';
}
export function gradeName(link){
  switch(linkGrade(link)){
    case 'verified':return '官网编号';
    case 'matched':return link.rule==='A'?'仅匹配单位':'已匹配';
    case 'inferred':return '推定';
    case 'uncertain':return link.rule==='G'?'不确定':'存疑';
    default:return '未匹配';
  }
}
export const areaName=link=>onCampus(link)?'校内':'校外';
const unique=values=>[...new Set(values.filter(Boolean))].join('、');
const round=n=>Math.round(n*1e6)/1e6;
export function reviewRows(item,query,serial){
  const id=String(serial).padStart(5,'0');
  const {student,name}=item.member;
  const common=[id,String(student.id),name,student.college];
  const limit=query.limits[query.view];
  const records=[...item.records].sort((a,b)=>a.date.localeCompare(b.date)||b.hours-a.hours);
  let hours=0,matched=0,hits=0;
  const details=records.map(r=>{
    const p=r.project;
    const included=reviewMatch(p,query);
    hours+=r.hours;
    if(included){matched+=r.hours;hits++;}
    return [...common,r.date,r.name||'未提供活动名称',r.hours,areaName(p),detailUnit(p),gradeName(p),
      included?'是':'否',p?.candidates?.join('、')||'',String(p?.id||r.activityId||''),linkReason(p)];
  });
  if(!hits||!Number.isFinite(hours)||Math.abs(hours-item.hours)>0.00001)throw Error('异常时长与明细不一致，请刷新后重新导出。');
  const summary=[...common,item.label,item.hours,limit,round(item.hours-limit),records.length,
    round(matched),unique(details.filter(r=>r[10]==='是').map(r=>r[7])),
    unique(details.filter(r=>r[10]==='是').map(r=>r[8])),item.review?.verdict||'',item.review?.note||''];
  return {summary,details};
}
