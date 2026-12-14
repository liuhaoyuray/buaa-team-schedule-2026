import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalogSite,catalogSelection,catalogPage,catalogDirectories,catalogRecord,catalogDetail} from '../features/bv2008-members/project-api.mjs';
import {projectCatalogGroup} from '../features/volunteer-monitor/project-catalog.mjs';

const junior={scope:'junior',status:'已结项'};
const row = {activityName:'活动',iid:'1565290618119258112',orgName:'分会',orgId:'15952835'};
test('活动范围覆盖本级三个栏目和二级已结项，保存官网目录键', async()=>{
  assert.deepEqual(catalogSelection('',''),[junior,...['已结项','运行中','待审批'].map(status=>({scope:'own',status}))]);
  const dirs=await catalogDirectories({orgId:'3474710',request:async(method,p)=>{
    assert.equal(method,'directories');
    return {dataList:[{iid:p.parentId?'3474710_ej':'3474710',proName:'目录'}]};
  }});
  assert.deepEqual(dirs.map(d=>d.id),['3474710','3474710_ej']);
  const site={orgId:'3474710',request:async(method,p)=>{
    assert.deepEqual(p,{pageNo:2,pageSize:50,state:'3',orgId:'3474710'});
    return {dataList:[row],totalCount:'51'};
  }};
  assert.equal((await catalogPage(site,junior,2)).rows[0].id,row.iid);
  await assert.rejects(catalogPage({request:()=>({dataList:[row],totalCount:51})},junior,1),/分页/);
});
test('详情核验活动和团体编号，忽略联系方式及口令',()=>{
  const item = catalogRecord(row,'junior','已结项');
  const details = {...row,liaison:'隐藏',approvePwd:'秘密',address:'校区',serverObj:'1,2'};
  const info = catalogDetail(item,{details},{10:{1:'学生',2:'居民'}});
  assert.equal(info.beneficiaries,'学生、居民');
  assert.equal(info.location,'校区');
  assert.ok(!('liaison' in info || 'approvePwd' in info));
  assert.throws(()=>catalogDetail(item,{details:{...row,iid:'12345'}},{}),/ID/);
  assert.throws(()=>catalogRecord({...row,iid:Number(row.iid)},'junior','已结项'),/ID/);
});
test('限制访问或团体切换后停止，无自动重试',async()=>{
  const group={orgName:projectCatalogGroup,orgId:'3474710'};
  let calls=0;
  const api={user:Object.assign(()=>({userInfo:{currOrgInfoActive:group}}),{$id:'core-user'}),
    junior:()=>{calls++;return {interface_id:"findSubordinateOrgActivityList",success:false,code:429};}};
  const site=catalogSite(api,()=>false,async()=>{});
  await assert.rejects(site.request('junior',{}),/限制访问/);
  group.orgId='12345';
  await assert.rejects(site.request('junior',{}),/团体/);
  assert.equal(calls,1);
});
test('缺名称的历史项目按 ID 补齐，无法确认 ID 的记录仅保留复核位置',async()=>{
  const site={request:()=>({totalCount:3,dataList:[{...row,activityName:null},{...row,iid:Number(row.iid)},{...row,iid:null}]})};
  const {rows,issues}=await catalogPage(site,junior,1);
  assert.equal(rows.length,1);
  assert.equal(catalogDetail(rows[0],{details:row},{}).name,row.activityName);
  assert.deepEqual(issues.map(x=>x.index),[2,3]);
  assert.equal(issues[0].reason,'数字超出精确范围');
  assert.equal(issues[1].reason,'缺少活动 ID');
});
