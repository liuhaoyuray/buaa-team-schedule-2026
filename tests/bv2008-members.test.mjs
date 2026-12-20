import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {writeMemberImport} from '../scripts/bv2008-members.mjs';

const require = createRequire(import.meta.url);
const Zip = require('../features/hours/vendor/jszip-3.10.1.min.js');
const ExcelJS = require('../features/hours/vendor/exceljs-4.4.0.min.js');

test('installable archive bundles its reader and preserves known and uncertain submissions separately', async () => {
  const output = await fs.mkdtemp(path.join(os.tmpdir(), 'buaa-members-test-'));
  const shared = path.join(output, 'shared');
  const queuePath = path.join(output, 'queue.mjs');
  const archive = path.join(output, 'bv2008-member-import.zip');
  const guide = path.join(output, 'bv2008-members.html');
  try {
    await writeMemberImport(path.resolve(import.meta.dirname, '..'), output);
    const bytes = await fs.readFile(archive);
    await writeMemberImport(path.resolve(import.meta.dirname, '..'), output);
    assert.deepEqual(await fs.readFile(archive), bytes, 'repeated synchronization should preserve the archive');
    const script = await fs.readFile(path.join(output, 'bv2008-batch-helper.user.js'), 'utf8');
    const instructions = await fs.readFile(guide, 'utf8');
    for (const content of [script, instructions]) {
      assert.match(content, /共青团北京航空航天大学委员会志愿者工作部/);
      assert.doesNotMatch(content, /反查时长|只读反查|活动 ID 抽查|抽查一页明细|自动抽查|detailProbeReport|probePostHours|getDurationRecordListToZone/);
    }
    for (const marker of ['detailActivityEvidence', '按活动 ID 关联', '同步到监控平台', '单独补采资料', '更新台账', '继续更新', '全量重查', 'catalogDetailPlan']) {
      assert.ok(script.includes(marker), marker);
    }
    assert.doesNotMatch(script,/补采缺失日期和详情|开始增量更新|data-project="retry"/);
    assert.match(script,/projects\.refresh\(\);\s*return;/);
    assert.match(script, /^\/\/ @icon\s+data:image\/png;base64,/m);
    for (const mark of ['buaa', 'volunteers', 'youth-league']) {
      const png = await fs.readFile(new URL('../features/volunteer-monitor/brand-' + mark + '.png', import.meta.url));
      assert.ok(script.includes(png.toString('base64')), mark);
    }
    for (const hook of ['environment.workbench?.members(', 'environment.workbench?.hours(', 'detail-metrics', 'result-chip', 'workbench-credit']) {
      assert.ok(script.includes(hook), hook);
    }
    const zip = await Zip.loadAsync(bytes);
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
    for (const file of ['background.js', 'index.html', 'app.mjs', 'app.css', 'bv2008.js', 'activity.js',
      'vendor/exceljs-4.4.0.min.js', 'vendor/exceljs-LICENSE.txt']) {
      assert(zip.file(file), file);
    }
    await fs.mkdir(shared);
    for (const name of ['queue.mjs', 'shared/core.mjs', 'shared/io.mjs']) {
      await fs.writeFile(path.join(output, name), await zip.file(name).async('nodebuffer'));
    }
    const {readSheets, readPaste, runQueue, recoverJob, resultCsv, batchKey} = await import(pathToFileURL(queuePath));
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('模拟名单');
    sheet.addRows([
      ['姓名', '证件号码'], ['模拟甲', 'DEMO1'], ['模拟乙', 'DEMO2'], ['模拟丙', 'DEMO3'],
      ['模拟丁', 'DEMO4'], ['模拟重复', 'DEMO1'], ['长数字', 123456789012345678],
    ]);
    const source = await workbook.xlsx.writeBuffer();
    const [selected] = await readSheets(source, ExcelJS);
    const rows = selected.read();
    assert.deepEqual(rows.map(row => row.row), [2, 3, 4, 5, 6, 7]);
    assert.match(rows[4].issue, /相同/);
    assert.match(rows[5].issue, /长数字/);
    assert.deepEqual(readPaste('姓名\t证件号码\r\n模拟甲\tDEMO1').map(row => row.row), [2]);
    assert.notEqual(await batchKey('group-a', selected.name, source), await batchKey('group-b', selected.name, source));

    const activityBook = new ExcelJS.Workbook();
    activityBook.addWorksheet('岗位名单').addRows([
      ['姓名', '志愿者编号', '证件号码'],
      ['模拟甲', '0012', 'DEMO1'], ['模拟乙', '', 'DEMO2'], ['模拟丙', '0012', 'DEMO3'],
    ]);
    const [activitySheet] = await readSheets(await activityBook.xlsx.writeBuffer(), ExcelJS, 'activity');
    const [number, cert, duplicate] = activitySheet.read();
    assert.equal(number.identifier, 'number');
    assert.equal(number.cert, '0012');
    assert.equal(cert.identifier, 'cert');
    assert.match(duplicate.issue, /相同志愿者编号/);
    assert.equal(readPaste('姓名\t志愿者编号\n模拟甲\t0012', 'activity')[0].cert, '0012');
    assert.throws(() => readPaste('模拟甲\t0012', 'activity'), /表头/);

    const largeWorkbook = new ExcelJS.Workbook();
    const largeSheet = largeWorkbook.addWorksheet('团体长名单');
    const longList = Array.from({length:22999}, (_, index)=>['模拟人员','DEMO'+index]);
    largeSheet.addRows([['姓名','证件号码'],...longList]);
    const [large] = await readSheets(await largeWorkbook.xlsx.writeBuffer(), ExcelJS);
    const imported = large.read();
    assert.equal(imported.length, longList.length);
    assert.equal(imported.at(-1).cert, longList.at(-1)[1]);
    assert.equal(readPaste('姓名\t证件号码\n'+longList.map(row=>row.join('\t')).join('\n')).length, longList.length);
    const [largeActivity] = await readSheets(await largeWorkbook.xlsx.writeBuffer(), ExcelJS, 'activity');
    assert.throws(() => largeActivity.read(), /500/);

    await fs.writeFile(path.join(output, 'hours-core.mjs'), await zip.file('hours-core.mjs').async('nodebuffer'));
    const {allocateHourDays, hourDates, readHourSheets, fillHourBatchTemplate, defaultHourNotes, parseHourValue, projectHourCandidates, mergeLegacyHourProgress, defaultHourRange} = await import(pathToFileURL(path.join(output, 'hours-core.mjs')));
    const hoursBook = new ExcelJS.Workbook();
    hoursBook.addWorksheet('时长').addRows([['姓名','志愿者编号','总时长'],['模拟甲','001',20]]);
    const [hoursSheet] = await readHourSheets(await hoursBook.xlsx.writeBuffer(), ExcelJS);
    const person = hoursSheet.read()[0];
    const days = hourDates(['2026-11-01','2026-11-02','2026-11-03'],'2026-11-01','2026-11-03',false);
    const allocations = allocateHourDays(person, person.total, days, new Set(['2026-11-01']));
    assert.deepEqual(allocations.map(day => [day.date,day.hours]), [['2026-11-02',8],['2026-11-03',8]]);
    assert.equal(person.total - allocations.reduce((sum,day)=>sum+day.hours,0),4);
    const chinaMidnight = new Date('2026-11-14T16:05:00Z');
    assert.equal(defaultHourRange(['2026-10-24','2026-11-23'],chinaMidnight).end,'2026-11-15','use today in Beijing even near UTC midnight');
    assert.equal(defaultHourRange(['2026-10-24','2026-11-10'],chinaMidnight).end,'2026-11-10','do not extend a finished project');
    assert.equal(defaultHourRange(['2026-11-20','2026-11-23'],chinaMidnight).hasElapsedDates,false);
    assert.deepEqual(allocateHourDays(person,16,hourDates(['2026-11-13','2026-11-14','2026-11-15'],'2026-11-13','2026-11-15',true),new Set()).map(day=>day.date),['2026-11-15','2026-11-14']);
    const incompleteBook = new ExcelJS.Workbook();
    incompleteBook.addWorksheet('没有时长').addRows([['姓名','志愿者编号'],['模拟甲','001']]);
    incompleteBook.addWorksheet('可用名单').addRows([['姓名','志愿者编号','总时长'],['模拟甲','001',2]]);
    const mixed = await readHourSheets(await incompleteBook.xlsx.writeBuffer(), ExcelJS);
    assert.equal(mixed.length, 2, 'invalid worksheets must remain visible with their missing columns');
    assert.match(mixed[0].issue, /没有时长.*缺少必填列：总时长/);
    assert.throws(() => mixed[0].read(), /总时长/);
    assert.equal(mixed[1].read()[0].total, 2);
    assert.equal(defaultHourNotes('迎新'), '录入迎新活动志愿者时长，根据实际工作时长录入');
    for (const value of ['2.5','2.5小时','2小时30分','150分钟','02:30','2h30min','2小时半']) assert.equal(parseHourValue(value).total, 2.5, value);
    assert.equal(parseHourValue(2.5 / 24, '[h]:mm').total, 2.5);
    assert.equal(parseHourValue('45分钟').total, 0.75);
    assert.match(parseHourValue('45分钟').issue, /未自动取整/);
    assert.match(parseHourValue({formula:'SUM(A1:A2)'}).issue, /公式没有计算结果/);
    const titledBook = new ExcelJS.Workbook();
    const titled = titledBook.addWorksheet('两行表头');
    titled.addRows([['2026迎新志愿时长统计总表'],['姓名','志愿者编号','已录入时长','拟\n录入时长（小时）'],['模拟甲','001',40,'2小时30分'],['模拟乙','002',30,'150分钟'],['姓名','志愿者编号','已录入时长','拟录入时长'],['合计','','',5]]);
    titled.mergeCells('A1:D1');
    const [titledSheet] = await readHourSheets(await titledBook.xlsx.writeBuffer(), ExcelJS);
    assert.equal(titledSheet.headerRow, 2);
    assert.equal(titledSheet.fields.hours, 4, 'use requested new hours instead of already recorded hours');
    assert.deepEqual(titledSheet.read().map(person => [person.row, person.total, person.issue]), [[3,2.5,''],[4,2.5,'']]);
    assert.equal(titledSheet.ignored, 2);
    const bothBook = new ExcelJS.Workbook();
    bothBook.addWorksheet('时长列优先级').addRows([['姓名','志愿者编号','时长','拟录入时长'],['模拟甲','001',8,2]]);
    const [both] = await readHourSheets(await bothBook.xlsx.writeBuffer(), ExcelJS);
    assert.equal(both.read()[0].total,2);
    both.configure({hours:3});
    assert.equal(both.read()[0].total,8, 'explicit column correction is respected');
    const nameBook = new ExcelJS.Workbook();
    nameBook.addWorksheet('仅姓名').addRows([['姓名','拟录入时长'],['模拟甲',3.5],['重名',1],['重名',2]]);
    const [nameSheet] = await readHourSheets(await nameBook.xlsx.writeBuffer(), ExcelJS);
    assert.equal(nameSheet.issue,'');
    const namePeople = nameSheet.read();
    assert.equal(namePeople[0].identifier,'name');
    assert.equal(namePeople[0].issue,'');
    assert.match(namePeople[1].issue,/姓名重复/);
    assert.match(namePeople[2].issue,/姓名重复/);
    assert.deepEqual(allocateHourDays(namePeople[0],3.5,['2026-11-01'],new Set()).map(row=>row.hours),[3.5]);
    const rosters = [{postId:'A',postName:'甲岗',rows:[{id:'001',name:'模拟甲'},{id:'003',name:'重名'}]},{postId:'B',postName:'乙岗',rows:[{id:'001',name:'模拟甲'},{id:'004',name:'重名'},{id:'002',name:'模拟乙'}]}];
    assert.equal(projectHourCandidates(namePeople[0],rosters).length,1,'one identity in multiple posts must not double the total');
    assert.equal(projectHourCandidates(namePeople[0],rosters)[0].posts.length,2);
    assert.equal(projectHourCandidates({name:'重名',identifier:'name'},rosters).length,2,'different identities with the same name remain ambiguous');
    assert.equal(projectHourCandidates({name:'模拟乙',identifier:'name'},rosters)[0].posts[0].id,'B','a volunteer in another post is included');
    const migrated={days:{}};
    mergeLegacyHourProgress(migrated,{days:{done:{row:3,date:'2026-11-01',hours:2,status:'added'}},inFlight:{row:4,date:'2026-11-02',hours:1.5}},'A');
    assert.equal(migrated.days['3|A|2026-11-01'].status,'added');
    assert.equal(migrated.days['4|A|2026-11-02'].status,'unknown');
    mergeLegacyHourProgress(migrated,{days:{done:{row:3,date:'2026-11-01',hours:2,status:'added'}}},'A');
    assert.equal(Object.keys(migrated.days).length,2,'migrating the same post again must not duplicate previously recorded hours');
    const nativeBook = new ExcelJS.Workbook();
    nativeBook.addWorksheet('原模板').addRows([['姓名','志愿者编号','日期','时长'],['模拟甲','001','2026-11-01',7],['模拟乙','002','2026-11-01',6]]);
    const nativeBytes = await nativeBook.xlsx.writeBuffer();
    const preparedFile = await fillHourBatchTemplate(nativeBytes, [{row:2,name:'模拟甲',number:'001',hours:3.5}], '2026-11-02', ExcelJS);
    const generated = new ExcelJS.Workbook(); await generated.xlsx.load(preparedFile);
    assert.equal(generated.worksheets[0].getCell('D2').value, 3.5);
    assert.equal(generated.worksheets[0].getCell('D3').value, null, 'people outside this application must retain blank durations');
    assert.equal(generated.worksheets[0].getCell('C2').value, '2026-11-02');
    await assert.rejects(fillHourBatchTemplate(nativeBytes, [{row:2,name:'同名错人',number:'001',hours:3.5}], '2026-11-02', ExcelJS), /不能唯一核对/);

    const job = recoverJob();
    const submitted = [];
    let checkpoint;
    const options = {
      job, rows, retry: false,
      save: async value => { checkpoint = structuredClone(value); },
      submit: async row => {
        assert.equal(checkpoint.inFlight, row.row);
        submitted.push(row.row);
        if (row.row === 2) return {status: 'rejected', reason: '官网拒绝'};
        if (row.row === 3) return {status: 'added', reason: '官网确认'};
        throw Error('response lost after click');
      },
      stopped: () => false,
      update: () => {},
    };
    await runQueue(options);
    assert.deepEqual(submitted, [2, 3, 4]);
    assert.equal(job.results[4].status, 'unknown');
    assert.equal(checkpoint.inFlight, null);
    assert.equal(job.results[5], undefined);
    await runQueue(options);
    assert.deepEqual(submitted, [2, 3, 4], 'unknown results must block automatic retry');
    assert.doesNotMatch(resultCsv(job, rows), /DEMO|模拟甲/);

    const interrupted = recoverJob({results: {}, inFlight: 5});
    assert.equal(interrupted.results[5].status, 'unknown');
    assert.equal(interrupted.inFlight, null);

    job.results[4] = {status: 'added', reason: '管理员已核对'};
    await runQueue({...options, retry: true, submit: async row => {
      assert.equal(row.row, 2);
      return {status: 'existing', reason: '已是成员'};
    }});
    assert.equal(job.results[2].status, 'existing');
    assert.equal(job.results[3].status, 'added');
    assert.equal(job.results[5], undefined);

    const continueJob = recoverJob({results:{2:{status:'unknown',reason:'历史待核对'}},inFlight:null});
    const attempts = [];
    await runQueue({...options,job:continueJob,continueUnknown:true,submit:async row=>{
      attempts.push(row.row);
      if (row.row===3) return {status:'unknown',reason:'本条结果不明'};
      return {status:'added',reason:'下条已添加'};
    }});
    assert.deepEqual(attempts,[3,4,5]);
    assert.equal(continueJob.results[2].status,'unknown');
    assert.equal(continueJob.results[3].status,'unknown');
    assert.equal(continueJob.results[5].status,'added');
    const enriched = recoverJob(), seen=[];
    await runQueue({...options,job:enriched,rows:rows.slice(0,3),continueUnknown:true,
      submit:async row=>({status:row.row===4?'existing':'added',reason:'mock'}),
      afterAdded:async row=>{
        assert.equal(checkpoint.inFlight,null);
        assert.equal(checkpoint.results[row.row].status,'added');
        seen.push(row.row);
        if(row.row===3)throw Error('roster timeout');
        return {volunteerNumber:'1580000000000000019'};
      }});
    assert.deepEqual(seen,[2,3]);
    assert.equal(enriched.results[2].volunteerNumber,'1580000000000000019');
    assert.equal(enriched.results[3].status,'added');
    assert.equal(enriched.results[3].volunteerNumber,undefined);
    assert.match(resultCsv(enriched,rows),/志愿者编号[\s\S]+1580000000000000019/);
    assert.doesNotMatch(resultCsv(enriched,rows), /DEMO|模拟甲/);
    const timeout = {status:'unknown',reason:'spinner',retrySpinner:true};
    const stalled = recoverJob();
    const calls = [];
    await runQueue({...options,job:stalled,rows:rows.slice(0,3),continueUnknown:true,submit:async (row,again=false)=>{
      assert.equal(checkpoint.inFlight,row.row);
      calls.push([row.row,again]);
      if (row.row===2 && again) return {status:'existing',reason:'已是成员'};
      return row.row===4 ? {status:'added',reason:'添加成功'} : timeout;
    }});
    assert.deepEqual(calls,[[2,false],[2,true],[3,false],[3,true],[4,false]]);
    assert.equal(stalled.results[2].status,'existing');
    assert.equal(stalled.results[3].status,'unknown');
    assert.match(stalled.results[3].reason,/重试一次/);
    assert.equal(stalled.results[3].retrySpinner,undefined);
    assert.equal(stalled.results[4].status,'added');
    assert.equal(checkpoint.inFlight,null);

    let manualPause=false;
    const stoppedJob=recoverJob();
    await runQueue({...options,job:stoppedJob,continueUnknown:true,stopped:()=>manualPause,submit:async ()=>{
      assert.equal(manualPause,false);
      manualPause=true;
      return timeout;
    }});
    assert.equal(stoppedJob.results[2].status,'unknown');
    assert.equal(stoppedJob.results[3],undefined);

    const paused = recoverJob();
    const statuses = [];
    const pauseReason = await runQueue({...options,job:paused,continueUnknown:true,submit:async row=>{
      statuses.push(row.row);
      return {status:'unknown',reason:'目标变化',pause:'已暂停'};
    }});
    assert.deepEqual(statuses,[2]);
    assert.equal(pauseReason,'已暂停');
    assert.equal(paused.results[2].status,'unknown');
  } finally {
    for (const file of [archive, guide, queuePath, path.join(output, 'hours-core.mjs'), path.join(output, 'bv2008-batch-helper.user.js'), path.join(output, 'bv2008-batch-helper.meta.js'), path.join(shared, 'core.mjs'), path.join(shared, 'io.mjs')]) {
      await fs.unlink(file).catch(() => {});
    }
    await fs.rmdir(shared).catch(() => {});
    await fs.rmdir(output);
  }
});


