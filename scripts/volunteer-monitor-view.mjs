import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { dayKey } from '../features/volunteer-monitor/shared-model.mjs';

export async function writeVolunteerMonitorView(snapshot, scope, output, protection) {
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
  const base = path.join(output,'records');
  await fs.mkdir(base,{recursive:true});
  const names = new Map();
  for (const [key,rows] of chunks) {
    const json = JSON.stringify(rows)+'\n';
    const hash = createHash('sha256').update(json).digest('hex').slice(0,16);
    const name = key+'-'+hash+'.bin';
    await fs.writeFile(path.join(base,name),protection.encode('records/'+name,rows));
    names.set(key,name);
  }
  const indexPath = path.join(output,'directory.bin');
  const previous = await fs.readFile(indexPath).then(bytes=>protection.decode('directory.bin',bytes)).catch(error=>{
    if (error.code === 'ENOENT') return null;
    throw error;
  });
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
  await fs.writeFile(indexPath,protection.encode('directory.bin',index));
  // Keep the previous release available for tabs that already loaded its index.
  const retained = new Set([...activeFiles,...previousFiles]);
  for (const name of await fs.readdir(base)) {
    if (/^[0-9a-f]-[0-9a-f]{16}\.bin$/.test(name) && !retained.has(name)) await fs.unlink(path.join(base,name));
  }
}
