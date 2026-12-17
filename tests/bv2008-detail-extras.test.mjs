import test from 'node:test';
import assert from 'node:assert/strict';
import {detailProbeReport,detailActivityEvidence,detailAnnual,detailServiceFields,reviewWithAnnual,linkedActivityRows} from '../features/bv2008-members/detail-extras.mjs';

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

test('only explicit activity IDs or official activity URLs are usable',()=>{
  const id='1912345678999999999';
  const url='https://www.bv2008.cn/#/projectActivityManage/juniorActivityReview/activitiesDetail?activityId='+id;
  assert.deepEqual(detailActivityEvidence({activity_info:{iid:id}}),{activityId:id,activityIdSource:'activity_info.iid'});
  assert.equal(detailActivityEvidence({activityUrl:url}).activityId,id);
  assert.equal(detailActivityEvidence({activityId:123456}).activityId,'123456');
  assert.equal(detailActivityEvidence({activity_id:id,activityUrl:url}).activityId,id);
  assert.equal(detailActivityEvidence({detailUrl:url.replace('www.bv2008.cn','example.com')}).activityId,'');
  for(const row of [{id,record_id:id,projectId:id,postId:id,iid:id},{activity_id:0},{activityId:'000000'},{activityId:Number(id)},{activity_id:'1****2'}]){
    assert.equal(detailActivityEvidence(row).activityId,'');
  }
  assert.match(detailActivityEvidence({activity_id:123456,activityUrl:url}).activityIdIssue,/冲突/);
});

test('diagnostic separates source, ambiguous identifiers and catalog hits without exposing row contents',()=>{
  const p={id:'123456',name:'测试活动'};
  const report=detailProbeReport([[{activity_id:p.id,activity_name:p.name,uid:'456789',notes:'不应展示'}],
    [{iid:p.id,activity_name:p.name},{activity_id:'456789',activity_name:'其他活动'}],[]],[p]);
  assert.match(report,/抽查 3 人，其中 2 人有明细，共 3 条/);
  assert.match(report,/直接取得活动 ID 2 条/);
  assert.match(report,/按 ID 命中 1 条，其中名称一致 1 条/);
  assert.match(report,/iid  1 \/ 1 \/ 1/);
  assert.doesNotMatch(report,/123456|456789|测试活动|其他活动|不应展示/);
  assert.match(detailProbeReport([[]],[]),/不能判断/);
  assert.match(detailProbeReport([[{record_id:'123456',postId:'123456'}]],[p]),/直接取得活动 ID 0 条/);
});
