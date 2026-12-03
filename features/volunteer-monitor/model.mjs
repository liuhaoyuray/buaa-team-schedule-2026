export const monitorKeys = {
  roster: 'buaa-monitor-roster-v1',
  scope: 'buaa-monitor-scope-v1',
  report: 'buaa-monitor-report-v1',
  progress: 'buaa-monitor-progress-v1',
};
const monitorName = value => String(value ?? '').normalize('NFKC').replace(/[\s\u200b\u200c\ufeff]+/g, '');
const sumHours = rows => Math.round(rows.reduce((total, row) => total + row.hours, 0) * 1000000) / 1000000;

export function matchStudents(school, members, confirmed = {}) {
  const schoolById = new Map();
  const currentByName = new Map();
  const historical = new Set();
  const memberNameCounts = new Map();
  for (const row of school) {
    const [id, name, college, year, stage, source] = row;
    const item = {id, name, college, year, stage, source};
    schoolById.set(id, item);
    const key = monitorName(name);
    if (source !== 'current') { historical.add(key); continue; }
    if (!currentByName.has(key)) currentByName.set(key, []);
    currentByName.get(key).push(item);
  }
  for (const member of members) {
    const key = monitorName(member.name);
    memberNameCounts.set(key, (memberNameCounts.get(key) || 0) + 1);
  }
  const linkedIds = new Map();
  for (const member of members) {
    const id = Object.hasOwn(confirmed, member.uid) ? confirmed[member.uid] : null;
    if (id) linkedIds.set(id, (linkedIds.get(id) || 0) + 1);
  }
  return members.map(member => {
    const key = monitorName(member.name);
    const id = Object.hasOwn(confirmed, member.uid) ? confirmed[member.uid] : null;
    const linked = schoolById.get(id);
    const candidates = key ? (currentByName.get(key) || []) : [];
    if (linked && linkedIds.get(id) === 1 && monitorName(linked.name) === key) {
      return {...member, match: linked.source === 'current' ? 'confirmed' : 'historical', student: linked, candidates};
    }
    if (candidates.length === 1 && memberNameCounts.get(key) === 1 && !linkedIds.has(candidates[0].id)) {
      return {...member, match: 'candidate', student: candidates[0], candidates};
    }
    return {...member, match: candidates.length ? 'ambiguous' : historical.has(key) ? 'historical' : 'unmatched', candidates};
  });
}

function hoursGroups(rows, type) {
  const groups = new Map();
  for (const row of rows) {
    const key = type === 'activity'
      ? monitorName(row.name)
      : String(row.date ?? '').match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/)?.slice(1)
        .map((part, index) => index ? part.padStart(2, '0') : part).join('-');
    if (!key || !Number.isFinite(row.hours)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const limit = type === 'activity' ? 50 : 10;
  return [...groups].flatMap(([key, records]) => {
    const hours = sumHours(records);
    return hours > limit
      ? [{label: type === 'activity' ? records[0].name : key, hours, records}] : [];
  });
}

export function volunteerFindings(snapshot) {
  return {
    uid: snapshot.uid,
    checkedAt: snapshot.checkedAt,
    total: sumHours(snapshot.records),
    activity: hoursGroups(snapshot.records, 'activity'),
    day: hoursGroups(snapshot.records, 'day'),
  };
}

export function volunteerChanges(previous, current, seenAt) {
  if (!previous || !current) return [];
  const key = row => JSON.stringify([row.name, row.date, row.hours, row.notes ?? '']);
  const left = new Map();
  const right = new Map();
  for (const [items, map] of [[previous.records, left], [current.records, right]]) {
    for (const row of items) {
      const id = key(row);
      const entry = map.get(id) || {count: 0, row};
      entry.count += 1;
      map.set(id, entry);
    }
  }
  const changes = [];
  for (const [map, other, type] of [[right, left, '出现'], [left, right, '减少']]) {
    for (const [id, entry] of map) {
      const count = entry.count - (other.get(id)?.count || 0);
      if (count > 0) changes.push({...entry.row, uid: current.uid, seenAt, type, count});
    }
  }
  return changes;
}

export function readMonitorCsv(csv) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const text = csv.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && !field) quoted = true;
    else if (char === ',' || char === '\r' || char === '\n') {
      row.push(field); field = '';
      if (char !== ',') {
        if (char === '\r' && text[i + 1] === '\n') i += 1;
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else field += char;
  }
  if (quoted) throw Error('CSV 引号未闭合。');
  if (field || row.length) rows.push([...row, field]);
  const columns = rows.shift();
  return (rows.map(values => Object.fromEntries((columns || []).map((key, index) => [key, values[index] ?? '']))));
}
