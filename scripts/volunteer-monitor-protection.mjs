import fs from 'node:fs/promises';
import path from 'node:path';
import {createCipheriv,createDecipheriv,pbkdf2Sync,randomBytes} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {monitorKeyIterations} from '../features/volunteer-monitor/access.mjs';
import {buildVolunteerCampusScope} from '../features/volunteer-monitor/campus-scope.mjs';
import {writeVolunteerMonitorView} from './volunteer-monitor-view.mjs';

export function createMonitorProtection(password, salt) {
  if (!password) throw Error('Set VOLUNTEER_MONITOR_PASSWORD in the local publishing environment.');
  salt ||= randomBytes(16);
  const key = pbkdf2Sync(password,salt,monitorKeyIterations,32,'sha256');
  return {
    encode(name,value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm',key,iv).setAAD(Buffer.from(name));
      const compressed = gzipSync(JSON.stringify(value)+'\n');
      return Buffer.concat([salt,iv,cipher.update(compressed),cipher.final(),cipher.getAuthTag()]);
    },
    decode(name,bytes) {
      const decipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(16,28)).setAAD(Buffer.from(name));
      decipher.setAuthTag(bytes.subarray(-16));
      return JSON.parse(gunzipSync(Buffer.concat([decipher.update(bytes.subarray(28,-16)),decipher.final()])));
    },
  };
}

export async function readProtectedMonitorSnapshot(root, password) {
  const file = path.join(root,'.sync/volunteer-monitor-snapshot.bin');
  const bytes = await fs.readFile(file);
  return createMonitorProtection(password,bytes.subarray(0,16)).decode('snapshot.bin',bytes);
}

export async function publishProtectedMonitorSnapshot(root, snapshot, password) {
  const archive = path.join(root,'.sync/volunteer-monitor-snapshot.bin');
  const old = await fs.readFile(archive).catch(error=>{
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const protection = createMonitorProtection(password,old?.subarray(0,16));
  if (old) protection.decode('snapshot.bin',old);
  await writeProtectedMonitorViews(root,snapshot,protection);
  await fs.writeFile(archive,protection.encode('snapshot.bin',snapshot));
}

export async function refreshProtectedMonitorRoster(root, password) {
  const archive = await fs.readFile(path.join(root,'.sync/volunteer-monitor-snapshot.bin'));
  const protection = createMonitorProtection(password,archive.subarray(0,16));
  const snapshot = protection.decode('snapshot.bin',archive);
  return writeProtectedMonitorViews(root,snapshot,protection);
}

async function writeProtectedMonitorViews(root, snapshot, protection) {
  const roster = JSON.parse(await fs.readFile(path.join(root,'features/students/roster.json'),'utf8'));
  const departments = JSON.parse(await fs.readFile(path.join(root,'public/students/college-codes.json'),'utf8'));
  const registration = await fs.readFile(path.join(root,'public/students/volunteer-status.json'),'utf8')
    .then(JSON.parse).catch(error=>{
      if (error.code!=='ENOENT') throw error;
      return null;
    });
  const scope = buildVolunteerCampusScope(snapshot,roster);
  const output = path.join(root,'public/volunteer-monitor');
  await writeVolunteerMonitorView(snapshot,scope,output,protection,{
    roster,departments,registration:registration?.version===1 ? registration : undefined,
  });
  await fs.writeFile(path.join(output,'campus-scope.bin'),protection.encode('campus-scope.bin',scope));
  return scope;
}
