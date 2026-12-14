import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogRecord,catalogDetail} from '../features/bv2008-members/project-api.mjs';
import {projectPeriod,projectResolver,mergeProjectCatalog,projectCatalogGroup,projectCatalogKind} from '../features/volunteer-monitor/project-catalog.mjs';
import {projectUnit,annualProjects,hasYearRoster} from '../features/volunteer-monitor/annual-model.mjs';
const p={id:'1598765432109876543',name:'值班',organization:'北航计算机学院志愿服务队',scope:'junior',status:'已结项',serviceTime:'2026-01-02、2026-01-04'};
test('活动起止和报名分开，时间精度保留，离散日期不填中间空档',()=>{
  const raw={iid:p.id,orgName:p.organization,activityName:p.name,serverMinTime:'2026-01-02 08:15',serverMaxTime:'2026-01-04 21:00',startTime:'2025-12-01',endTime:'2025-12-30'};
  const row=catalogRecord(raw,p.scope,p.status);
  const detail=catalogDetail(row,{details:{iid:p.id,serverTime:'2026-01-02,2026-01-04'}},{});
  const result=mergeProjectCatalog(null,{kind:projectCatalogKind,group:projectCatalogGroup,projects:[detail]}).catalog.projects[0];
  assert.equal(result.serviceStart,raw.serverMinTime);
  assert.equal(result.serviceEnd,raw.serverMaxTime);
  assert.equal(result.registrationEnd,raw.endTime);
  assert.equal(projectResolver([result])('',p.name,'2026-01-03'),null);
  assert.deepEqual(projectPeriod({serviceTime:'起：2026-02-01\n止：2026-02-04'}),{serviceStart:'2026-02-01',serviceEnd:'2026-02-04'});
  assert.deepEqual(projectPeriod({serviceTime:'2026-02-30'}),{});
  assert.deepEqual(projectPeriod({serviceTime:'2026-03-10'}),{serviceStart:'2026-03-10',serviceEnd:'2026-03-10'});
});
test('优先官网编号，同名冲突、日期未知、超出活动期留空，禁止用名称修正陌生编号',()=>{
  const other={...p,id:'11111',serviceTime:'2026-01-04 至 2026-01-07'};
  const find=projectResolver([p,other]);
  assert.equal(find(p.id,'原名','2026-01-01').method,'id');
  assert.equal(find('',p.name,'2026-01-02').method,'name-date');
  assert.equal(find('',p.name,'2026-01-04'),null);
  assert.equal(find('',p.name,'2026-01-09'),null);
  assert.equal(find('22222',p.name,'2026-01-07'),null);
  assert.equal(projectResolver([p,{...other,serviceTime:''}])('',p.name,'2026-01-02'),null);
});
test('主办单位与参与学生分开归属，一人同一项目多条服务只算一人次',()=>{
 const units=[{id:'06',name:'计算机学院'}];
 const annual={units,schoolDate:'2026-12-07',years:{2026:{'01':{}}},asOf:'2026-12-11'};
 const project={...p,...projectPeriod(p)};
 assert.equal(projectUnit(project,units),'06');
 assert.equal(projectUnit({...p,organization:'学生会'},units),'other');
 const byYear=annualProjects(annual,[project],[['u',[[p.name,'2026-01-02',3],[p.name,'2026-01-04',4]]]],
   [{uid:'u',profile:{unit:'01'}}],projectResolver([project]));
 assert.deepEqual(byYear[2026][0],[p.id,'06',1,7,1,0]);
 assert.equal(annual.years[2026]['01'].matchedHours,7);
});

test('学籍年份以名录日期为准，不能把当前学院当作往年归属',()=>{
  const annual={schoolDate:'2026-12-07',asOf:'2027-01-03'};
  assert.equal(hasYearRoster(annual,'2026'),true);
  assert.equal(hasYearRoster(annual,'2025'),false);
  assert.equal(hasYearRoster(annual,'2027'),false);
  assert.equal(hasYearRoster({},'2026'),false);
  annual.schoolDate='2027-01-01';
  annual.units=[{id:'06',name:'计算机学院'}];
  annual.years={2026:{'01':{}}};
  const project={...p,...projectPeriod(p)};
  const result=annualProjects(annual,[project],[['u',[[p.name,'2026-01-02',3]]]],
    [{uid:'u',profile:{unit:'01'}}],projectResolver([project]));
  assert.deepEqual(result[2026][0],[p.id,'06',1,3,0,0]);
});
