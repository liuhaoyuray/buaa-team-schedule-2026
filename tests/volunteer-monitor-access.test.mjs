
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMonitorProtection } from '../scripts/volunteer-monitor-protection.mjs';
import { readMonitorData, unlockMonitorData } from '../features/volunteer-monitor/access.mjs';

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
