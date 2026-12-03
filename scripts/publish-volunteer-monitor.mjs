import fs from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { sharedChanges, dayKey } from '../features/volunteer-monitor/shared-model.mjs';

const [sourceFile, targetFile = 'public/volunteer-monitor/snapshot.json'] = process.argv.slice(2);
if (!sourceFile) throw Error('Usage: node scripts/publish-volunteer-monitor.mjs INPUT.json.gz [OUTPUT.json]');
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

const previous = await fs.readFile(targetFile,'utf8').then(JSON.parse).catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
if (previous && (previous.schema !== 1 || previous.group !== group ||
    Date.parse(input.createdAt) < Date.parse(previous.capturedAt))) throw Error('Unexpected group or older snapshot.');
const toKey = value => createHash('sha256').update('buaa-published-hours\u0000' + value).digest('hex').slice(0, 24);
const saneText = (value, length) => typeof value === 'string' && value.length <= length;
const before = new Map((previous?.members || []).map(member => [member[0],member]));
const after = input.completedGroup === input.groupSize ? new Map() : new Map(before);
const seen = new Set();
const changes = [...(previous?.changes || [])];
for (const [sourceId,name,age,checkedAt,records] of input.members) {
  if (!saneText(sourceId,160) || !sourceId.trim() || !saneText(name,128) || !name.trim() ||
      !(age === null || Number.isInteger(age) && age >= 10 && age <= 120) ||
      !timestamp(checkedAt) || !Array.isArray(records)) throw Error('Invalid member format.');
  const key = toKey(sourceId);
  if (seen.has(key)) throw Error('Duplicate member in snapshot.');
  seen.add(key);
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
  after.set(key,[key,name,age,checkedAt,entries]);
}
const members = [...after.values()];
const cutoff = Date.parse(input.createdAt) - 30*86400000;
const recent = changes.filter(row => after.has(row[0]) && Date.parse(row[4]) >= cutoff)
  .sort((a,b) => b[4].localeCompare(a[4])).slice(0, 1500);
const output = {
  schema:1, group, capturedAt:input.createdAt, latest:input.latest, rosterDate:input.rosterDate,
  groupSize:input.groupSize, completedGroup:input.completedGroup, schoolNameCandidates:input.schoolNameCandidates,
  members, changes:recent,
};
await fs.writeFile(targetFile, JSON.stringify(output) + '\n');
console.log(JSON.stringify({members:members.length, rows:members.reduce((sum,m)=>sum+m[4].length,0), changes:recent.length}));
