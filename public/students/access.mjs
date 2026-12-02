export const rosterHeader = 'BUAADIR1';
export const nonceLength = 12;
const maxPackageSize = 15 * 1024 * 1024;

export function decodeAccessKey(value) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) throw new Error('请核对访问口令。');
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}

export async function readCloudRoster(accessKey) {
  const rawKey = decodeAccessKey(accessKey);
  const response = await fetch(new URL('roster.enc', import.meta.url), {cache: 'no-cache'});
  if (!response.ok || Number(response.headers.get('content-length')) > maxPackageSize) {
    throw new Error('暂时无法读取云端名录，请稍后重试。');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const payloadOffset = rosterHeader.length + nonceLength;
  if (bytes.length <= payloadOffset + 16 || bytes.length > maxPackageSize ||
      new TextDecoder().decode(bytes.subarray(0, rosterHeader.length)) !== rosterHeader) {
    throw new Error('云端名录文件异常，请稍后重试。');
  }
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  const iv = bytes.subarray(rosterHeader.length, payloadOffset);
  let compressed;
  try {
    compressed = await crypto.subtle.decrypt({name: 'AES-GCM', iv}, key, bytes.subarray(payloadOffset));
  } catch (error) {
    if (error.name !== 'OperationError') throw error;
    throw new Error('访问口令不正确或已更新。', {cause: error});
  }
  const contents = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(contents).json();
}
