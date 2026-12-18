import {projectPeriod,projectActivityId,projectResolver} from './project-catalog.mjs?v=5';
import {dayKey} from './shared-model.mjs?v=4';

const norm=s=>String(s??'').normalize('NFC').trim();
const simple=s=>norm(s).normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase();
const covers=(p,d)=>p.serviceStart.slice(0,10)<=d&&d<=p.serviceEnd.slice(0,10)&&
  (!p.serviceDates||p.serviceDates.includes(d));
const complete=p=>p.serviceStart&&p.serviceEnd;
function distance(p,day){
  const dates=p.serviceDates||[p.serviceStart,p.serviceEnd];
  return Math.min(...dates.map(t=>Math.abs(Date.parse(t.slice(0,10))-Date.parse(day))/86400000));
}

// A missing link is external under the union's reporting definition.
// Never replace a supplied ID, assign a disputed project or change source records.
// Preserve evidence for an actual historical row, not for every student with that title.
const historyKey=(uid,title,day,hours)=>JSON.stringify([uid,title,day,hours]);
export function rememberUnitMatches(history,catalog,members){
  const previous=activityResolver(catalog.projects,catalog.reviews,history);
  const next=new Map();
  for(const [uid,,,,records] of members){
    for(const [title,date,hours,,id] of records){
      if(id)continue;
      const day=dayKey(date);
      if(!day)continue;
      const link=previous('',title,day,hours,uid);
      if(link?.organization && (linkGrade(link)==='matched'||link.rule==='range-unit')){
        next.set(historyKey(uid,title,day,hours),link.organization);
      }
    }
  }
  return next;
}

export function activityResolver(projects,reviews=[],history){
  // These decisions belong to individual source rows, never to all records with a similar title.
  const byMember=new Map();
  for(const review of reviews){
    if(!review.uid)continue;
    if(!byMember.has(review.uid))byMember.set(review.uid,[]);
    byMember.get(review.uid).push(review);
  }
  const strict=projectResolver(projects);
  const exact=new Map(),formatted=new Map();
  for(const item of projects){
    const name=norm(item.name),id=projectActivityId(item.id);
    if(!id||!name||!item.organization||/[*＊]/.test(name))continue;
    const p={...item,...projectPeriod(item),id};
    for(const [map,key] of [[exact,name],[formatted,simple(name)]]){
      if(!key)continue;
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(p);
    }
  }
  const unique=(p,rule,gap)=>({id:p.id,organization:p.organization,method:'inferred',hostScope:p.scope,rule,gap,
    serviceStart:p.serviceStart,serviceEnd:p.serviceEnd});
  const options=(rows,rule,gap)=>{
    const candidates=[...new Set(rows.map(p=>p.organization))];
    if(rule==='A')return {organization:candidates[0],hostScope:rows[0].scope,method:'unit',rule};
    return {method:'uncertain',rule,candidates,gap,
      campus:rule==='G'||rows.some(p=>p.scope==='junior'||p.scope==='own')};
  };
  return (id,title,date,hours,uid)=>{
    const day=dayKey(date);
    if(id||!day)return strict(id,title,day);
    const review=byMember.get(uid)?.find(r=>r.day===day&&r.hours===hours&&r.title===title);
    if(review){
      if(review.external)return null;
      const p=strict(review.projectId,title,day);
      if(p&&p.organization===review.organization&&p.serviceStart?.slice(0,10)<=day&&day<=p.serviceEnd?.slice(0,10)){
        return {...p,method:'inferred',rule:'H'};
      }
      return null;
    }
    const hit=strict(id,title,day);
    if(hit)return hit;
    const name=norm(title);
    if(!name||/[*＊]/.test(name))return null;
    const rows=exact.get(name);
    if(!rows){
      const variants=formatted.get(simple(name));
      if(!variants?.every(complete))return null;
      const valid=variants.filter(p=>covers(p,day));
      return valid.length===1?unique(valid[0],'B'):null;
    }
    if(!rows.every(complete))return null;
    const valid=rows.filter(p=>covers(p,day));
    if(valid.length===1)return unique(valid[0],'B');
    if(valid.length>1)return options(valid,valid.every(p=>p.organization===valid[0].organization)?'A':'G');
    const gap=Math.min(...rows.map(p=>distance(p,day)));
    if(history?.size && (rows.length>1 || gap>7) && uid && name===title){
      const org=history.get(historyKey(uid,title,day,hours));
      if(org){
        const inPeriod=rows.filter(p=>p.serviceStart.slice(0,10)<=day && day<=p.serviceEnd.slice(0,10));
        if(inPeriod.length && inPeriod.every(p=>p.organization===org && p.serviceDateKind!=='schedule' &&
            p.serviceDates?.length===2 && p.serviceDates[0]===p.serviceStart.slice(0,10) &&
            p.serviceDates[1]===p.serviceEnd.slice(0,10))){
          return {method:'inferred',rule:'range-unit',organization:org,hostScope:inPeriod[0].scope};
        }
      }
    }
    if(rows.length>1)return options(rows,'F',gap);
    if(gap<=7)return unique(rows[0],gap===1?'C':'D',gap);
    return options(rows,'E',gap);
  };
}

export const onCampus=link=>!!link&&link.campus!==false;
// Presentation strength is separate from authoritative project ID verification.
export function linkGrade(link){
  if(!link)return 'outside';
  if(link.method==='id')return 'verified';
  if(link.method==='uncertain')return 'uncertain';
  if(link.method==='name-date'||link.rule==='A'||link.rule==='B')return 'matched';
  return 'inferred';
}

export function linkReason(link){
  if(!link)return '未匹配到联合会本级或二级团体的项目';
  switch(link.rule){
    case 'A':return '同名同期的多个项目立项单位一致，具体项目未区分';
    case 'B':return '核对标题符号与格式后，参与日期只匹配一个项目';
    case 'C':case 'D':return '台账中只有一个同名项目，参与日期与服务期相差 '+link.gap+' 天';
    case 'E':return '同名项目的服务期相差 '+link.gap+' 天，单位仅供参考';
    case 'F':return '多个同名项目的日期均不吻合，最近相差 '+link.gap+' 天';
    case 'review-A':return '活动名称、参与人员或日期与校内台账相符，仅推定立项单位。';
    case 'review-B':return '仅部分人员或活动信息吻合，所列单位为候选，具体项目待核实。';
    case 'review-C':return '原活动名称明确提及北航，按本次复核计入校内，立项单位暂缺。';
    case 'range-unit':return '台账仅列起止两日，参与日期在活动期内，同名同期候选与历史立项单位一致。仅推定单位，未确认具体活动。';
    case 'H':return '经复核，参与日期吻合，原活动名称与台账名称相差一个字';
    case 'G':return '同名同期项目涉及多个立项单位，无法确定具体单位';
    default:return link.method==='id'?'按官网活动 ID 确认':'明细没有活动 ID，按活动全名和参与日期唯一匹配';
  }
}
