import {dayKey} from './shared-model.mjs';
import {buildStudentIndex} from '../students/directory-model.mjs';

export function monitorChunkNames(index) {
  return [...Object.values(index?.chunks || {}),...Object.values(index?.unlinkedChunks || {})];
}

export async function planVolunteerMonitorView(snapshot, scope, previous, digest, {roster,departments=[],graduateProfiles={}}={}) {
  const matched = new Map(scope.students.map(([uid,id,college])=>[uid,{id,college}]));
  const ids = new Set(scope.students.map(row=>row[1]));
  const profiles = roster ? buildStudentIndex({
    records:roster.records.filter(row=>ids.has(row[0])),profiles:roster.profiles,
  },departments,graduateProfiles) : [];
  const order = new Map(profiles.map(({id},index)=>[id,index]));
  const sourceNames = new Map(snapshot.members.map(([uid,name])=>[uid,name]));
  const byName = (uidA,uidB)=>sourceNames.get(uidA).localeCompare(sourceNames.get(uidB),'zh-CN') ||
    (matched.get(uidA)?.id || uidA).localeCompare(matched.get(uidB)?.id || uidB);
  const sorted = [...snapshot.members].sort(([uidA],[uidB])=>{
    const idA = matched.get(uidA)?.id;
    const idB = matched.get(uidB)?.id;
    return (order.get(idA) ?? Infinity)-(order.get(idB) ?? Infinity) ||
      byName(uidA,uidB);
  });
  const chunks = new Map();
  const years = new Set();
  const students = [], unlinked = [], metadata = {};
  for (const [uid,name,age,checkedAt,rows,info] of sorted) {
    const student = matched.get(uid);
    const key = (student ? '' : 'u')+uid[0];
    if (!chunks.has(key)) chunks.set(key,[]);
    chunks.get(key).push([uid,rows]);
    let hours = 0;
    for (const row of rows) {
      hours += row[2];
      const date = dayKey(row[1]);
      if (student && date) years.add(Number(date.slice(0,4)));
    }
    metadata[uid] = {...info,age,checkedAt};
    if (student) students.push([uid,name,student.id,student.college,rows.length,hours]);
    else unlinked.push([uid,name,rows.length,hours]);
  }
  const names = new Map();
  const records = new Map();
  for (const [key,rows] of chunks) {
    rows.sort(([uidA],[uidB])=>byName(uidA,uidB));
    const hash = await digest(JSON.stringify(rows)+'\n');
    const name = key+'-'+hash.slice(0,16)+'.bin';
    names.set(key,name);
    records.set(name,rows);
  }
  const activeFiles = new Set(names.values());
  const previousNames = monitorChunkNames(previous);
  const existingChunksRetained = previous && previousNames.every(name=>activeFiles.has(name));
  const lastRelease = existingChunksRetained ? previous.previousFiles || [] : previousNames;
  const previousFiles = lastRelease.filter(name=>!activeFiles.has(name));
  const index = {
    version:1,capturedAt:snapshot.capturedAt,schoolDate:scope.schoolDate,students,unlinked,metadata,profiles,years:[...years],
    chunks:Object.fromEntries([...names].filter(([key])=>key.length===1)),
    unlinkedChunks:Object.fromEntries([...names].filter(([key])=>key.length===2)),
    previousFiles,changes:snapshot.changes.filter(row=>matched.has(row[0])),
  };
  return {index, records};
}
