import test from 'node:test';
import assert from 'node:assert/strict';
import {pairVolunteerNumbers} from '../scripts/volunteer-number-pairs.mjs';

const ids = ['SY1001','ZY2002','25000001'];
const rows = ids.map((studentId,i)=>({sourceRow:4+i*5,studentId,age:22-i,gender:'男'}));
const accounts = rows.map(({sourceRow,age,gender},i)=>({sourceRow,age,gender,number:'160000000000000000'+i}));
test('混合数字与字母学号按原表行号配对，回执乱序也不串号',()=>{
  const sorted = Object.values(Object.fromEntries(rows.map(r=>[r.studentId,r])));
  assert.notDeepEqual(sorted,rows);
  const corrected = pairVolunteerNumbers({},sorted,[...accounts].reverse());
  assert.deepEqual(ids.map(id=>corrected[id]),accounts.map(r=>r.number));
});
test('重复、丢行、冲突、数值型编号与覆盖已有归属均不得写入',()=>{
  for (const bad of [{age:47},{gender:'女'},{studentId:'other'},{name:'other'},
    {number:123},{number:accounts[0].number},{sourceRow:4},{sourceRow:99}]) {
    const copy=structuredClone(accounts);
    Object.assign(copy[1],bad);
    assert.throws(()=>pairVolunteerNumbers({},rows,copy));
  }
  assert.throws(()=>pairVolunteerNumbers({},rows.slice(1),accounts));
  assert.throws(()=>pairVolunteerNumbers({},[rows[0],rows[0],rows[2]],accounts));
  assert.throws(()=>pairVolunteerNumbers({other:accounts[1].number},rows,accounts));
  const old=pairVolunteerNumbers({},rows,accounts);
  assert.throws(()=>pairVolunteerNumbers(old,rows,accounts));
  const confirmed=rows.map(r=>({...r,expectedNumber:old[r.studentId]}));
  assert.deepEqual(pairVolunteerNumbers(old,confirmed,accounts),old);
});
