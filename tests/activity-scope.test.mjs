import test from 'node:test';
import assert from 'node:assert/strict';
import {activityResolver,onCampus,linkReason} from '../features/volunteer-monitor/activity-scope.mjs';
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
