import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {detailTargetQuery,indexDetailPhones,matchDetailTargets,readDetailTargetSheets,verifiedCampusTarget} from '../features/bv2008-members/detail-target.mjs';

test('current membership is keyed by number, while linking school fields requires a verified name', () => {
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
    {row:5, name:'李＊', id:'003', studentId:'02003', school:'某学院'},
    {row:6, id:'004'},
    {row:7, id:'001'},
    {row:8, name:'王小明', id:'003'},
  ];
  const {matches, issues} = matchDetailTargets(rows, roster, official);
  assert.deepEqual(matches.map(({uid,verifiedName,targetRow,studentId})=>[uid,verifiedName,targetRow,studentId]),
    [['one','王小明',3,'02001'],['masked','',5,''],['conflict','张一',6,undefined]]);
  assert.equal(matches[1].school,'');
  assert.equal(matches[0].identityMethod,'roster-contact');
  assert.deepEqual(issues.map(({row})=>row),[2,4,7,8]);
  assert.match(issues.at(-1).reason,/姓名.*不一致/);
});

test('an already collected member can recover a school link from the saved target and official contact',()=>{
  const member = {number:'0001',studentId:'02600003'};
  const target = {name:'陈三',studentId:'02600003',phone:'13800000003'};
  const official = new Map([['0001',{mobile:'13800000003'}],['0002',{mobile:'13800000004'}]]);
  assert.deepEqual(verifiedCampusTarget(member,target,'陈三',indexDetailPhones(official)),{
    studentId:'02600003',identityMethod:'roster-contact',
  });
  assert.equal(verifiedCampusTarget(member,{...target,phone:''},'陈三',indexDetailPhones(official)),undefined);
  assert.equal(verifiedCampusTarget(member,target,'王三',indexDetailPhones(official)),undefined);
  official.get('0002').phone = target.phone;
  assert.equal(verifiedCampusTarget(member,target,'陈三',indexDetailPhones(official)),undefined);
});

test('a partial export cannot create members, and one failed official lookup does not discard other results',()=>{
  const targets = [
    {row:2,id:'02001'}, {row:3,name:'张小明'}, {row:4,id:'02002'}, {row:5,name:'曾在团体'},
  ];
  const lookups = new Map([
    ['number:02001',{members:[{uid:'confirmed',number:'02001',name:'李*'}]}],
    ['name:张小明',{members:[{uid:'same-name',number:'03001',name:'张*'}]}],
    ['number:02002',{reason:'官网查询失败，可重新匹配'}],
    ['name:曾在团体',{members:[]}],
  ]);
  const file = new Map([['02001',{name:'王一'}],['03001',{name:'张小明'}],['03002',{name:'曾在团体'}]]);
  const {matches,issues} = matchDetailTargets(targets,[],file,lookups);
  assert.deepEqual(matches.map(({uid,verifiedName})=>[uid,verifiedName]),[['confirmed',''],['same-name','张小明']]);
  assert.match(issues[0].reason,/官网查询失败/);
  assert.match(issues[1].reason,/未匹配/);
  assert.deepEqual(detailTargetQuery(targets[1]),{key:'name:张小明',params:{name:'张小明'}});
});

test('reads the actual campus header layout and retains formatted leading zeros',async()=>{
  const require = createRequire(import.meta.url);
  const Excel = require('../features/hours/vendor/exceljs-4.4.0.min.js');
  const book = new Excel.Workbook();
  const sheet = book.addWorksheet('在校生汇总');
  sheet.addRows([['姓名'],['学号','姓名','志愿者编号','学院名称','联系电话'],[42,'王小明',123,'某学院','13800000042']]);
  sheet.getCell('A3').numFmt = '00000000';
  sheet.getCell('C3').numFmt = '000000';
  const [source] = await readDetailTargetSheets(await book.xlsx.writeBuffer(),Excel);
  assert.deepEqual(source.read(),[{row:3,name:'王小明',id:'000123',studentId:'00000042',school:'某学院',phone:'13800000042',issue:''}]);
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
  assert.equal(sheet.read()[0].name,'王小明');
});

test('masked-name matching indexes wildcard positions without accepting ambiguous names',()=>{
  const members = [
    {uid:'verified',number:'001',name:'王小明'},
    {uid:'masked',number:'002',name:'王*明'},
    {uid:'other',number:'003',name:'李×'},
  ];
  const {matches,issues} = matchDetailTargets([
    {row:2,name:'王小明'},
    {row:3,name:'王小明',id:'001'},
    {row:4,name:'李华'},
    {row:5,name:'王明'},
  ],members,new Map());
  assert.deepEqual(matches.map(row=>row.uid),['verified']);
  assert.equal(issues[0].reason,'存在同名或姓名脱敏，请补充志愿者编号');
  assert.equal(issues[1].reason,'存在同名或姓名脱敏，请补充志愿者编号');
  assert.equal(issues[2].reason,'正式成员名单中未匹配到此人');
});
