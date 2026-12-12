import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { monitorChunkNames, planVolunteerMonitorView } from '../features/volunteer-monitor/view-model.mjs';
import { packMonitorRecords } from '../features/volunteer-monitor/record-files.mjs';
import { yearlyFindingFiles } from '../features/volunteer-monitor/findings-model.mjs';
import { annualFile } from '../features/volunteer-monitor/annual-model.mjs';

export async function writeVolunteerMonitorView(snapshot, scope, output, protection, profiles) {
  const base = path.join(output,'records');
  const findingsPath = path.join(output,'findings');
  const indexPath = path.join(output,'directory.bin');
  await Promise.all([base,findingsPath].map(dir=>fs.mkdir(dir,{recursive:true})));
  const previous = await fs.readFile(indexPath).then(bytes=>protection.decode('directory.bin',bytes)).catch(error=>{
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const digest = input => createHash('sha256').update(input).digest('hex');
  const {index,records,findings,annual} = await planVolunteerMonitorView(snapshot,scope,previous,digest,profiles);
  const stored = new Set([...monitorChunkNames(previous),...(previous?.previousFiles || [])]);
  for (const [name,rows] of records) {
    if (stored.has(name) && index.recordBlocks[name] && await fs.access(path.join(base,name)).then(()=>true,()=>false)) continue;
    const pack = await packMonitorRecords(name,rows,protection.encode);
    index.recordBlocks[name] = pack.blocks;
    await fs.writeFile(path.join(base,name),pack.bytes);
  }
  const storedFindings = new Set([...yearlyFindingFiles(previous),...(previous?.previousFindings || [])]);
  for (const [name,rows] of findings) {
    const file = path.join(findingsPath,name);
    if (storedFindings.has(name) && await fs.access(file).then(()=>true,()=>false)) continue;
    await fs.writeFile(file,protection.encode('findings/'+name,rows));
  }
  await fs.writeFile(indexPath,protection.encode('directory.bin',index));
  if (annual) await fs.writeFile(path.join(output,annualFile),protection.encode(annualFile,annual));
  // Keep the previous release available for tabs that already loaded its index.
  const retained = new Set([...records.keys(),...index.previousFiles]);
  for (const name of await fs.readdir(base)) {
    if (/^u?[0-9a-f]-[0-9a-f]{16}\.bin$/.test(name) && !retained.has(name)) await fs.unlink(path.join(base,name));
  }
  const retainedFindings = new Set([...findings.keys(),...index.previousFindings]);
  for (const name of await fs.readdir(findingsPath)) {
    if (/^\d{4}-(activity|day)-[0-9a-f]{16}\.bin$/.test(name) && !retainedFindings.has(name)) await fs.unlink(path.join(findingsPath,name));
  }
}
