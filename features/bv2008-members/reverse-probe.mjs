import {projectActivityId,projectCatalogGroup} from '../volunteer-monitor/project-catalog.mjs';
import {detailTargetQuery,formalNumber} from './detail-target.mjs';
import {detailActivityEvidence} from './detail-extras.mjs';

const probeTitle=s=>typeof s==='string'?s.normalize('NFC').trim():'';
function probeDay(s){
  const m=typeof s==='string' && /^(\d{4}-\d\d-\d\d)(?:[ T]\d\d:\d\d(?::\d\d)?)?$/.exec(s.trim());
  if(!m || !Number.isFinite(Date.parse(m[1])) || new Date(m[1]).toISOString().slice(0,10)!==m[1])return '';
  return m[1];
}
const probeHours=v=>typeof v==='number'||(typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v.trim()))?Number(v):NaN;
const probeUid=v=>typeof v==='string'?v.trim():Number.isSafeInteger(v)?String(v):'';

// A pilot only. Never assign a link based on title or list totals.
export function comparePostDays(project,history,personal,complete){
  const counts={positive:0,same:0,ambiguous:0,missing:0,conflict:0,partial:0,invalid:0};
  const days=[];
  for(const row of history){
    const hours=probeHours(row.durationHour);
    if(row.durationHour==null||row.durationHour===''||hours===0)continue;
    const day=probeDay(row.time);
    if(!day || !Number.isFinite(hours)||hours<0){counts.invalid++;continue;}
    days.push({day,hours});
  }
  counts.positive=days.length;
  const title=probeTitle(project.name);
  const candidates=personal.filter(row=>probeTitle(row.activity_name)===title);
  for(const {day,hours} of days){
    const hits=candidates.filter(r=>probeDay(r.time)===day && probeHours(r.duration_hour)===hours);
    if(hits.length>1 || days.filter(d=>d.day===day&&d.hours===hours).length>1){counts.ambiguous++;continue;}
    const evidence=hits.length?detailActivityEvidence(hits[0]):null;
    if(evidence?.activityIdIssue || (evidence?.activityId && evidence.activityId!==project.id)){counts.conflict++;continue;}
    if(!complete){counts.partial++;continue;}
    if(!hits.length){counts.missing++;continue;}
    counts.same++;
  }
  return counts;
}

function pilotList(data,key='dataList',totalKey='totalCount',size=50){
  const rows=data?.[key]??[], total=Number(data?.[totalKey]);
  if(data?.[totalKey]==null||!Number.isSafeInteger(total)||total<0||!Array.isArray(rows)||rows.length!==Math.min(total,size)){
    throw Error('官网未返回完整的首屏记录，已停止反查。');
  }
  return {rows,total};
}

