import test from 'node:test';
import assert from 'node:assert/strict';
import { createMonitorProtection } from '../scripts/volunteer-monitor-protection.mjs';
import { buildVolunteerCampusScope } from '../features/volunteer-monitor/campus-scope.mjs';
import { planVolunteerMonitorView } from '../features/volunteer-monitor/view-model.mjs';
import { mergeMonitorBatch, publishGroup } from '../features/volunteer-monitor/publish-model.mjs';
import { monitorDigest, monitorGitHubRequest, publishMonitorBatch, publishProjectCatalog } from '../features/volunteer-monitor/publish-api.mjs';
import { annualFile, buildAnnualDashboard } from '../features/volunteer-monitor/annual-model.mjs';
import {mergeProjectCatalog,projectActivityId,projectCatalogFile,projectCatalogKind} from '../features/volunteer-monitor/project-catalog.mjs';

const first = '2026-11-11T00:00:00Z';
const second = '2026-11-12T00:00:00Z';
const next = '2026-11-13T00:00:00Z';
const group = publishGroup;
const protectedArchive = '.sync/volunteer-monitor-snapshot.bin';
const directory = 'public/volunteer-monitor/directory.bin';
const key = async id => (await monitorDigest('buaa-published-hours\u0000'+id)).slice(0,24);
const commitId = n => n.toString(16).padStart(40,'0');
const catalogBatch = projects=>({kind:projectCatalogKind,group,projects});

test('catalog keeps same-name projects distinct and strips masked or unrelated fields',()=>{
  const projects = [
    {id:'1565290618119258112',scope:'own',organization:group,name:'同名活动',status:'运行中',
      description:'活动介绍\n报名密码：123456',contact:'任意联系人',observedAt:second},
    {id:'8948275',scope:'junior',organization:'测试学院',name:'同名活动',status:'已结项'},
    {id:'123456',scope:'junior',organization:'****',name:'同名活动',status:'已结项'},
  ];
  const {catalog,changed} = mergeProjectCatalog(null,catalogBatch(projects),new Date(second));
  assert.equal(changed,2);
  assert.deepEqual(catalog.projects.map(row=>row.id),['1565290618119258112','8948275']);
  assert.equal(catalog.projects[0].description,'活动介绍');
  assert.equal(catalog.projects[0].contact,undefined);
  assert.equal(projectActivityId(Number(projects[0].id)),'');
  const result = mergeProjectCatalog(catalog,catalogBatch([{...projects[0],status:'已结项',observedAt:next}]),new Date(next));
  assert.equal(result.changed,1);
  assert.equal(result.catalog.projects[0].status,'已结项');
  assert.equal(result.catalog.projects[1].organization,'测试学院');
});

test('catalog publishing writes an authenticated project file without replacing the hours snapshot',async ()=>{
  const protection = createMonitorProtection('fixture-password',Buffer.alloc(16,5));
  const project = {id:'1565290618119258112',scope:'own',organization:group,name:'测试活动',status:'已结项'};
  const writes = [];
  let raw;
  const github = async (url,{method='GET',data}={})=>{
    if (url==='/git/ref/heads/main') return {object:{sha:commitId(1)}};
    if (url.startsWith('/git/commits/')) return {tree:{sha:commitId(2)}};
    if (url.includes(directory)) return protection.encode('directory.bin',{});
    if (url.includes('/contents/') && url.includes(projectCatalogFile)) throw Object.assign(Error('absent'),{status:404});
    if (url==='/git/blobs') raw = Buffer.from(data.content,'base64');
    if (url==='/git/trees') writes.push(...data.tree.map(row=>row.path));
    if (url==='/git/refs/heads/main') assert.equal(method,'PATCH');
    return {sha:commitId(3)};
  };
  const result = await publishProjectCatalog({batch:catalogBatch([project]),password:'fixture-password',github});
  assert.equal(result.changed,1);
  assert.deepEqual(writes,['public/volunteer-monitor/'+projectCatalogFile]);
  assert.deepEqual(protection.decode(projectCatalogFile,raw).projects,[project]);
});

