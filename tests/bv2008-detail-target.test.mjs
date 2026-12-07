import test from 'node:test';
import assert from 'node:assert/strict';
import {matchDetailTargets} from '../features/bv2008-members/detail-target.mjs';

test('target matching requires a verified name and disambiguates same-name members', () => {
  const roster = [
    {uid:'one', number:'001', name:'王*'},
    {uid:'two', number:'002', name:'王小明'},
    {uid:'masked', number:'003', name:'李＊'},
    {uid:'conflict', number:'004', name:'张一'},
  ];
  const official = new Map([
    ['001', {name:'王小明', mobile:'13900001111'}],
    ['002', {name:'王小明', mobile:'13900002222'}],
    ['003', {name:'李＊'}],
    ['004', {name:'张二'}],
  ]);
  const rows = [
    {row:2, name:'王小明'},
    {row:3, name:'王小明', phone:'13900001111', studentId:'02001'},
    {row:4, name:'陈明', id:'002'},
    {row:5, name:'李＊', id:'003'},
    {row:6, id:'004'},
    {row:7, id:'001'},
  ];
  const {matches, issues} = matchDetailTargets(rows, roster, official);
  assert.deepEqual(matches.map(({uid,verifiedName,targetRow,studentId})=>[uid,verifiedName,targetRow,studentId]),
    [['one','王小明',3,'02001']]);
  assert.deepEqual(issues.map(({row})=>row),[2,4,5,6,7]);
  assert.equal(issues.find(({row})=>row===5).name,'');
});
