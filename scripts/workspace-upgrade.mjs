import fs from 'node:fs/promises';
import path from 'node:path';
import {common, monitorShortcuts, mobileDefaults, mobileLabels, groups, homeGroups, icon, routeLink, routes, standaloneRoutes} from '../features/workspace/navigation.mjs';
import {writeStudentDirectory} from './student-directory.mjs';

function sections(entries) {
 return entries.map(({label, ids})=>
  '<section class="ws-route-group"><h3>'+label+'</h3><div>'+ids.map(id=>routeLink(id,true)).join('')+'</div></section>').join('');
}

function mobileNavigation() {
 return ['home',...mobileDefaults].map(id=>'<button type="button" data-ws-route="'+id+'" aria-label="'+routes[id][0]+'">'+icon(id)+'<span>'+mobileLabels[id]+'</span></button>').join('')+
  '<button type="button" id="wsMoreButton" aria-haspopup="dialog">'+icon('more')+'<span>全部</span></button>';
}

export async function applyWorkspaceUpgrade(root,template,app){
 const dir=path.join(root,'features/workspace');
 const read=name=>fs.readFile(path.join(dir,name),'utf8');
 const [homeSource,barSource,query,dialogSource,css,js,gallery]=await Promise.all(['home.html','workspace.html','query-tools.html','dialogs.html','workspace.css','workspace.js','gallery.html'].map(read));
 const home=homeSource.replace('<!--HOME-COMMON-->',common.map(id=>routeLink(id,true)).join(''))
  .replace('<!--HOME-GROUPS-->',sections(homeGroups));
 const bar=barSource.replace('<!--SEARCH-ICON-->',icon('search')).replace('<!--LIST-ICON-->',icon('directory'));
 const dialogs=dialogSource.replace('<!--DIALOG-ROUTES-->',sections(groups))
  .replace('<!--MOBILE-ROUTES-->',mobileNavigation()).replace('<!--SEARCH-ICON-->',icon('search'));
 template=template.replace(/<!--WS-[A-Z]+-->[\s\S]*?<!--\/WS-[A-Z]+-->/g,'').replace(/<style id="buaa-workspace-style">[\s\S]*?<\/style>\s*/g,'');
 const block=(name,html)=>'<!--WS-'+name+'-->'+html+'<!--/WS-'+name+'-->';
 template=template.replace('<main>','<main>'+block('BAR',bar));
 template=template.replace('<section id="queryView"',block('HOME',home)+block('GALLERY',gallery.trim())+'<section id="queryView"');
 template=template.replace('<section id="queryView"',block('LEAGUE','<section id="leagueView" class="view" aria-label="团统数据查询"><iframe class="league-frame" title="团统数据查询" src="league/index.html" loading="lazy"></iframe></section>')+'<section id="queryView"');
 const students = '<section id="studentsView" class="view" aria-label="学生信息查询"><iframe class="student-directory-frame" title="学生信息查询" src="students/index.html?v=11" loading="lazy"></iframe></section>';
 template=template.replace('<section id="queryView"',block('STUDENTS',students)+'<section id="queryView"');
 const teachingRoster = '<section id="teaching-rosterView" class="view" aria-label="历届研支团"><iframe class="teaching-roster-frame" title="历届研究生支教团" src="teaching-roster/index.html" loading="lazy"></iframe></section>';
 template=template.replace('<section id="queryView"',block('TEACHINGROSTER',teachingRoster)+'<section id="queryView"');
 template=template.replace('<div class="results" id="results">',block('QUERY',query)+'<div class="results" id="results">');
 template=template.replace('<div class="results" id="results"></div>','<div class="results" id="results"></div>'+block('PAGER','<div id="wsPagination" class="ws-pagination" aria-label="查询结果分页"></div>'));
 template=template.replace('<script>/*__DATA__*/</script>',block('DIALOGS',dialogs)+'<script>/*__DATA__*/</script>');
 template=template.replace('<head>','<head>'+block('MONITORLINK','<script>if(location.hash==="#volunteer-monitor")location.replace('+JSON.stringify(standaloneRoutes['volunteer-monitor'])+');</script>'));
 template=template.replace('</head>','<style id="buaa-workspace-style">\n'+css+'\n</style>\n</head>');
 app=app.replace(/\n\/\* WORKSPACE_UPGRADE_START \*\/[\s\S]*?\/\* WORKSPACE_UPGRADE_END \*\//g,'');
 const studentsTitle='"students":["学生信息查询","浏览并筛选在校学生名录。"],';
 app=app.includes('"students":[')
  ? app.replace(/"students":\["学生信息查询","[^"]*"\],/,studentsTitle)
  : app.replace('const titles={','const titles={'+studentsTitle);
 app=app.replace(/"volunteer-monitor":\["学生志愿时长监控","[^"]*"\],/,'');
 if(!app.includes('"teaching-roster":['))app=app.replace('const titles={','const titles={"teaching-roster":["历届研支团","查询各届成员与服务单位。"],');
 if(!app.includes('"league":['))app=app.replace('const titles={','const titles={"league":["团统数据","查询团组织和团员统计。"],');
 if(!app.includes('"gallery":['))app=app.replace('const titles={','const titles={"gallery":["活动记录与照片","浏览北航志愿服务活动照片。"],');
 if(!app.includes('"home":["部门工作台"'))app=app.replace('const titles={','const titles={"home":["部门工作台","把两部门的日常协作，安排得更从容。"],');
 app=app.replace("if(view==='duty')renderDuty()}","if(view==='duty')renderDuty();if(window.WorkspaceApp)window.WorkspaceApp.onView(view)}");
 app=app.replace('function renderResults(){','function renderResultsOriginal(){').replace('function runQuery(){','function runQueryOriginal(){')
  .replace('function persistSelectionOriginal(){','function persistSelection(){');
 app=app.replace('visibleBottom=Math.min(innerHeight,rect.bottom)','visibleBottom=Math.min(innerHeight,rect.bottom,document.querySelector(\'.ws-mobile-nav\')?.getBoundingClientRect().top||innerHeight)');
 app=app.replace(/frame\.src='lottery\.html\?v=[^']*'/,"frame.src='lottery.html?v=20261024-workspace3'");
 const navigation=Object.entries(routes).map(([id,[label,description,aliases]])=>({id,label,short:mobileLabels[id],description,aliases:aliases||'',icon:icon(id),group:groups.find(group=>group.ids.includes(id))?.label||'',href:standaloneRoutes[id]}));
 app+='\n/* WORKSPACE_UPGRADE_START */\n'+js.replace('/*__NAVIGATION__*/[]',()=>JSON.stringify([...navigation,...monitorShortcuts]))+'\nwindow.addEventListener("message",e=>{const f=document.querySelector(".league-frame");if(f&&e.source===f.contentWindow&&e.origin===location.origin&&e.data?.type==="league-height"&&Number.isFinite(e.data.height))f.style.height=Math.min(30000,Math.max(850,e.data.height))+"px"});\n/* WORKSPACE_UPGRADE_END */';
 await fs.mkdir(path.join(root,'public/league'),{recursive:true});
 for(const name of ['index.html','league.css','league.js','model.mjs','data.json'])await fs.copyFile(path.join(root,'features/league',name),path.join(root,'public/league',name));
 const studentTarget=path.join(root,'public/students');
 await fs.mkdir(studentTarget,{recursive:true});
 for(const name of ['index.html','styles.css','site-scope.mjs','directory-ui.css','app.mjs','model.mjs','directory-model.mjs','private-directory.mjs','roster.json','graduate-profiles.json','volunteer-status.json']){
  await fs.copyFile(path.join(root,'features/students',name),path.join(studentTarget,name));
 }
 const roster=JSON.parse(await fs.readFile(path.join(root,'features/students/roster.json'),'utf8'));
 const records=roster.records.filter(row=>row[5]==='current');
 const profiles=Object.fromEntries(records.flatMap(([id])=>roster.profiles?.[id] ? [[id,roster.profiles[id]]] : []));
 const currentRoster=JSON.stringify({...roster,records,profiles})+'\n';
 const currentRosterFile=path.join(studentTarget,'roster.current.json');
 if (await fs.readFile(currentRosterFile,'utf8').catch(()=>null)!==currentRoster) await fs.writeFile(currentRosterFile,currentRoster);
 await fs.copyFile(path.join(root,'features/office/colleges.json'),path.join(studentTarget,'college-codes.json'));
 const directoryRevision=await writeStudentDirectory(studentTarget,roster);
 const studentPage=path.join(studentTarget,'index.html');
 const studentMarkup=await fs.readFile(studentPage,'utf8');
 await fs.writeFile(studentPage,studentMarkup.replace('href="directory-start.json"',
  'href="directory-start.json?v='+directoryRevision+'"'));
 const monitorTarget=path.join(root,'public/volunteer-monitor');
 await fs.mkdir(monitorTarget,{recursive:true});
 const monitorSource=path.join(root,'features/volunteer-monitor');
 for(const name of ['monitor.css','project-alerts.mjs','brief.mjs','brand-buaa.png','brand-buaa-name.png','brand-youth-league.png','brand-volunteers.png','app.mjs','server-client.mjs','annual.mjs','annual-model.mjs','activity-scope.mjs','directory.mjs','model.mjs','shared-model.mjs','review-model.mjs','review-worker.mjs','cup.mjs','findings-worker.mjs','findings-model.mjs','access.mjs','record-files.mjs','campus-scope.mjs','view-model.mjs','publish.html','publish.css','publish.mjs','publish-api.mjs','publish-model.mjs','project-catalog.mjs','device-publish-token.mjs'])await fs.copyFile(path.join(monitorSource,name),path.join(monitorTarget,name));
 const [monitorPage,monitorPanel]=await Promise.all(['index.html','panel.html'].map(name=>fs.readFile(path.join(monitorSource,name),'utf8')));
 await fs.writeFile(path.join(monitorTarget,'index.html'),monitorPage.replace('<!--MONITOR-PANEL-->',()=>monitorPanel.trim()));
 const rosterTarget=path.join(root,'public/teaching-roster');
 await fs.mkdir(rosterTarget,{recursive:true});
 for(const name of ['index.html','roster.css','roster.js','data.json','service-hours.json']){
  await fs.copyFile(path.join(root,'features/teaching-roster',name),path.join(rosterTarget,name));
 }
 return {template,app};
}

export async function applyWorkspaceShell(root,template,app){
 const css=(await Promise.all(['shell.css','mobile.css'].map(name=>fs.readFile(path.join(root,'features/workspace',name),'utf8')))).join('\n');
 const sidebar=routeLink('home')+groups.filter(group=>group.sidebar.length).map(group=>
  '<div class="ws-nav-group"><p>'+group.label+'</p>'+group.sidebar.map(id=>routeLink(id)).join('')+'</div>').join('');
 const utility='<button type="button" id="officeMore" class="ws-all-tools" aria-haspopup="dialog">'+icon('more')+'<span>全部功能</span></button>';
 template=template.replace(/<nav aria-label="主导航">[\s\S]*?<\/nav>\s*<button\b[^>]*\bid="officeMore"[^>]*>[\s\S]*?<\/button>/,
  '<nav aria-label="主导航">'+sidebar+'</nav>'+utility);
 // The source page may still have a selection button and statistics in its original sidebar.
 template=template.replace(/<aside>[\s\S]*?<\/aside>/,markup=>markup
  .replace(/<button\b[^>]*id="openSelection"[^>]*>[\s\S]*?<\/button>/,'')
  .replace(/<div class="sidebar-foot">[\s\S]*?<\/div>/,'')
  .replace('2026 AUTUMN · 工作台','北航校团委'));
 template=template.replace(/<header class="top">[\s\S]*?<\/header>/,
  '<header class="top"><div><h1 id="pageTitle">查空闲</h1><p class="intro" id="pageIntro"></p></div></header>');
 template=template.replace(/<div class="ws-context-links" id="wsContextLinks"[\s\S]*?<\/div>/,'');
 if(!template.includes('class="ws-query-filters"')){
  template=template.replace(/(<section id="queryView"[^>]*>[\s\S]*?<div class="fields">)([\s\S]*?)(<\/div>)(?=\s*<div class="quick">)/,
   (_,start,fields,end)=>{
    const filter=/<label>[^<]*<(?:select|input) id="(?:campus|college|role|search)"[\s\S]*?<\/label>/g;
    const extra=fields.match(filter);
    if(extra?.length!==4)throw Error('Availability query filters changed');
    return start+fields.replace(filter,'')+end+
     '<details class="ws-query-filters"><summary>更多筛选<span id="wsFilterCount"></span></summary><div class="fields">'+extra.join('')+'</div></details>';
   });
 }
 template=template.replace(/<div class="summary" id="summary"><\/div>/,'')
  .replace(/(<button id="copyFree"[^>]*>[^<]*<\/button>)\s*<button id="exportQuery"[^>]*>[^<]*<\/button>/,'$1')
  .replace(/<p class="muted small" style="margin-bottom:18px">“空闲”[^<]*<\/p>/g,'')
  .replace(/<section class="card ws-display-settings">[\s\S]*?<\/section>/g,'')
  .replace(/<section id="settingsView"([^>]*)>/,match=>match+
   '<section class="card ws-display-settings"><div><h2>显示设置</h2><p class="muted">提高文字和边框的对比度。</p></div><button id="displayMode" aria-pressed="false">开启高对比</button></section>');
 // Selections belong to the current availability search, never to a global roster.
 template=template.replace('<h2>工作名单</h2>','<h2>已选人员</h2>')
  .replace('所选同学保存在当前浏览器。更换查询时段后，下方状态会重新计算。','更换查询时段会重新计算空闲状态。结束多选或刷新页面会清空选择。')
  .replace('清空名单</button>','清空选择</button>')
  .replace('可跨部门选择，也可以从工作名单导入。','选择同学后，查找大家都能参加的时段。')
  .replace(/<button id="plannerFromList">.*?<\/button>/,'');
 app=app.replace(/^let selectedIds=new Set\(\);try[^\n]*/m,'const selectedIds=new Set();')
  .replace(/function persistSelection\(\)\{try.*?renderSelection\(\);/,'function persistSelection(){renderSelection();')
  .replace("if(!$('selectionCount'))return;","$('openSelection').hidden=!selectedIds.size;")
  .replace(/\$\('plannerFromList'\)\.onclick=.*?(?=\$\('plannerClear'\)\.onclick)/,'')
  .replace(/<button data-slot-pick=.*?<\/button>/,'')
  .replace(/document.querySelectorAll\('\[data-slot-pick\]'\).*$/m,'')
  .replaceAll('已加入工作名单','已选').replaceAll('加入工作名单','选择')
  .replaceAll('工作名单','已选人员').replace('可在时段查询结果中点击“选择”。','在查询结果中选择同学。');
 // Keep integrations repeatable when the timetable source has not changed.
 template=template.replace(/<style id="buaa-workspace-shell">[\s\S]*?<\/style>\s*/g,'')
  .replace('</head>','<style id="buaa-workspace-shell">\n'+css+'\n</style>\n</head>');
 app=app.replace(/\$\('sidebarCount'\)\.textContent=[^\n]*\r?\n/,'')
  .replace("$('summary').innerHTML='';",'')
  .replace(/^\s*\$\('summary'\)\.innerHTML=[^\n]*\n/m,'')
  .replaceAll("clear?'恢复氛围效果':'切换高对比'","clear?'关闭高对比':'开启高对比'");
 return {template,app};
}
