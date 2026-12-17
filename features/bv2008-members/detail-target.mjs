import {columnsAt,loadWorkbook,scalar} from '../hours/io.mjs';

const detailMask = /[*＊✱×•●]/u;
export const formalNumber = value => String(value ?? '').normalize('NFKC').trim().toUpperCase();
const detailBlank = /^(?:[-—]+|(?:姓名)?未(?:提供|公开|填写|显示)|匿名|保密|NULL|N\/A)$/i;

export function cleanDetailField(value) {
  if (value == null || (typeof value === 'string' && (detailMask.test(value) || detailBlank.test(value.trim())))) return '';
  return typeof value === 'string' ? value.trim() : value;
}

export function fullDetailName(member,official) {
  return cleanDetailField(member?.name) || cleanDetailField(official?.name);
}

function detailNumberIssue(raw) {
  const id=formalNumber(raw);
  if (!id) return '缺少志愿者编号';
  if ((typeof raw==='number' && (!Number.isSafeInteger(raw) || id.length>15)) ||
      !/^[0-9A-Z]+(?:-[0-9A-Z]+)*$/.test(id) || id.length>30 ||
      !/\d/.test(id) || /^\d+(?:\.\d+)?E[+-]?\d+$/i.test(id)) {
    return '志愿者编号格式有误，请用文本保存完整编号';
  }
  return '';
}

export function detailTargetQuery(target) {
  if (target.issue || detailNumberIssue(target.id)) return null;
  const id=formalNumber(target.id);
  return {key:'number:'+id,params:{userNumber:id}};
}

function detailSpreadsheetId(cell) {
  if (!cell) return '';
  const value = scalar(cell.value);
  return Number.isSafeInteger(value) && value>=0 && String(value).length<=15 && /^0{2,30}$/.test(cell.numFmt || '')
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
    for (let header=1;header<=Math.min(30,sheet.rowCount);header++) {
      const column=columnsAt(sheet,header).volunteerId;
      if (!column) continue;
      result.push({name:sheet.name,read() {
        const rows=[];
        for(let row=header+1;row<=sheet.rowCount;row++){
          if(!sheet.getRow(row).hasValues)continue;
          const raw=detailSpreadsheetId(sheet.getCell(row,column));
          const issue=detailNumberIssue(raw);
          rows.push({row,id:issue?'':formalNumber(raw),issue});
        }
        if(!rows.length)throw Error('工作表中没有志愿者编号。');
        return rows;
      }});
      break;
    }
  }
  if(!result.length)throw Error('未找到「志愿者编号」列。请用文本格式保存完整编号。');
  return result;
}

export function matchDetailTargets(targets,members,officialRows=new Map(),lookups) {
  const numbers=new Map();
  if(!lookups)for(const member of members){
    const id=formalNumber(member.number);
    if(!numbers.has(id))numbers.set(id,[]);
    numbers.get(id).push(member);
  }
  const seen=new Set(), selected=new Set(), matches=[],issues=[];
  for(const target of targets){
    const id=formalNumber(target.id);
    const query=detailTargetQuery(target);
    let reason=target.issue || detailNumberIssue(target.id);
    if(!reason && seen.has(id))reason='志愿者编号重复，已跳过';
    if(!reason)seen.add(id);
    let member;
    if(!reason){
      const lookup=lookups?.get(query.key);
      const found=lookups ? (lookup?.members||[]).filter(m=>formalNumber(m.number)===id) : numbers.get(id)||[];
      if(lookups && !lookup)reason='编号尚未查询完成';
      else if(lookup?.reason)reason=lookup.reason;
      else if(!found.length)reason='当前团体未找到此志愿者编号';
      else if(found.length!==1 || !found[0].uid)reason='官网未返回唯一的成员记录';
      else if(selected.has(found[0].uid))reason='官网成员记录重复，已跳过';
      else member=found[0];
    }
    if(reason){issues.push({row:target.row,id,reason});continue;}
    selected.add(member.uid);
    // Only retain official fields, even when this candidate came from a legacy cache.
    const {uid,name,gender,age,role,region,joinedAt,groupHours,groupYearHours}=member;
    matches.push({uid,number:id,name,gender,age,role,region,joinedAt,groupHours,groupYearHours,
      targetRow:target.row,verifiedName:fullDetailName(member,officialRows.get(id))});
  }
  return {matches,issues};
}
