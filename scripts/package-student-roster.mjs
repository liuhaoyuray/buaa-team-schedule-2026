import {createCipheriv, randomBytes} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {gzipSync} from 'node:zlib';
import {decodeAccessKey, nonceLength, rosterHeader} from '../features/students/access.mjs';
import {validateRoster} from '../features/students/model.mjs';

const [inputPath, keyPath] = process.argv.slice(2);
if (!inputPath || !keyPath) {
  throw new Error('Usage: node scripts/package-student-roster.mjs <roster.json> <private-key-file>');
}

const roster = await readFile(inputPath);
const validated = validateRoster(JSON.parse(roster.toString('utf8')));
await mkdir(dirname(keyPath), {recursive: true});
try {
  await writeFile(keyPath, randomBytes(32).toString('base64url') + '\n', {mode: 0o600, flag: 'wx'});
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
const key = decodeAccessKey((await readFile(keyPath, 'utf8')).trim());
const nonce = randomBytes(nonceLength);
const cipher = createCipheriv('aes-256-gcm', key, nonce);
const encrypted = Buffer.concat([
  Buffer.from(rosterHeader), nonce,
  cipher.update(gzipSync(roster)), cipher.final(), cipher.getAuthTag(),
]);
await writeFile(new URL('../features/students/roster.enc', import.meta.url), encrypted);
console.log('Encrypted roster packaged:', validated.records.length, 'records;', encrypted.length, 'bytes.');
