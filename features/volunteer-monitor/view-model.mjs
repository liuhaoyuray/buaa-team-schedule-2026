import {dayKey} from './shared-model.mjs';
import {buildStudentIndex} from '../students/directory-model.mjs';
import {planYearlyFindings,yearlyFindingFiles} from './findings-model.mjs?v=1';
import {buildAnnualDashboard} from './annual-model.mjs?v=1';

export function monitorChunkNames(index) {
  return [...Object.values(index?.chunks || {}),...Object.values(index?.unlinkedChunks || {})];
}

export async function planVolunteerMonitorView(snapshot, scope, previous, digest, {roster,departments=[],registration}={}) {
  const matched = new Map(scope.students.map(([uid,id,college])=>[uid,{id,college}]));
  const ids = new Set(scope.students.map(row=>row[1]));
  const profiles = roster ? buildStudentIndex({
    records:roster.records.filter(row=>ids.has(row[0])),
  },departments) : [];
  const order = new Map(profiles.map(({id},index)=>[id,index]));
  const members = snapshot.members.filter(([uid])=>matched.has(uid));
  const sourceNames = new Map(members.map(([uid,name])=>[uid,name]));
  const byName = (uidA,uidB)=>sourceNames.get(uidA).localeCompare(sourceNames.get(uidB),'zh-CN') ||
    (matched.get(uidA)?.id || uidA).localeCompare(matched.get(uidB)?.id || uidB);
  const sorted = members.sort(([uidA],[uidB])=>{
    const idA = matched.get(uidA)?.id;
    const idB = matched.get(uidB)?.id;
    return (order.get(idA) ?? Infinity)-(order.get(idB) ?? Infinity) ||
      byName(uidA,uidB);
  });
  const chunks = new Map();
  const years = new Set();
  const students = [], metadata = {};
  for (const [uid,,,checkedAt,rows,info] of sorted) {
    const student = matched.get(uid);
    const key = uid[0];
    if (!chunks.has(key)) chunks.set(key,[]);
    chunks.get(key).push([uid,rows]);
    let hours = 0;
    for (const row of rows) {
      hours += row[2];
      const date = dayKey(row[1]);
      if (date) years.add(Number(date.slice(0,4)));
    }
    metadata[uid] = {number:info?.number,gender:info?.gender,checkedAt};
    // Keep the index layout for older tabs. The school roster supplies names and colleges.
    students.push([uid,'',student.id,'',rows.length,hours]);
  }
  const names = new Map();
  const records = new Map();
  for (const [key,rows] of chunks) {
    rows.sort(([uidA],[uidB])=>byName(uidA,uidB));
    const hash = await digest('record-packs-v1\n'+JSON.stringify(rows)+'\n');
    const name = key+'-'+hash.slice(0,16)+'.bin';
    names.set(key,name);
    records.set(name,rows);
  }
  const activeFiles = new Set(names.values());
  const previousNames = Object.values(previous?.chunks || {});
  const existingChunksRetained = previous && previousNames.every(name=>activeFiles.has(name));
  const lastRelease = existingChunksRetained ? previous.previousFiles || [] : previousNames;
  const sameScope = previous?.students?.every(([uid])=>matched.has(uid));
  const previousFiles = sameScope ? lastRelease.filter(name=>!activeFiles.has(name) && !/^u[0-9a-f]-/.test(name)) : [];
  const index = {
    version:1,capturedAt:snapshot.capturedAt,schoolDate:scope.schoolDate,students,metadata,years:[...years],
    chunks:Object.fromEntries(names),
    previousFiles,recordBlocks:Object.fromEntries(Object.entries(previous?.recordBlocks || {})
      .filter(([name])=>activeFiles.has(name) || previousFiles.includes(name))),
    changes:snapshot.changes.filter(row=>matched.has(row[0])),
  };
  // Retire the fallback on successful collection or a change of account.
  if (previous?.failedDetails) {
    index.failedDetails = Object.fromEntries(Object.entries(previous.failedDetails).filter(([id,item])=>
      !ids.has(id) && (!registration || registration.numbers?.[id]===item.number)));
  }
  const packed = [...records.values()].flat();
  const {years:yearFindings,files:findings} = await planYearlyFindings(packed,matched,digest);
  index.yearFindings = yearFindings;
  const priorFindings = yearlyFindingFiles(previous);
  const keepFindings = priorFindings.every(name=>findings.has(name)) ? previous?.previousFindings || [] : priorFindings;
  index.previousFindings = sameScope ? keepFindings.filter(name=>!findings.has(name)) : [];
  const annual = roster ? buildAnnualDashboard({roster,departments,registration,index,records:packed}) : null;
  return {index, records, findings, annual};
}
