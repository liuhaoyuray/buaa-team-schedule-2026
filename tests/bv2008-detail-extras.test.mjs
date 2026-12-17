import test from 'node:test';
import assert from 'node:assert/strict';
import {detailAnnual,detailServiceFields,reviewWithAnnual,linkedActivityRows} from '../features/bv2008-members/detail-extras.mjs';

test('collect only readable service fields, preserving zeros and text IDs',()=>{
  assert.deepEqual(detailServiceFields({record_id:'00001234567890123456',orgName:'团体',post_name:'岗*',trainDuration:0,phone:'unused'}),
    {'记录 ID':'00001234567890123456','明细团体（官网）':'团体','培训时长':0});
  assert.equal(detailServiceFields({recordId:1e18,positionName:{name:'x'},private:'no'}),undefined);
});
test('a detail count alone is not annual coverage',()=>{
  const keys = {activityCount:'',jnServiceTime:''};
  assert.equal(detailAnnual({activityCount:5,jnServiceTime:'***'},keys),undefined);
  assert.deepEqual(detailAnnual({activityCount:0,jnServiceTime:0,other:1},keys),{activityCount:0,jnServiceTime:0});
});
test('keep latest annual figures together and preserve independent service data',()=>{
  const previous = {annualAt:'2025',annual:{qnServiceTime:40},service:{fwsc:50}};
  const now = {annual:{jnServiceTime:3},checkedAt:'2026'};
  const merged = reviewWithAnnual(previous,now);
  assert.deepEqual(merged,{annualAt:'2026',annual:now.annual,service:previous.service});
  assert.equal(reviewWithAnnual(merged,{annual:previous.annual,checkedAt:'2024'}),merged);
  assert.equal(reviewWithAnnual(merged,undefined),merged);
});
test('linked activities are exported only for the current selection with separate counts',()=>{
  const rows = linkedActivityRows([{id:'12345',name:'one'},{id:'54321',name:'two'}],
    new Map([['54321',{id:2,inferred:3}]]),'site/');
  assert.equal(rows.length,2);
  assert.equal(rows[1][0],'54321');
  assert.deepEqual(rows[1].slice(-3),[2,3,'site/54321']);
});
