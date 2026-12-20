import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateProjects,reviewSettings} from '../features/volunteer-monitor/project-alerts.mjs';

const make=(mean,people=5,end='2026-01-01')=>({start:'2026-01-01',end,hours:mean*people,people});
test('project means use annual hours per distinct student and require enough participants',()=>{
  const rows=[make(30),make(30.01),make(70,4),make(18,0)];
  const out=evaluateProjects(rows,{mode:'fixed',hours:30,min:5});
  assert.deepEqual(out.map(p=>p.alert),[false,true,false,false]);
  assert.equal(out[3].mean,null);
  assert.equal(out[1].mean,30.01);
  assert.ok(!('mean' in rows[0]));
});
test('calendar day bands split correctly, small groups have no automatic alert',()=>{
  const dates=['2026-01-01','2026-01-02','2026-01-07','2026-01-08','2026-01-31','2026-02-01','2026-03-31','2026-04-01',''];
  const out=evaluateProjects(dates.map(d=>make(150,20,d)));
  assert.deepEqual(out.map(r=>r.days),[1,2,7,8,31,32,90,91,null]);
  assert.deepEqual(out.map(r=>r.sample),[1,2,2,2,2,2,2,1,0]);
  assert(!out.some(r=>r.alert||r.eligible));
});
test('only compare similar durations with at least twenty eligible projects including the flagged project',()=>{
  const days=Array.from({length:18},()=>make(4));
  const cross=Array.from({length:20},()=>make(20,10,'2026-01-08'));
  const out=evaluateProjects([...days,make(10),make(11),make(500,1),...cross]);
  assert.equal(out[19].median,4);
  assert.equal(out[19].limit,10);
  assert.equal(out[19].gap,1);
  assert.equal(out[21].limit,20);
  assert.deepEqual(out.filter(r=>r.alert).map(r=>r.mean),[11]);
  assert.equal(evaluateProjects([...days,make(100)])[18].limit,null);
});
test('invalid stored limits fall back and quartile fence is applied before formatting',()=>{
  assert.deepEqual(reviewSettings({min:-1,hours:NaN,mode:'other'}),{min:5,hours:20,mode:'auto'});
  const rows=Array.from({length:20},(_,i)=>make(i+1));
  const out=evaluateProjects(rows);
  assert.equal(out[0].median,10.5);
  assert.equal(out[0].limit,29.5);
});