test('member import stores progress in bounded pieces and keeps an interrupted submit identifiable', async () => {
  const {createMemberProgress} = await import('../features/bv2008-members/extension/member-progress.mjs');
  const local = new Map();
  let interrupt;
  const storage = {
    async get(key) { return {[key]:structuredClone(local.get(key))}; },
    async set(entries) {
      for (const [key,value] of Object.entries(entries)) {
        if (key === interrupt) throw Error('simulated storage interruption');
        local.set(key,structuredClone(value));
      }
    },
  };
  const progress = createMemberProgress(storage);
  assert.equal(await progress.read('batch'),undefined);
  const result = {status:'added',reason:'已添加'};
  const legacy = {inFlight:null,results:Object.fromEntries(
    Array.from({length:501},(_,i)=>[i+2,result]),
  )};
  await progress.write('batch',legacy,Object.keys(legacy.results).map(Number));
  assert.deepEqual(await progress.read('batch'),legacy);
  assert.equal(local.size,5);
  assert.ok([...local.values()].every(value=>Object.keys(value).length <= 128));

  const writer = createMemberProgress(storage);
  const job = await writer.read('batch');
  job.inFlight = 513;
  await writer.write('batch',job,[]);
  job.results[513] = result;
  job.inFlight = null;
  interrupt = 'batch:checkpoint';
  await assert.rejects(writer.write('batch',job,[513]),/interruption/);
  interrupt = undefined;
  const recovered = await createMemberProgress(storage).read('batch');
  assert.equal(recovered.inFlight,513);
  assert.equal(recovered.results[502].status,'added');
  assert.equal(await progress.read('other batch'),undefined);
});

test('clearing member history preserves time-entry jobs that share the batch key format', async () => {
  const {clearMemberProgress} = await import('../features/bv2008-members/extension/member-progress.mjs');
  const member = 'members:' + 'a'.repeat(64);
  const activity = 'members:' + 'b'.repeat(64);
  const hours = 'members:' + 'c'.repeat(64);
  const history = new Map([
    [member, {results: {}}],
    [member + ':checkpoint', {chunks: [0]}],
    [member + ':results:0', {1: {status: 'unknown'}}],
    [activity + ':checkpoint', {chunks: []}],
    [hours, {days: {}}],
    ['unrelated', {}],
  ]);
  const storage = {
    async get(key) { return {[key]: history.get(key)}; },
    async getKeys() { return [...history.keys()]; },
    async remove(keys) { for (const key of keys) history.delete(key); },
  };
  await clearMemberProgress(storage, member);
  assert.deepEqual([...history.keys()], [activity + ':checkpoint', hours, 'unrelated']);
  await clearMemberProgress(storage);
  assert.deepEqual([...history.keys()], [hours, 'unrelated']);
});
