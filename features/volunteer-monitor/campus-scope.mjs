import {studentSiteMatches} from '../students/site-scope.mjs?v=1';
import { sharedMatches } from './shared-model.mjs?v=3';

export const volunteerNumberKey = value => String(value ?? '').trim().toUpperCase();

export function verifiedAgeOwners(snapshot) {
  const verified = new Set(snapshot.verifiedAgeNumbers || []);
  return new Map((snapshot.knownNumbers || []).filter(([number])=>verified.has(number)));
}

export function buildVolunteerCampusScope(snapshot, roster) {
  if (snapshot?.schema !== 1 || !Array.isArray(snapshot.members) ||
      !Array.isArray(roster?.records) || typeof roster.date !== 'string') {
    throw Error('Cannot prepare the current-student export scope from these inputs.');
  }
  const verifiedAges = verifiedAgeOwners(snapshot);
  const links = new Map((snapshot.links || []).filter(([,id,method])=>id && method==='roster-number'));
  const members = snapshot.members.map(([uid,name,age,,,profile])=>{
    const studentId = links.get(uid);
    const verified = studentId && verifiedAges.get(volunteerNumberKey(profile?.number))===studentId;
    return {uid,name,age:verified ? undefined : age};
  });
  const students = sharedMatches(roster.records,members,snapshot.capturedAt,snapshot.links || [])
    .filter(member=>member.match==='confirmed' && member.student?.source==='current' &&
      studentSiteMatches(member.student.college,'bj'))
    .map(member=>[member.uid,member.student.id,member.student.college]);
  return {version:1,schoolDate:roster.date,snapshotAt:snapshot.capturedAt,students};
}
