import {dayKey} from './shared-model.mjs';

export async function planVolunteerMonitorView(snapshot, scope, previous, digest) {
  const source = new Map(snapshot.members.map(([uid,name,_age,_checkedAt,records])=>[uid,{name,records}]));
  const matched = scope.students.map(([uid,id,college])=>({...source.get(uid),uid,id,college}))
    .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN') || a.id.localeCompare(b.id));
  const chunks = new Map();
  const years = new Set();
  const students = [];
  for (const member of matched) {
    const key = member.uid[0];
    if (!chunks.has(key)) chunks.set(key,[]);
    chunks.get(key).push([member.uid,member.records]);
    let hours = 0;
    for (const row of member.records) {
      hours += row[2];
      const date = dayKey(row[1]);
      if (date) years.add(Number(date.slice(0,4)));
    }
    students.push([member.uid,member.name,member.id,member.college,member.records.length,hours]);
  }
  const ids = new Set(students.map(row=>row[0]));
  const names = new Map();
  const records = new Map();
  for (const [key,rows] of chunks) {
    const hash = await digest(JSON.stringify(rows)+'\n');
    const name = key+'-'+hash.slice(0,16)+'.bin';
    names.set(key,name);
    records.set(name,rows);
  }
  const chunksUnchanged = previous &&
    names.size === Object.keys(previous.chunks).length &&
    [...names].every(([key,name])=>previous.chunks[key]===name);
  const lastRelease = chunksUnchanged ? previous.previousFiles || [] : Object.values(previous?.chunks || {});
  const activeFiles = new Set(names.values());
  const previousFiles = lastRelease.filter(name=>!activeFiles.has(name));
  const index = {
    version:1,capturedAt:snapshot.capturedAt,schoolDate:scope.schoolDate,students,years:[...years],
    chunks:Object.fromEntries(names),previousFiles,changes:snapshot.changes.filter(row=>ids.has(row[0])),
  };
  return {index, records};
}
