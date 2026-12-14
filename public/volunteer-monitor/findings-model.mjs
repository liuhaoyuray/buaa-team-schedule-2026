import {dayKey,defaultMonitorLimits,sharedFindings,sharedRecord} from './shared-model.mjs?v=4';

export const findingKinds = ['activity','day'];

export function normalizeFindingRecord(raw) {
  const row = sharedRecord(raw);
  return {...row,normalizedDate:dayKey(row.date)};
}

function addStudent(result,uid,rows,range,limits) {
  if (!rows.length) return;
  result.observed++;
  for (const kind of findingKinds) {
    for (const hit of sharedFindings(rows,range,kind,limits[kind])) {
      const records = hit.records.map(({name,date,hours,activityId})=>({name,date,hours,...activityId?{activityId}:{}}));
      result[kind].push({uid,label:hit.label,hours:hit.hours,records});
    }
  }
}

function emptyResult() {
  return {observed:0,activity:[],day:[]};
}

function sortResult(result) {
  for (const kind of findingKinds) {
    result[kind].sort((a,b)=>b.hours-a.hours || a.label.localeCompare(b.label,'zh-CN') ||
      a.uid.localeCompare(b.uid));
  }
  return result;
}

export function compileMonitorFindings(records,range,limits) {
  const result = emptyResult();
  for (const [uid,rows] of records) {
    addStudent(result,uid,rows.filter(({normalizedDate})=>
      normalizedDate && normalizedDate>=range.start && normalizedDate<=range.end),range,limits);
  }
  return sortResult(result);
}

export async function planYearlyFindings(records,allowed,digest) {
  const results = new Map();
  for (const [uid,rows] of records) {
    if (!allowed.has(uid)) continue;
    const periods = new Map();
    for (const raw of rows) {
      const row = normalizeFindingRecord(raw);
      const year = row.normalizedDate.slice(0,4);
      if (!year) continue;
      if (!periods.has(year)) periods.set(year,[]);
      periods.get(year).push(row);
    }
    for (const [year,selected] of periods) {
      if (!results.has(year)) results.set(year,emptyResult());
      addStudent(results.get(year),uid,selected,{start:year+'-01-01',end:year+'-12-31'},defaultMonitorLimits);
    }
  }
  const years = {}, files = new Map();
  for (const [year,raw] of results) {
    const result = sortResult(raw);
    const entry = years[year] = {observed:result.observed};
    for (const kind of findingKinds) {
      const rows = result[kind];
      const totals = new Map();
      for (const {hours} of rows) totals.set(hours,(totals.get(hours) || 0)+1);
      const file = rows.length ? year+'-'+kind+'-'+(await digest(JSON.stringify(rows))).slice(0,16)+'.bin' : '';
      if (file) files.set(file,rows);
      entry[kind] = {file,totals:[...totals]};
    }
  }
  return {years,files};
}

export function yearlyFindingsEntry(years,range,limits) {
  if (!years) return null;
  const year = range.start.slice(0,4);
  if (!/^\d{4}$/.test(year) || range.start!==year+'-01-01' || range.end!==year+'-12-31' ||
      findingKinds.some(kind=>limits[kind]<defaultMonitorLimits[kind])) return null;
  return years[year] || {observed:0};
}

export function yearlyFindingFiles(index) {
  return Object.values(index?.yearFindings || {}).flatMap(year=>findingKinds.map(kind=>year[kind]?.file).filter(Boolean));
}

export function quickFindingResult(entry,limits) {
  const counts = {};
  for (const kind of findingKinds) {
    counts[kind] = (entry[kind]?.totals || []).reduce((count,[hours,total])=>hours>limits[kind] ? count+total : count,0);
  }
  return {observed:entry.observed,counts,activity:[],day:[]};
}
