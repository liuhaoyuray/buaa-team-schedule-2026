import { sharedRecord, dayKey, sharedFindings } from './shared-model.mjs?v=4';
import {readMonitorRecordPack} from './record-files.mjs?v=1';

let recordsTask;
let allowedStudents;
let blockDirectory;
async function loadRecords(files,key,allowed) {
  const chunks = await Promise.all(files.map(file=>readMonitorRecordPack(import.meta.url,file,key,blockDirectory?.[file])));
  return chunks.flat().filter(([uid])=>allowed.has(uid)).map(([uid,rows])=>[uid,rows.map(raw=>{
    const row = sharedRecord(raw);
    return {...row, normalizedDate:dayKey(row.date)};
  })]);
}

self.addEventListener('message',async ({data:{id,range,limits,files,key,allowed,blocks}})=>{
  try {
    if (allowed) {
      allowedStudents = allowed;
      blockDirectory = blocks;
    }
    recordsTask ||= loadRecords(files,key,allowedStudents).catch(error=>{recordsTask=null;throw error;});
    const records = await recordsTask;
    const result = {activity:[],day:[],observed:0};
    for (const [uid,all] of records) {
      const selected = all.filter(row=>row.normalizedDate && row.normalizedDate>=range.start && row.normalizedDate<=range.end);
      if (!selected.length) continue;
      result.observed++;
      for (const kind of ['activity','day']) {
        for (const hit of sharedFindings(selected,range,kind,limits?.[kind])) {
          result[kind].push({uid,label:hit.label,hours:hit.hours,records:hit.records.map(({name,date,hours})=>({name,date,hours}))});
        }
      }
    }
    for (const kind of ['activity','day']) {
      result[kind].sort((a,b)=>b.hours-a.hours || a.label.localeCompare(b.label,'zh-CN'));
    }
    self.postMessage({id,result});
  } catch (error) {
    self.postMessage({id,error:error.message || '统计暂不可用。'});
  }
});
