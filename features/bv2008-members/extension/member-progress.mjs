const memberProgressChunkSize = 128;
export const memberHistoryLock = 'member-import-history';

export async function clearMemberProgress(storage, key) {
  const savedKeys = (await storage.getKeys()).filter(value => {
    if (!/^members:[a-f0-9]{64}(?::(?:checkpoint|campus-v1|results:\d+))?$/.test(value)) return false;
    return !key || value === key || value.startsWith(key + ':');
  });
  // The time-entry tool also uses the hashed batch key format for its own history.
  const checkpoints = savedKeys.filter(value => value.endsWith(':checkpoint') || value.endsWith(':campus-v1'));
  const legacyKeys = savedKeys.filter(value => !value.includes(':', 'members:'.length));
  const legacyMemberKeys = await Promise.all(legacyKeys.map(async value => {
    const saved = (await storage.get(value))[value];
    return saved && Object.hasOwn(saved,'results') ? value : null;
  }));
  await storage.remove([...checkpoints,...legacyMemberKeys.filter(Boolean)]);
  await storage.remove(savedKeys.filter(value => value.includes(':results:')));
}

export function createMemberProgress(storage) {
  const progressChunks = new WeakMap();
  const readValue = async key => (await storage.get(key))[key];
  const checkpointKey = key => key + ':checkpoint';
  const chunkKey = (key, chunk) => key + ':results:' + chunk;

  return {
    async read(key) {
      const checkpoint = await readValue(checkpointKey(key));
      if (!checkpoint) return undefined;
      const chunks = new Map(await Promise.all(checkpoint.chunks.map(async chunk => {
        const values = await readValue(chunkKey(key, chunk));
        if (!values) throw Error('录入进度不完整，请先核对官网结果。');
        return [chunk, values];
      })));
      const job = {
        inFlight: checkpoint.inFlight,
        results: Object.assign({}, ...chunks.values()),
      };
      progressChunks.set(job, chunks);
      return job;
    },
    async write(key, job, rows) {
      const chunks = progressChunks.get(job) || new Map();
      const changed = new Set();
      for (const row of rows) {
        const chunk = Math.floor((row - 1) / memberProgressChunkSize);
        const values = chunks.get(chunk) || {};
        const result = job.results[row];
        if (result) values[row] = result;
        else delete values[row];
        chunks.set(chunk, values);
        changed.add(chunk);
      }
      // Leave the in-flight marker in place until its result is durable.
      for (const chunk of changed) {
        await storage.set({[chunkKey(key, chunk)]: chunks.get(chunk)});
      }
      await storage.set({[checkpointKey(key)]: {inFlight: job.inFlight, chunks: [...chunks.keys()]}});
      progressChunks.set(job, chunks);
    },
  };
}
