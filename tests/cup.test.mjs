import test from 'node:test';
import assert from 'node:assert/strict';
import {cupRows,registrationScore,projectScore,averageScore} from '../features/volunteer-monitor/cup.mjs';

test('2026 scoring bands include the exact boundaries',()=>{
  assert.deepEqual([100,99,98,95,90,85,80,75,70,69,0].map(n=>registrationScore(n,100)),[25,25,20,20,17,14,11,8,5,2,2]);
  assert.equal(registrationScore(9899,10000),20);
  assert.deepEqual([35,30,25,20,15,10,5,4,0].map(projectScore),[20,17,14,11,8,5,2,1,1]);
  assert.deepEqual([1,2,5,6,10,11,16,21,26].map(n=>averageScore(n,false)),[25,20,20,16,16,12,8,4,2]);
  assert.deepEqual([1,2,3,4,5,6,7].map(n=>averageScore(n,true)),[25,20,15,10,5,2,2]);
});
const data={schoolDate:'2026-12-07',asOf:'2026-12-11',hasRegistration:true,
  units:['a','b','c','d'].map(id=>({id,name:id,kind:id==='c'?'书院':'学院及其他单位',count:100,registered:99})),
  years:{2026:{a:{hours:1500,people:30,eventPeople:11},b:{hours:1500,people:50,eventPeople:1},c:{hours:100,people:12}}}};
const project=(id,start='2026-01-02',status='已结项')=>[id,'活动','学生服务队','junior',status,start,'2026-12-30','a'];
test('Cup uses the full student base, a separate project count, independent groups and ties',()=>{
  const rows=cupRows(data,[project('1'),project('1'),project('2','2025-12-30'),project('3','2026-12-31'),project('4','2026-02-10','已取消')]);
  assert.deepEqual(rows.map(r=>r.order),[1,1,1,3]);
  assert.equal(rows[0].count,100);
  assert.equal(rows[0].average,15);
  assert.equal(rows[0].projects,1);
  assert.equal(rows[0].base,61);
  assert.equal(rows[0].total,null);
  assert.equal(rows.reduce((s,r)=>s+r.count,0),400);
  assert.deepEqual(cupRows({...data,schoolDate:'2025-01-01'},[]),[]);
});
test('Trial entries never mutate source facts or treat missing assessments as zero',()=>{
  const first=edit=>cupRows(data,[],new Map([['a',edit]]))[0];
  assert.equal(first({award:0,deduct:0,eligible:'yes'}).total,61);
  assert.equal(first({award:20,deduct:0,eligible:'no'}).total,null);
  assert.equal(first({award:20,eligible:'yes'}).total,null);
  const a=first({award:20,deduct:2,eligible:'yes',count:36,large:10});
  assert.equal(a.total,98);
  assert.equal(a.count,100);
  assert.equal(a.candidates.length,0);
  assert.equal(first({award:10,deduct:200,eligible:'yes'}).total,0);
});
