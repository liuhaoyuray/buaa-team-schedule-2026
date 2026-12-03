import test from 'node:test';
import assert from 'node:assert/strict';
import { matchStudents, volunteerFindings, volunteerChanges, readMonitorCsv } from '../features/volunteer-monitor/model.mjs';

const school = [
  ['001','在校甲','甲学院',2025,'本科生','current'],
  ['002','在校乙','乙学院',2024,'本科生','current'],
  ['003','在校乙','丙学院',2024,'硕士生','current'],
  ['004','历史甲','丁学院',2018,'本科生','historical'],
];

test('uses current roster, exposes unique names as candidates and preserves ambiguous identity', () => {
  const members = ['在校甲','在校乙','历史甲','未入册'].map((name,index)=>({name,uid:String(index),number:'V'+index}));
  assert.deepEqual(matchStudents(school,members).map(x=>x.match), ['candidate','ambiguous','historical','unmatched']);
  const bound = matchStudents(school,members,{'1':'003'});
  assert.equal(bound[1].match,'confirmed');
  assert.equal(bound[1].student.college,'丙学院');
  assert.equal(matchStudents(school,[members[0], {...members[0],uid:'x'}]).every(x=>x.match==='ambiguous'),true);
  assert.equal(matchStudents(school,members,{'2':'004'})[2].match,'historical');
});

test('flag thresholds are strict and per volunteer, day uses participation date', () => {
  const rows = [
    {name:'重复活动',date:'2026-12-02 18:00',hours:5,notes:''},
    {name:'重复 活动',date:'2026/12/02',hours:5,notes:''},
    {name:'重复活动',date:'2026-11-28',hours:40,notes:''},
  ];
  assert.deepEqual(volunteerFindings({uid:'p',records:rows}).activity,[]);
  assert.deepEqual(volunteerFindings({uid:'p',records:rows}).day.map(x=>x.hours),[40]);
  const found=volunteerFindings({uid:'p',records:[...rows,{name:'重复活动',date:'2026-12-02',hours:1,notes:''}]});
  assert.equal(found.activity[0].hours,51);
  assert.deepEqual(found.day.map(x=>x.hours),[11,40]);
});

test('first sync establishes baseline; multiset diff preserves duplicate quantity and exact CSV identifiers', () => {
  const row={name:'活动',date:'2026-12-01',hours:4,notes:'甲,乙'};
  const first={uid:'p',records:[row]};
  const second={uid:'p',records:[row,row]};
  assert.deepEqual(volunteerChanges(undefined,first,'2026-12-03'),[]);
  assert.deepEqual(volunteerChanges(first,second,'2026-12-03'),[
    {...row,uid:'p',seenAt:'2026-12-03',type:'出现',count:1},
  ]);
  assert.equal(readMonitorCsv('\uFEFF"志愿者编号","备注"\r\n"001","逗号,和\r\n换行"')[0]['志愿者编号'],'001');
});
