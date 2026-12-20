import fs from 'node:fs/promises';
import path from 'node:path';

export async function writeUserscript(root, output) {
  const version = '0.31.0';
  const feature = path.join(root, 'features/bv2008-members');
  const extension = path.join(feature, 'extension');
  const read = async (dir, file) => (await fs.readFile(path.join(dir, file), 'utf8')).replaceAll('\r\n', '\n');
  const moduleBody = source => source.replace(/^import[\s\S]*?from ['"][^'"]+['"];?\n/gm, '').replace(/^export /gm, '');
  const hours = path.join(root, 'features/hours');
  const library = await read(path.join(hours, 'vendor'), 'exceljs-4.4.0.min.js');
  const zipLibrary = await read(path.join(hours, 'vendor'), 'jszip-3.10.1.min.js');
  const adapter = (await Promise.all(['group-state.js', 'download-bridge.js', 'project-info.js', 'project-hours-bridge.js', 'bv2008.js', 'activity.js', 'hours-adapter.js', 'hours-batch-adapter.js'].map(file => read(extension, file)))).join('\n');
  const logic = (await Promise.all(['core.mjs', 'io.mjs'].map(file => read(hours, file)))).map(moduleBody).join('\n') +
    '\n' + moduleBody(await read(extension, 'queue.mjs')) + '\n' + moduleBody(await read(extension, 'member-progress.mjs')) + '\n' + moduleBody(await read(extension, 'hours-core.mjs')) + '\n' + moduleBody(await read(extension, 'hours-proof.mjs')) +
    '\n' + moduleBody(await read(feature, 'detail-extras.mjs')) +
    '\n' + moduleBody(await read(feature, 'detail-target.mjs')) +
    '\n' + moduleBody(await read(feature, 'detail-response.mjs')) + '\n' + moduleBody(await read(feature, 'member-number.mjs'));
  let app = moduleBody(await read(extension, 'app.mjs'));
  app = app.replace("  document.title = '志愿北京 · 活动岗位';", '');
  app = app.replace(/get\('target-hint'\)\.textContent = '[^']*';/, "get('target-hint').textContent = '在官网展开目标活动，在对应岗位点「招募」，进入「已录用」后点重新检查。';");
  app = app.replace("load(connect);", `get('go-site').textContent = '前往对应官网页面';
if (!forActivity) {
  get('target-hint').textContent = '在左侧进入「志愿者管理 → 我的成员 → 正式成员」，再点重新检查。';
}
load(connect);`);
  const inWorkbench = html => html.match(/<body>([\s\S]*)<\/body>/)[1]
    .replace(/<nav\b[^>]*class="mode-nav"[^>]*>[\s\S]*?<\/nav>/, '');
  const html = inWorkbench(await read(extension, 'index.html'));
  const hoursHtml = inWorkbench(await read(extension, 'hours.html'));
  const hoursApp = moduleBody(await read(extension, 'hours-app.mjs'));
  const css = (await read(extension, 'app.css')).replaceAll(':root', ':host') + '\n' + await read(feature, 'workbench.css');
  const detailHtml = await read(feature, 'detail-panel.html');
  const detailSync = (await read(feature, 'detail-sync.js'))
    .replace("/*__DETAIL_HTML__*/''", () => JSON.stringify(detailHtml));
  const projectCollector = moduleBody(await read(feature,'project-api.mjs')) + '\n' + await read(feature,'project-collector.js');
  const monitor = path.join(root, 'features/volunteer-monitor');
  const marks = {};
  for (const name of ['buaa','youth-league','volunteers']) {
    const bytes = await fs.readFile(path.join(monitor,'brand-'+name+'.png'));
    marks[name]='data:image/png;base64,'+bytes.toString('base64');
  }
  const monitorModel = moduleBody(await read(monitor, 'access.mjs'))+
    '\n'+moduleBody(await read(monitor,'project-catalog.mjs'));
  const monitorBridge = await read(monitor, 'bridge.js');
  const shell = (await read(feature, 'userscript-shell.js'))
    .replace('/*__WORKBENCH_MARKS__*/{}', () => JSON.stringify(marks))
    .replace("/*__PANEL_HTML__*/''", () => JSON.stringify(html))
    .replace("/*__PANEL_CSS__*/''", () => JSON.stringify(css))
    .replace('/*__PANEL_APP__*/', () => app)
    .replace("/*__HOURS_HTML__*/''", () => JSON.stringify(hoursHtml))
    .replace('/*__HOURS_APP__*/', () => hoursApp)
    .replace('/*__DETAIL_SYNC__*/', () => detailSync)
    .replace('/*__PROJECT_COLLECTOR__*/', () => projectCollector)
    .replace('/*__WORKBENCH_UI__*/', await read(feature, 'workbench-ui.js'))
    .replace("/*__SCRIPT_VERSION__*/''", () => JSON.stringify(version));
  const license = (await Promise.all(['exceljs-LICENSE.txt','jszip-LICENSE.txt'].map(file=>read(path.join(hours,'vendor'),file)))).join('\n').split('\n').map(line => '// ' + line).join('\n');
  const header = `// ==UserScript==
// @name         志愿北京 · 批量录入助手
// @namespace    buaa-volunteer-tools
// @version      ${version}
// @description  添加志愿者、录入时长、采集个人明细与活动台账。
// @match        https://www.bv2008.cn/*
// @match        https://bv2008.cn/*
// @match        https://test1.bv2008.cn/*
// @match        https://liuhaoyuray.github.io/buaa-team-schedule-2026/volunteer-monitor/*
// @match        https://buaavolunteer.cpolar.top/volunteer-monitor/publish.html*
// @homepageURL  https://liuhaoyuray.github.io/buaa-team-schedule-2026/bv2008-members.html
// @updateURL    https://liuhaoyuray.github.io/buaa-team-schedule-2026/bv2008-batch-helper.meta.js
// @downloadURL  https://liuhaoyuray.github.io/buaa-team-schedule-2026/bv2008-batch-helper.user.js
// @run-at       document-idle
// @grant        unsafeWindow
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.listValues
// @grant        GM_registerMenuCommand
// @icon         ${marks.volunteers}
// ==/UserScript==
${license}
`;
  const monitorGate = `\nif (location.hostname === 'liuhaoyuray.github.io' || location.hostname === 'buaavolunteer.cpolar.top') {\n  openVolunteerMonitorBridge();\n  return;\n}\nif (window.top !== window.self) return;\n`;
  const code = header + '\n(async () => {\n"use strict";\n' + monitorModel + monitorBridge + monitorGate + 'const ExcelJS = (() => { const module = {exports: {}}; const exports = module.exports;\n' +
    library + '\nreturn module.exports; })();\nconst JSZip = (() => { const module={exports:{}}; const exports=module.exports; const setImmediate=(fn,...args)=>setTimeout(fn,0,...args); const clearImmediate=id=>clearTimeout(id); const global={setImmediate,clearImmediate};\n' + zipLibrary + '\nreturn module.exports; })();\n' + adapter + '\n' + logic + '\n' + shell + '\n})();\n';
  await fs.writeFile(path.join(output, 'bv2008-batch-helper.user.js'), code);
  await fs.writeFile(path.join(output, 'bv2008-batch-helper.meta.js'), header.split('// ==/UserScript==')[0] + '// ==/UserScript==\n');
}
