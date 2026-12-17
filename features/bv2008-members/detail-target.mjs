import {columnsAt,loadWorkbook,scalar} from '../hours/io.mjs';

const detailMask = /[*＊✱×•●]/u;
const detailNameKey = value => String(value ?? '').normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]+/g,'').replace(/[・‧]/g,'·');
export const formalNumber = value => String(value ?? '').normalize('NFKC').trim().toUpperCase();
const detailPhoneKey = value => formalNumber(cleanDetailField(value)).replace(/[\s()-]+/g,'').replace(/^\+86(?=1\d{10}$)/,'');
const detailBlank = /^(?:[-—]+|(?:姓名)?未(?:提供|公开|填写|显示)|匿名|保密|NULL|N\/A)$/i;

export function cleanDetailField(value) {
  if (value == null || (typeof value === 'string' && (detailMask.test(value) || detailBlank.test(value.trim())))) return '';
  return typeof value === 'string' ? value.trim() : value;
}

export const sameDetailName = (left,right) => detailNameKey(left)===detailNameKey(right);

export function indexDetailPhones(officialRows) {
  const owners = new Map();
  for (const [number,{phone,mobile}] of officialRows) {
    for (const value of [phone,mobile].map(detailPhoneKey)) {
      if (!/^1[3-9]\d{9}$/.test(value)) continue;
      const ids = owners.get(value) || new Set();
      ids.add(formalNumber(number));
      owners.set(value,ids);
    }
  }
  return owners;
}

export function verifiedCampusTarget(member,target,name,phoneOwners) {
  const studentId = formalNumber(cleanDetailField(target?.studentId));
  const number = formalNumber(member.number);
  if (!studentId || !number || !name || (target.name && !sameDetailName(target.name,name))) return undefined;
  if (target.id) return number===formalNumber(target.id) ? {studentId,identityMethod:'roster-number'} : undefined;
  const owners = phoneOwners.get(detailPhoneKey(target.phone));
  if (target.name && owners?.size===1 && owners.has(number)) return {studentId,identityMethod:'roster-contact'};
  return undefined;
}

export function fullDetailName(member,official) {
  const raw = member?.name;
  const live = cleanDetailField(raw);
  const filed = cleanDetailField(official?.name);
  return live || (filed && (!detailMask.test(raw || '') || matchesMaskedName(raw,filed)) ? filed : '');
}

function matchesMaskedName(raw, name) {
  return detailMaskPattern(detailNameKey(raw)).test(detailNameKey(name));
}

