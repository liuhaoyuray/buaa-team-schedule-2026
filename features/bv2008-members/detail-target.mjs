import {columnsAt,loadWorkbook,scalar} from '../hours/io.mjs';

const detailMask = /[*＊✱×•●]/u;
const detailNameKey = value => String(value ?? '').normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]+/g,'').replace(/[・‧]/g,'·');
const detailIdKey = value => String(value ?? '').normalize('NFKC').trim().toUpperCase();
const detailPhoneKey = value => detailIdKey(value).replace(/[\s()-]+/g,'').replace(/^\+86(?=1\d{10}$)/,'');
const detailBlank = /^(?:[-—]+|(?:姓名)?未(?:提供|公开|填写|显示)|匿名|保密|NULL|N\/A)$/i;

export function cleanDetailField(value) {
  if (value == null || (typeof value === 'string' && (detailMask.test(value) || detailBlank.test(value.trim())))) return '';
  return typeof value === 'string' ? value.trim() : value;
}

export function fullDetailName(member,official) {
  const live = cleanDetailField(member?.name);
  const filed = cleanDetailField(official?.name);
  return live && filed && detailNameKey(live)!==detailNameKey(filed) ? '' : (filed || live || '');
}

export async function readDetailTargetSheets(buffer, ExcelJS) {
  const workbook = await loadWorkbook(buffer,ExcelJS);
  const result = [];
  for (const sheet of workbook.worksheets) {
    if (sheet.state !== 'visible') continue;
    for (let header=1; header<=Math.min(30,sheet.rowCount); header++) {
      const columns = columnsAt(sheet,header);
      if (!columns.name && !columns.volunteerId) continue;
      const schoolColumn = Array.from({length:sheet.getRow(header).cellCount},(_,index)=>index+1)
        .find(column=>/^(?:学院|所在学院|院系|院系名称)$/.test(String(scalar(sheet.getCell(header,column).value)).trim()));
      result.push({name:sheet.name,read(){
        const rows = [];
        for (let row=header+1; row<=sheet.rowCount; row++) {
          const get = key => columns[key] ? scalar(sheet.getCell(row,columns[key]).value) : '';
          const name = String(get('name')).trim();
          const rawId = get('volunteerId');
          const id = detailIdKey(rawId);
          const rawStudent = get('student');
          const studentId = typeof rawStudent === 'number' && !Number.isSafeInteger(rawStudent)
            ? '' : String(cleanDetailField(rawStudent));
          const school = schoolColumn ? cleanDetailField(scalar(sheet.getCell(row,schoolColumn).value)) : '';
          const phone = detailPhoneKey(get('phone'));
          if (!name && !id && !studentId && !phone && !school) continue;
          let issue = '';
          if ((typeof rawId==='number' && !Number.isSafeInteger(rawId)) || (id && !/^[0-9A-Z-]{1,30}$/.test(id))) {
            issue = '志愿者编号无法准确读取，请以文本保存完整编号';
          } else if (!id && !detailNameKey(cleanDetailField(name))) {
            issue = '需要完整姓名或志愿者编号';
          }
          rows.push({row,name,id:cleanDetailField(id),studentId,school,phone,issue});
        }
        if (!rows.length) throw Error('所选工作表没有名单记录。');
        return rows;
      }});
      break;
    }
  }
  if (!result.length) throw Error('未找到「姓名」或「志愿者编号」列。');
  return result;
}

export function matchDetailTargets(targets, members, officialRows) {
  const names = new Map();
  const numbers = new Map();
  const masked = new Map();
  for (const member of members) {
    const official = officialRows.get(member.number);
    const person = {...member,verifiedName:fullDetailName(member,official),
      phones:[official?.phone,official?.mobile].map(detailPhoneKey).filter(Boolean)};
    if (member.number) {
      const id = detailIdKey(member.number);
      if (!numbers.has(id)) numbers.set(id,[]);
      numbers.get(id).push(person);
    }
    if (person.verifiedName) {
      const name = detailNameKey(person.verifiedName);
      if (!names.has(name)) names.set(name,[]);
      names.get(name).push(person);
    } else {
      const raw = detailNameKey(official?.name || member.name);
      const characters = [...raw];
      const known = characters.flatMap((char,index)=>detailMask.test(char) ? [] : [index]);
      if (known.length && known.length!==characters.length) {
        const forms = masked.get(characters.length) || new Map();
        const pattern = known.join(',');
        const group = forms.get(pattern) || {known,values:new Set()};
        group.values.add(known.map(index=>characters[index]).join(''));
        forms.set(pattern,group);
        masked.set(characters.length,forms);
      }
    }
  }
  function couldMatchMasked(name) {
    const characters = [...name];
    const forms = masked.get(characters.length);
    if (!forms) return false;
    for (const {known,values} of forms.values()) {
      if (values.has(known.map(index=>characters[index]).join(''))) return true;
    }
    return false;
  }
  const selected = new Set();
  const matches = [];
  const issues = [];
  for (const target of targets) {
    const name = detailNameKey(cleanDetailField(target.name));
    const listed = target.id ? numbers.get(target.id) : names.get(name);
    let found = listed || [];
    let reason = target.issue;
    if (!reason && target.id && name) found = found.filter(member=>detailNameKey(member.verifiedName)===name || !member.verifiedName);
    const possibleMasked = !target.id && couldMatchMasked(name);
    const mustVerifyPhone = !target.id && target.phone && (found.length > 1 || possibleMasked || found[0]?.phones.length);
    if (!reason && mustVerifyPhone) found = found.filter(member=>member.phones.includes(target.phone));
    if (!reason && (!found.length && !listed?.length && possibleMasked ||
        found.length > 1 || (found.length === 1 && possibleMasked && !mustVerifyPhone))) {
      reason = '存在同名或姓名脱敏，请补充志愿者编号';
    }
    if (!reason && !found.length) reason = listed?.length ? '姓名或手机号与正式成员资料不一致' : '正式成员名单中未匹配到此人';
    const member = found[0];
    if (!reason && !member.verifiedName) reason = '官网姓名未能核实，暂不采集';
    if (!reason && selected.has(member.uid)) reason = '同一人已在名单前面的行匹配';
    if (reason) {
      issues.push({row:target.row,name:cleanDetailField(target.name),id:target.id,reason});
      continue;
    }
    selected.add(member.uid);
    const {phones:unused,...record} = member;
    matches.push({...record,targetRow:target.row,studentId:target.studentId,school:target.school});
  }
  return {matches,issues};
}
