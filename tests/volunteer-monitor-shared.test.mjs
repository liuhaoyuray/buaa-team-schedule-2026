import test from 'node:test';
import assert from 'node:assert/strict';
import { ageFromSchoolBirthDate, sharedFindings, sharedMatches, sharedRecord, sharedChanges } from '../features/volunteer-monitor/shared-model.mjs';
import { buildVolunteerCampusScope } from '../scripts/volunteer-campus-scope.mjs';
import { buildMonitorDirectory, summarizeMonitorStudents } from '../features/volunteer-monitor/directory.mjs';
import { compileMonitorFindings,normalizeFindingRecord,planYearlyFindings,quickFindingResult,yearlyFindingsEntry } from '../features/volunteer-monitor/findings-model.mjs';
import {createHash} from 'node:crypto';

const current = ['20240001','张翔','示例学院',2024,'本科生','current'];
test('an age-24 current-roster candidate from class of 2024 stays unlinked for review', () => {
  const [member] = sharedMatches([current],[{uid:'real-shape',name:'张翔',age:24}],'2026-12-03T10:00:00+08:00');
  assert.equal(member.match,'age-conflict');
  assert.equal(member.student,undefined);
  assert.equal(member.conflicts[0].estimate,22);
});

test('default period-style filtering excludes old entries before applying strict thresholds', () => {
  const range={start:'2026-01-01',end:'2026-12-31'};
  const rows=[['项目甲','2025-01-01',49,'旧团体'],['项目甲','2026-05-06',6,'团体甲'],
    ['项目甲','2026-05-06',5,''],['项目乙','2026-12-31',50,'团体乙']].map(sharedRecord);
  assert.deepEqual(sharedFindings(rows,range,'activity'),[]);
  assert.deepEqual(sharedFindings(rows,range,'activity',49.5).map(item=>item.hours),[50]);
  assert.deepEqual(sharedFindings(rows,range,'activity',50),[]);
  assert.deepEqual(sharedFindings(rows,range,'day',11).map(item=>item.hours),[50]);
  const [hit] = sharedFindings(rows,range,'day');
  assert.equal(hit.hours,11);
  assert.deepEqual(hit.recordingGroups,['团体甲']);
  assert.equal(hit.unknownRecording,1);
  assert.deepEqual(hit.publishers,[]);
  const [over] = sharedFindings([...rows,sharedRecord(['项目乙','2026-12-31',1,'','p2','团体发布'])],range,'day')
    .filter(result=>result.label==='2026-12-31');
  assert.equal(over.hours,51);
  assert.deepEqual(over.publishers,['团体发布']);
});

test('different stable project IDs do not aggregate even when titles are identical', () => {
  const range={start:'2026-01-01',end:'2026-12-31'};
  const rows=[['活动','2026-01-07',30,'','one'],['活动','2026-02-08',30,'','two']].map(sharedRecord);
  assert.deepEqual(sharedFindings(rows,range,'activity'),[]);
  assert.equal(sharedChanges([['活动','2026-12-01',5]],[['活动','2026-12-01',6]],'xx','2026-12-03T09:00:00Z').length,2);
});

test('prepared whole-year findings match the raw scan and respect strict threshold increases',async ()=>{
  const records = [
    ['a',[['活动','2026年1月1日',36,'','event'],['活动','2026-01-02',19,'','event'],
      ['另一个活动','2026-01-02',3],['旧活动','2025-12-31',70]]],
    ['b',[['刚好五十','2026-01-01',50],['无日期','2026-02-31',90]]],
    ['outside',[['不关联的人','2026-01-01',200]]],
  ];
  const allowed = new Set(['a','b']);
  const digest = input=>createHash('sha256').update(input).digest('hex');
  const {years,files} = await planYearlyFindings(records,allowed,digest);
  const range = {start:'2026-01-01',end:'2026-12-31'};
  const raw = records.filter(([uid])=>allowed.has(uid)).map(([uid,rows])=>[uid,rows.map(normalizeFindingRecord)]);
  const defaults = {activity:50,day:10};
  const entry = yearlyFindingsEntry(years,range,defaults);
  const slow = compileMonitorFindings(raw,range,defaults);
  assert.equal(entry.observed,slow.observed);
  for (const kind of ['activity','day']) assert.deepEqual(files.get(entry[kind].file),slow[kind]);
  const raised = {activity:55,day:22};
  const expected = compileMonitorFindings(raw,range,raised);
  assert.deepEqual(quickFindingResult(entry,raised).counts,{activity:expected.activity.length,day:expected.day.length});
  assert.equal(yearlyFindingsEntry(years,range,{activity:49,day:10}),null);
  assert.equal(yearlyFindingsEntry(years,{...range,end:'2026-12-30'},defaults),null);
});

test('published cup and automatic links display the school ID with their source', () => {
  const school = [
    ['20240001','志愿者甲','示例甲学院',2024,'本科生','current'],
    ['20240002','志愿者乙','示例乙学院',2024,'本科生','current'],
  ];
  const members = [{uid:'a',name:'志愿者甲',age:20},{uid:'b',name:'志愿者乙',age:21}];
  const ok = sharedMatches(school,members,'2026-12-03',[
    ['a','20240001','cup-number'],['b','20240002','auto-age-sex'],
  ]);
  assert.deepEqual(ok.map(row=>[row.match,row.student?.id,row.identityMethod]),[
    ['confirmed','20240001','cup-number'],['confirmed','20240002','auto-age-sex'],
  ]);
  const conflict = sharedMatches(school,[{uid:'a',name:'志愿者甲',age:24}],'2026-12-03',[
    ['a','20240001','cup-number'],
  ]);
  assert.equal(conflict[0].match,'age-conflict');
  assert.equal(conflict[0].student,undefined);
});

