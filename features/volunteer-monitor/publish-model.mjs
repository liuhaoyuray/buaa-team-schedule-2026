import { buildVolunteerCampusScope } from './campus-scope.mjs';
import { dayKey, sharedChanges } from './shared-model.mjs';

export const publishGroup = '北京航空航天大学志愿者联合会';
const nameKey = name => String(name ?? '').normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]+/g,'');
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const recordKey = row => JSON.stringify(row.slice(0,3));

function groupMonitorRows(records) {
  const groups = new Map();
  for (const row of records) {
    const key = recordKey(row);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  return groups;
}

export async function mergeMonitorBatch(previous, roster, batch, digest, now = new Date()) {
  if (previous?.schema !== 1 || previous.group !== publishGroup ||
      !timestamp(previous.capturedAt) || !Array.isArray(previous.links) || !Array.isArray(previous.changes) ||
      batch?.group !== publishGroup || !Array.isArray(batch.members)) {
    throw Error('当前采集批次或线上快照格式不符合本团体要求。');
  }
  const eligible = new Set(buildVolunteerCampusScope(previous,roster).students.map(([uid])=>uid));
  const members = new Map(previous.members.map(member=>[member[0],member]));
  const changes = [...previous.changes];
  const capturedAt = new Date(Math.max(+now,Date.parse(previous.capturedAt)+1)).toISOString();
  let latest = timestamp(previous.latest) ? previous.latest : previous.capturedAt;
  const stats = {updated:0, unlinked:0, stale:0, invalid:batch.unverified || 0};
  for (const [sourceId,name,checkedAt,records] of batch.members) {
    const key = (await digest('buaa-published-hours\u0000'+sourceId)).slice(0,24);
    const prior = members.get(key);
    if (!prior || !eligible.has(key) || nameKey(name) !== nameKey(prior[1])) {
      stats.unlinked++;
      continue;
    }
    if (!timestamp(checkedAt) || !Array.isArray(records) || records.some(row=>
      !Array.isArray(row) || typeof row[0] !== 'string' || row[0].length > 1000 ||
      !dayKey(row[1]) || !Number.isFinite(row[2]) || row[2] < 0)) {
      stats.invalid++;
      continue;
    }
    if (Date.parse(checkedAt) <= Date.parse(prior[3])) {
      stats.stale++;
      continue;
    }
    const present = records.map(([title,date,hours])=>[title,dayKey(date),hours,'','','']);
    const oldByRecord = groupMonitorRows(prior[4]);
    const available = new Map();
    for (const [id,rows] of groupMonitorRows(present)) {
      const old = oldByRecord.get(id) || [];
      // With fewer indistinguishable rows, there is no basis for choosing which activity ID survived.
      if (old.length <= rows.length || old.every(row=>JSON.stringify(row)===JSON.stringify(old[0]))) {
        available.set(id,[...old].reverse());
      }
    }
    const ordered = present.map(row=>available.get(recordKey(row))?.pop() || row);
    changes.push(...sharedChanges(prior[4],ordered,key,checkedAt));
    members.set(key,[key,prior[1],prior[2],checkedAt,ordered]);
    if (Date.parse(checkedAt) > Date.parse(latest)) latest = checkedAt;
    stats.updated++;
  }
  const cutoff = Date.parse(capturedAt)-30*86400000;
  const snapshot = {...previous,capturedAt,latest,members:[...members.values()],
    changes:changes.filter(row=>members.has(row[0]) && Date.parse(row[4]) >= cutoff)
      .sort((a,b)=>b[4].localeCompare(a[4])).slice(0,1500)};
  return {snapshot,stats};
}
