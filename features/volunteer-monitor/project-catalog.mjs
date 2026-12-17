export const projectCatalogFile = 'project-catalog.bin';
export const projectCatalogKind = 'volunteer-project-catalog';
export const projectCatalogGroup = '北京航空航天大学志愿者联合会';
export const officialActivityPath = '/#/projectActivityManage/juniorActivityReview/activitiesDetail?activityId=';

export function projectActivityId(value) {
  if (typeof value==='number' && !Number.isSafeInteger(value)) return '';
  const text = String(value ?? '').trim();
  return /^\d{5,24}$/.test(text) ? text : '';
}
export function projectActivityIdFromUrl(value) {
  if (typeof value!=='string' || !value) return '';
  try {
    const url = new URL(value,'https://www.bv2008.cn/');
    if (url.protocol!=='https:' || !['www.bv2008.cn','bv2008.cn','test1.bv2008.cn'].includes(url.hostname)) return '';
    const [route,query] = url.hash.split('?');
    return /^#\/projectActivityManage\//.test(route) ? projectActivityId(new URLSearchParams(query).get('activityId')) : '';
  } catch { return ''; }
}

export function cleanProjectText(value,limit = 220) {
  return typeof value==='string' ? value.split(/\r?\n/)
    .filter(line=>!/(?:免审密码|报名密码|打卡密码|访问令牌|身份证号码|证件号码|token\s*[=:])/i.test(line))
    .map(line=>line.replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g,'[电话已省略]')
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[邮箱已省略]').trim())
    .filter(Boolean).join('\n').slice(0,limit) : '';
}