export async function probePostHours(site,project,notify=()=>{}){
  const id=projectActivityId(project?.id),name=probeTitle(project?.name);
  if(!id || !name || /[*＊]/.test(name) || project.status!=='已结项' || !['own','junior'].includes(project.scope)){
    throw Error('请填写本机台账中已结项的活动 ID。');
  }
  const own=project.scope==='own';
  const orgId=own?String(site.orgId):projectActivityId(project.organizationId);
  if(!orgId || (own && project.organization!==projectCatalogGroup))throw Error('无法核实活动立项单位，已停止反查。');
  notify('核对活动、立项单位和岗位…');
  const info=(await site.request('detail',{iid:id}))?.dataMap?.details;
  if(projectActivityId(info?.iid)!==id || probeTitle(info.activityName)!==name ||
     (info.orgId!=null && projectActivityId(info.orgId)!==orgId) ||
     (!own && projectActivityId(info.orgId)!==orgId) ||
     (info.orgName && probeTitle(info.orgName)!==probeTitle(project.organization)) ||
     (!info.orgId && !info.orgName))throw Error('官网活动或单位与本机台账不一致，已停止反查。');
  const posts=[...new Set((info.activityPostList||[]).map(p=>projectActivityId(p.iid)).filter(Boolean))];
  if(!posts.length)throw Error('该活动没有返回可核实的岗位。');
  const seen=new Set(), samples=[];
  let scanned=0,numbered=0,tried=0,checkedPosts=0,unreadable=0,limited=false;
  for(const postId of posts.slice(0,2)){
    const common={activityId:id,postId,orgId};
    notify('读取第 '+(++checkedPosts)+' 个岗位'+(own?'时长名单':'下级团体时长记录')+'…');
    // The subordinate view only exposes the read-only record list. Do not use the
    // owner-only per-person calendar for a subordinate activity.
    const {rows,total}=pilotList(await site.request(own?'timing':'zoneRecords',{...common,pageNo:1,pageSize:50}));
    if(!own && total>rows.length)limited=true;
    scanned+=rows.length;
    const groups=new Map();
    for(const row of rows){
      if((row.activityId!=null&&projectActivityId(row.activityId)!==id) ||
         (row.postId!=null&&projectActivityId(row.postId)!==postId))throw Error('官网返回的活动或岗位不一致，已停止。');
      if(probeHours(row.activityTime)===0)continue;
      const q=detailTargetQuery({id:row.userNumber});
      if(!q||(row.uid!=null&&!probeUid(row.uid))){unreadable++;continue;}
      const number=q.params.userNumber;
      if(!groups.has(number))groups.set(number,[]);
      groups.get(number).push(row);
    }
    for(const [number,entries] of groups){
      if(seen.has(number))continue;
      seen.add(number);
      numbered++;
      if(tried>=3)continue;
      notify('核对第 '+(++tried)+' 人的正式成员身份…');
      const match=pilotList(await site.request('formal',{userNumber:number,pageNo:1,pageSize:50}));
      if(match.total!==1||formalNumber(match.rows[0].userNumber)!==number)continue;
      const uid=probeUid(match.rows[0].uid);
      if(!uid || entries.some(r=>r.uid!=null&&probeUid(r.uid)!==uid))continue;
      let daily;
      if(own){
        notify('读取第 '+tried+' 人的岗位逐日时长…');
        const history=await site.request('daily',{...common,uid:match.rows[0].uid});
        if(!Array.isArray(history.dataList) || (history.totalCount!=null && Number(history.totalCount)!==history.dataList.length)){
          throw Error('岗位逐日记录不完整，未作匹配。');
        }
        for(const r of history.dataList){
          if((r.uid!=null&&probeUid(r.uid)!==uid) || (r.activityId!=null&&projectActivityId(r.activityId)!==id) ||
             (r.postId!=null&&projectActivityId(r.postId)!==postId))throw Error('逐日记录归属不一致，停止反查。');
        }
        daily=history.dataList;
      }else{
        // "申请时间" is a comparison candidate only, never a confirmed service day.
        daily=entries.map(r=>({time:r.time,durationHour:r.activityTime}));
      }
      notify('核对第 '+tried+' 人的个人明细…');
      const personal=pilotList(await site.request('personal',{uid:match.rows[0].uid,pageNo:1,pageSize:50}),'userActivityList','activityCount');
      samples.push(comparePostDays(project,daily,personal.rows,personal.total===personal.rows.length));
    }
    if(tried>=3)break;
  }
  const sum=key=>samples.reduce((n,s)=>n+s[key],0);
  return [
    (own?'本级':'二级团体')+'已结项活动 · '+id+' · 已查 '+checkedPosts+' / '+posts.length+' 个岗位首页',
    '岗位首页 '+scanned+' 条，可核编号 '+numbered+' 人，编号不可用 '+unreadable+' 条。抽查 '+tried+' 人，正式成员核实 '+samples.length+' 人。',
    (own?'官网逐日正时长 ':'下级时长记录（用申请时间对照）')+sum('positive')+' 条，个人明细同名、同日、同时长唯一吻合 '+sum('same')+' 条。',
    '不吻合 '+sum('missing')+'，重复 '+sum('ambiguous')+'，编号冲突 '+sum('conflict')+'，个人明细超一页未判 '+sum('partial')+'，格式异常 '+sum('invalid')+'。',
    limited?'仅对照岗位首页，跨页重复未核实。':'',
    !scanned?'官网岗位首页没有记录。':!numbered?'首页没有可读编号或有时长的成员。':!samples.length?'未能唯一对应本团体正式成员。':
    sum('same')?(own?'本次样本可反查。仅作验证，未绑定活动 ID。':'样本日期吻合，申请时间仍需核实，未绑定活动 ID。'):'本次没有足够证据确认匹配。'
  ].filter(Boolean).join('\n');
}