async function fixture() {
  const ids = await Promise.all(['one','two','unknown'].map(key));
  const roster = {date:'2026-11-10',records:[
    ['02600001','王一','第一学院',2026,'本科生','current'],
    ['02600002','李二','第二学院',2026,'本科生','current'],
    ['02600003','陈三','第二学院',2026,'本科生','current'],
  ]};
  const previous = {schema:1,group,capturedAt:first,latest:first,members:[
    [ids[0],'王一',19,first,[['原活动','2026-11-10',3,'原录入团体','原活动ID','原发布单位']]],
    [ids[1],'李二',20,first,[['其他活动','2026-11-10',7]]],
    [ids[2],'陈三',20,first,[]],
  ],links:[[ids[0],'02600001','cup-number'],[ids[1],'02600002','cup-number']],changes:[]};
  const records = [['原活动','2026-11-10',3],['新活动','2026-11-11',20]];
  const batch = {group,members:[
    ['one','王一',second,records],
    ['two','李二',first,[]],
    ['unknown','陈三',second,[['不发布','2026-11-11',5]]],
  ],unverified:1};
  return {ids,roster,previous,batch};
}

test('publication merges current-student details and retains earlier activity metadata',async ()=>{
  const {ids,roster,previous,batch} = await fixture();
  const {snapshot,stats} = await mergeMonitorBatch(previous,roster,batch,monitorDigest,new Date(next));
  assert.deepEqual(stats,{updated:1,skipped:1,stale:1,invalid:1,removed:1});
  assert.deepEqual(snapshot.members[0],[ids[0],'王一',19,second,[
    ['原活动','2026-11-10',3,'原录入团体','原活动ID','原发布单位'],
    ['新活动','2026-11-11',20,'','',''],
  ]]);
  assert.deepEqual(snapshot.members[1],previous.members[1]);
  assert.equal(snapshot.members.length,2);
  assert.deepEqual(snapshot.links,previous.links);
  assert.equal(snapshot.changes.length,1);
  assert.equal(snapshot.changes[0][1],'新活动');
  const behavior = await mergeMonitorBatch(previous,roster,{
    group,members:[['one','王一',second,[['Bad','2026-02-30',1]]]],
  },monitorDigest,new Date(next));
  assert.equal(behavior.stats.invalid,1);
  assert.equal(behavior.stats.updated,0);
});

test('new hours are published only with unique campus matching evidence',async()=>{
  const {previous,roster} = await fixture();
  const records = [['示例活动','2026-11-11',2,'示例备注']];
  const batch={group,members:[
    ['blank','',second,records,{number:'0001',studentId:'02600003'}],
    ['new','陈三',second,records,{number:'0002',studentId:'02600003',age:19}],
    ['rename','仅同名待核对',second,records,{number:'0003'}],
  ]};
  const {snapshot,scope,stats} = await mergeMonitorBatch(previous,roster,batch,monitorDigest,new Date(next));
  const blank = await key('blank'), newId = await key('new');
  assert.equal(stats.updated,1);
  assert.equal(stats.skipped,2);
  assert.ok(scope.students.some(([uid])=>uid===newId));
  assert.ok(!scope.students.some(([uid])=>uid===blank));
  assert.equal(snapshot.members.find(row=>row[0]===newId)[4][0][6],'示例备注');
  const {index,records:chunks} = await planVolunteerMonitorView(snapshot,scope,null,monitorDigest,{roster});
  assert.equal(index.metadata[blank],undefined);
  assert.equal(index.profiles,undefined);
  assert.deepEqual(index.metadata[newId],{number:'0002',gender:undefined,checkedAt:second});
  assert.ok(index.students.some(row=>row[0]===newId && row[2]==='02600003' && row[4]===1));
  assert.ok([...chunks.values()].every(rows=>rows.every(([uid])=>uid!==blank)));
  const duplicate = await mergeMonitorBatch(previous,roster,{group,members:[
    batch.members[1],['same-claim','陈三',second,records,{number:'0004',studentId:'02600003'}],
  ]},monitorDigest,new Date(next));
  assert.ok(!duplicate.scope.students.some(([,sid])=>sid==='02600003'));
});

