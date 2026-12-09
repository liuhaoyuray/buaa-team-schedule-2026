import fs from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { sharedChanges, dayKey } from '../features/volunteer-monitor/shared-model.mjs';
import { publishProtectedMonitorSnapshot, readProtectedMonitorSnapshot } from './volunteer-monitor-protection.mjs';

const [sourceFile] = process.argv.slice(2);
if (!sourceFile || process.argv.length !== 3) throw Error('Usage: node scripts/publish-volunteer-monitor.mjs INPUT.json.gz');
const root = process.cwd();
const password = process.env.VOLUNTEER_MONITOR_PASSWORD;
if (!password) throw Error('Set VOLUNTEER_MONITOR_PASSWORD in the local publishing environment.');
const raw = await fs.readFile(sourceFile);
const input = JSON.parse((raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw) : raw).toString('utf8'));
const group = '北京航空航天大学志愿者联合会';
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const count = value => Number.isSafeInteger(value) && value >= 0;
if (input.version !== 1 || input.group !== group || !timestamp(input.createdAt) ||
    !timestamp(input.latest) || !dayKey(input.rosterDate) || !count(input.groupSize) ||
    !count(input.completedGroup) || !count(input.schoolNameCandidates) ||
    input.completedGroup > input.groupSize || input.schoolNameCandidates > input.groupSize ||
    !Array.isArray(input.members) || !input.members.length || input.members.length > input.schoolNameCandidates) {
  throw Error('Invalid authorized group snapshot or coverage.');
}

const previous = await readProtectedMonitorSnapshot(root,password).catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
if (previous && (previous.schema !== 1 || previous.group !== group ||
    Date.parse(input.createdAt) < Date.parse(previous.capturedAt))) throw Error('Unexpected group or older snapshot.');
const linkMethods = new Set(['cup-number','cup-college','campus-account','auto-age-sex','auto-age','roster-number','roster-contact']);
const toKey = value => createHash('sha256').update('buaa-published-hours\u0000' + value).digest('hex').slice(0, 24);
const saneText = (value, length) => typeof value === 'string' && value.length <= length;
const before = new Map((previous?.members || []).map(member => [member[0],member]));
const after = input.completedGroup === input.groupSize ? new Map() : new Map(before);
const seen = new Set();
const changes = [...(previous?.changes || [])];
const newLinks = new Map();
if (input.links !== undefined) {
  if (!Array.isArray(input.links)) throw Error('Invalid academic identity links.');
  const usedStudentIds = new Set();
  for (const entry of input.links) {
    if (!Array.isArray(entry) || entry.length !== 3) throw Error('Invalid academic identity link.');
    const [sourceId,studentId,method] = entry;
    if (typeof sourceId !== 'string' || !sourceId.trim() || typeof studentId !== 'string' ||
        !/^(?:[0-9]{7,11}|[A-Z]{2}[A-Z0-9]{6,7})$/.test(studentId) || !linkMethods.has(method) ||
        newLinks.has(sourceId) || usedStudentIds.has(studentId)) throw Error('Invalid or repeated academic identity link.');
    newLinks.set(sourceId,[toKey(sourceId),studentId,method]);
    usedStudentIds.add(studentId);
  }
}
const links = input.completedGroup === input.groupSize && input.links !== undefined
  ? new Map() : new Map((previous?.links || []).map(link => [link[0],link]));
for (const [sourceId,name,age,checkedAt,records] of input.members) {
  if (!saneText(sourceId,160) || !sourceId.trim() || !saneText(name,128) || !name.trim() ||
      !(age === null || Number.isInteger(age) && age >= 10 && age <= 120) ||
      !timestamp(checkedAt) || !Array.isArray(records)) throw Error('Invalid member format.');
  const key = toKey(sourceId);
  if (seen.has(key)) throw Error('Duplicate member in snapshot.');
  seen.add(key);
  if (input.links !== undefined) {
    links.delete(key);
    if (newLinks.has(sourceId)) links.set(key,newLinks.get(sourceId));
  }
  const entries = records.map(([title,date,hours,recordingGroup='',activityId='',publisher='']) => {
    if (!saneText(title,1000) || !dayKey(date) || !Number.isFinite(hours) ||
        !saneText(recordingGroup,200) || !saneText(activityId,150) || !saneText(publisher,200)) {
      throw Error('Invalid record in snapshot.');
    }
    return [title,dayKey(date),hours,recordingGroup,activityId,publisher];
  });
  const old = before.get(key);
  if (old && Date.parse(checkedAt) <= Date.parse(old[3])) {
    after.set(key,old);
    continue;
  }
  if (old) changes.push(...sharedChanges(old[4],entries,key,checkedAt));
  after.set(key,[key,name,age,checkedAt,entries,...(old?.[5] ? [old[5]] : [])]);
}
for (const sourceId of newLinks.keys()) if (!seen.has(toKey(sourceId))) throw Error('Academic identity link has no source member.');
const members = [...after.values()];
const identityOwners = new Map();
for (const link of links.values()) if (after.has(link[0])) identityOwners.set(link[1],(identityOwners.get(link[1]) || 0)+1);
const publishedLinks = [...links.values()].filter(link => after.has(link[0]) && identityOwners.get(link[1]) === 1);
const cutoff = Date.parse(input.createdAt) - 30*86400000;
const recent = changes.filter(row => after.has(row[0]) && Date.parse(row[4]) >= cutoff)
  .sort((a,b) => b[4].localeCompare(a[4])).slice(0, 1500);
const output = {
  schema:1, group, capturedAt:input.createdAt, latest:input.latest, rosterDate:input.rosterDate,
  groupSize:input.groupSize, completedGroup:input.completedGroup, schoolNameCandidates:input.schoolNameCandidates,
  members, links:publishedLinks, changes:recent,
};
await publishProtectedMonitorSnapshot(root,output,password);
console.log(JSON.stringify({members:members.length, links:publishedLinks.length, rows:members.reduce((sum,m)=>sum+m[4].length,0), changes:recent.length}));
