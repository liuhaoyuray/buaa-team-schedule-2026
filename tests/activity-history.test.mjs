import test from 'node:test';
import assert from 'node:assert/strict';
import {activityResolver,linkGrade,linkReason,rememberUnitMatches} from '../features/volunteer-monitor/activity-scope.mjs';
import {mergeProjectCatalog,projectCatalogKind,projectCatalogGroup} from '../features/volunteer-monitor/project-catalog.mjs';
import {catalogDetail,catalogRecord} from '../features/bv2008-members/project-api.mjs';

const p={id:'123450',organization:'甲学院',name:'服务日',scope:'junior',status:'已结项',
  serviceStart:'2026-01-01',serviceEnd:'2026-03-01',serviceTime:'2026-01-01 至 2026-03-01'};
const endpoints={...p,serviceTime:'2026-03-01、2026-01-01'};
const batch=projects=>({kind:projectCatalogKind,group:projectCatalogGroup,projects});
const previous={version:1,projects:[p]};
const members=[['student',null,null,null,[[p.name,'2026-02-01',2]]]];
const history=rememberUnitMatches(null,previous,members);
const args=['',p.name,'2026-02-01',2,'student'];
const lookup=(items,h=history)=>activityResolver(items,[],h);

test('recover only historical unit on E/F, never create a project ID, preserve on replay',()=>{
  const current=mergeProjectCatalog(previous,batch([endpoints])).catalog;
  assert.equal(current.projects[0].serviceDateKind,'endpoints');
  for(const items of [current.projects,[endpoints,{...endpoints,id:'121212'}]]){
    const infer=lookup(items);
    const row=infer(...args);
    assert.equal(row.organization,p.organization);
    assert.equal(row.id,undefined);
    assert.equal(linkGrade(row),'inferred');
    assert.match(linkReason(row),/仅推定单位/);
    const later=rememberUnitMatches(history,{projects:items},members);
    assert.deepEqual(lookup(items,later)(...args),row);
    assert.equal(infer('',p.name,args[2],1,'student').organization,undefined);
    assert.equal(infer('',p.name,args[2],2,'another').organization,undefined);
    assert.equal(infer('987654',...args.slice(1)),null);
    assert.equal(infer(p.id,...args.slice(1)).method,'id');
  }
});
test('explicit service days, conflicting hosts, distinct days and manual decisions stay protected',()=>{
  for(const items of [[{...endpoints,serviceDateKind:'schedule'}],
    [endpoints,{...endpoints,organization:'乙学院',id:'987654'}],
    [{...endpoints,serviceTime:'2026-01-01、2026-01-04、2026-03-01'}],
    [{...endpoints,organization:'乙学院'}]]){
    assert.equal(lookup(items)(...args).method,'uncertain');
  }
  assert.equal(activityResolver([endpoints],[{uid:'student',title:p.name,day:args[2],hours:2,external:true}],history)(...args),null);
  assert.equal(lookup([endpoints],new Map())(...args).method,'uncertain');
  assert.equal(lookup([p])(...args).method,'name-date');
});
test('plugin keeps two endpoints distinct, confirmed schedules survive subsequent generic refresh',()=>{
  const raw={iid:p.id,orgName:p.organization,activityName:p.name,serverMinTime:p.serviceStart,serverMaxTime:p.serviceEnd};
  const detail=catalogDetail(catalogRecord(raw,p.scope,p.status),{details:{...raw,serverTime:endpoints.serviceTime.replace('、',',')}},{});
  assert.equal(detail.serviceDateKind,'endpoints');
  const prior=mergeProjectCatalog(null,batch([{...detail,serviceDateKind:'schedule'}])).catalog;
  assert.equal(mergeProjectCatalog(prior,batch([detail])).changed,0);
  const updated=mergeProjectCatalog(prior,batch([p])).catalog.projects[0];
  assert.equal(updated.serviceDateKind,undefined);
  assert.equal(lookup([updated])(...args).method,'name-date');
});
