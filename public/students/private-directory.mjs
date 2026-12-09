import {readMonitorData, unlockMonitorData} from '../volunteer-monitor/access.mjs';

const allBuckets = Array.from({length:64},(_,index)=>'protected/'+index.toString(16).padStart(2,'0')+'.bin');
const encoder = new TextEncoder();

async function fileFor(id) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(id)));
  return allBuckets[digest[0]&63];
}

const asMap = value => new Map(value.map(([id,...fields])=>[id,fields]));

export const privateStudentLabels = Object.freeze(['身份证号','出生日期','联系电话']);

export function privateStudentFields(values) {
  return privateStudentLabels.map((label,index)=>[
    label,String(values?.[index] ?? '').trim() || '在校名录未登记',
  ]);
}

export function createPrivateDirectory(base) {
  let key;
  let generation = 0;
  let pendingAll;
  const buckets = new Map();

  function close() {
    generation++;
    key = undefined;
    pendingAll = undefined;
    buckets.clear();
  }

  function read(file) {
    if (!key) return Promise.reject(Error('请先解锁敏感资料。'));
    if (!buckets.has(file)) {
      const request = readMonitorData(base,file,key,{cache:'no-cache',signal:AbortSignal.timeout(15000)})
        .then(asMap).catch(error=>{
          if (buckets.get(file)===request) buckets.delete(file);
          throw error;
        });
      buckets.set(file,request);
    }
    return buckets.get(file);
  }

  async function readFiles(files) {
    const opening = generation;
    const results = new Map();
    for (let start=0;start<files.length;start+=8) {
      if (opening!==generation) throw Error('敏感资料已锁定。');
      const group = files.slice(start,start+8);
      const settled = await Promise.allSettled(group.map(read));
      for (const [i,file] of group.entries()) results.set(file,settled[i]);
    }
    return results;
  }

  return {
    get unlocked() { return Boolean(key); },
    close,
    async unlock(id,password) {
      close();
      const opening = generation;
      const file = await fileFor(id);
      const decoded = await unlockMonitorData(base,file,password);
      if (opening !== generation) return false;
      buckets.set(file,Promise.resolve(asMap(decoded.value)));
      key = decoded.key;
      return true;
    },
    async forStudent(id) {
      const opening = generation;
      const file = await fileFor(id);
      const rows = await read(file);
      if (opening!==generation) throw Error('敏感资料已锁定。');
      return rows.get(id);
    },
    async forStudents(ids) {
      const files = await Promise.all(ids.map(fileFor));
      const lists = await readFiles([...new Set(files)]);
      return {
        fields:new Map(ids.map((id,i)=>[id,lists.get(files[i]).value?.get(id)])),
        failed:new Set(ids.filter((_,i)=>lists.get(files[i]).status==='rejected')),
      };
    },
    all() {
      if (!pendingAll) {
        const opening = generation;
        pendingAll = (async ()=>{
          const fields = new Map();
          const lists = await readFiles(allBuckets);
          for (const result of lists.values()) {
            if (result.status==='rejected') throw result.reason;
            for (const [id,value] of result.value) fields.set(id,value);
          }
          return {fields};
        })().catch(error=>{
          if (opening===generation) pendingAll = undefined;
          throw error;
        });
      }
      return pendingAll;
    },
  };
}
