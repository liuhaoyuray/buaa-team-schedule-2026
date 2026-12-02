const stages = new Set(['本科生', '硕士生', '博士生']);
const sources = new Set(['current', 'historical']);
const studentIdFormat = /^(?:[0-9]{7,11}|[A-Z]{2}[A-Z0-9]{6,7})$/;
const normalize = value => value.normalize('NFKC').replace(/[\s\u200b\ufeff]+/g, '').toUpperCase();

export function validateRoster(data) {
  if (data?.version !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || !Array.isArray(data.records) ||
      !data.records.length || data.records.length > 150000) throw new Error('请选择有效的北航学生查询名录。');
  const seen = new Set();
  for (const row of data.records) {
    if (!Array.isArray(row) || row.length !== 6) throw new Error('名录列结构不正确。');
    const [id, name, college, year, stage, source] = row;
    if (typeof id !== 'string' || !studentIdFormat.test(id) || seen.has(id) ||
        typeof name !== 'string' || !name.trim() || name.length > 100 ||
        typeof college !== 'string' || !college.trim() || college.length > 100 ||
        !Number.isInteger(year) || year < 1990 || year > Number(data.date.slice(0, 4)) ||
        !stages.has(stage) || !sources.has(source)) throw new Error('名录含有无法识别或重复的学号记录。');
    seen.add(id);
  }
  return data;
}

export function findStudents(records, {query, year, stage, source}) {
  const term = normalize(query);
  if (term.length < 2) return [];
  const exact = [];
  const partial = [];
  for (const row of records) {
    const [id, name, , admission, degree, evidence] = row;
    if ((year && admission !== Number(year)) || (stage && stage !== degree) || (source && source !== evidence)) continue;
    const candidate = normalize(name);
    if (id === term || candidate === term) exact.push(row);
    else if (candidate.includes(term) || id.startsWith(term)) partial.push(row);
  }
  return exact.concat(partial);
}
