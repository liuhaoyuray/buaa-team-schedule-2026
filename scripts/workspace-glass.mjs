import fs from 'node:fs/promises';
import path from 'node:path';

const modules = [
  'students/index.html', 'league/index.html', 'teaching-roster/index.html', 'awards/index.html',
  'volunteer-monitor/index.html', 'volunteer-monitor/publish.html', 'hours.html', 'reimbursement.html', 'signature.html',
  'lottery.html', 'bv2008-members.html',
];

function themeMarkup(html, base, {shell = false, studentDirectory = false} = {}) {
  const assets = '<link rel="stylesheet" href="'+base+'theme/fonts/workspace-fonts-v2.css">'+
    '<link rel="stylesheet" href="'+base+'theme/workspace-glass.css?v=5">'+
    (studentDirectory ?
      '<link rel="preload" as="font" type="font/woff2" href="'+base+'theme/fonts/student-directory-sc.woff2" crossorigin>'+
      '<link rel="stylesheet" href="'+base+'theme/fonts/student-directory-first.css">' : '')+
    (shell ? '<script type="module" src="theme/glisse-loader.mjs?v=1"></script>' : '');
  return html
    .replace(/(<html\b)(?: data-workspace-glass="[^"]*"(?: data-theme="(?:dark|light)")?)?/i,
      '$1 data-workspace-glass="'+(shell ? 'shell" data-theme="light' : 'module')+'"')
    .replace(/<!--GLASS-START-->[\s\S]*?<!--GLASS-END-->/g,'')
    .replace('</head>','<!--GLASS-START-->'+assets+'<!--GLASS-END--></head>');
}

export async function applyWorkspaceGlass(root, template) {
  const publicDir = path.join(root,'public');
  const source = path.join(root,'features/platform');
  const theme = path.join(publicDir,'theme');
  await fs.mkdir(theme,{recursive:true});
  await Promise.all(['workspace-glass.css','glisse-loader.mjs'].map(file=>
    fs.copyFile(path.join(source,file),path.join(theme,file))));
  await Promise.all(modules.map(async file=>{
    const target = path.join(publicDir,file);
    const previous = await fs.readFile(target,'utf8');
    const styled = themeMarkup(previous,file.includes('/') ? '../' : '',{studentDirectory:file==='students/index.html'});
    if (styled !== previous) await fs.writeFile(target,styled);
  }));
  return themeMarkup(template,'',{shell:true})
    .replace(/<div class="workspace-glass-backdrop"[^>]*><\/div>/g,'')
    .replace(/<body[^>]*>/, body=>body+'<div class="workspace-glass-backdrop" data-glisse-backdrop aria-hidden="true"></div>');
}
