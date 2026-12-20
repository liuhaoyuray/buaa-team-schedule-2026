const collator = new Intl.Collator('zh-CN', {numeric:true});
const stageOrder = new Map(['本科生','硕士生','博士生'].map((stage,index)=>[stage,index]));
const normalize = value => String(value ?? '').normalize('NFKC').replace(/[\s\u200b\ufeff]+/g,'').toUpperCase();
const aliases = [
  [11,'人文社会科学学院（公共管理学院）'],
  [24,'中法工程师学院/国际通用工程学院'],
  [25,'国际学院'], // 北京航空航天大学国际合作部，留学生本科生教学管理规定
  [42,'人工智能学院（人工智能研究院）'],
  [57,'杭州国际创新研究院'],
];

export const studentSourceLabels = {current:'在校名录',historical:'历史名录'};
export const departmentText = code => code ? String(code).padStart(2,'0') : '';

export function compareDirectoryStudents(a,b) {
  return (a.code ?? Number.MAX_SAFE_INTEGER)-(b.code ?? Number.MAX_SAFE_INTEGER) ||
    (stageOrder.get(a.stage) ?? stageOrder.size)-(stageOrder.get(b.stage) ?? stageOrder.size) ||
    a.year-b.year || collator.compare(a.id,b.id) || a.id.localeCompare(b.id);
}

const directoryColumns = [
  'id','name','college','year','stage','major','sex','mode','code','majorCode','discipline',
  'programYears','admissionMonth','degreeType','training','volunteerNumber','volunteerCheckedAt',
];

export function packDirectoryStudents(students) {
  return students.map(student=>{
    const row = directoryColumns.map(key=>student[key] ?? null);
    if (student.volunteerUnconfirmed) row.push(true);
    return row;
  });
}

export function unpackDirectoryStudents(payload,source) {
  if (payload?.version!==1 || !Array.isArray(payload.rows)) throw Error('学生名录格式不正确。');
  return payload.rows.map(row=>{
    const [id,name,college,year,stage,major,sex,mode,code,majorCode,discipline,
      programYears,admissionMonth,degreeType,training,volunteerNumber,volunteerCheckedAt] = row;
    return {id,name,college,year,stage,major,sex,mode,code:code ?? undefined,majorCode,discipline,
      programYears,admissionMonth,degreeType,training,volunteerNumber:volunteerNumber ?? undefined,
      volunteerCheckedAt:volunteerCheckedAt ?? undefined,volunteerUnconfirmed:row[17]===true,source,
      unit:departmentText(code) || normalize(college),searchName:normalize(name)};
  });
}

export function buildStudentIndex(roster, departments, graduateProfiles = {}, volunteerStatus = {}) {
  const codes = new Map(departments.map(({code,name})=>[normalize(name),code]));
  for (const [code,name] of aliases) codes.set(normalize(name),code);
  const index = roster.records.map(([id,name,college,year,stage,source])=>{
    const [major='',sex='',mode=''] = roster.profiles?.[id] || [];
    const [majorCode='',discipline='',programYears='',admissionMonth='',degreeType='',training=''] = graduateProfiles[id] || [];
    const nameKey = normalize(college);
    const code = codes.get(nameKey);
    const volunteerNumber = source==='current' ? volunteerStatus.numbers?.[id] : undefined;
    const volunteerCheckedAt = source==='current' ? volunteerStatus.unregistered?.[id] : undefined;
    return {id,name,college,year,stage,source,major,sex,mode,code,majorCode,discipline,programYears,admissionMonth,degreeType,training,
      volunteerNumber,volunteerCheckedAt,
      volunteerUnconfirmed:source==='current' && !volunteerNumber && !volunteerCheckedAt && volunteerStatus.unconfirmed?.[id]===true,
      unit:departmentText(code) || nameKey,searchName:normalize(name)};
  });
  index.sort(compareDirectoryStudents);
  return index;
}

export function volunteerNumberLabel({volunteerNumber,volunteerCheckedAt,volunteerUnconfirmed}) {
  if (volunteerNumber || !volunteerCheckedAt) return volunteerNumber || (volunteerUnconfirmed ? '未确认' : '');
  const [year,month,day] = volunteerCheckedAt.split('-').map(Number);
  return '尚未注册（截至'+year+'年'+month+'月'+day+'日）';
}

const missing = '__missing__';
const alphabetical = (a,b)=>collator.compare(a,b);
const descriptions = {
  unit:['全部学院 / 书院'],
  stage:['全部层次',(a,b)=>stageOrder.get(a)-stageOrder.get(b)],
  year:['全部年级',(a,b)=>a-b],
  major:['全部专业'],
  sex:['全部性别'],
  mode:['全部方式'],
  discipline:['全部门类'],
  degreeType:['全部类型'],
  training:['全部培养方式'],
  programYears:['全部学制',(a,b)=>a-b],
  admissionMonth:['全部月份'],
};

export function studentFilterOptions(index) {
  const byUnit = new Map();
  for (const row of index) {
    const known = byUnit.get(row.unit);
    if (!known || (!known.seenInCurrent && row.source==='current')) {
      byUnit.set(row.unit,{
        label:[departmentText(row.code),row.college].filter(Boolean).join(' · '),
        seenInCurrent:row.source==='current',
      });
    }
  }
  return Object.fromEntries(Object.entries(descriptions).map(([field,[all,compare=alphabetical]])=>{
    const values = field==='unit' ? [...byUnit].map(([value,{label}])=>[label,value]) :
      [...new Set(index.map(row=>row[field]).filter(Boolean))].sort(compare).map(value=>[field==='year'?value+'级':field==='programYears'?value+' 年':value,String(value)]);
    if (field!=='unit' && index.some(row=>!row[field])) values.push(['未提供',missing]);
    return [field,[[all,''],...values]];
  }));
}

export function queryStudentIndex(index, filters) {
  const term = normalize(filters.query);
  const selected = Object.keys(descriptions).filter(key=>filters[key]);
  return index.filter(row=>
    (!filters.source || row.source===filters.source) &&
    (!term || row.searchName.includes(term) || row.id.toUpperCase().includes(term) ||
      row.volunteerNumber?.includes(term) || (term==='未确认' && row.volunteerUnconfirmed) || row.majorCode.toUpperCase().startsWith(term)) &&
    selected.every(key=>filters[key]===missing ? !row[key] : String(row[key])===filters[key]));
}

export function matchesStudentPrivate(fields,query,month) {
  if (!fields) return false;
  const term = normalize(query);
  const [certificate,birth,phone] = fields;
  const birthMatch = String(birth || '').match(/^(\d{4})[-/.年](\d{1,2})/);
  const birthMonth = birthMatch ? birthMatch[1]+'-'+birthMatch[2].padStart(2,'0') : '';
  return (!term || normalize(certificate).includes(term) || normalize(phone).includes(term)) &&
    (!month || birthMonth===month);
}
