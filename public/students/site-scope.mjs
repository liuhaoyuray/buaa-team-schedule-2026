// The roster has no physical campus field. Only these four current units are out of BV2008 scope.
export const hangzhouUnits = new Set(["杭州国际创新研究院","杭州北航国际创新研究院","中法航空学院","中法未来科技学院","中西智能学院"]);
export function studentSiteMatches(college,site) {
  if (!site || site==='all') return true;
  const hz=hangzhouUnits.has(String(college??'').normalize('NFKC').trim().replace(/^\d+\s*[·、.\-]?\s*/u,''));
  return site==='hz' ? hz : site==='bj' && !hz;
}
export const siteLabel = site => site==='bj' ? '北京' : site==='hz' ? '杭州' : '全校';
