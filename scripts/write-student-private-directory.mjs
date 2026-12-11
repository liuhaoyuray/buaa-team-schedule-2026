import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createMonitorProtection} from './volunteer-monitor-protection.mjs';
import {excludeFromCampusRoster, validateRoster} from '../features/students/model.mjs';

const input = JSON.parse(await new Response(process.stdin).text());
const rosterFile = 'features/students/roster.json';
const previous = validateRoster(JSON.parse(await fs.readFile(rosterFile,'utf8')));
const {date} = input;
const records = input.records.filter(([id])=>!excludeFromCampusRoster(id));
const privateDetails = input.privateDetails.filter(([id])=>!excludeFromCampusRoster(id));
const profiles = Object.fromEntries(Object.entries(input.profiles).filter(([id])=>!excludeFromCampusRoster(id)));
const idSet = new Set(records.map(row=>row[0]));
const previousHistory = previous.records.filter(row=>row[5]==='historical' && !excludeFromCampusRoster(row[0]) && !idSet.has(row[0]));
const output = validateRoster({version:1,date,records:[...records,...previousHistory],profiles});
assert.equal(idSet.size,records.length);
assert.ok(records.every(row=>row[5]==='current'));
assert.equal(privateDetails.length,records.length);
const protection = createMonitorProtection(process.env.VOLUNTEER_MONITOR_PASSWORD);
const buckets = new Map();
const protectedIds = new Set();
for (const [id,...fields] of privateDetails) {
  assert.ok(idSet.has(id) && !protectedIds.has(id));
  assert.ok(fields.length===3 && fields.every(field=>typeof field==='string'));
  protectedIds.add(id);
  const index = (createHash('sha256').update(id).digest()[0] & 63).toString(16).padStart(2,'0');
  if (!buckets.has(index)) buckets.set(index,[]);
  buckets.get(index).push([id,...fields]);
}
const base = 'public/students/protected';
await fs.mkdir(base,{recursive:true});
for (const [index,rows] of buckets) {
  const name = index+'.bin';
  const purpose = 'protected/'+name;
  const bytes = protection.encode(purpose,rows);
  const decoded = protection.decode(purpose,bytes);
  assert.ok(JSON.stringify(decoded)===JSON.stringify(rows),'Encrypted profile did not round-trip');
  await fs.writeFile(path.join(base,name),bytes);
}
await fs.writeFile(rosterFile,JSON.stringify(output)+'\n');
console.log(JSON.stringify({current:records.length,historical:previousHistory.length,protectedFiles:buckets.size,
  filled:[1,2,3].map(index=>privateDetails.filter(row=>row[index]).length)}));
