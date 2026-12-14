import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewRows,reviewMatch,resolveFinding} from '../features/volunteer-monitor/review-model.mjs';

const unit={method:'id',id:'00110',organization:'甲单位'};
const entry=()=>({
  uid:'member',member:{student:{id:'002',college:'乙学院'},name:'同学'},
  label:'2026-12-01',hours:11,records:[
    {date:'2026-12-01',name:'甲',hours:6,project:unit},
    {date:'2026-12-01',name:'乙',hours:5,project:null}
  ]
});
const query={view:'day',limits:{day:10},area:'inside',org:'甲单位'};

test('A day over the limit keeps all its supporting rows, including other hosts',()=>{
  const {summary,details}=reviewRows(entry(),query,7);
  assert.deepEqual(summary,['00007','002','同学','乙学院','2026-12-01',11,10,1,2,6,'校内','甲单位','','']);
  assert.deepEqual(details.map(row=>[row[0],row[7],row[10],row[12]]),[['00007','校内','是','00110'],['00007','校外','否','']]);
  assert.equal(reviewRows(entry(),{...query,area:'outside',org:''},1).summary[9],5);
});
test('An uncertain internal project stays separate from a known host',()=>{
  const uncertain={method:'uncertain',rule:'G',candidates:['甲单位','乙单位'],campus:true};
  assert.equal(reviewMatch(uncertain,query),false);
  const e=entry();
  e.records[0].project=uncertain;
  const {summary,details}=reviewRows(e,{...query,org:'__uncertain'},1);
  assert.equal(summary[11],'');
  assert.deepEqual(details[0].slice(7,12),['校内','','不确定','是','甲单位、乙单位']);
  assert.equal(reviewMatch({...unit,method:'inferred',rule:'C'},query),true);
});
test('Scope and organization must match the same detail, and totals must reconcile',()=>{
  assert.throws(()=>reviewRows(entry(),{...query,area:'outside'},2));
  assert.throws(()=>reviewRows({...entry(),hours:12},query,2));
});
test('Fallback uses the project resolver with the original member and activity identifiers',()=>{
  const e=entry();
  delete e.records[0].project;
  e.records[0].activityId='00110';
  let calls=0;
  const catalog={resolve(...args){
    assert.deepEqual(args,['00110','甲','2026-12-01',6,'member']);
    calls++;
    return unit;
  }};
  resolveFinding(e,catalog);
  resolveFinding(e,catalog);
  assert.equal(calls,1);
  assert.equal(reviewRows(e,{view:'activity',limits:{activity:8}},1).summary[7],3);
});

test('Exports put the saved outcome and feedback in the two editable columns only',()=>{
  const item=entry();
  item.review={verdict:'需更正',note:'等待学院反馈',ticket:'never-export',key:'private'};
  const result=reviewRows(item,query,1);
  assert.deepEqual(result.summary.slice(12),['需更正','等待学院反馈']);
  assert.ok(!JSON.stringify(result).includes('never-export'));
  assert.ok(!JSON.stringify(result).includes('private'));
});
