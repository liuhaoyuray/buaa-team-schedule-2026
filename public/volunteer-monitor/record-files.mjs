import {decryptMonitorData, monitorDataBytes, readMonitorData} from './access.mjs?v=2';

export const recordBlockKey = uid => uid.slice(0,2);
const blockName = (file,block) => 'records/'+file+'/'+block;

export async function packMonitorRecords(file,rows,encode) {
  const groups = new Map();
  for (const row of rows) {
    const block = recordBlockKey(row[0]);
    if (!groups.has(block)) groups.set(block,[]);
    groups.get(block).push(row);
  }
  const parts = [];
  const blocks = {};
  let size = 0;
  for (const [block,group] of [...groups].sort(([a],[b])=>a.localeCompare(b))) {
    const bytes = await encode(blockName(file,block),group);
    blocks[block] = [size,bytes.length];
    parts.push(bytes);
    size += bytes.length;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part,offset);
    offset += part.length;
  }
  return {bytes,blocks};
}

export async function readMonitorStudentBlock(base,file,key,blocks,uid) {
  const name = 'records/'+file;
  if (!blocks) return readMonitorData(base,name,key);
  const block = recordBlockKey(uid);
  const span = blocks[block];
  if (!span) return [];
  const [start,length] = span;
  const end = start+length-1;
  const response = await fetch(new URL(name,base),{
    headers:{Range:'bytes='+start+'-'+end},priority:'high',
  });
  if (!response.ok) throw Error('个人明细暂不可用，请重新打开。');
  const body = new Uint8Array(await response.arrayBuffer());
  if (response.status===206) {
    const range = response.headers.get('Content-Range') || '';
    if (!range.startsWith('bytes '+start+'-'+end+'/') || body.length!==length) {
      throw Error('个人明细数据不完整，请重新打开。');
    }
  } else if (body.length<start+length) {
    throw Error('个人明细数据不完整，请重新打开。');
  }
  const segment = response.status===206 ? body : body.subarray(start,start+length);
  return decryptMonitorData(blockName(file,block),segment,key);
}

export async function readMonitorRecordPack(base,file,key,blocks) {
  const name = 'records/'+file;
  if (!blocks) return readMonitorData(base,name,key);
  const bytes = await monitorDataBytes(base,name);
  const groups = await Promise.all(Object.entries(blocks).map(([block,[start,length]])=>
    decryptMonitorData(blockName(file,block),bytes.subarray(start,start+length),key)));
  return groups.flat();
}
