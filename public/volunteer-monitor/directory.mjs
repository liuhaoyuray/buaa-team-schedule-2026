import {buildStudentIndex, volunteerNumberLabel} from '../students/directory-model.mjs?v=8';

export function summarizeMonitorStudents(students) {
  let registered = 0, unregistered = 0, unconfirmed = 0, collected = 0, hours = 0;
  for (const {uid,profile,hours:studentHours} of students) {
    if (profile.volunteerNumber) registered++;
    else if (profile.volunteerCheckedAt) unregistered++;
    else if (profile.volunteerUnconfirmed) unconfirmed++;
    if (!uid) continue;
    collected++;
    if (Number.isFinite(studentHours)) hours += studentHours;
  }
  return {total:students.length,registered,unregistered,unconfirmed,collected,hours,average:collected ? hours/collected : null};
}

export function buildMonitorDirectory(roster, departments, graduateProfiles, volunteerStatus, source) {
  const profiles = buildStudentIndex({
    records:roster.records.filter(row=>row[5]==='current'),
    profiles:roster.profiles,
  },departments,graduateProfiles,volunteerStatus);
  const recordsByStudent = new Map();
  const volunteerCounts = new Map();
  for (const [uid,,id,,count,hours] of source.students) {
    recordsByStudent.set(id,recordsByStudent.has(id) ? null : {uid,count,hours});
    volunteerCounts.set(uid,(volunteerCounts.get(uid) || 0)+1);
  }
  const students = profiles.map(profile=>{
    const linked = recordsByStudent.get(profile.id);
    const records = linked && volunteerCounts.get(linked.uid)===1 ? linked : undefined;
    const info = records ? source.metadata?.[records.uid] : undefined;
    // A member export has no activity dates. Keep its totals out of the detail index.
    const failed = !recordsByStudent.has(profile.id) && source.failedDetails?.[profile.id];
    return {
      ...records,info,profile,
      ...(failed && failed.number && failed.number===profile.volunteerNumber ? {failedDetails:failed} : {}),
      name:profile.name,student:{id:profile.id,college:profile.college},
      volunteerLabel:volunteerStatus ? volunteerNumberLabel(profile) : info?.number || '',
    };
  });
  return {students,byVolunteer:new Map(students.filter(row=>row.uid).map(row=>[row.uid,row]))};
}
