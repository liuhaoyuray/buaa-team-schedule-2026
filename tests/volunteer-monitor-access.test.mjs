
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMonitorProtection } from '../scripts/volunteer-monitor-protection.mjs';
import { readMonitorData, unlockMonitorData } from '../features/volunteer-monitor/access.mjs';
import {packMonitorRecords,readMonitorStudentBlock,readMonitorRecordPack} from '../features/volunteer-monitor/record-files.mjs';

test('published monitor files require the password and can be read with the same key',async context=>{
  const password = 'fixture-password';
  const directory = {students:[['fixture-student']]};
  const records = [['fixture-activity']];
  const protection = createMonitorProtection(password);
  const encrypted = new Map([
    ['directory.bin',protection.encode('directory.bin',directory)],
    ['records/0-fixture.bin',protection.encode('records/0-fixture.bin',records)],
  ]);
  const base = new URL('https://workbench.invalid/monitor/');
  const fetch = globalThis.fetch;
  context.after(()=>{globalThis.fetch=fetch;});
  globalThis.fetch = async url=>{
    const file = url.pathname.slice(base.pathname.length);
    return encrypted.has(file) ? new Response(encrypted.get(file)) : new Response(null,{status:404});
  };
  assert.equal(encrypted.get('directory.bin').includes(Buffer.from('fixture-student')),false);
  await assert.rejects(unlockMonitorData(base,'directory.bin','wrong'),{name:'OperationError'});
  const {value,key} = await unlockMonitorData(base,'directory.bin',password);
  assert.deepEqual(value,directory);
  assert.deepEqual(await readMonitorData(base,'records/0-fixture.bin',key),records);
  encrypted.set('copy.bin',encrypted.get('directory.bin'));
  await assert.rejects(readMonitorData(base,'copy.bin',key),{name:'OperationError'});
});

test('student lookup reads one authenticated range and findings can read the same whole file',async context=>{
  const password = 'fixture-password';
  const protection = createMonitorProtection(password);
  const file = '0-fixture.bin';
  const initial = [['00first',[['活动一','2026-11-01',2]]],['01other',[['活动二','2026-11-01',3]]]];
  const pack = await packMonitorRecords(file,initial,protection.encode);
  const legacy = protection.encode('records/0-legacy.bin',initial);
  assert(pack.blocks['01'][0]>0);
  const base = new URL('https://workbench.invalid/monitor/');
  const fetch = globalThis.fetch;
  context.after(()=>{globalThis.fetch=fetch;});
  let lastRange, served, ignoreRange = false, wrongRange = false;
  globalThis.fetch = async (url,options)=>{
    lastRange = options?.headers?.Range;
    const requestPath = url.pathname.slice(base.pathname.length);
    if (requestPath==='directory.bin') return new Response(protection.encode('directory.bin',{}));
    if (requestPath==='records/0-legacy.bin') return new Response(legacy);
    assert.equal(requestPath,'records/'+file);
    if (!lastRange || ignoreRange) {
      served = pack.bytes.length;
      return new Response(pack.bytes);
    }
    const [start,end] = lastRange.slice(6).split('-').map(Number);
    served=end-start+1;
    return new Response(pack.bytes.subarray(start,end+1),{status:206,headers:{
      'Content-Range':'bytes '+(wrongRange?start+1:start)+'-'+end+'/'+pack.bytes.length,
    }});
  };
  const {key} = await unlockMonitorData(base,'directory.bin',password);
  assert.deepEqual(await readMonitorStudentBlock(base,file,key,pack.blocks,'01other'),[initial[1]]);
  assert.equal(served,pack.blocks['01'][1]);
  assert(served<pack.bytes.length);
  assert.deepEqual(await readMonitorRecordPack(base,file,key,pack.blocks),initial);
  assert.equal(lastRange,undefined);
  ignoreRange=true;
  assert.deepEqual(await readMonitorStudentBlock(base,file,key,pack.blocks,'01other'),[initial[1]]);
  ignoreRange=false;
  wrongRange=true;
  await assert.rejects(readMonitorStudentBlock(base,file,key,pack.blocks,'01other'),/数据不完整/);
  assert.deepEqual(await readMonitorStudentBlock(base,'0-legacy.bin',key,undefined,'00first'),initial);
});
