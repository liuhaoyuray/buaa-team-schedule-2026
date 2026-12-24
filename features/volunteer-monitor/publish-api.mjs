const encoder = new TextEncoder();
export async function encodeMonitorBytes(name, value, salt, key) {
  const json = new Blob([JSON.stringify(value)+'\n']).stream();
  const gzip = await new Response(json.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({
    name:'AES-GCM',iv,additionalData:encoder.encode(name),
  }, key, gzip));
  const bytes = new Uint8Array(salt.length+iv.length+cipher.length);
  bytes.set(salt);
  bytes.set(iv,salt.length);
  bytes.set(cipher,salt.length+iv.length);
  return bytes;
}
