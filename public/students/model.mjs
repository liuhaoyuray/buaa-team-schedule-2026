const stages = new Set(['本科生', '硕士生', '博士生']);
const sources = new Set(['current', 'historical']);
const studentIdFormat = /^(?:[0-9]{7,11}|[A-Z]{2}[A-Z0-9]{6,7})$/;
export const excludeFromCampusRoster = id => typeof id==='string' && /^76\d{6}$/.test(id);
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
  if (data.profiles !== undefined && (!data.profiles || typeof data.profiles !== 'object' ||
      Array.isArray(data.profiles) || Object.entries(data.profiles).some(([id,fields]) =>
        !seen.has(id) || !Array.isArray(fields) || fields.length !== 3 ||
        fields.some(value=>typeof value !== 'string' || value.length > 180)))) {
    throw new Error('学生名录的补充字段格式异常。');
  }
  return data;
}

export function findStudents(records, {query, year, stage, source}) {
  const term = normalize(query);
  const exact = [];
  const partial = [];
  for (const row of records) {
    const [id, name, , admission, degree, evidence] = row;
    if ((year && admission !== Number(year)) || (stage && stage !== degree) || (source && source !== evidence)) continue;
    const candidate = term ? normalize(name) : '';
    if (!term || id === term || candidate === term) exact.push(row);
    else if (candidate.includes(term) || id.startsWith(term)) partial.push(row);
  }
  return exact.concat(partial);
}
