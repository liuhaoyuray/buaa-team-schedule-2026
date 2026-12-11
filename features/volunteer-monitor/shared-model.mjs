import {matchStudents, volunteerChanges} from './model.mjs';

const dateOptions = {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'};
export const chinaDate = input =>
  new Intl.DateTimeFormat('sv-SE', dateOptions).format(new Date(input || Date.now()));

export function dayKey(text) {
  const match = String(text ?? '').match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:\D|$)/);
  if (!match) return '';
  const [, year, month, day] = match;
  const date = [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
  const value = new Date(date + 'T00:00:00Z');
  return Number.isFinite(value.getTime()) && value.toISOString().startsWith(date) ? date : '';
}

export function ageConflict(age, student, observationYear) {
  if (typeof age !== 'number' || !Number.isInteger(age) || !student || student.stage !== '本科生') return null;
  const estimate = age - (observationYear - student.year);
  if (estimate < 16 || estimate > 21) {
    return {estimate, reason: '平台年龄与该本科入学年级不符，需核对身份'};
  }
  return null;
}

const identityMethods = new Set(['cup-number','cup-college','campus-account','auto-age-sex','auto-age','roster-number','roster-contact']);

export function sharedMatches(school, members, snapshotAsOf, links = []) {
  const official = new Map(links.filter(([,sid,method]) => typeof sid === 'string' && identityMethods.has(method))
    .map(([uid,sid,method]) => [uid,{sid,method}]));
  const verified = Object.fromEntries([...official].map(([uid,{sid}]) => [uid,sid]));
  const year = Number(chinaDate(snapshotAsOf).slice(0, 4));
  return matchStudents(school, members, verified).map(member => {
    const conflicts = member.candidates.flatMap(student => {
      const issue = ageConflict(member.age, student, year);
      return issue ? [{...student, ...issue}] : [];
    });
    const candidateIssue = ageConflict(member.age, member.student, year);
    if (candidateIssue || (member.match === 'ambiguous' && conflicts.length && conflicts.length === member.candidates.length)) {
      return {...member, student: undefined, match:'age-conflict', conflicts};
    }
    const identity = official.get(member.uid);
    const identityMethod = member.match === 'confirmed' && identity?.sid === member.student?.id ? identity.method : undefined;
    return {...member, conflicts, identityMethod};
  });
}

const normalTitle = text => String(text ?? '').normalize('NFKC').replace(/[\s\u200b\u200c\ufeff]+/g, '');
const round = value => Math.round(value * 1000000) / 1000000;

export function sharedRecord(row) {
  const [name, date, hours, recordingGroup = '', activityId = '', publisher = '', notes = ''] = row;
  return {name, date, hours, recordingGroup, activityId, publisher, ...(notes ? {notes} : {})};
}

export function recordRange(row, range) {
  const date = row.normalizedDate ?? dayKey(row.date);
  return Boolean(date && date >= range.start && date <= range.end);
}

export const defaultMonitorLimits = Object.freeze({activity:50,day:10});

export function ageFromSchoolBirthDate(value, today = chinaDate()) {
  const birth = dayKey(value);
  if (!birth || birth>today) return null;
  return Number(today.slice(0,4))-Number(birth.slice(0,4)) -
    Number(today.slice(5)<birth.slice(5));
}

export function sharedFindings(records, range, kind, limit = defaultMonitorLimits[kind]) {
  const findings = new Map();
  for (const row of records) {
    if (!recordRange(row, range) || !Number.isFinite(row.hours)) continue;
    const label = kind === 'activity' ? row.name : (row.normalizedDate ?? dayKey(row.date));
    const key = kind === 'activity'
      ? row.activityId ? 'id/' + row.activityId : 'title/' + normalTitle(row.name)
      : label;
    if (!label || key === 'title/') continue;
    const item = findings.get(key) || {label, hours:0, records:[], idsKnown:Boolean(row.activityId)};
    item.hours += row.hours;
    item.records.push(row);
    findings.set(key, item);
  }
  return [...findings.values()].flatMap(hit => {
    const hours = round(hit.hours);
    if (hours <= limit) return [];
    const area = key => [...new Set(hit.records.map(row => row[key]).filter(Boolean))];
    return [{...hit,hours,recordingGroups:area('recordingGroup'),publishers:area('publisher'),
      unknownRecording:hit.records.filter(row => !row.recordingGroup).length}];
  });
}

export function sharedChanges(before, after, uid, observedAt) {
  return volunteerChanges(
    {uid, records:before.map(sharedRecord)},
    {uid, records:after.map(sharedRecord)},
    observedAt
  ).map(row => [uid,row.name,row.date,row.hours,row.seenAt,row.type,row.count]);
}
