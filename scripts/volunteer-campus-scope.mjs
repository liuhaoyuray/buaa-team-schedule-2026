import fs from 'node:fs/promises';
import path from 'node:path';
import { sharedMatches } from '../features/volunteer-monitor/shared-model.mjs';
import { writeVolunteerMonitorView } from './volunteer-monitor-view.mjs';

export function buildVolunteerCampusScope(snapshot, roster) {
  if (snapshot?.schema !== 1 || !Array.isArray(snapshot.members) ||
      !Array.isArray(roster?.records) || typeof roster.date !== 'string') {
    throw Error('Cannot prepare the current-student export scope from these inputs.');
  }
  const members = snapshot.members.map(([uid,name,age])=>({uid,name,age}));
  const students = sharedMatches(roster.records,members,snapshot.capturedAt,snapshot.links || [])
    .filter(member=>member.match==='confirmed' && member.student?.source==='current')
    .map(member=>[member.uid,member.student.id,member.student.college]);
  return {version:1,schoolDate:roster.date,snapshotAt:snapshot.capturedAt,students};
}

export async function writeVolunteerCampusScope(root, output) {
  const [snapshot,roster] = await Promise.all([
    fs.readFile(path.join(output,'snapshot.json'),'utf8').then(JSON.parse),
    fs.readFile(path.join(root,'features/students/roster.json'),'utf8').then(JSON.parse),
  ]);
  const scope = buildVolunteerCampusScope(snapshot,roster);
  await Promise.all([
    fs.writeFile(path.join(output,'campus-scope.json'),JSON.stringify(scope)+'\n'),
    writeVolunteerMonitorView(snapshot,scope,output),
  ]);
}
