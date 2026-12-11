export const monitorKeyIterations = 600000;
const monitorEncoding = new TextEncoder();

export async function monitorDataBytes(base, name, options) {
  const response = await fetch(new URL(name,base),options);
  if (!response.ok) throw Error('监控数据暂不可用。');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 45) throw Error('监控数据格式异常。');
  return bytes;
}

export async function decryptMonitorData(name, bytes, key) {
  const compressed = await crypto.subtle.decrypt({
    name:'AES-GCM', iv:bytes.subarray(16,28), additionalData:monitorEncoding.encode(name),
  },key,bytes.subarray(28));
  const json = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(json).json();
}

export async function monitorDataKey(password, salt, usages) {
  const material = await crypto.subtle.importKey('raw',monitorEncoding.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({
    name:'PBKDF2',salt,iterations:monitorKeyIterations,hash:'SHA-256',
  }, material, {name:'AES-GCM',length:256},false,usages);
}

export async function unlockMonitorData(base, name, password) {
  const bytes = await monitorDataBytes(base,name,{cache:'no-cache'});
  const key = await monitorDataKey(password,bytes.subarray(0,16),['decrypt']);
  return {key,value:await decryptMonitorData(name,bytes,key)};
}

export async function readMonitorData(base, name, key, options) {
  return decryptMonitorData(name,await monitorDataBytes(base,name,options),key);
}
