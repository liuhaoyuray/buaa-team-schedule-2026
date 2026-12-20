import {studentSiteMatches} from '../students/site-scope.mjs?v=1';

const count=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const decimal=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const amount=n=>count.format(n);
const mean=(x,n)=>n?decimal.format(x/n):'—';
const rate=(x,n)=>n?decimal.format(100*x/n)+'%':'—';
export const inReport=u=>![18,57,60,61,63].includes(Number(u.code))&&u.name!=='北京学院'&&studentSiteMatches(u.name,'bj');

export const reportScope=updated=>updated
  ? '比例及人均不含北京学院、留学生，以及学籍缺少证件号的 LH08、ZC06 和 2305、2405 特殊联合培养学生。杭州校区不使用志愿北京，也未纳入。'
  : '比例及人均不含北京学院和杭州校区。';

export function forRates(row,omissions,year){
  const part=omissions?.[row.id];
  if(!part)return row;
  const a=part.years?.[year]||{};
  const result={...row};
  for(const key of ['count','registered','unregistered','collected']){
    result[key]=(row[key]||0)-(part[key]||0);
  }
  for(const key of ['hours','people','regular','visits','inside','outside','unnamed']){
    result[key]=(row[key]||0)-(a[key]||0);
  }
  result.bands=row.bands?.map((n,i)=>n-(a.bands?.[i]||0));
  return result;
}

