import test from 'node:test';
import assert from 'node:assert/strict';
import {comparePostDays,probePostHours} from '../features/bv2008-members/reverse-probe.mjs';
import {projectCatalogGroup} from '../features/volunteer-monitor/project-catalog.mjs';

const id='1934523789012345678',orgId='3474710',postId='100002',name='测试活动';
const p={id,name,organization:projectCatalogGroup,status:'已结项',scope:'own'};
const day={time:'2026-08-28',durationHour:'7.5'};
const line={activity_name:name,time:'2026-08-28',duration_hour:7.5};
const users=Array.from({length:6},(_,i)=>({uid:'intern'+i,userNumber:'007002'+i,activityTime:7.5}));
const mock=()=>({orgId,log:[],async request(k,q){
  this.log.push(k);
  if(k==='detail')return {dataMap:{details:{iid:id,activityName:name,orgId,activityPostList:[{iid:postId}]}}};
  if(k==='formal')return {dataList:users.filter(r=>r.userNumber===q.userNumber),totalCount:1};
  if(k==='personal')return {userActivityList:[line],activityCount:1};
  assert.equal(q.activityId,id);assert.equal(q.orgId,orgId);assert.equal(q.postId,postId);
  if(k==='timing')return {dataList:users,totalCount:users.length};
  if(k==='daily')return {dataList:[day,{time:'2026-08-29',durationHour:0}]};
  assert.fail('unexpected request');
}});
test('reverse comparison requires positive days, unique complete details and no conflicting evidence',()=>{
  const run=(a,b,full=true)=>comparePostDays(p,a,b,full);
  assert.equal(run([day],[line]).same,1);
  assert.equal(run([day,day],[line]).ambiguous,2);
  assert.equal(run([day],[line,line]).ambiguous,1);
  assert.equal(run([day],[line],false).partial,1);
  assert.equal(run([day],[{...line,activity_id:'999999'}]).conflict,1);
  assert.equal(run([day],[{...line,time:'2026-08-29'}]).missing,1);
  assert.equal(run([{...day,time:'2026-02-30'}],[line]).invalid,1);
  assert.equal(run([{...day,durationHour:'0'}],[line]).positive,0);
});
test('pilot uses only own group read operations, limits sample and shows no volunteer IDs',async()=>{
  const site=mock();
  const text=await probePostHours(site,p);
  assert.match(text,/唯一吻合 3 条/);
  assert.doesNotMatch(text,/007002|intern/);
  assert.equal(site.log.length,11);
  assert.equal(site.log.filter(x=>x==='daily').length,3);
});
test('stops when org differs, no cross-user lookups on failed membership, no continued reads after denial',async()=>{
  const site=mock();
  await assert.rejects(probePostHours(site,{...p,scope:'junior',organizationId:'999999'}),/不一致/);
  assert.deepEqual(site.log,['detail']);
  const api=mock(),read=api.request;
  api.request=async(k,q)=>k==='formal'?{totalCount:1,dataList:[{uid:'other',userNumber:q.userNumber}]}:read.call(api,k,q);
  assert.match(await probePostHours(api,p),/正式成员核实 0/);
  assert.deepEqual(api.log,['detail','timing']);
  api.request=async(k,q)=>k==='timing'?Promise.reject(Error('无权限')):read.call(api,k,q);
  await assert.rejects(probePostHours(api,p),/无权限/);
});
test('subordinate reports compare only authorized record-list dates and never use the owner calendar',async()=>{
  const site=mock(),base=site.request;
  const project={...p,scope:'junior',organizationId:'3474089',organization:'测试团体'};
  site.request=async(k,q)=>{
    if(k==='detail')return {dataMap:{details:{iid:id,activityName:name,orgId:project.organizationId,activityPostList:[{iid:postId}]}}};
    if(k==='zoneRecords'){
      assert.equal(q.orgId,project.organizationId);
      return {dataList:[{time:day.time+' 08:10:00',activityTime:7.5,userNumber:users[0].userNumber}],totalCount:1};
    }
    assert.ok(['personal','formal'].includes(k));
    return base.call(site,k,q);
  };
  const report=await probePostHours(site,project);
  assert.match(report,/唯一吻合 1 条/);
  assert.match(report,/申请时间仍需核实/);
  assert.doesNotMatch(report,/007002|intern/);
});
test('subordinate access denial never falls back to own-group timing',async()=>{
  const site=mock(),calls=[];
  site.request=async(k,q)=>{
    calls.push(k);
    if(k==='detail')return {dataMap:{details:{iid:id,activityName:name,orgId:'3474089',activityPostList:[{iid:postId}]}}};
    throw Error('无权查看下级时长记录');
  };
  await assert.rejects(probePostHours(site,{...p,scope:'junior',organizationId:'3474089'}),/无权/);
  assert.deepEqual(calls,['detail','zoneRecords']);
});