test('a re-upload adds a contact-verified campus link without re-reading activity records',async ()=>{
  const {ids,roster,previous} = await fixture();
  const older = {...previous,members:previous.members.map((row,index)=>index===2 ? [...row,{number:'0003'}] : row)};
  const batch={group,scope:'target',members:[
    ['unknown','陈三',first,[],{number:'0003',studentId:'02600003',identityMethod:'roster-contact',age:20}],
  ]};
  const {snapshot,scope,stats} = await mergeMonitorBatch(older,roster,batch,monitorDigest,new Date(next));
  assert.deepEqual(stats,{updated:1,skipped:0,stale:0,invalid:0,removed:1});
  assert.deepEqual(snapshot.members,older.members);
  assert.deepEqual(snapshot.links.at(-1),[ids[2],'02600003','roster-contact']);
  assert.ok(scope.students.some(([uid])=>uid===ids[2]));
});

test('an ordinary group sync reuses the verified volunteer number without a target roster claim',async ()=>{
  const {ids,roster,previous} = await fixture();
  const knownNumbers = [['0003','02600003']];
  const earlier = {...previous,knownNumbers};
  const member = ['unknown','陈三',second,[],{number:'0003',age:20}];
  const {snapshot,scope} = await mergeMonitorBatch(earlier,roster,{group,scope:'group',members:[member]},monitorDigest,new Date(next));
  assert.deepEqual(snapshot.knownNumbers,knownNumbers);
  assert.ok(scope.students.some(([uid,sid])=>uid===ids[2] && sid==='02600003'));
  const masked = ['new-id','陈**',second,[],{number:'0003',age:20}];
  const recovered = await mergeMonitorBatch(earlier,roster,{group,members:[masked]},monitorDigest,new Date(next));
  assert.equal(recovered.snapshot.members.at(-1)[1],'陈三');
  assert.ok(recovered.scope.students.some(([,sid])=>sid==='02600003'));
  const duplicate = ['new-id','同号成员',second,[],{number:'0003'}];
  const invalid = await mergeMonitorBatch(earlier,roster,{group,members:[member,duplicate]},monitorDigest,new Date(next));
  assert.ok(!invalid.scope.students.some(([,sid])=>sid==='02600003'));
  const disagreement = [...member.slice(0,4),{...member[4],studentId:'02600002'}];
  const conflict = await mergeMonitorBatch(earlier,roster,{group,members:[disagreement]},monitorDigest,new Date(next));
  assert.ok(!conflict.scope.students.some(([,sid])=>sid==='02600003'));
});

test('a conflicting submission cannot replace a previously confirmed student record', async ()=>{
  const {ids,roster,previous} = await fixture();
  const batch = {group,members:[['one','另一姓名',second,[['误报活动','2026-11-12',9]]]]};
  const {snapshot,stats} = await mergeMonitorBatch(previous,roster,batch,monitorDigest,new Date(next));
  assert.deepEqual(snapshot.members.find(row=>row[0]===ids[0]),previous.members[0]);
  assert.equal(stats.updated,0);
  assert.equal(stats.skipped,1);
});

test('hours keep an exact activity ID without assigning one to ambiguous historical rows',async ()=>{
  const {ids,roster,previous,batch} = await fixture();
  const activityId = '1565290618119258112';
  batch.members[0][3].push(['新活动','2026-11-11',20,'','']);
  batch.members[0][3][1][4] = activityId;
  const {snapshot} = await mergeMonitorBatch(previous,roster,batch,monitorDigest,new Date(next));
  const matching = snapshot.members.find(row=>row[0]===ids[0])[4].filter(row=>row[0]==='新活动');
  assert.deepEqual(matching.map(row=>row[4]),[activityId,'']);
  const resubmitted = await mergeMonitorBatch(snapshot,roster,batch,monitorDigest,new Date(next));
  assert.deepEqual(resubmitted.snapshot.members.find(row=>row[0]===ids[0])[4].filter(row=>row[0]==='新活动'),matching);
});

