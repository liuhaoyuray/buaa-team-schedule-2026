import test from 'node:test';
import assert from 'node:assert/strict';
import {activityResolver,onCampus,linkReason,linkGrade} from '../features/volunteer-monitor/activity-scope.mjs';
import {annualProjects} from '../features/volunteer-monitor/annual-model.mjs';

const p={id:'12345',name:'图书整理',scope:'junior',organization:'甲学院志愿队',serviceStart:'2026-04-01',serviceEnd:'2026-04-08'};
const q={...p,id:'23456'},s={...q,organization:'乙学院志愿队'};
const resolve=(projects,date='2026-04-01',name=p.name)=>activityResolver(projects)('',name,date);

test('同名同日的项目按单位去重，不推造项目编号',()=>{
  const a=resolve([p,q]);
  assert.equal(a.rule,'A');assert.equal(a.organization,p.organization);assert.ok(!a.id);
  const g=resolve([p,q,{...s,id:'34567'}]);
  assert.equal(g.rule,'G');assert.deepEqual(g.candidates,[p.organization,s.organization]);
  assert.ok(!g.organization&&!g.id&&onCampus(g));
  assert.match(linkReason(g),/多个立项单位/);
});
test('B 只放开格式和符号，日期仍须吻合，C D 的同名项目必须唯一',()=>{
  assert.equal(resolve([p],undefined,'“图书整理”').rule,'B');
  assert.equal(resolve([{...p,name:'图书•整理'}],undefined,'图书•整理').rule,'B');
  assert.equal(resolve([p],'2025-01-01','“图书整理”'),null);
  assert.equal(resolve([p],'2026-04-09').rule,'C');
  assert.equal(resolve([p],'2026-03-25').rule,'D');
  assert.equal(resolve([p],'2026-03-24').rule,'E');
  assert.equal(resolve([p,s],'2026-04-09').rule,'F');
  assert.equal(resolve([p],undefined,'图书整*'),null);
  assert.equal(resolve([p],undefined,''),null);
  assert.equal(resolve([p],undefined,'图书整理活动'),null);
  assert.equal(activityResolver([p])('99999',p.name,'2026-04-02'),null);
  assert.equal(activityResolver([p])(p.id,'其他','').method,'id');
});
test('本级与二级的存疑候选算校内，不分配项目或单位时长，未匹配算校外',()=>{
  for(const scope of ['junior','own']){
    const e=resolve([{...p,scope}],'2026-04-16');
    assert.ok(onCampus(e)&&!e.id&&!e.organization);
  }
  const f=resolve([p,s],'2026-05-01');
  assert.ok(onCampus(f)&&!f.id&&!f.organization);
  const ann={units:[{id:'01',name:'甲学院'}],schoolDate:'2026-12-07',years:{2026:{'01':{}}},asOf:'2026-12-11'};
  const rows=[[p.name,'2026-04-01',5],[p.name,'2026-04-20',6],['其他','2026-04-20',7]];
  const entries=annualProjects(ann,[p,q],[['u',rows]],[{uid:'u',profile:{unit:'01'}}],activityResolver([p,q]));
  const r=ann.years[2026]['01'];
  assert.deepEqual([r.inside,r.outside,r.uncertain,r.matchedHours],[11,7,6,5]);
  assert.equal(ann.hosts[2026]['01'].hours,5);
  assert.equal(ann.hosts[2026]['01'].people,0);
  assert.ok(entries[2026].every(row=>row[3]===0));
});

test('复核绑定个人、日期、原名和时长，保留官方编号优先级',()=>{
  const r={uid:'a',day:'2026-04-03',title:'图书资料整理',hours:8,projectId:p.id,organization:p.organization};
  const lookup=activityResolver([p,s],[r,{...r,uid:'b',title:p.name,external:true}]);
  const record=lookup('',r.title,r.day,8,'a');
  assert.equal(record.id,p.id);
  assert.equal(record.rule,'H');
  assert.equal(record.method,'inferred');
  assert.equal(lookup('',r.title,r.day,8,'z'),null);
  assert.equal(lookup('',r.title,r.day,7,'a'),null);
  assert.equal(lookup('',r.title,'2026-04-02',8,'a'),null);
  assert.equal(lookup('',p.name,r.day,8,'b'),null);
  assert.equal(lookup(s.id,r.title,r.day,8,'a').id,s.id);
  assert.equal(lookup(s.id,p.name,r.day,8,'b').method,'id');
  assert.equal(activityResolver([{...p,organization:'新单位'}],[r])('',r.title,r.day,8,'a'),null);
});
test('后续同步活动台账时保留已有复核结果，不接受上传批次覆盖决定',async()=>{
  const {mergeProjectCatalog,projectCatalogKind,projectCatalogGroup}=await import('../features/volunteer-monitor/project-catalog.mjs');
  const reviews=[{uid:'a',external:true}];
  const batch={kind:projectCatalogKind,group:projectCatalogGroup,projects:[{...p,status:'已结项'}],reviews:[]};
  const result=mergeProjectCatalog({version:1,projects:[],reviews},batch);
  assert.deepEqual(result.catalog.reviews,reviews);
});

test('显示分级独立于官方 ID，明确的单位不再反复标为推定',()=>{
 assert.equal(linkGrade(activityResolver([p])(p.id,'','')),'verified');
 assert.equal(linkGrade(resolve([p])),'matched');
 assert.equal(linkGrade(resolve([p,q])),'matched');
 assert.equal(linkGrade(resolve([p],undefined,'“图书整理”')),'matched');
 for(const day of ['2026-04-09','2026-04-14'])assert.equal(linkGrade(resolve([p],day)),'inferred');
 assert.equal(linkGrade({method:'inferred',rule:'H'}),'inferred');
 assert.equal(linkGrade(resolve([p,s])),'uncertain');
 assert.equal(linkGrade(resolve([p],'2026-05-01')),'uncertain');
 assert.equal(linkGrade(null),'outside');
});