// Dates stay in the Beijing calendar. A single date has no implied clock time.
function serviceStamp(value) {
  if (typeof value!=='string') return '';
  const m=value.trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if(!m)return '';
  const pad=v=>v.padStart(2,'0');
  const day=m[1]+'-'+pad(m[2])+'-'+pad(m[3]);
  const date=new Date(day+'T00:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day)return '';
  if(!m[4])return day;
  if(+m[4]>23||+m[5]>59||+m[6]>59)return '';
  return day+' '+pad(m[4])+':'+m[5]+(m[6]?':'+m[6]:'');
}

export function projectPeriod(raw) {
  const text=String(raw?.serviceTime||'').trim();
  const parts=text.replace(/^起\s*[:：]\s*/,'').split(/\s*(?:至|到|[~～—]|止\s*[:：]|\s+-\s+)\s*/);
  const list=parts.length===1?text.split(/[,，、;；\n]/).map(serviceStamp):[];
  const dates=list.length && list.every(Boolean)?[...new Set(list)].sort():[];
  const first=serviceStamp(raw?.serviceStart), last=serviceStamp(raw?.serviceEnd);
  const start=first || (parts.length===2?serviceStamp(parts[0]):dates[0]);
  const end=last || (parts.length===2?serviceStamp(parts[1]):dates[dates.length-1]);
  const period={};
  if(start && end && (start.slice(0,10)>end.slice(0,10) || (start.length>10 && end.length>10 && start>end))) return period;
  if(start)period.serviceStart=start;
  if(end)period.serviceEnd=end;
  if(dates.length>1)period.serviceDates=dates.map(t=>t.slice(0,10));
  return period;
}

// Two listed endpoints alone are not evidence of continuous service or a verified schedule.
export function projectDateKind(raw,period=projectPeriod(raw)){
  if(raw?.serviceDateKind==='schedule' && period.serviceDates?.length)return 'schedule';
  if(period.serviceDates?.length===2 && period.serviceDates[0]===period.serviceStart?.slice(0,10) &&
     period.serviceDates[1]===period.serviceEnd?.slice(0,10))return 'endpoints';
  return '';
}

export function projectRegistration(raw){
  const result={};
  const start=serviceStamp(raw?.registrationStart);
  const end=serviceStamp(raw?.registrationEnd);
  if(start)result.registrationStart=start;
  if(end)result.registrationEnd=end;
  return result;
}

// IDs on the source record are authoritative. A date match is display-only.
export function projectResolver(projects){
  const ids=new Map(),names=new Map();
  const norm=s=>String(s??'').normalize('NFC').trim();
  for(const item of projects){
    const id=projectActivityId(item.id);
    if(!id||!item.organization)continue;
    const p={...item,...projectPeriod(item),id};
    ids.set(id,p);
    const name=norm(item.name);
    if(!name||/[*＊●•]/.test(name))continue;
    if(!names.has(name))names.set(name,[]);
    names.get(name).push(p);
  }
  const link=(p,method)=>({id:p.id,organization:p.organization,serviceStart:p.serviceStart,serviceEnd:p.serviceEnd,method});
  return (id,name,date)=>{
    if(id){
      const p=ids.get(projectActivityId(id));
      return p?link(p,'id'):null;
    }
    const rows=names.get(norm(name));
    if(!rows)return null;
    const day=serviceStamp(date).slice(0,10);
    if(!day)return null;
    let hit;
    for(const p of rows){
      if(!p.serviceStart||!p.serviceEnd)return null;
      if(day<p.serviceStart.slice(0,10)||day>p.serviceEnd.slice(0,10))continue;
      if(p.serviceDates && !p.serviceDates.includes(day))continue;
      if(hit)return null;
      hit=p;
    }
    return hit?link(hit,'name-date'):null;
  };
}

export function normalizeCatalogProject(raw) {
  const id = projectActivityId(raw?.id);
  const name = cleanProjectText(raw?.name);
  const organization = cleanProjectText(raw?.organization);
  const status = ['运行中','已结项','待审批'].includes(raw?.status) ? raw.status : '';
  const scope = ['own','junior'].includes(raw?.scope) ? raw.scope : '';
  if (!id || !name || !organization || /[*＊●•]{2,}/.test(organization) || !status || !scope) return null;
  const project = {id,name,organization,status,scope};
  for (const [field,limit] of Object.entries({
    projectName:220, subprojectName:220, region:120, location:220, serviceTime:800, category:180, beneficiaries:180, description:3000,
  })) {
    const value = cleanProjectText(raw[field],limit);
    if (value && !/^[-—*＊·\s]+$/.test(value)) project[field] = value;
  }
  const period=projectPeriod({...raw,serviceTime:project.serviceTime});
  const {serviceStart,serviceEnd}=period;
  const kind=projectDateKind(raw,period);
  if(kind)project.serviceDateKind=kind;
  if(serviceStart)project.serviceStart=serviceStart;
  if(serviceEnd)project.serviceEnd=serviceEnd;
  Object.assign(project,projectRegistration(raw));
  const organizationId = projectActivityId(raw.organizationId);
  if (organizationId) project.organizationId = organizationId;
  if (Date.parse(raw.observedAt)>0) project.observedAt = new Date(raw.observedAt).toISOString();
  return project;
}

export function mergeProjectCatalog(previous,batch,now = new Date()) {
  if (batch?.kind!==projectCatalogKind || batch.group!==projectCatalogGroup ||
      !Array.isArray(batch.projects) ||
      previous && (previous.version!==1 || !Array.isArray(previous.projects))) throw Error('活动台账格式异常。');
  const existing = new Map((previous?.projects || []).map(project=>[project.id,project]));
  let changed = 0;
  const seen = new Set();
  for (const raw of batch.projects) {
    const project = normalizeCatalogProject(raw);
    if (!project || seen.has(project.id)) continue;
    seen.add(project.id);
    const before = existing.get(project.id);
    if (before && project.observedAt && before.observedAt && project.observedAt<before.observedAt) continue;
    const merged = {...before,...project};
    if(project.serviceTime && project.serviceTime!==before?.serviceTime){
      delete merged.serviceDates;
      if(!project.serviceDateKind)delete merged.serviceDateKind;
    }else if(before?.serviceDateKind==='schedule' && project.serviceTime===before.serviceTime){
      merged.serviceDateKind='schedule';
    }
    if(project.serviceTime && project.serviceTime!==before?.serviceTime && (project.serviceStart||project.serviceEnd)){
      for(const key of ['serviceStart','serviceEnd'])if(!project[key])delete merged[key];
    }
    const comparable = row=>JSON.stringify(Object.fromEntries(Object.entries(row).filter(([key])=>key!=='observedAt')));
    if (before && comparable(before)===comparable(merged)) continue;
    existing.set(project.id,merged);
    changed++;
  }
  const publishedAt = new Date(Math.max(+now,(Date.parse(previous?.publishedAt) || 0)+1)).toISOString();
  return {changed, catalog:{version:1,publishedAt,projects:[...existing.values()],
    ...(previous?.reviews?.length?{reviews:previous.reviews}:{})}};
}
