import { decryptMonitorData, monitorDataKey } from './access.mjs';
import { encodeMonitorBytes } from './publish-api.mjs';

const storeName = 'settings';
const tokenName = 'github-publish-token.bin';

async function deviceTokenStorage(mode, action) {
  const db = await new Promise((resolve,reject)=>{
    const open = indexedDB.open('buaa-team-schedule-2026-monitor-publish',1);
    open.onupgradeneeded = ()=>open.result.createObjectStore(storeName);
    open.onsuccess = ()=>resolve(open.result);
    open.onerror = ()=>reject(open.error);
  });
  try {
    return await new Promise((resolve,reject)=>{
      const transaction = db.transaction(storeName,mode);
      const request = action(transaction.objectStore(storeName));
      transaction.oncomplete = ()=>resolve(request.result);
      transaction.onabort = ()=>reject(transaction.error || request.error);
    });
  } finally {
    db.close();
  }
}

export function readDeviceToken() {
  return deviceTokenStorage('readonly',store=>store.get(tokenName));
}

export function clearDeviceToken() {
  return deviceTokenStorage('readwrite',store=>store.delete(tokenName));
}

export async function rememberDeviceToken(password, token) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await monitorDataKey(password,salt,['encrypt']);
  const bytes = await encodeMonitorBytes(tokenName,token,salt,key);
  await deviceTokenStorage('readwrite',store=>store.put(bytes,tokenName));
}

export async function unlockDeviceToken(password,bytes) {
  const key = await monitorDataKey(password,bytes.subarray(0,16),['decrypt']);
  return decryptMonitorData(tokenName,bytes,key);
}
