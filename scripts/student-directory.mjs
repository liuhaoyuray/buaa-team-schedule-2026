import {validateNumberOwners} from './volunteer-number-pairs.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {buildStudentIndex,packDirectoryStudents,studentFilterOptions} from '../features/students/directory-model.mjs';
import {validateRoster} from '../features/students/model.mjs';

export async function writeStudentDirectory(target,roster) {
  const readJson = async filename => JSON.parse(await fs.readFile(path.join(target,filename),'utf8'));
  const [departments,graduate,volunteer] = await Promise.all([
    readJson('college-codes.json'),readJson('graduate-profiles.json'),readJson('volunteer-status.json'),
  ]);
  if (volunteer?.numbers) validateNumberOwners(volunteer.numbers);
  const students = buildStudentIndex(validateRoster(roster),departments,
    graduate?.version===1 ? graduate.profiles : undefined,volunteer?.version===1 ? volunteer : undefined);
  const current = packDirectoryStudents(students.filter(row=>row.source==='current'));
  const historical = packDirectoryStudents(students.filter(row=>row.source==='historical'));
  const data = {
    'directory-start.json': {
      version:1,date:roster.date,count:current.length,
      unconfirmed:students.filter(row=>row.volunteerUnconfirmed).map(row=>[row.id,row.college]),
      filters:studentFilterOptions(students),rows:current.slice(0,50),
    },
    'directory-current.json': {version:1,rows:current},
    'directory-historical.json': {version:1,rows:historical},
  };
  const contents = Object.entries(data).map(([name,value])=>[name,JSON.stringify(value)+'\n']);
  const revision = createHash('sha256');
  for (const [,value] of contents) revision.update(value);
  await Promise.all(contents.map(async ([name,value])=>{
    const file = path.join(target,name);
    if (await fs.readFile(file,'utf8').catch(()=>null)!==value) await fs.writeFile(file,value);
  }));
  return revision.digest('hex').slice(0,16);
}
