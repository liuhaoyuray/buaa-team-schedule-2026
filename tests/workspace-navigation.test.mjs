import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {common,groups,homeGroups,routes,standaloneRoutes} from '../features/workspace/navigation.mjs';
const page=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
test('each home destination is present once and has a working view',()=>{
  const ids=[...common,...homeGroups.flatMap(g=>g.ids)];
  assert.deepEqual(ids.slice().sort(),Object.keys(routes).filter(k=>k!=='home').sort());
  assert.deepEqual(groups.flatMap(g=>g.ids).sort(),ids.slice().sort());
  const html=page('index.template.html');
  for(const id of ids)if(!standaloneRoutes[id])assert.equal(html.split('id="'+id+'View"').length,2,id);
  assert(!/id="(?:wsContextLinks|plannerFromList|hoursFrame|localLedger)"|工作名单/.test(html));
  assert.equal(html.split('id="openSelection"').length,2);
  assert(!page('app.js').includes('buaa-schedule-2026-selection'));
});
test('retired direct links and each toolbox tutorial section resolve',()=>{
  assert.match(page('hours.html'),/index.html#bvtools/);
  assert.match(page('reimbursement.html'),/index.html#office/);
  const html=page('index.template.html'),guide=page('bv2008-members.html');
  const targets=[...html.matchAll(/href="bv2008-members\.html#([^"]+)"/g)];
  assert(targets.length>=8);
  for(const [,name] of targets)assert(guide.includes('id="'+name+'"'),name);
  assert.equal(html.match(/<th scope="row">(?:交通费|快递费|加班餐|物资及印刷|劳务费|其他费用)<\/th>/g)?.length,6);
});
