import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedFindings, sharedMatches, sharedRecord, sharedChanges } from '../features/volunteer-monitor/shared-model.mjs';
import { buildVolunteerCampusScope } from '../scripts/volunteer-campus-scope.mjs';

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
