import {evaluateProjects,reviewSettings,storedReview} from './project-alerts.mjs?v=1';
import {inReport,reportScope,forRates} from './brief.mjs?v=4';
import {studentSiteMatches,siteLabel} from '../students/site-scope.mjs?v=1';
import {setupCup} from './cup.mjs?v=2';
import {readMonitorData} from './access.mjs?v=2';
import {annualEvents,annualFile,emptyAnnualActivity,projectUnit,hasYearRoster} from './annual-model.mjs?v=4';

const countFormat = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const percentFormat = new Intl.NumberFormat('zh-CN',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
const fmt = value=>countFormat.format(value);
const ratio = (value,total)=>total ? value/total : 0;
const pc = (value,total)=>total ? percentFormat.format(value/total) : '—';
const sumKeys = ['count','registered','unregistered','collected','hours','people','eventPeople'];
const collator = new Intl.Collator('zh-CN',{numeric:true});
function element(tag,text,css) {
  const node = document.createElement(tag);
  if (text!=null) node.textContent = text;
  if (css) node.className = css;
  return node;
}
function stat(label,value,detail,unit) {
  const field = element('div');
  const total = element('dd',value);
  if (unit) total.append(element('small',' '+unit));
  field.append(element('dt',label),total);
  if (detail) field.append(element('p',detail));
  return field;
}
function unitLabel(unit) {
  return unit.code ? String(unit.code).padStart(2,'0')+' · '+unit.name : unit.name;
}
function combine(rows) {
  const totals = {...emptyAnnualActivity(),count:0,registered:0,unregistered:0,collected:0};
  for (const row of rows) {
    for (const key of sumKeys) totals[key] += row[key];
    for (const [month,[hours,people]] of row.months.entries()) {
      totals.months[month][0] += hours;
      totals.months[month][1] += people;
    }
    row.events.forEach((value,i)=>{totals.events[i] += value;});
  }
  return totals;
}

export function setupAnnualDashboard(panel,key,defaultYear,readProjects,openProject,site) {
  const get = selector=>panel.querySelector('#vm-annual-'+selector);
  const year = get('year'), kind = get('kind'), unit = get('unit'), order = get('order');
  const status = get('status'), retry = get('retry');
  const sorts = {
    registration:row=>ratio(row.registered,row.count),
    participation:row=>ratio(row.people,row.count),
    hours:row=>row.hours,
    average:row=>ratio(row.hours,row.count),
    per:row=>ratio(row.hours,row.people),
    regular:row=>ratio(row.regular||0,row.people),
    projects:row=>row.projects,
  };
  const noActivity = emptyAnnualActivity();
  let payload, signature, request, interval, selectedMonth;

  const scopedUnits=()=>payload.units.filter(u=>studentSiteMatches(u.name,site.value));
  const siteName=()=>siteLabel(site.value);
  function updateUnits() {
    const selected = unit.value;
    const orgChoice=get('org-kind');
    orgChoice.hidden=!host;
    if(!host&&kind.value==='groups')kind.value='';
    get('unit').closest('label').hidden=host&&kind.value==='groups';
    unit.replaceChildren(new Option('全部', ''),...(host?payload.units:scopedUnits()).filter(row=>!kind.value || row.kind===kind.value)
      .map(row=>new Option(unitLabel(row),row.id)));
    if(host&&!kind.value)unit.add(new Option('联合会本级','central'),1);
    if ([...unit.options].some(option=>option.value===selected)) unit.value = selected;
  }

  let host=false,allTime=false,projectPage=0,projectVersion=0,projects=[],filtered=[],months;
  const cache=new Map();
  const unitsById=()=>new Map(payload.units.map(u=>[u.id,u]));
  function codeText(id){
    const code=payload.units.find(u=>u.id===id)?.code;
    return code!=null?String(code).padStart(2,'0'):'—';
  }
  const hostAllowed=id=>unit.value ? id===unit.value : kind.value==='groups' ? ['central','other'].includes(id) :
    !kind.value || payload.units.some(u=>u.id===id&&u.kind===kind.value);
  function select(id){
    unit.value=id;selectedMonth=undefined;allTime=false;
    render();get('title').scrollIntoView({block:'start'});
  }
  function showMonth(i){
    selectedMonth=i;
    [...get('chart').children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
    const text=([h,n])=>fmt(h)+' 小时 / '+fmt(n)+' 人';
    get('month').textContent=(i+1)+' 月 · '+text(months[i]);
  }
  function draw(){
    const k=Number(get('measure').value);
    const peak=Math.max(1,...months.map(m=>m[k]));
    get('legend').replaceChildren(element('span',year.value+' 年','vm-this'));
    get('chart').replaceChildren(...months.map((m,i)=>{
      const button=element('button',null,'vm-month');
      button.type='button';
      const qty=k?' 人':' 小时';
      button.title=(i+1)+' 月 · '+fmt(m[k])+qty;
      button.setAttribute('aria-label',button.title);
      const bars=element('span',null,'vm-bar-pair');
      const bar=element('span',null,'current');
      bar.style.height=m[k]/peak*100+'%';
      bars.append(bar);
      button.append(bars,element('span',(i+1)+'月'));
      button.onclick=()=>showMonth(i);
      return button;
    }));
    const best=Math.max(...months.map(m=>m[k]));
    showMonth(selectedMonth??months.findIndex(m=>m[k]===best));
  }
  const sign=n=>n>0?'+':'';
  const pt=n=>sign(n)+fmt(n*100)+' 个百分点';
  function comparison(rows,total,school){
    const sort=sorts[order.value];
    if(sort)rows.sort((a,b)=>['hours','projects'].includes(order.value)?sort(b)-sort(a):
      Number(inReport(b))-Number(inReport(a))||sort(b.base)-sort(a.base));
    const mean=ratio(school.people,school.count);
    const share=ratio(total.people,total.count);
    const ranked=rows.filter(inReport).map(row=>row.base).filter(r=>r.count);
    const rank=ranked.filter(r=>ratio(r.people,r.count)>share).length+1;
    get('benchmark').textContent=school.count?siteName()+'参与率 '+pc(school.people,school.count)+
      (unit.value&&total.count?'　与'+siteName()+'相差 '+pt(share-mean)+'　参与率排名 '+rank+' / '+ranked.length:''):'所选范围不计算参与率及人均。';
    get('rows').replaceChildren(...rows.map(original=>{
      const row=original.base;
      const tr=element('tr');
      if(row.id===unit.value)tr.setAttribute('aria-current','true');
      const button=element('button',unitLabel(row),'campus-name-link');
      button.type='button';button.onclick=()=>select(row.id);
      const heading=element('td',null,'campus-name-column');
      heading.append(button);
      const eligible=inReport(row)&&row.count>0;
      const rate=element('td',eligible?pc(row.people,row.count):'—','campus-numeric vm-rate');
      const line=element('span');
      line.style.width=(eligible?ratio(row.people,row.count)*100:0)+'%';
      rate.append(line);
      tr.append(heading,rate,...[
        eligible?pt(ratio(row.people,row.count)-mean):'—',fmt(original.people),original.visits==null?(original.people?'—':'0'):fmt(original.visits),fmt(original.count),fmt(original.hours),
        eligible&&row.count?fmt(row.hours/row.count):'—',eligible&&row.people?fmt(row.hours/row.people):'—',
        eligible?pc(row.regular||0,row.people):'—',fmt(row.projects),
        payload.hasRegistration?fmt(original.registered)+(eligible?' · '+pc(row.registered,row.count):''):'—',eligible?pc(row.collected,row.count):'—'
      ].map(v=>element('td',v,'campus-numeric')));
      return tr;
    }));
  }
  let alerts=false,byTeam=false,individualLimit=50,rules=storedReview();
  function present(){
    get('present').hidden=!host||alerts;
    get('list').setAttribute('aria-pressed',String(!byTeam));
    get('teams').setAttribute('aria-pressed',String(byTeam));
    get('by-team').hidden=!byTeam;
    get('projects').hidden=!host||byTeam||cup;
    get('rules').hidden=!alerts;
    get('alltime').hidden=alerts;
    get('focus-label').hidden=alerts||allTime;

    get('sort').querySelector('[value=gap]').hidden=!alerts;
    get('sort').querySelector('[value=peak]').hidden=typeof key!=='function';
    get('focus').querySelector('[value=peak]').hidden=typeof key!=='function';
    get('focus').querySelector('[value=peak]').textContent='单人超过 '+individualLimit+' 小时';
  }
  function fields(){
    const names=['活动名称','系号','立项单位'];
    if(!allTime){
      names.push('参与人数','总时长','人均时长');
      if(alerts)names.push('同组中位数','预警线','超出时长');
      if(typeof key==='function')names.push('个人最高');
    }
    return [...names,'开始日期','结束日期','范围','活动 ID'];
  }
  function values(p){
    const items=[p.name,codeText(p.unit),p.organization];
    if(!allTime){
      items.push(p.people,p.hours,p.mean);
      if(alerts)items.push(p.median,p.limit,p.gap);
      if(typeof key==='function')items.push(p.peak);
    }
    return [...items,p.start,p.end,p.scope==='own'?'本级':'二级团体',p.id];
  }
  function drawPage(){
    const max=Math.max(1,Math.ceil(filtered.length/50));
    projectPage=Math.max(0,Math.min(projectPage,max-1));
    get('list-title').textContent=alerts?'预警项目':'项目明细';
    get('project-count').textContent=(allTime?'全部年份':year.value+' 年')+' · '+fmt(filtered.length)+' 项'+(filtered.length?' · 第 '+(projectPage+1)+' / '+max+' 页':alerts?' · 当前条件下没有预警':' · 暂无项目');
    get('download').disabled=!filtered.length;
    const headers=fields();
    get('project-rows').closest('table').classList.toggle('vm-all-years',allTime);
    get('project-head').replaceChildren(...headers.map(label=>element('th',label)));
    get('project-rows').replaceChildren(...filtered.slice(projectPage*50,projectPage*50+50).map(p=>{
      const row=element('tr');
      const button=element('button',p.name,'campus-name-link');
      button.type='button';button.onclick=()=>openProject({activityId:p.id,name:p.name,year:year.value,
        stats:allTime?null:p,snapshot:!allTime&&p.people&&p.peak!=null?payload.deskKey:undefined},button);
      const td=element('td');td.append(button);
      if(!allTime&&p.alert){
        const sensitive=p.people>1&&p.peak!=null&&(p.hours-p.peak)/(p.people-1)<=p.limit;
        td.append(element('span',sensitive?'最高值影响较大':alerts?p.band:'人均偏高','vm-flag'));
      }
      row.append(td,...values(p).slice(1).map((v,i)=>{
        const cell=element('td',v==null?'—':typeof v==='number'?fmt(v):v,typeof v==='number'?'campus-numeric':'');
        cell.dataset.col=headers[i+1];
        if(headers[i+1]==='人均时长'&&p.alert)cell.classList.add('vm-alert-text');
        return cell;
      }));
      return row;
    }));
    get('project-rows').closest('.vm-table').scrollTop=0;
    get('pager').hidden=max===1;
    get('prev').disabled=!projectPage;get('next').disabled=projectPage===max-1;
    get('page').max=max;get('page').value=projectPage+1;
  }
  function filterProjects(){
    const q=get('query').value.normalize('NFKC').trim().toLowerCase();
    const team=get('team').value,scope=get('scope').value,sort=get('sort').value;
    const focus=alerts?'mean':allTime?'':get('focus').value;
    const selected=projects.filter(p=>(!q||p.search.includes(q))&&(!team||p.organization===team)&&
      (!scope||scope===p.scope));
    filtered=selected.filter(p=>!focus||({mean:p.alert,peak:p.peak>individualLimit,tracked:p.people>0,empty:!p.people})[focus]);
    filtered.sort((a,b)=>(sort==='start'?0:(b[sort]??-1)-(a[sort]??-1))||b.start.localeCompare(a.start)||collator.compare(a.name,b.name));
    projectPage=0;drawPage();displayHosts();
    if(alerts){
      const participating=selected.filter(p=>p.people>0);
      const valid=participating.filter(p=>p.eligible);
      get('hoststats').replaceChildren(
        stat('人均偏高',fmt(filtered.length),null,'项'),
        stat('纳入比较',fmt(valid.length),null,'项'),
        stat('涉及立项单位',fmt(new Set(filtered.map(p=>p.organization)).size),null,'个'),
        stat('最高人均',filtered.length?fmt(Math.max(...filtered.map(p=>p.mean))):'—',null,'小时'));
    }
  }
  function ruleSummary(all){
    const fixed=rules.mode==='fixed';
    get('rule-label').textContent=(fixed?'人均超过 '+rules.hours+' 小时':'同周期比较')+' · 至少 '+rules.min+' 人';
    get('auto-note').hidden=fixed;
    const bands=new Map(all.filter(p=>p.band).map(p=>[p.band,p]));
    const entries=fixed?[]:[...bands.values()].sort((a,b)=>a.days-b.days).map(p=>element('span',p.band+' · '+p.sample+' 项 · '+(p.limit==null?'样本不足':'预警线 '+fmt(p.limit)+' 小时')));
    get('band-info').replaceChildren(...entries);
  }
  async function loadProjects(){
    const version=++projectVersion;
    const y=allTime?'all':year.value;
    get('project-rows').replaceChildren();
    get('project-filter').inert=true;
    get('pager').hidden=true;
    projects=filtered=[];
    get('alltime').textContent=allTime?'返回 '+year.value+' 年':'查看全部年份';
    get('alltime').setAttribute('aria-pressed',String(allTime));
    get('sort').disabled=allTime;
    if(allTime){
      get('sort').value='start';
      if(['hours','people'].includes(get('host-order').value))get('host-order').value='code';
    }
    get('download').disabled=true;
    present();
    get('project-count').textContent='正在读取活动台账…';
    if(!cache.has(y))cache.set(y,readProjects(y,payload));
    try{
      const rows=await cache.get(y);
      if(version!==projectVersion)return;
      get('project-filter').inert=false;
      const oldTeam=get('team').value;
      const unique=[...new Map(rows.map(row=>[row[0],row])).values()];
      const evaluated=evaluateProjects(unique.map(([id,name,organization,scope,,start='',end='',hostId,people=0,hours=0,,,peak=null])=>({
        id,name,organization,scope,start,end,people,hours,peak,
        unit:hostId||projectUnit({organization,scope},payload.units),
        search:[id,name,organization].join(' ').normalize('NFKC').toLowerCase(),
      })),rules);
      ruleSummary(evaluated);
      projects=evaluated.filter(p=>hostAllowed(p.unit));
      const teams=[...new Set(projects.map(p=>p.organization))].sort(collator.compare);
      get('team').replaceChildren(new Option('全部单位',''),...teams.map(t=>new Option(t,t)));
      if(teams.includes(oldTeam))get('team').value=oldTeam;
      filterProjects();
    }catch{
      cache.delete(y);
      if(version===projectVersion){
        get('project-count').textContent='项目读取失败。';
        const retry=element('button','重新加载');
        retry.onclick=renderHosts;
        get('project-count').append(retry);get('orgcompare').replaceChildren();
      }
    }
  }
  function renderHosts(){
    get('hoststats').replaceChildren();
    get('orgcompare').textContent='正在读取项目…';
    void loadProjects();
  }
  function displayHosts(){
    const groups=new Map(),units=unitsById();
    for(const project of filtered){
      const {organization,unit:id}=project;
      const group=groups.get(organization)??{organization,id,count:0,people:0,hours:0,code:units.get(id)?.code};
      group.count++;
      group.people+=project.people||0;
      group.hours+=project.hours||0;
      groups.set(organization,group);
    }
    const rows=[...groups.values()];
    const order=get('host-order').value;
    const rank=r=>r.id==='central'?0:r.code??9999;
    rows.sort((a,b)=>(order==='code'?0:b[order]-a[order])||rank(a)-rank(b)||collator.compare(a.organization,b.organization));
    const sum=key=>rows.reduce((s,r)=>s+r[key],0);
    get('hoststats').replaceChildren(
      stat('立项单位',fmt(rows.length),null,'个'),
      stat(allTime?'服务项目':'年度项目',fmt(filtered.length),null,'项'),
      ...allTime?[]:[stat('项目参与人次',fmt(sum('people')),'每个项目内按学生去重','人次'),
        stat('项目服务时长',fmt(sum('hours')),null,'小时')]);
    const table=element('table'),head=element('thead'),tr=element('tr'),body=element('tbody');
    const cols=['系号','立项单位','项目数',...allTime?[]:['参与人次','项目时长（小时）']];
    tr.append(...cols.map(t=>element('th',t)));
    head.append(tr);table.append(head,body);
    for(const r of rows){
      const row=element('tr'),cell=element('td');
      const name=element('button',r.organization,'campus-name-link');
      name.type='button';
      name.onclick=()=>{
        get('team').value=r.organization;byTeam=false;present();filterProjects();
        get('projects').scrollIntoView({block:'start'});
      };
      cell.append(name);
      row.append(element('td',codeText(r.id),'campus-numeric'),cell,
        ...[r.count,...allTime?[]:[r.people,r.hours]].map(t=>element('td',fmt(t),'campus-numeric')));
      body.append(row);
    }
    const wrap=element('div',null,'vm-table campus-table vm-host-table');
    wrap.append(table);
    get('orgcompare').replaceChildren(rows.length?wrap:element('p','没有符合条件的项目。','muted'));
    get('host-order').querySelectorAll('option').forEach(o=>o.disabled=allTime&&['hours','people'].includes(o.value));
  }
  get('host-order').onchange=displayHosts;
  let cup=false,cupView,cupVersion=0;
  function mode(){
    get('cup').hidden=!cup;
    get('data').hidden=cup||!payload;
    if(cup){
      get('title').textContent='2026 年度“理纯杯”辅助评审';
      for(const k of ['comparison','projects','events'])get(k).hidden=true;
    }
  }
  async function drawCup(){
    const seq=++cupVersion;
    const panel=get('cup');
    if(!hasYearRoster(payload,'2026')||!payload.years['2026']||!payload.hasRegistration){
      panel.textContent='缺少 2026 年在校名录、注册信息或年度数据，暂不测算。';
      cupView=null;return;
    }
    if(!cupView)panel.textContent='正在读取 2026 年活动台账…';
    if(!cache.has('2026'))cache.set('2026',readProjects('2026',payload));
    try{
      const list=await cache.get('2026');
      if(seq!==cupVersion||!cup)return;
      if(!list.length)throw Error();
      if(!cupView)cupView=setupCup(panel,openProject);
      cupView(payload,list,site.value);
    }catch{
      if(seq!==cupVersion)return;
      cache.delete('2026');cupView=null;
      const b=element('button','重试读取台账');b.onclick=drawCup;
      panel.replaceChildren('未取得项目数据，暂不测算。',b);
    }
  }
  function render(){
    mode();
    if(!payload)return;
    if(cup){void drawCup();return;}
    ++cupVersion;
    const y=year.value;
    const yearData=payload.years[y]||{};
    const current=hasYearRoster(payload,y);
    const cohort=payload.schoolDate?.slice(0,4)||'当前';
    const all=(host?payload.units:scopedUnits()).map(u=>{
      const now=yearData[u.id]||noActivity;
      const item={...u,...now,projects:payload.hosts?.[y]?.[u.id]?.count||0};
      return {...item,base:forRates(item,payload.reportOmissions,y)};
    });
    const rows=all.filter(r=>!kind.value||r.kind===kind.value);
    const scope=unit.value?rows.filter(r=>r.id===unit.value):rows;
    const area=unit.value==='central'?'联合会本级':unit.value?scope[0]?.name:
      kind.value==='groups'?'校级团体':kind.value||(host?'全校':siteName());
    get('title').textContent=host?area+' · '+(allTime?'历年':y+' 年')+'服务项目':
      current?area+' · '+y+' 年志愿服务':cohort+' 年在校生 · '+y+' 年服务记录回看';
    get('scope-note').hidden=current||(host&&allTime);
    get('scope-note').textContent=current?'全部校区 · 按立项单位统计':host?
      '含当年开展的跨年项目。参与数据仅涵盖 '+cohort+' 年在校生。':
      '按 '+payload.schoolDate+' 在校生名录回溯，学院归属以该名录为准。';
    get('unit-label').textContent=host?'所属单位':current?'学院／书院':'现所属学院／书院';
    get('data').classList.toggle('vm-history',!current);
    get('part').hidden=host;
    get('comparison').hidden=host||!current;
    get('projects').hidden=get('org').hidden=!host;
    present();
    get('events').hidden=host||!current||!annualEvents(y).length;
    if(host){
      get('title').textContent=alerts?year.value+' 年项目人均时长预警':allTime?'历年项目台账':year.value+' 年项目台账';
      return renderHosts();
    }
    const total=combine(scope);
    const sum=k=>scope.reduce((s,r)=>s+(r[k]||0),0);
    const included=scope.filter(inReport).map(row=>row.base);
    const base=combine(included);
    const eligibleSum=k=>included.reduce((n,u)=>n+(u[k]||0),0);
    const hasVisits=Object.values(yearData).some(r=>r.visits!=null);
    const cards=[
      stat(current?'年度总时长':'已记录时长',fmt(total.hours),'按服务日期统计','小时'),
      stat(current?'年度参与人数':'有记录学生',fmt(total.people),'每人计一次','人')
    ];
    if(hasVisits)cards.push(stat('年度服务人次',fmt(sum('visits')),'同日同名活动每人计一次','人次'));
    if(current && base.count){
      cards.push(
        stat('注册率',payload.hasRegistration?pc(base.registered,base.count):'—',
          payload.hasRegistration?'统计范围内已注册 '+fmt(base.registered)+' 人':'暂无注册数据'),
        stat('在校生参与率',pc(base.people,base.count),'在校生 '+fmt(base.count)+' 人'),
        stat('在校生生均时长',fmt(base.hours/base.count),'按在校生人数计算','小时'),
        stat('参与者人均时长',base.people?fmt(base.hours/base.people):'—','参与学生 '+fmt(base.people)+' 人','小时')
      );
      if(hasVisits)cards.push(stat('参与者人均次数',base.people?fmt(eligibleSum('visits')/base.people):'—','按参与人数计算','次'));
    }
    get('stats').replaceChildren(...cards);
    get('method').hidden=!current;
    get('method').querySelector('summary').textContent=base.count?'统计口径':'所选范围仅统计总量';
    get('basis').textContent=reportScope(!!payload.reportOmissions);
    const split=get('split');
    split.hidden=!payload.activityScope;
    if(!split.hidden){
      const line=element('div',null,'vm-split-line');
      for(const [key,label] of [['inside','校内'],['outside','校外']]){
        const item=element('div');
        item.append(element('strong',label+' '+fmt(sum(key))+' 小时','vm-'+key),
          element('span',(base.hours?'占比 '+pc(eligibleSum(key),base.hours)+' · ':'')+fmt(sum(key+'Count'))+' 条'));
        line.append(item);
      }
      const bar=element('div',null,'vm-split-bar');
      const fill=element('div');
      fill.style.width=ratio(eligibleSum('inside'),base.hours)*100+'%';
      bar.append(fill);
      bar.hidden=!base.hours;
      split.replaceChildren(line,bar);
    }
    months=total.months;
    draw();
    const bands=['不足 10 小时','10 至不足 20','20 至不足 50','50 至不足 100','100 小时及以上'];
    get('bands').replaceChildren(...bands.map((text,i)=>{
      const n=scope.reduce((s,r)=>s+(r.bands?.[i]||0),0);
      const eligible=included.reduce((s,r)=>s+(r.bands?.[i]||0),0);
      const line=element('div',null,'vm-band');
      const bar=element('span'),inner=element('i');
      inner.style.width=ratio(eligible,base.people)*100+'%';bar.append(inner);
      line.append(element('span',text),bar,element('strong',fmt(n)+' 人'),element('span',pc(eligible,base.people)));
      return line;
    }));
    get('regular').textContent='至少 3 个月有服务记录的学生 '+fmt(sum('regular'))+' 人。'+(base.people?'占参与学生的 '+pc(eligibleSum('regular'),base.people)+'。':'');
    if(!current){
      get('rows').replaceChildren();
      get('benchmark').textContent='';
      return;
    }
    comparison(rows,base,combine(all.filter(inReport).map(row=>row.base)));
    const events=annualEvents(y);
    if(events.length){
      get('events-total').textContent='至少参加一项的学生共 '+fmt(total.eventPeople)+' 人';
      get('events-list').replaceChildren(...events.map((label,i)=>stat(label,fmt(total.events[i])+' 人')));
    }
  }

  let requested;
  function applyShortcut(){
    if(!requested||!payload)return;
    host=requested.host;alerts=!!requested.alerts;byTeam=false;kind.value='';unit.value='';
    get('focus').value=requested.focus||'';
    get('sort').value=alerts?'gap':requested.focus==='peak'?'peak':'start';
    if(payload.years[requested.year])year.value=requested.year;
    selectedMonth=undefined;allTime=false;requested=null;
    for(const field of ['team','query','scope'])get(field).value='';
    updateUnits();
  }
  function refresh() {
    if (!interval || document.hidden || request) return;
    if (!payload) status.textContent = '正在读取年度汇总…';
    retry.hidden = true;
    request = (typeof key==='function' ? key() : readMonitorData(import.meta.url,annualFile,key,{
      cache:'no-cache',signal:AbortSignal.timeout(15000),
    })).then(value=>{
      if (value.version!==1 || !Array.isArray(value.units) || !value.years ||
          !Object.keys(value.years).length) throw Error('年度汇总格式异常。');
      status.textContent = '';
      const nextSignature = value.deskKey||JSON.stringify(value);
      if (nextSignature===signature) return;
      const years = Object.keys(value.years).sort((a,b)=>b.localeCompare(a));
      const previousYear = year.value || String(defaultYear);
      payload = value;
      cache.clear();
      payload.units.sort((a,b)=>(a.code ?? 9999)-(b.code ?? 9999) || collator.compare(a.name,b.name));
      year.replaceChildren(...years.map(value=>new Option(value+' 年',value)));
      year.value = years.includes(previousYear) ? previousYear : years[0];
      applyShortcut();
      updateUnits();
      get('date').textContent = '时长截至 '+value.asOf+' · 在校名录 '+value.schoolDate+(value.catalogDate?' · 台账 '+value.catalogDate:'');
      get('data').hidden = get('comparison').hidden = false;
      render();
      signature = nextSignature;
    }).catch(()=>{
      status.textContent = payload ? '暂未取到新汇总，当前显示上次读取的数据。' : '暂时无法读取年度汇总。';
      retry.hidden = false;
    }).finally(()=>{request = null;});
  }
  for (const input of [year,kind,unit,order]) input.addEventListener('change',()=>{
    if (input===kind) updateUnits();
    if (input!==order){selectedMonth=undefined;allTime=false;get('team').value='';get('query').value='';get('scope').value='';}
    render();
  });
  get('measure').onchange=()=>{selectedMonth=undefined;draw();};
  get('list').onclick=()=>{byTeam=false;present();};
  get('teams').onclick=()=>{byTeam=true;present();displayHosts();};
  get('compare').value=rules.mode;
  get('minimum').value=rules.min;
  get('mean-limit').value=rules.hours;
  get('compare').onchange=()=>{
    get('fixed').hidden=get('mean-limit').disabled=get('compare').value!=='fixed';
  };
  get('compare').onchange();
  get('edit').onsubmit=e=>{
    e.preventDefault();
    rules=reviewSettings({mode:get('compare').value,min:get('minimum').valueAsNumber,hours:get('mean-limit').valueAsNumber});
    try{localStorage.setItem('buaa:project-check',JSON.stringify(rules));}catch{}
    get('rules').open=false;
    renderHosts();
  };
  get('download').onclick=()=>{
    const csv=value=>{
      let s=typeof value==='number'?String(Math.round(value*10000)/10000):String(value??'');
      if(/^[\s]*[=+@-]/.test(s)||/^\d{12,}$/.test(s))s="'"+s;
      return '"'+s.replaceAll('"','""')+'"';
    };
    const header=fields();
    const rows=filtered.map(values);
    if(alerts){
      header.push('项目周期','最少人数','预警方式');
      rows.forEach((r,i)=>r.push(filtered[i].band,rules.min,rules.mode==='auto'?'同周期比较':'固定人均时长'));
    }
    const text=[header,...rows].map(row=>row.map(csv).join(',')).join('\r\n');
    const link=element('a');
    link.href=URL.createObjectURL(new Blob(['\uFEFF'+text],{type:'text/csv;charset=utf-8'}));
    link.download=(allTime?'历年':year.value+'年')+(alerts?'项目人均时长预警':'项目台账')+'.csv';
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  get('clear-projects').onclick=()=>{
    for(const field of ['query','team','scope','focus'])get(field).value='';
    filterProjects();
  };
  get('alltime').onclick=()=>{allTime=!allTime;render();};
  get('project-filter').oninput=filterProjects;
  get('sort').onchange=filterProjects;
  get('prev').onclick=()=>{projectPage--;drawPage();};
  get('next').onclick=()=>{projectPage++;drawPage();};
  get('jump').onsubmit=e=>{e.preventDefault();projectPage=get('page').valueAsNumber-1;drawPage();};
  retry.addEventListener('click',refresh);
  return {
    refresh,
    siteChanged(){
      if(!payload)return;
      selectedMonth=undefined;
      updateUnits();
      if(interval)render();
    },
    open(asCup=false,shortcut,threshold=50) {
      individualLimit=threshold;
      const changed=cup!==asCup;
      cup=asCup;
      requested=shortcut;applyShortcut();
      if(changed||shortcut){projectVersion++;render();}
      if (interval) return;
      interval = setInterval(refresh,90000);
      document.addEventListener('visibilitychange',refresh);
      refresh();
    },
    close() {
      if (!interval) return;
      clearInterval(interval);
      interval = null;
      document.removeEventListener('visibilitychange',refresh);
    },
  };
}
