// 以原始回执行号连接，不能用 Object.keys(学号表) 的位置配对。
const validNumber = n => typeof n === 'string' && /^[0-9A-Z]+(?:-[0-9A-Z]+)*$/.test(n) && n.length <= 30;

export function validateNumberOwners(numbers) {
  const seen = new Set();
  for (const [id, number] of Object.entries(numbers)) {
    if (!id || !validNumber(number) || seen.has(number)) throw Error('志愿者编号无效或重复，请按原表复核');
    seen.add(number);
  }
}

// accounts 中的 sourceRow 必须来自原始回执，或在读入原表时保留。
// 已有归属的变更必须明确提供旧编号，整批通过后才返回新名录。
export function pairVolunteerNumbers(numbers, rows, accounts) {
  if (!Array.isArray(rows) || !Array.isArray(accounts) || !rows.length || rows.length !== accounts.length)
    throw Error('须提供等长的原表行和账号列表');
  const byRow = new Map();
  for (const account of accounts) {
    const {sourceRow, number} = account;
    if (!Number.isSafeInteger(sourceRow) || sourceRow < 1 || byRow.has(sourceRow) || !validNumber(number))
      throw Error('回执行号重复、缺失或编号不是有效文本');
    byRow.set(sourceRow, account);
  }
  const next = {...numbers};
  const seen = new Set();
  for (const row of rows) {
    const {sourceRow, studentId, expectedNumber} = row;
    const account = byRow.get(sourceRow);
    if (!account || typeof studentId !== 'string' || !studentId || seen.has(studentId))
      throw Error('原表行号缺失或学号重复');
    if ((numbers[studentId] ?? null) !== (expectedNumber ?? null))
      throw Error('原编号已变动，请重新核对');
    const fields = ['studentId','name','age','gender'];
    if (fields.some(k => account[k] != null && account[k] !== '' && account[k] !== row[k]))
      throw Error('第 '+sourceRow+' 行账号与学籍信息冲突');
    if (!account.studentId && !account.name && !(Number.isInteger(account.age) && account.gender))
      throw Error('第 '+sourceRow+' 行缺少核对依据');
    byRow.delete(sourceRow);
    seen.add(studentId);
    next[studentId] = account.number;
  }
  validateNumberOwners(next);
  return next;
}
