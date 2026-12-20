import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inReport,briefing} from '../features/volunteer-monitor/brief.mjs';

test('rate population excludes Beijing College and Hangzhou by unit name or code',()=>{
  for(const name of ['北京学院','杭州国际创新研究院','中法航空学院','中法未来科技学院','中西智能学院','杭州北航国际创新研究院']){
    assert.equal(inReport({name}),false);
  }
  for(const code of [18,'57',60,'61',63])assert.equal(inReport({code}),false);
  assert.equal(inReport({name:'航空科学与工程学院',code:'05'}),true);
});
const data={
  year:'2026',asOf:'2026-12-11',schoolDate:'2026-12-07',catalogDate:'2026-12-17',
  school:{count:100,registered:76,people:40,visits:122,hours:999.5},
  base:{count:80,registered:60,people:30,visits:105,hours:900},
  projects:{total:29,closed:19,teams:12}
};
test('brief uses raw school totals but eligible people for rates and means',()=>{
  const report=briefing(data);
  assert.doesNotMatch(report,/已结项|运行中|待审批/);
  for(const part of ['2026年12月7日','2026年12月11日','2026年12月17日','76人','40名','122人次','999.5小时','29项','12个','75.00%','37.50%','30.00小时','3.50次','同一学生同一天']){
    assert.ok(report.includes(part),part);
  }
});
test('empty reporting population or missing team list never yields invented rates or counts',()=>{
  const report=briefing({...data,base:{count:0,people:0},projects:{total:0,closed:0}});
  assert.doesNotMatch(report,/NaN|undefined|Infinity|%|人均|个二级志愿团体/);
});
