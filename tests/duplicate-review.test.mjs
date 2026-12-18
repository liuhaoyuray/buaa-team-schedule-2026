import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewRows,reviewMatch} from '../features/volunteer-monitor/review-model.mjs';
import {linkReason,onCampus} from '../features/volunteer-monitor/activity-scope.mjs';

const record=(name,project)=>({date:'2026-08-19',hours:8,name,project});
const host={method:'inferred',rule:'review-A',organization:'甲单位',campus:true};
const candidate={method:'uncertain',rule:'review-B',candidates:['甲单位'],campus:true};
const campus={method:'uncertain',rule:'review-C',candidates:[],campus:true};
const query={view:'duplicate',area:'inside',org:'甲单位',limits:{}};
const pair={member:{name:'测试',student:{id:'001',college:'测试学院'}},reason:'alias',
  records:[record('原名',host),record('别名',candidate)],hours:16,label:'2026-08-19'};
test('同日同人等时长保留配对双方，单位筛选不把候选当成已推定',()=>{
  const {summary,details}=reviewRows(pair,query,1);
  assert.deepEqual(summary.slice(4,9),['2026-08-19',8,'原名','别名','活动别名']);
  assert.deepEqual(details.map(d=>[d[0],d[6],d[10]]),[['00001',8,'是'],['00001',8,'否']]);
  assert.equal(pair.hours,16);
  assert.equal(reviewMatch(campus,query),false);
  assert.ok(onCampus(campus)&&linkReason(campus).includes('暂缺'));
});
test('不把异日或时长不等的明细导出为疑似重复',()=>{
  for(const change of [{date:'2026-08-21'},{hours:5}]){
    const b={...pair.records[1],...change};
    assert.throws(()=>reviewRows({...pair,hours:8+b.hours,records:[pair.records[0],b]},query,1));
  }
});
