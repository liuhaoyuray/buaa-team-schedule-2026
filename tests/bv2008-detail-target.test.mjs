import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {detailTargetQuery,matchDetailTargets,readDetailTargetSheets} from '../features/bv2008-members/detail-target.mjs';

test('only the exact volunteer number can select a member, including legacy saved rows',()=>{
  const roster=[
    {uid:'one',number:'001',name:'王*',studentId:'old',identityMethod:'roster-contact',school:'旧学院'},
    {uid:'two',number:'002',name:'王小明'},
    {uid:'three',number:'003',name:'李＊'},
  ];
  const official=new Map([['001',{name:'王小明',mobile:'13900001111'}]]);
  const rows=[
    {row:2,name:'王小明',phone:'13900001111',studentId:'012'},
    {row:3,id:'002',name:'错误姓名',school:'杭州国际创新研究院'},
    {row:4,id:'001',name:'其他人',phone:'123456',studentId:'1'},
    {row:5,id:'003'}, {row:6,id:'001'}, {row:7,id:'004',name:'王小明'}
  ];
  const {matches,issues}=matchDetailTargets(rows,roster,official);
  assert.deepEqual(matches.map(x=>[x.uid,x.targetRow,x.verifiedName]),[['two',3,'王小明'],['one',4,'王小明'],['three',5,'']]);
  assert.deepEqual(issues.map(x=>x.row),[2,6,7]);
  for(const m of matches)for(const field of ['studentId','school','phone','identityMethod'])assert.equal(field in m,false);
  assert.equal(detailTargetQuery(rows[0]),null);
  assert.deepEqual(detailTargetQuery(rows[1]),{key:'number:002',params:{userNumber:'002'}});
});

test('rejects missing, imprecise, unrelated or ambiguous numbers without a name fallback',()=>{
  const person={number:'002',uid:'id',name:'李四'};
  for(const id of ['',null,'***','1.1E+17',1234567890123456700,'1E16','--']){
    assert.equal(detailTargetQuery({id,name:'李四'}),null);
  }
  for(const members of [[person],[{...person,number:'001'},{...person,number:'001',uid:'other'}]]){
    const q=new Map([['number:001',{members}]]);
    const result=matchDetailTargets([{row:2,id:'001',name:'李四'}],[],new Map(),q);
    assert.equal(result.matches.length,0);
    assert.equal(result.issues.length,1);
  }
});

test('only a number column is required, preserving text, leading zeros and original row numbers',async()=>{
  const Excel=createRequire(import.meta.url)('../features/hours/vendor/exceljs-4.4.0.min.js');
  const book=new Excel.Workbook();
  const a=book.addWorksheet('无编号');
  a.addRows([['姓名','学号','电话'],['同名','1','13000000000']]);
  const empty=await book.xlsx.writeBuffer();
  await assert.rejects(()=>readDetailTargetSheets(empty,Excel),/志愿者编号/);
  const sheet=book.addWorksheet('编号');
  sheet.addRows([['志愿者编号'],['0012345678901234567'],[123],[1234567890123456700]]);
  sheet.getCell('A3').numFmt='000000';
  const mixed=book.addWorksheet('混合');
  mixed.addRows([['姓名'],['学号','姓名','志愿者编号','学院名称','联系电话'],[42,'王小明','000123','中法航空学院','13800000042'],[43,'同名','']]);
  const list=await readDetailTargetSheets(await book.xlsx.writeBuffer(),Excel);
  assert.equal(list.length,2);
  const rows=list[0].read();
  assert.equal(rows[0].id,'0012345678901234567');
  assert.equal(rows[1].id,'000123');
  assert.ok(rows[2].issue);
  assert.deepEqual(list[1].read()[0],{row:3,id:'000123',issue:''});
  assert.equal(detailTargetQuery(list[1].read()[1]),null);
});

test('opens Excel files using spreadsheet namespaces on every element',async()=>{
  const require = createRequire(import.meta.url);
  const Excel = require('../features/hours/vendor/exceljs-4.4.0.min.js');
  const Zip = require('../features/hours/vendor/jszip-3.10.1.min.js');
  const book = new Excel.Workbook();
  book.addWorksheet('编号名单').addRows([['志愿者编号','姓名'],['000918','王小明']]);
  const zip = await Zip.loadAsync(await book.xlsx.writeBuffer());
  const parts = ['xl/workbook.xml','xl/styles.xml','xl/sharedStrings.xml','xl/worksheets/sheet1.xml'];
  for (const name of parts) {
    const xml = await zip.file(name).async('string');
    zip.file(name,xml.replace('xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')
      .replace(/<(\/?)([\w.-]+)(?=[\s/>])/g,'<$1x:$2'));
  }
  const [sheet] = await readDetailTargetSheets(await zip.generateAsync({type:'uint8array'}),Excel,Zip);
  assert.equal(sheet.read()[0].id,'000918');
  assert.equal('name' in sheet.read()[0],false);
});
