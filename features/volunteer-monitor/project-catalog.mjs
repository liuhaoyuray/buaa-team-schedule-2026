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
    const comparable = row=>JSON.stringify(Object.fromEntries(Object.entries(row).filter(([key])=>key!=='observedAt')));
    if (before && comparable(before)===comparable(merged)) continue;
    existing.set(project.id,merged);
    changed++;
  }
  const publishedAt = new Date(Math.max(+now,(Date.parse(previous?.publishedAt) || 0)+1)).toISOString();
  return {changed, catalog:{version:1,publishedAt,projects:[...existing.values()]}};
}