export function briefing(r){
  const {school:s,base:b,projects:p,year}=r;
  const date=d=>d.replace(/^(\d{4})-0?(\d+)-0?(\d+)$/,'$1年$2月$3日');
  const body=[
    '按'+date(r.schoolDate)+'在校生名录统计，全校'+amount(s.count)+'名在校生中已确认注册志愿者'+amount(s.registered)+'人。',
    '截至'+date(r.asOf)+'，本年度共有'+amount(s.people)+'名学生参与志愿服务，累计'+amount(s.visits)+'人次、'+amount(s.hours)+'小时。',
    '截至'+date(r.catalogDate||r.asOf)+'，'+(p.teams?'校志愿者联合会下设'+amount(p.teams)+'个二级志愿团体，':'')+'联合会本级及二级团体服务期覆盖本年度的项目共'+amount(p.total)+'项。',
  ];
  if(b.count)body.push(reportScope(r.scopeVersion>=2)+'按纳入统计的'+amount(b.count)+'名在校生计算，注册率为'+rate(b.registered,b.count)+'，在校生参与率为'+rate(b.people,b.count)+'。');
  if(b.people)body.push('按同一范围计算，参与学生人均服务'+mean(b.hours,b.people)+'小时、'+mean(b.visits,b.people)+'次。');
  body.push('人次按同一学生同一天参加同名活动计一次，缺少活动名称的记录只计入人数和时长。');
  return body.join('');
}
export function setupBrief(get,r,jump){
  const {school:s,base:b,projects:p,year}=r;
  function el(tag,txt,css){
    const n=document.createElement(tag);
    if(txt!=null)n.textContent=txt;
    if(css)n.className=css;
    return n;
  }
  get('brief-title').textContent=year+' 年全校速览';
  const stamp=date=>date?.startsWith(year+'-')?date.slice(5).replace('-','/'):date||'未提供';
  get('brief-dates').replaceChildren(...[['时长截至',r.asOf],['台账截至',r.catalogDate],['在校名录',r.schoolDate]].map(([label,date])=>{
    const item=el('span',label+' '+stamp(date));item.title=date||'';return item;
  }));
  const value=(v,u)=>{const box=el('strong',v);if(u)box.append(el('small',u));return box;};
  function tile(title,n,u,note){
    const d=el('div',null,'brief-tile');
    d.append(el('span',title),value(amount(n),u),el('small',note));return d;
  }
  const peak=Math.max(...s.months);
  const hours=tile('年度服务总时长',s.hours,'小时',peak?(s.months.indexOf(peak)+1)+'月最高 '+amount(peak)+' 小时':'暂无正时长记录');
  const chart=el('div',null,'brief-months');
  chart.setAttribute('role','img');
  chart.setAttribute('aria-label',s.months.map((n,i)=>(i+1)+'月 '+amount(n)+'小时').join('，'));
  s.months.forEach((n,i)=>{
    const col=el('i');col.title=(i+1)+' 月　'+amount(n)+' 小时';
    col.style.height=(peak?100*n/peak:0)+'%';if(n&&n===peak)col.className='peak';chart.append(col);
  });
  hours.append(chart);
  get('brief-tiles').replaceChildren(hours,
    tile('注册志愿者',s.registered,'人','在校生 '+amount(s.count)+' 人'),
    tile('年度参与人数',s.people,'人','累计满 50 小时 '+amount(s.fifty)+' 人'),
    tile('年度服务人次',s.visits,'人次','同一人同日同名计一次'));
  get('brief-rates').replaceChildren(...[
    ['注册率',rate(b.registered,b.count)],['在校生参与率',rate(b.people,b.count)],
    ['参与者人均时长',mean(b.hours,b.people),'小时'],['参与者人均次数',mean(b.visits,b.people),'次'],
    ['在校生生均时长',mean(b.hours,b.count),'小时']
  ].map(([label,v,u])=>{const cell=el('div');cell.append(el('span',label),value(v,u));return cell;}));
  function link(t,n,u,sub,view){
    const btn=el('button',null,'brief-link');btn.type='button';
    btn.append(el('span',t),value(amount(n),u),el('small',sub));btn.onclick=()=>jump(view);
    return btn;
  }
  get('brief-links').replaceChildren(
    link('年度服务项目',p.total,'项',(p.teams?p.teams+' 个二级团体　':'')+'本级 '+amount(p.own)+' 项，二级 '+amount(p.total-p.own)+' 项','host'),
    link('参与至少 3 个月',s.regular,'人','查看月度趋势与学院分布','participate'));
  get('brief-scope').textContent='统计范围　'+reportScope(r.scopeVersion>=2);
  get('brief-basis').textContent='查看统计口径及数据来源';
  get('brief-notes').replaceChildren(...[
    '总量按全校名录统计。名录日期 '+r.schoolDate+'，时长截至 '+r.asOf+'，台账截至 '+(r.catalogDate||'未提供')+'。比例及人均的计算范围为在校生 '+amount(b.count)+' 人，已确认注册 '+amount(b.registered)+' 人，参与 '+amount(b.people)+' 人，累计 '+amount(b.visits)+' 人次、'+amount(b.hours)+' 小时。杭州校区仅含志愿北京可见记录。',
    '参与人数按年度正时长学生去重。同一学生同一天参加同名活动只计一次，'+amount(s.unnamed)+' 条无名称明细保留人数和时长，不计人次。',
    '项目按服务期与年度相交的活动编号去重。本级 '+amount(p.own)+' 项，二级团体 '+amount(p.total-p.own)+' 项。含跨年延续 '+amount(p.carry)+' 项、台账更新日尚未开始 '+amount(p.upcoming)+' 项。'+(p.teams?'名录内 '+p.teams+' 个二级团体中有 '+p.active+' 个在年度台账中有项目。':'')
  ].map(t=>el('p',t)));
  const toggle=get('brief-toggle');
  toggle.onclick=()=>{
    const body=get('brief-body');body.hidden=!body.hidden;
    toggle.setAttribute('aria-expanded',String(!body.hidden));toggle.textContent=body.hidden?'展开速览':'收起速览';
  };
  let timer;
  get('brief-copy').onclick=async()=>{
    const text=briefing(r),feedback=get('brief-feedback');
    clearTimeout(timer);
    try{
      await navigator.clipboard.writeText(text);feedback.textContent='已复制年度数据摘要。';
      timer=setTimeout(()=>{feedback.textContent='';},3000);
    }catch{
      const box=get('brief-text');box.value=text;get('brief-dialog').showModal();box.focus();box.select();
    }
  };
}
