import {compileMonitorFindings,normalizeFindingRecord,quickFindingResult} from './findings-model.mjs?v=1';
import {readMonitorRecordPack} from './record-files.mjs?v=1';
import {readMonitorData} from './access.mjs?v=2';

let source, recordsTask, latestRequest;
const yearlyTasks = new Map();

async function loadRecords({files,key,allowed,blocks}) {
  const chunks = await Promise.all(files.map(file=>readMonitorRecordPack(import.meta.url,file,key,blocks?.[file])));
  return chunks.flat().filter(([uid])=>allowed.has(uid)).map(([uid,rows])=>[uid,rows.map(normalizeFindingRecord)]);
}

async function readYearlyFile(file) {
  if (!yearlyTasks.has(file)) {
    const task = readMonitorData(import.meta.url,'findings/'+file,source.key,{signal:AbortSignal.timeout(12000)})
      .catch(error=>{yearlyTasks.delete(file);throw error;});
    yearlyTasks.set(file,task);
    if (yearlyTasks.size>6) yearlyTasks.delete(yearlyTasks.keys().next().value);
  }
  return yearlyTasks.get(file);
}

async function compute(id,range,limits,kind,entry) {
  if (entry) {
    const result = quickFindingResult(entry,limits);
    if (!result.counts[kind]) return result;
    try {
      const rows = await readYearlyFile(entry[kind].file);
      result[kind] = rows.filter(hit=>hit.hours>limits[kind]);
      if (result[kind].length===result.counts[kind]) return result;
    } catch {
      // A cached directory may refer to a result from an older deployment.
    }
  }
  if (id!==latestRequest) return null;
  recordsTask ||= loadRecords(source).catch(error=>{recordsTask=null;throw error;});
  const records = await recordsTask;
  return id===latestRequest ? compileMonitorFindings(records,range,limits) : null;
}

self.addEventListener('message',async ({data:{id,range,limits,view,entry,initial}})=>{
  try {
    latestRequest = id;
    if (initial) source = initial;
    const result = await compute(id,range,limits,view,entry);
    if (result && id===latestRequest) self.postMessage({id,result});
  } catch (error) {
    self.postMessage({id,error:error.message || '统计暂不可用。'});
  }
});