test('publication remerges on a concurrent push and commits only encrypted monitor data',async ()=>{
  const {roster,previous,batch,ids} = await fixture();
  const protection = createMonitorProtection('fixture-password',Buffer.alloc(16,2));
  const newPrevious = {...previous,members:[
    previous.members[0],[ids[1],'李二',20,next,[['另一台电脑提交','2026-11-10',8]]],previous.members[2],
  ]};
  const buildFiles = async snapshot => {
    const scope = buildVolunteerCampusScope(snapshot,roster);
    const {index} = await planVolunteerMonitorView(snapshot,scope,null,monitorDigest);
    return [protection.encode('snapshot.bin',snapshot),protection.encode('directory.bin',index)];
  };
  const versions = [await buildFiles(previous),await buildFiles(newPrevious)];
  let head = 0;
  let serial = 100;
  const blobs = new Map();
  const trees = [];
  const commits = [];
  const github = async (endpoint, options={}) => {
    const {data} = options;
    if (endpoint==='/git/ref/heads/main') return {object:{sha:commitId(head+1)}};
    if (endpoint.startsWith('/git/commits/')) return {tree:{sha:commitId(60+head)}};
    if (endpoint.startsWith('/contents/')) {
      assert.ok(endpoint.endsWith('?ref='+commitId(head+1)));
      if (endpoint.includes(protectedArchive)) return versions[head][0];
      if (endpoint.includes(directory)) return versions[head][1];
      if (endpoint.includes('college-codes.json')) return new TextEncoder().encode('[]');
      if (endpoint.includes('graduate-profiles.json')) return new TextEncoder().encode('{}');
      if (endpoint.includes('volunteer-status.json')) return new TextEncoder().encode(JSON.stringify({
        version:1,numbers:{'02600001':'000100'},unregistered:{'02600003':'2026-11-12'},
      }));
      return new TextEncoder().encode(JSON.stringify(roster));
    }
    if (endpoint==='/git/blobs') {
      const id = commitId(++serial);
      blobs.set(id,Buffer.from(data.content,'base64'));
      return {sha:id};
    }
    if (endpoint==='/git/trees') {
      trees.push(data);
      return {sha:commitId(++serial)};
    }
    if (endpoint==='/git/commits') {
      commits.push(data);
      return {sha:commitId(++serial)};
    }
    assert.equal(endpoint,'/git/refs/heads/main');
    assert.equal(data.force,false);
    if (!head++) throw Object.assign(new Error('concurrent update'),{status:422});
    return {};
  };
  batch.members[0][3][1][2] = 58;
  const result = await publishMonitorBatch({batch,password:'fixture-password',github});
  assert.equal(result.stats.updated,1);
  assert.equal(commits.length,2);
  assert.deepEqual(commits.map(commit=>commit.parents[0]),[commitId(1),commitId(2)]);
  const staged = trees[1].tree;
  const final = protection.decode('snapshot.bin',blobs.get(staged.find(file=>file.path===protectedArchive).sha));
  assert.equal(final.members[0][4][1][0],'新活动');
  assert.equal(final.members[1][4][0][0],'另一台电脑提交');
  const view = protection.decode('directory.bin',blobs.get(staged.find(file=>file.path===directory).sha));
  assert.equal(view.students.length,2);
  assert.equal(view.unlinked,undefined);
  const name = view.yearFindings['2026'].activity.file;
  const entry = staged.find(file=>file.path==='public/volunteer-monitor/findings/'+name);
  const [hit] = protection.decode('findings/'+name,blobs.get(entry.sha));
  assert.equal(hit.uid,ids[0]);
  assert.equal(hit.hours,58);
  const annual = protection.decode(annualFile,blobs.get(staged.find(file=>file.path==='public/volunteer-monitor/'+annualFile).sha));
  assert.equal(annual.units.reduce((sum,unit)=>sum+unit.count,0),3);
  assert.equal(annual.units.reduce((sum,unit)=>sum+unit.registered,0),1);
  assert.equal(annual.years['2026']['第一学院'].hours,61);
  assert.equal(annual.years['2026']['第二学院'].hours,8);
  assert.equal(final.members.length,2);
  for (const file of staged) assert.ok(file.path===protectedArchive || file.path.startsWith('public/volunteer-monitor/'));
});