test('the campus export scope contains only confirmed current students', () => {
  const roster = {date:'2026-12-02',records:[
    ['20240001','志愿者甲','示例甲学院',2024,'本科生','current'],
    ['20240002','志愿者乙','示例乙学院',2024,'本科生','current'],
    ['20240003','志愿者丙','示例丙学院',2024,'本科生','historical'],
  ]};
  const [a,b,c,d] = ['a','b','c','d'].map(value=>value.repeat(24));
  const capturedAt = '2026-12-03T09:00:00Z';
  const scope = buildVolunteerCampusScope({schema:1,capturedAt,members:[
    [a,'志愿者甲',20],[b,'志愿者乙',24],[c,'志愿者丙',20],[d,'志愿者甲',20],
  ],links:[
    [a,'20240001','cup-number'],[b,'20240002','cup-number'],[c,'20240003','cup-number'],
  ]},roster);
  assert.deepEqual(scope,{version:1,schoolDate:roster.date,snapshotAt:capturedAt,
    students:[[a,'20240001','示例甲学院']]});
});

test('the monitor starts from all current school IDs and attaches only verified volunteer records', () => {
  const roster = {date:'2026-12-09',records:[
    ['20240001','同名学生','示例学院',2024,'本科生','current'],
    ['20240002','同名学生','示例学院',2024,'本科生','current'],
    ['20240003','编号已核实','示例学院',2024,'硕士生','current'],
    ['20240004','未注册学生','示例学院',2024,'本科生','current'],
    ['20240005','历史成员','示例学院',2024,'本科生','historical'],
  ]};
  const hours = {students:[
    ['a','志愿北京姓名','20240001','旧学院',2,15],
    ['b','历史成员','20240005','示例学院',1,1],
  ],unlinked:[['c','同名学生',10,50]],metadata:{a:{number:'00123456'}}};
  const registration = {numbers:{'20240003':'00987654'},unregistered:{'20240004':'2026-12-08'}};
  const {students,byVolunteer} = buildMonitorDirectory(roster,[],undefined,registration,hours);
  const byStudent = new Map(students.map(row=>[row.student.id,row]));
  assert.equal(byStudent.size,4);
  assert.deepEqual(summarizeMonitorStudents([...students,{
    uid:'zero',profile:{volunteerNumber:'0012'},hours:0,
  }]),{total:5,collected:2,registered:2,unregistered:1,unconfirmed:0,hours:15,average:7.5});
  assert.equal(byStudent.get('20240001').name,'同名学生');
  assert.equal(byStudent.get('20240001').student.college,'示例学院');
  assert.equal(byStudent.get('20240001').hours,15);
  assert.equal(byStudent.get('20240001').volunteerLabel,'');
  assert.equal(byStudent.get('20240002').hours,undefined);
  assert.equal(byStudent.get('20240003').volunteerLabel,'00987654');
  assert.equal(byStudent.get('20240003').count,undefined);
  assert.equal(byStudent.get('20240004').volunteerLabel,'尚未注册（截至2026年12月8日）');
  assert.deepEqual([...byVolunteer.keys()],['a']);
});

test('duplicate campus assignments do not put multiple sets of hours on a student', () => {
  const roster = {records:[current]};
  const source = {students:[
    ['a','张翔','20240001','示例学院',2,6],
    ['b','张翔','20240001','示例学院',5,22],
  ]};
  const {students,byVolunteer} = buildMonitorDirectory(roster,[],undefined,undefined,source);
  assert.equal(students.length,1);
  assert.equal(students[0].hours,undefined);
  assert.equal(byVolunteer.size,0);
});

test('the campus age uses the birthday and rejects missing or invalid dates', () => {
  assert.equal(ageFromSchoolBirthDate('2005年12月11日','2026-12-10'),20);
  assert.equal(ageFromSchoolBirthDate('2005-12-11','2026-12-11'),21);
  assert.equal(ageFromSchoolBirthDate('2005-02-30','2026-12-11'),null);
  assert.equal(ageFromSchoolBirthDate('','2026-12-11'),null);
});

test('member totals require the exact account and cannot create details or change participation', () => {
  const reg = {numbers:{20240001:'00123456'}};
  const failed = {number:'00123456',total:0,group:0,groupYear:0,asOf:'2026-12-20'};
  const build = (item,students=[])=>buildMonitorDirectory({records:[current]},[],undefined,reg,
    {students,failedDetails:{20240001:item}}).students[0];
  for (const total of [0,12.5,null]) {
    const row=build({...failed,total});
    assert.equal(row.failedDetails.total,total);
    assert.equal(row.count,undefined);
    assert.equal(row.hours,undefined);
    assert.equal(row.uid,undefined);
    assert.deepEqual(summarizeMonitorStudents([row]),{total:1,registered:1,unregistered:0,unconfirmed:0,collected:0,hours:0,average:null});
  }
  assert.equal(build({...failed,number:'00123455'}).failedDetails,undefined);
  assert.equal(build(failed,[['a','','20240001','',1,3]]).failedDetails,undefined);
});
