import {studentSiteMatches} from '../students/site-scope.mjs?v=1';
import { buildVolunteerCampusScope, verifiedAgeOwners, volunteerNumberKey as numberKey } from './campus-scope.mjs?v=5';
import {ageConflict, chinaDate, dayKey, sharedChanges} from './shared-model.mjs?v=3';
import {projectActivityId} from './project-catalog.mjs?v=1';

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

function volunteerProfile(raw, prior = {}, fresh = false) {
  const number = /^[A-Za-z0-9-]{1,30}$/.test(raw?.number || '') ? raw.number : '';
  const profile = {...prior};
  if (number && !profile.number) profile.number = number;
  for (const field of ['joinedAt','gender','groupHours']) {
    const value = raw?.[field];
    if ((typeof value==='string' || Number.isFinite(value)) && String(value).length<=64 && value!=='' &&
        (fresh || !Object.hasOwn(profile,field))) profile[field] = value;
  }
  return profile;
}

function mergeRows(original, rows) {
  const oldByRecord = groupMonitorRows(original);
  const incoming = groupMonitorRows(rows);
  const withoutIds = new Map();
  for (const [key,group] of incoming) {
    const old = oldByRecord.get(key) || [];
    if (group.every(row=>!row[4]) && old.every(row=>row[4]===old[0][4]) &&
        (old.length<=group.length || old.every(row=>JSON.stringify(row)===JSON.stringify(old[0])))) {
      withoutIds.set(key,[...old].reverse());
    }
  }
  return rows.map(row=>{
    const key = recordKey(row);
    const old = oldByRecord.get(key) || [];
    const candidates = incoming.get(key);
    const exact = row[4] ? old.filter(item=>item[4]===row[4]) : [];
    const prior = exact.length===1 ? exact[0] :
      old.length===1 && candidates.length===1 && (!row[4] || !old[0][4]) ? old[0] :
      !row[4] ? withoutIds.get(key)?.pop() : undefined;
    if (!prior) return row;
    if (!row[4] && row[6]===undefined) return prior;
    const merged = [...row.slice(0,3),prior[3] || '',row[4] || prior[4] || '',prior[5] || ''];
    if (row[6] || prior[6]) merged.push(row[6] || prior[6]);
    return merged;
  });
}

function fillMissingNotes(original, rows) {
  if (!rows.some(row=>(typeof row[3]==='string' && row[3]) || projectActivityId(row[4]))) return original;
  const incoming = groupMonitorRows(rows.map(([title,date,hours,notes,id])=>[title,dayKey(date),hours,notes,projectActivityId(id)]));
  let updated = false;
  const groups = groupMonitorRows(original);
  const filled = original.map(row=>{
    const key = recordKey(row);
    const matches = incoming.get(key);
    if (matches?.length!==1 || groups.get(key).length!==1) return row;
    const id = row[4] || matches[0][4];
    if (row[4] && matches[0][4] && row[4]!==matches[0][4]) return row;
    const notes = row[6] || (typeof matches[0][3]==='string' ? matches[0][3].slice(0,4000) : '');
    if (id===(row[4] || '') && notes===(row[6] || '')) return row;
    updated = true;
    const merged = [row[0],row[1],row[2],row[3] || '',id,row[5] || ''];
    if (notes) merged.push(notes);
    return merged;
  });
  return updated ? filled : original;
}

export function restrictMonitorSnapshot(snapshot,roster) {
  const scope = buildVolunteerCampusScope(snapshot,roster);
  const retained = new Set(scope.students.map(([uid])=>uid));
  return {scope,snapshot:{...snapshot,
    members:snapshot.members.filter(([uid])=>retained.has(uid)),
    links:snapshot.links.filter(([uid])=>retained.has(uid)),
    changes:snapshot.changes.filter(([uid])=>retained.has(uid)),
  }};
}

