import fs from 'node:fs/promises';
import path from 'node:path';
export async function applyReimbursementUpgrade(root,template,app){
  const output=path.join(root,'public');
  await fs.copyFile(path.join(root,'features/reimbursement/index.html'),path.join(output,'reimbursement.html'));
  app=app.replace(/"office":\["[^"]*","[^"]*"\]/,'"office":["报销指南","按费用类别查看材料清单和填写要点"]');
  return {template,app};
}
