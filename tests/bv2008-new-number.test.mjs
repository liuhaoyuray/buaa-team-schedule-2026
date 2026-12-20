import test from 'node:test';
import assert from 'node:assert/strict';
import {freshRosterNumber,queriedRosterNumber} from '../features/bv2008-members/member-number.mjs';

const person={name:'测试甲',cert:'110101200001010015'};
const age=Number(new Date(Date.now()+28800000).toISOString().slice(0,4))-2000;
const now=new Date(Date.now()+28800000).toISOString().slice(0,19);
const row={name:person.name,age,gender:'1',userNumber:'1580000000000000001',createTime:now};
const old=new Set(['1580000000000000002']);

test('only a single new, unmasked, precise roster number is eligible',()=>{
  assert.equal(freshRosterNumber([row],old,person),row.userNumber);
  for(const change of [{age:age+1},{gender:'女'},{userNumber:Number(row.userNumber)},{name:'测*甲'},
      {name:'其他人'},{userNumber:[...old][0]},{userNumber:'1.58E+18'},{userNumber:'***'}]){
    assert.equal(freshRosterNumber([{...row,...change}],old,person),'');
  }
  assert.equal(freshRosterNumber([row,row],old,person),'');
});

test('a filtered lookup needs a complete result with matching demographics and join time',()=>{
  const lookup=(rows,totalCount=rows.length)=>queriedRosterNumber({dataList:rows,totalCount},old,person,Date.now());
  assert.equal(lookup([row]),row.userNumber);
  assert.equal(lookup([row],100),'');
  assert.equal(lookup([row,{...row,age:age+1}]),'');
  for(const change of [{age:''},{gender:'未知'},{createTime:'2020-01-01 00:00:00'},{name:'测*甲'},{userNumber:Number(row.userNumber)}])
    assert.equal(lookup([{...row,...change}]),'');
});