test('annual analytics use the current roster, unique activity participants and participation dates',async ()=>{
  const {roster,previous,ids} = await fixture();
  const index = {capturedAt:next,students:[
    [ids[0],'','02600001','',7,32],[ids[1],'','02600002','',1,3],
  ]};
  const annual = buildAnnualDashboard({roster,departments:[{name:'第一学院',code:1}],
    registration:{numbers:{'02600001':'000100'},unregistered:{'02600003':'2026-11-12'}},
    index,records:[
      [ids[0],[
        ['北京马拉松','2026-01-10',2],['北京马拉松','2026-01-10',4],
        ['昌平马拉松','2026-03-11',1.5],['往年活动','2025-11-10',3],
        ['零时长','2026-02-01',0],['无效日期','2026-02-30',17],['同步之后','2026-11-30',2],
      ]],
      [ids[1],[['其他活动','2026-01-01',3]]],
      [previous.members[2][0],[['未关联','2026-01-01',9]]],
    ],
  });
  const unit = annual.units.find(row=>row.code===1);
  const other = annual.units.find(row=>row.code===undefined);
  assert.equal(unit.count,1);
  assert.equal(unit.registered,1);
  assert.equal(other.count,2);
  assert.equal(other.unregistered,1);
  assert.equal(other.collected,1);
  const data = annual.years['2026'][unit.id];
  assert.deepEqual([data.hours,data.people,data.eventPeople],[7.5,1,1]);
  assert.deepEqual(data.months.slice(0,3),[[6,1],[0,0],[1.5,1]]);
  assert.deepEqual(data.events,[0,1,1,0,0]);
  assert.equal(annual.years['2025'][unit.id].hours,3);
  assert.equal(annual.years['2026'][other.id].hours,3);
});

test('a transient blob upload timeout retries the same content-addressed request', async () => {
  const seen = [];
  const data = {content:'cGF5bG9hZA==',encoding:'base64'};
  const github = monitorGitHubRequest('fixture',async (url, options)=>{
    seen.push([url,options.method,options.body]);
    if (seen.length===1) throw new DOMException('signal timed out','TimeoutError');
    return Response.json({sha:'1'.repeat(40)});
  });
  assert.deepEqual(await github('/git/blobs',{method:'POST',data}),{sha:'1'.repeat(40)});
  assert.equal(seen.length,2);
  assert.deepEqual(seen[0],seen[1]);
});

