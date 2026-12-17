import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {mobileDefaults,mobileLabels,routes,monitorShortcuts} from '../features/workspace/navigation.mjs';
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('quick navigation keeps the guide in all tools and supports standalone monitor links',()=>{
  const page=source('public/index.template.html');
  const bar=page.match(/<div class="ws-mobile-nav"[^>]*>(.*?)<\/div>/)[1];
  assert.deepEqual([...bar.matchAll(/data-ws-route="([^"]+)"/g)].map(m=>m[1]),['home',...mobileDefaults]);
  assert.deepEqual(mobileDefaults,['query','duty','volunteer-monitor']);
  assert(page.includes('href="#office"'));
  for(const id of Object.keys(routes))assert(mobileLabels[id]?.length<=4);
  const monitor=source('features/volunteer-monitor/panel.html');
  for(const item of monitorShortcuts){
    assert(monitor.includes('data-vm-tab="'+item.href.split('#')[1]+'"'));
    assert(item.short.length<=4);
  }
});

test('personal duty uses the correct person, department, Shanghai time, term and breaks',()=>{
  const sheets={};
  for(const name of ['志工部','实践部'])sheets[name]=Array.from({length:4},()=>Array(5).fill(''));
  sheets.志工部[0][0]='小甲\n甲（线上）';
  sheets.志工部[1][0]='小甲';
  sheets.实践部[0][1]='甲';
  const context={};
  vm.runInNewContext(source('public/engine.js'),context);
  const rules={'2026-09-14':{mode:'stop'}};
  const elements=new Map();
  function $(id){
    if(!elements.has(id))elements.set(id,{add(){},replaceChildren(){},setAttribute(){},classList:{toggle(){}}});
    return elements.get(id);
  }
  let clock='2026-09-07T00:00:00Z';
  class FakeDate extends Date {constructor(...args){super(...(args.length?args:[clock]));}}
  let tick;
  Object.assign(context,{$,Date:FakeDate,E:context.ScheduleEngine,DATA:{meta:{week1:'2026-09-07',teachingWeeks:3,maxWeek:3}},
    storeState:{rules},Option:class {},escapeHTML:s=>s,setInterval:fn=>{tick=fn;},
    document:{querySelectorAll:()=>[],querySelector:$,addEventListener(){}}});
  vm.runInNewContext(source('features/workspace/duty-confirmed.js').replace('/*__CONFIRMED_DUTY__*/',()=>JSON.stringify({sheets})),context);
  $('dutyPerson').value='甲';$('dutyPerson').onchange();
  assert.match($('dutyPersonalNext').textContent,/正在值班.*08:00.*线上/);
  assert.equal($('confirmedDutyTable').innerHTML.match(/<mark>/g).length,1);
  clock='2026-09-07T01:35:00Z';tick();
  assert.match($('dutyPersonalNext').textContent,/下一班.*9月21日/);
  clock='2026-09-21T01:35:00Z';tick();
  assert.match($('dutyPersonalNext').textContent,/暂无后续班次/);
});
