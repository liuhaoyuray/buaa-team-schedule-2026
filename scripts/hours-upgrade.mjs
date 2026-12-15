import fs from 'node:fs/promises';
import path from 'node:path';

// Run on every source sync, including unchanged timetable releases.
export async function applyHoursUpgrade(root,template,app){
 const feature=path.join(root,'features/hours'),output=path.join(root,'public');
 template=template.replace(/<!--HOURS-NAV-->[\s\S]*?<!--\/HOURS-NAV-->/g,'').replace(/<!--HOURS-HOME-->[\s\S]*?<!--\/HOURS-HOME-->/g,'').replace(/<!--HOURS-VIEW-->[\s\S]*?<!--\/HOURS-VIEW-->/g,'');
 const view=await fs.readFile(path.join(feature,'toolbox.html'),'utf8');
 template=template.replace(/<style id="hours-nav-css">[\s\S]*?<\/style>/g,'')
  .replace('<section id="queryView"',()=> '<!--HOURS-VIEW-->'+view+'<!--/HOURS-VIEW--><section id="queryView"');
 app=app.replace(/\n\/\* HOURS_FRAME_START \*\/[\s\S]*?\/\* HOURS_FRAME_END \*\//g,'')
  .replace(/"(?:hours|bvtools)":\["[^"]*","[^"]*"\],/g,'')
  .replace('const titles={','const titles={"bvtools":["志愿北京工具箱","安装与使用志愿北京脚本"],');
 for(const name of ['core.mjs','io.mjs','hours-app.mjs','hours.css'])await fs.copyFile(path.join(feature,name),path.join(output,name));
 await fs.copyFile(path.join(feature,'index.html'),path.join(output,'hours.html'));
 await fs.cp(path.join(feature,'vendor'),path.join(output,'vendor'),{recursive:true});
 return {template,app};
}