test('a verified student and number can acquire and update hours outside the usual enrollment age', async ()=>{
  const {roster,previous} = await fixture();
  const member = ['age-audit','陈三',second,[['活动','2026-11-11',2]],{number:'0003',studentId:'02600003',age:24}];
  const withNumber = {...previous,knownNumbers:[['0003','02600003']]};
  const checked = {...withNumber,verifiedAgeNumbers:['0003']};
  const ordinary = await mergeMonitorBatch(withNumber,roster,{group,members:[member]},monitorDigest,new Date(next));
  assert.equal(ordinary.stats.updated,0);
  const first = await mergeMonitorBatch(checked,roster,{group,members:[member]},monitorDigest,new Date(next));
  assert.equal(first.stats.updated,1);
  assert.ok(first.scope.students.some(([,id])=>id==='02600003'));
  assert.deepEqual(first.snapshot.verifiedAgeNumbers,['0003']);
  const fresh = [...member.slice(0,2),next,[['活动','2026-11-11',3]],member[4]];
  const update = await mergeMonitorBatch(first.snapshot,roster,{group,members:[fresh]},monitorDigest,new Date(next));
  assert.equal(update.stats.updated,1);
  assert.equal(update.snapshot.members.find(row=>row[5]?.number==='0003')[4][0][2],3);
  const incorrect = {...member[4],studentId:'02600002'};
  const rejected = await mergeMonitorBatch(checked,roster,{group,members:[[...member.slice(0,4),incorrect]]},monitorDigest,new Date(next));
  assert.equal(rejected.stats.updated,0);
});

test('approved alternate names are scoped to the current verified number and student',async()=>{
  const {roster,previous}=await fixture();
  const checked={...previous,knownNumbers:[['0003','02600003']],verifiedNameAliases:[['0003','02600003','别名三']]};
  const merge=(base,name,meta={})=>mergeMonitorBatch(base,roster,{group,members:[
    ['unknown',name,second,[],{number:'0003',age:20,...meta}]
  ]},monitorDigest,new Date(next));
  const good=await merge(checked,'别名三');
  assert.equal(good.stats.updated,1);
  assert.equal(good.snapshot.members.at(-1)[1],'陈三');
  assert.equal((await merge(checked,'陌生人')).stats.skipped,1);
  assert.equal((await merge(checked,'别名三',{studentId:'02600002'})).stats.skipped,1);
  assert.equal((await merge({...checked,knownNumbers:[['0003','02600002']]},'别名三')).stats.skipped,1);
  assert.equal((await merge(checked,'别名三',{number:'0004',studentId:'02600003'})).stats.skipped,1);
});

test('Hangzhou hours stay detached after a roster-number or contact re-import',async()=>{
  const h=await key('hz'),b=await key('bj');
  const roster={date:'2026-11-11',records:[
    ['h','甲','杭州国际创新研究院',2025,'本科生','current'],
    ['b','乙','计算机学院',2025,'本科生','current'],
    ['s','丙','60 · 中法航空学院',2025,'本科生','current']
  ]};
  const snapshot={schema:1,group,capturedAt:first,latest:first,changes:[],
    knownNumbers:[['11001','h'],['11002','b']],links:[[h,'h','auto-age-sex'],[b,'b','roster-number']],
    members:[[h,'甲',null,first,[],{number:'11001'}],[b,'乙',null,first,[],{number:'11002'}]]};
  assert.deepEqual(buildVolunteerCampusScope(snapshot,roster).students.map(r=>r[1]),['b']);
  const result=await mergeMonitorBatch(snapshot,roster,{group,scope:'target',members:[
    ['hz','甲',second,[],{number:'11001'}],
    ['bj','乙',second,[],{number:'11002'}],
    ['other','丙',second,[],{number:'11003',studentId:'s',identityMethod:'roster-contact'}],
  ]},monitorDigest,new Date(next));
  assert.deepEqual(result.scope.students.map(r=>r[1]),['b']);
  assert.deepEqual(result.snapshot.links.map(r=>r[1]),['b']);
});

test('only unresolved member summaries survive a monitor refresh',async()=>{
  const previous={failedDetails:{s:{number:'11'},t:{number:'12'},u:{number:'13'}},students:[]};
  const snapshot={capturedAt:first,members:[['a','A',null,first,[],{number:'11'}]],changes:[]};
  const scope={schoolDate:'2026-12-20',students:[['a','s','unit']]};
  const registration={numbers:{s:'11',t:'12',u:'99'}};
  const {index}=await planVolunteerMonitorView(snapshot,scope,previous,monitorDigest,{registration});
  assert.deepEqual(index.failedDetails,{t:{number:'12'}});
});