export async function mergeMonitorBatch(previous, roster, batch, digest, now = new Date()) {
  if (previous?.schema !== 1 || previous.group !== publishGroup ||
      !timestamp(previous.capturedAt) || !Array.isArray(previous.links) || !Array.isArray(previous.changes) ||
      batch?.group !== publishGroup || !Array.isArray(batch.members)) {
    throw Error('当前采集批次或线上快照格式不符合本团体要求。');
  }
  const originalCount = previous.members.length;
  previous = restrictMonitorSnapshot(previous,roster).snapshot;
  const members = new Map(previous.members.map(member=>[member[0],member]));
  const links = new Map(previous.links.map(link=>[link[0],link]));
  const owned = new Set(previous.links.map(link=>link[1]));
  const school = new Map(roster.records.filter(row=>row[5]==='current' && studentSiteMatches(row[2],'bj')).map(row=>[row[0],row]));
  const knownNumbers = new Map(previous.knownNumbers || []);
  const verifiedAges = verifiedAgeOwners(previous);
  // A school-confirmed alternate name is valid only for this exact number and current owner.
  const aliases = new Map((previous.verifiedNameAliases || [])
    .filter(([number,id,alias])=>alias && knownNumbers.get(number)===id && school.has(id))
    .map(([number,id,alias])=>[number,{id,alias:nameKey(alias)}]));
  const proposed = new Map(), changed = new Set(), seen = new Set(), rejected = new Set();
  const changes = [...previous.changes];
  const capturedAt = new Date(Math.max(+now,Date.parse(previous.capturedAt)+1)).toISOString();
  let latest = timestamp(previous.latest) ? previous.latest : previous.capturedAt;
  const stats = {updated:0, skipped:0, stale:0, invalid:batch.unverified || 0, removed:originalCount-previous.members.length};
  const seenAt = Number(chinaDate(capturedAt).slice(0,4));
  for (const entry of batch.members) {
    const [sourceId,submittedName,checkedAt,records,raw] = Array.isArray(entry) ? entry : [];
    if (typeof sourceId!=='string' || !sourceId.trim() || sourceId.length>160 ||
        typeof submittedName!=='string' || submittedName.length>128 ||
        !timestamp(checkedAt) || !Array.isArray(records) || records.some(row=>
          !Array.isArray(row) || typeof row[0]!=='string' || row[0].length>1000 ||
          !dayKey(row[1]) || !Number.isFinite(row[2]) || row[2]<0)) {
      stats.invalid++;
      continue;
    }
    const key = (await digest('buaa-published-hours\u0000'+sourceId)).slice(0,24);
    if (seen.has(key)) continue;
    seen.add(key);
    const prior = members.get(key);
    const fresh = !prior || Date.parse(checkedAt)>Date.parse(prior[3]);
    const submitted = /^[^*＊✱×•●]+$/.test(submittedName) ? submittedName.trim() : '';
    const alternate = aliases.get(numberKey(raw?.number));
    const cleanName = alternate && submitted && nameKey(submitted)===alternate.alias
      ? school.get(alternate.id)[1] : submitted;
    const name = fresh ? cleanName || prior?.[1] || '' : prior[1] || cleanName;
    const incomingAge = Number(raw?.age);
    const age = (fresh || prior[2]==null) && Number.isInteger(incomingAge) && incomingAge>=10 && incomingAge<=120
      ? incomingAge : prior?.[2] ?? null;
    const profile = volunteerProfile(raw,prior?.[5],fresh);
    const number = numberKey(profile.number);
    const existing = school.get(links.get(key)?.[1]);
    if (existing && ((cleanName && nameKey(cleanName)!==nameKey(existing[1])) ||
        (raw?.number && prior?.[5]?.number && numberKey(raw.number)!==numberKey(prior[5].number)) ||
        (raw?.studentId && raw.studentId!==existing[0]) ||
        (verifiedAges.get(number)!==existing[0] && ageConflict(age,{year:existing[3],stage:existing[4]},seenAt)))) {
      rejected.add(key);
      continue;
    }
    let rows = prior?.[4] || [];
    if (fresh) {
      const present = records.map(([title,date,hours,notes,id])=>{
        const row = [title,dayKey(date),hours,'',projectActivityId(id),''];
        if (typeof notes==='string' && notes) row.push(notes.slice(0,4000));
        return row;
      });
      rows = mergeRows(rows,present);
      changes.push(...sharedChanges(prior?.[4] || [],rows,key,checkedAt));
    } else if (Date.parse(checkedAt)===Date.parse(prior[3])) rows = fillMissingNotes(rows,records);
    const member = [key,name,age,fresh ? checkedAt : prior[3],rows];
    if (Object.keys(profile).length) member.push(profile);
    if (fresh || rows!==prior[4] || name!==prior[1] || age!==prior[2] || JSON.stringify(profile)!==JSON.stringify(prior[5] || {})) {
      members.set(key,member);
      changed.add(key);
    }
    const knownStudentId = knownNumbers.get(number);
    const reportedStudentId = raw?.studentId;
    const student = school.get(knownStudentId || reportedStudentId);
    const verifiedName = name || (knownStudentId ? student?.[1] : '');
    const method = knownStudentId ? 'roster-number' : raw?.identityMethod || 'roster-number';
    if (student && number && numberKey(raw?.number)===number && !links.has(key) &&
        !(knownStudentId && reportedStudentId && knownStudentId!==reportedStudentId) &&
        (method==='roster-number' || method==='roster-contact') &&
        !owned.has(student[0]) && (knownStudentId && !cleanName || nameKey(cleanName)===nameKey(verifiedName)) &&
        nameKey(verifiedName)===nameKey(student[1]) &&
        (verifiedAges.get(number)===student[0] || !ageConflict(age,{year:student[3],stage:student[4]},seenAt))) {
      if (!proposed.has(student[0])) proposed.set(student[0],[]);
      proposed.get(student[0]).push([key,method,number,verifiedName]);
    }
  }
  const numberCounts = new Map();
  for (const row of members.values()) {
    const number = numberKey(row[5]?.number);
    if (number) numberCounts.set(number,(numberCounts.get(number) || 0)+1);
  }
  for (const [id,claims] of proposed) {
    if (claims.length!==1) continue;
    const [[key,method,number,verifiedName]] = claims;
    if (numberCounts.get(number)!==1) continue;
    const member = members.get(key);
    if (!member[1]) {
      const updatedName = [...member];
      updatedName[1] = verifiedName;
      members.set(key,updatedName);
    }
    links.set(key,[key,id,method]);
    changed.add(key);
  }
  const cutoff = Date.parse(capturedAt)-30*86400000;
  const {snapshot,scope} = restrictMonitorSnapshot({...previous,capturedAt,
    members:[...members.values()],links:[...links.values()],changes},roster);
  for (const row of snapshot.members) if (Date.parse(row[3])>Date.parse(latest)) latest = row[3];
  snapshot.latest = latest;
  snapshot.changes = snapshot.changes.filter(row=>Date.parse(row[4])>=cutoff)
    .sort((a,b)=>b[4].localeCompare(a[4])).slice(0,1500);
  const eligible = new Set(scope.students.map(([uid])=>uid));
  const accepted = [...seen].filter(uid=>eligible.has(uid) && !rejected.has(uid));
  stats.updated = accepted.filter(uid=>changed.has(uid)).length;
  stats.stale = accepted.length-stats.updated;
  stats.skipped = seen.size-accepted.length;
  return {snapshot,scope,stats};
}
