import { sharedMatches } from './shared-model.mjs?v=3';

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
