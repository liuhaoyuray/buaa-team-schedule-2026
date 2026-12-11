import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { monitorChunkNames, planVolunteerMonitorView } from '../features/volunteer-monitor/view-model.mjs';
import { packMonitorRecords } from '../features/volunteer-monitor/record-files.mjs';

export async function writeVolunteerMonitorView(snapshot, scope, output, protection, profiles) {
  const base = path.join(output,'records');
  const indexPath = path.join(output,'directory.bin');
  await fs.mkdir(base,{recursive:true});
  const previous = await fs.readFile(indexPath).then(bytes=>protection.decode('directory.bin',bytes)).catch(error=>{
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const digest = input => createHash('sha256').update(input).digest('hex');
  const {index,records} = await planVolunteerMonitorView(snapshot,scope,previous,digest,profiles);
  const stored = new Set([...monitorChunkNames(previous),...(previous?.previousFiles || [])]);
  for (const [name,rows] of records) {
    if (stored.has(name) && index.recordBlocks[name] && await fs.access(path.join(base,name)).then(()=>true,()=>false)) continue;
    const pack = await packMonitorRecords(name,rows,protection.encode);
    index.recordBlocks[name] = pack.blocks;
    await fs.writeFile(path.join(base,name),pack.bytes);
  }
  await fs.writeFile(indexPath,protection.encode('directory.bin',index));
  // Keep the previous release available for tabs that already loaded its index.
  const retained = new Set([...records.keys(),...index.previousFiles]);
  for (const name of await fs.readdir(base)) {
    if (/^u?[0-9a-f]-[0-9a-f]{16}\.bin$/.test(name) && !retained.has(name)) await fs.unlink(path.join(base,name));
  }
}