function detailMaskPattern(raw) {
  const pattern = raw.split(/[*＊✱×•●]+/u).map(part=>part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
  return new RegExp('^'+pattern.join('.+')+'$','u');
}

export function detailTargetQuery(target) {
  if (target.issue) return null;
  if (target.id) return {key:'number:'+target.id,params:{userNumber:target.id}};
  const name = detailNameKey(cleanDetailField(target.name));
  return name ? {key:'name:'+name,params:{name}} : null;
}

function detailSpreadsheetId(cell) {
  if (!cell) return '';
  const value = scalar(cell.value);
  return Number.isSafeInteger(value) && /^0{2,30}$/.test(cell.numFmt || '')
    ? String(value).padStart(cell.numFmt.length,'0') : value;
}

const spreadsheetNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

// ExcelJS expects unprefixed spreadsheet elements. Some valid Excel files use
// a namespace prefix throughout the workbook, styles and worksheets.
function normalizeDetailXml(xml) {
  const root = xml.match(/<([\w.-]+):(?:workbook|worksheet|styleSheet|sst)\b[^>]*>/u);
  const declarations = root && [...root[0].matchAll(/\bxmlns:([\w.-]+)\s*=\s*(["'])([^"']+)\2/g)];
  const prefix = declarations?.find(([,name,,uri])=>name===root[1] && uri===spreadsheetNamespace)?.[1];
  if (!prefix) return xml;
  const defaultNamespace = root[0].match(/\bxmlns\s*=\s*(["'])([^"']+)\1/)?.[2];
  if (defaultNamespace && defaultNamespace!==spreadsheetNamespace) return xml;
  const normalized = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[\w.-]+:(?=[\w.-]+[\s/>])/g,
    token => token === '<'+prefix+':' ? '<' : token === '</'+prefix+':' ? '</' : token);
  return defaultNamespace ? normalized :
    normalized.replace(/<(workbook|worksheet|styleSheet|sst)\b/, '$& xmlns="'+spreadsheetNamespace+'"');
}

export async function loadDetailWorkbook(buffer,ExcelJS,Zip) {
  try {
    return await loadWorkbook(buffer,ExcelJS);
  } catch (error) {
    if (!Zip || error.message.includes('最多10万行')) throw error;
    const zip = await Zip.loadAsync(buffer);
    const parts = zip.file(/^xl\/(?:workbook|styles|sharedStrings|worksheets\/[^/]+)\.xml$/);
    let changed = false;
    for (const part of parts) {
      const xml = await part.async('string');
      const normalized = normalizeDetailXml(xml);
      if (normalized===xml) continue;
      zip.file(part.name,normalized);
      changed = true;
    }
    if (!changed) throw error;
    return loadWorkbook(await zip.generateAsync({type:'uint8array'}),ExcelJS);
  }
}

export async function readDetailTargetSheets(buffer, ExcelJS, Zip) {
  let workbook;
  try {
    workbook = await loadDetailWorkbook(buffer,ExcelJS,Zip);
  } catch (error) {
    if (error.message.includes('最多10万行')) throw error;
    throw Error('无法读取这份目标名单。请确认文件为可打开的 Excel 工作簿。');
  }
  const result = [];
  for (const sheet of workbook.worksheets) {
    if (sheet.state !== 'visible') continue;
    let best;
    for (let header=1; header<=Math.min(30,sheet.rowCount); header++) {
      const columns = columnsAt(sheet,header);
      if (!columns.name && !columns.volunteerId) continue;
      const schoolColumn = Array.from({length:sheet.getRow(header).cellCount},(_,index)=>index+1)
        .find(column=>/^(?:学院|所在学院|学院名称|学院[／\/]书院|院系|院系名称|系别)$/.test(detailNameKey(scalar(sheet.getCell(header,column).value))));
      const score = (columns.name ? 2 : 0) + (columns.volunteerId ? 2 : 0) +
        Number(Boolean(columns.student)) + Number(Boolean(columns.phone)) + Number(Boolean(schoolColumn));
      if (!best || best.score<score) best = {header,columns,schoolColumn,score};
    }
    if (best) {
      const {header,columns,schoolColumn} = best;
      result.push({name:sheet.name,read() {
        const rows = [];
        for (let row=header+1; row<=sheet.rowCount; row++) {
          const cell = key => columns[key] && sheet.getCell(row,columns[key]);
          const get = key => scalar(cell(key)?.value);
          const name = String(get('name')).trim();
          const rawId = detailSpreadsheetId(cell('volunteerId'));
          const id = formalNumber(rawId);
          const rawStudent = detailSpreadsheetId(cell('student'));
          const studentId = typeof rawStudent === 'number' && !Number.isSafeInteger(rawStudent)
            ? '' : String(cleanDetailField(rawStudent));
          const school = schoolColumn ? cleanDetailField(scalar(sheet.getCell(row,schoolColumn).value)) : '';
          const phone = detailPhoneKey(get('phone'));
          if (!name && !id && !studentId && !phone && !school) continue;
          let issue = '';
          if ((typeof rawId==='number' && (!Number.isSafeInteger(rawId) || rawId<0)) || (id && !/^[0-9A-Z-]{1,30}$/.test(id))) {
            issue = '志愿者编号无法准确读取，请以文本保存完整编号';
          } else if (!id && !detailNameKey(cleanDetailField(name))) {
            issue = '需要完整姓名或志愿者编号';
          } else if (detailNameKey(name).length>40) {
            issue = '姓名格式异常，请核对名单';
          }
          rows.push({row,name,id:cleanDetailField(id),studentId,school,phone,issue});
        }
        if (!rows.length) throw Error('所选工作表没有名单记录。');
        return rows;
      }});
    }
  }
  if (!result.length) throw Error('未找到「姓名」或「志愿者编号」列。');
  return result;
}

function indexDetailMembers(members, officialRows) {
  const names = new Map();
  const numbers = new Map();
  const masked = new Map();
  let unknownName = false;
  for (const member of members) {
    const official = officialRows.get(member.number);
    const person = {...member,verifiedName:fullDetailName(member,official),
      phones:[official?.phone,official?.mobile].map(detailPhoneKey).filter(Boolean)};
    if (member.number) {
      const id = formalNumber(member.number);
      if (!numbers.has(id)) numbers.set(id,[]);
      numbers.get(id).push(person);
    }
    if (person.verifiedName) {
      const name = detailNameKey(person.verifiedName);
      if (!names.has(name)) names.set(name,[]);
      names.get(name).push(person);
    } else {
      const raw = detailNameKey(member.name);
      if (detailMask.test(raw)) {
        const first = [...raw][0];
        const key = detailMask.test(first) ? '' : first;
        const forms = masked.get(key) || new Map();
        if (!forms.has(raw)) forms.set(raw,detailMaskPattern(raw));
        masked.set(key,forms);
      } else unknownName = true;
    }
  }
  function couldMatchMasked(name) {
    const first = [...name][0];
    for (const forms of [masked.get(first),masked.get('')]) {
      for (const pattern of forms?.values() || []) if (pattern.test(name)) return true;
    }
    return false;
  }
  return {names,numbers,couldMatchMasked,unknownName};
}

export function matchDetailTargets(targets, members, officialRows, lookups) {
  const fullIndex = lookups ? null : indexDetailMembers(members,officialRows);
  const phoneOwners = indexDetailPhones(officialRows);
  const indexes = new Map();
  const selected = new Set();
  const matches = [];
  const issues = [];
  for (const target of targets) {
    const name = detailNameKey(cleanDetailField(target.name));
    let reason = target.issue;
    let index = fullIndex;
    if (!reason && lookups) {
      const key = detailTargetQuery(target)?.key;
      const lookup = lookups.get(key);
      reason = lookup?.reason || (!lookup && '官网查询尚未完成，请继续匹配');
      if (!reason) {
        if (!indexes.has(key)) indexes.set(key,indexDetailMembers(lookup.members,officialRows));
        index = indexes.get(key);
      }
    }
    let member;
    if (!reason && target.id) {
      const found = index.numbers.get(target.id) || [];
      if (found.length>1) reason = '官网返回多个相同志愿者编号，请核对官网记录';
      else if (!found.length) reason = '当前团体未找到此志愿者编号';
      else {
        member = found[0];
        if (name && (member.verifiedName ? detailNameKey(member.verifiedName)!==name
          : detailMask.test(member.name) && !matchesMaskedName(member.name,name))) {
          reason = '姓名与该编号对应的官网成员不一致';
        } else if (!member.verifiedName && name && detailMask.test(member.name)) {
          member = {...member,verifiedName:cleanDetailField(target.name)};
        }
      }
    } else if (!reason) {
      const listed = index.names.get(name) || [];
      const possibleMasked = index.couldMatchMasked(name) || (lookups && index.unknownName);
      const phone = detailPhoneKey(target.phone);
      const verifyPhone = phone && (listed.length>1 || possibleMasked || listed[0]?.phones.length);
      const found = verifyPhone ? listed.filter(person=>person.phones.includes(phone)) : listed;
      if (found.length>1 || (possibleMasked && (!found.length || !verifyPhone))) {
        reason = '存在同名或姓名脱敏，请补充志愿者编号';
      } else if (!found.length) {
        reason = listed.length ? '手机号与正式成员资料不一致' : '正式成员名单中未匹配到此人';
      } else {
        member = found[0];
      }
    }
    if (!reason && selected.has(member.uid)) reason = '同一人已在名单前面的行匹配';
    if (reason) {
      issues.push({row:target.row,name:cleanDetailField(target.name),id:target.id,reason});
      continue;
    }
    selected.add(member.uid);
    const {phones:unused,...record} = member;
    const identity = verifiedCampusTarget(member,target,member.verifiedName,phoneOwners);
    matches.push({...record,targetRow:target.row,identityMethod:identity?.identityMethod,
      studentId:member.verifiedName ? target.studentId : '',school:member.verifiedName ? target.school : ''});
  }
  return {matches,issues};
}
