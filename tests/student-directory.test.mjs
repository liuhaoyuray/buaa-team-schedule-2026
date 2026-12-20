import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStudentIndex, queryStudentIndex, studentFilterOptions, matchesStudentPrivate, volunteerNumberLabel,
  compareDirectoryStudents, packDirectoryStudents, unpackDirectoryStudents,
} from '../features/students/directory-model.mjs';

const departments = [
  {name:'人文社会科学学院',code:11}, {name:'电子信息工程学院',code:2},
];
const roster = {
  records:[
    ['20250101','李甲','人文社会科学学院(公共管理学院)',2025,'本科生','current'],
    ['20240102','李乙','人文社会科学学院（公共管理学院）',2024,'本科生','current'],
    ['20210103','赵丙','人文社会科学学院',2021,'博士生','current'],
    ['20230104','许丁','人文社会科学学院',2023,'硕士生','current'],
    ['20260105','王戊','电子信息工程学院',2026,'本科生','current'],
    ['20191101','历史条目','国际学院',2019,'本科生','historical'],
  ],
  profiles:{'20240102':['公共管理','女','全日制'],'20250101':['','男','全日制']},
};

test('department numbers, program levels and older cohorts determine order',()=>{
  const students = buildStudentIndex(roster,departments);
  assert.deepEqual(students.map(({code,stage,year})=>[code,stage,year]),[
    [2,'本科生',2026],[11,'本科生',2024],[11,'本科生',2025],[11,'硕士生',2023],[11,'博士生',2021],
    [25,'本科生',2019],
  ]);
  const choices = studentFilterOptions(students);
  assert.equal(choices.unit.filter(([,value])=>value==='11').length,1);
  assert.ok(choices.major.some(([label])=>label==='未提供'));
  const result = queryStudentIndex(students,{source:'current',unit:'11',query:'李',stage:'本科生',sex:'女',mode:'全日制',major:'公共管理',year:'2024'});
  assert.deepEqual(result.map(row=>row.id),['20240102']);
  assert.equal(queryStudentIndex(students,{source:'current'}).length,5);
});

test('protected filters match full or partial identifiers and a normalized birth month',()=>{
  const fields = ['123456200309010123','2003/9/1','13800000001'];
  assert.ok(matchesStudentPrivate(fields,'１３８００','2003-09'));
  assert.ok(matchesStudentPrivate(fields,'010123',''));
  assert.ok(!matchesStudentPrivate(fields,'13800','2004-09'));
  assert.ok(!matchesStudentPrivate(undefined,'','2003-09'));
});

test('the same department uses degree, oldest class, and numeric student ID in order',()=>{
  const entries = {records:[
    ['20260003','新生','人文社会科学学院',2026,'本科生','current'],
    ['20240011','高年级二','人文社会科学学院',2024,'本科生','current'],
    ['20240002','高年级一','人文社会科学学院（公共管理学院）',2024,'本科生','current'],
    ['20230001','研究生','人文社会科学学院（公共管理学院）',2023,'博士生','current'],
  ]};
  assert.deepEqual(buildStudentIndex(entries,departments).map(row=>row.id),
    ['20240002','20240011','20260003','20230001']);
});

test('the directory shows verified volunteer numbers and dated nonregistration for current students',()=>{
  const status = {
    numbers:{'20240102':'000012345678','20191101':'000012345679'},
    unregistered:{'20250101':'2026-12-08'},
  };
  const students = buildStudentIndex(roster,departments,undefined,status);
  const result = queryStudentIndex(students,{query:'００００１２３４５６７８',unit:'11'});
  assert.deepEqual(result.map(row=>row.id),['20240102']);
  assert.equal(volunteerNumberLabel(result[0]),'000012345678');
  assert.equal(volunteerNumberLabel(students.find(row=>row.id==='20250101')),'尚未注册（截至2026年12月8日）');
  assert.equal(volunteerNumberLabel(students.find(row=>row.id==='20260105')),'');
  assert.equal(volunteerNumberLabel(students.find(row=>row.id==='20191101')),'');
});

test('graduate training fields can be used together with existing directory filters',()=>{
  const graduate = {'20230104':['030500','法学',2.5,'2023-09','学术学位','非定向']};
  const students = buildStudentIndex(roster,departments,graduate);
  assert.deepEqual(queryStudentIndex(students,{
    query:'0305',stage:'硕士生',discipline:'法学',programYears:'2.5',degreeType:'学术学位',training:'非定向',admissionMonth:'2023-09',
  }).map(row=>row.id),['20230104']);
  assert.ok(studentFilterOptions(students).programYears.some(([label])=>label==='2.5 年'));
});

test('published directory pages retain searchable data, source and default ordering',()=>{
  const graduate = {'20230104':['030500','法学',2.5,'2023-09','学术学位','非定向']};
  const status = {numbers:{'20240102':'000012345678'},unregistered:{'20250101':'2026-12-08'}};
  const original = buildStudentIndex(roster,departments,graduate,status);
  const scopes = ['current','historical'].map(source=>{
    const rows = packDirectoryStudents(original.filter(student=>student.source===source));
    return unpackDirectoryStudents(JSON.parse(JSON.stringify({version:1,rows})),source);
  });
  const combined = scopes.flat().sort(compareDirectoryStudents);
  assert.deepEqual(combined,original);
  assert.deepEqual(queryStudentIndex(combined,{query:'0305',source:'current'}).map(row=>row.id),['20230104']);
  assert.deepEqual(queryStudentIndex(combined,{source:'historical'}).map(row=>row.id),['20191101']);
});

test('only explicitly pending current students are searchable as unconfirmed until resolved',()=>{
  const status = {
    numbers:{'20240102':'000012345678'},unregistered:{'20250101':'2026-12-20'},
    unconfirmed:{'20240102':true,'20250101':true,'20260105':true,'20191101':true},
  };
  const students = buildStudentIndex(roster,departments,undefined,status);
  const rows = packDirectoryStudents(students.filter(row=>row.source==='current'));
  const saved = unpackDirectoryStudents({version:1,rows},'current');
  for (const index of [students,saved]) {
    assert.deepEqual(queryStudentIndex(index,{query:'未确认'}).map(row=>row.id),['20260105']);
    assert.equal(volunteerNumberLabel(index.find(row=>row.id==='20260105')),'未确认');
    assert.equal(volunteerNumberLabel(index.find(row=>row.id==='20230104')),'');
  }
});
