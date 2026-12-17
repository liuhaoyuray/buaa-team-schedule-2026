import {studentSiteMatches} from '../students/site-scope.mjs?v=1';
import {annualEvents,hasYearRoster,projectUnit} from './annual-model.mjs?v=4';
const scale=(n,bands)=>bands.find(([min])=>n>=min)[1];
export const registrationScore=(n,total)=>scale(n*100/total,[[99,25],[95,20],[90,17],[85,14],[80,11],[75,8],[70,5],[0,2]]);
export const projectScore=count=>scale(count,[[35,20],[30,17],[25,14],[20,11],[15,8],[10,5],[5,2],[0,1]]);
export const averageScore=(rank,school)=>school
  ?scale(rank,[[6,2],[5,5],[4,10],[3,15],[2,20],[1,25]])
  :scale(rank,[[26,2],[21,4],[16,8],[11,12],[6,16],[2,20],[1,25]]);
const filled=n=>Number.isInteger(n)&&n>=0;
export function cupRows(data,projects,overrides=new Map(),site='all'){
  if(!hasYearRoster(data,'2026')||!data.years['2026']||!data.hasRegistration)return [];
  const ownership=new Map();
  for(const [id,name,organization,scope,status,start,end,host] of projects){
    if(!id||!['已结项','运行中'].includes(status)||!start?.startsWith('2026-')||start.slice(0,10)>data.asOf)continue;
    const key=host||projectUnit({organization,scope},data.units);
    if(!ownership.has(key))ownership.set(key,new Map());
    ownership.get(key).set(id,{id,name,organization,start,end,status});
  }
  const all=data.units.filter(u=>u.count>0&&studentSiteMatches(u.name,site)).map(u=>{
    const r=data.years['2026'][u.id]||{};
    const edit=overrides.get(u.id)||{};
    const candidates=[...(ownership.get(u.id)?.values()||[])].sort((a,b)=>b.start.localeCompare(a.start));
    const average=(r.hours||0)/u.count;
    const count=edit.count??candidates.length,large=edit.large??r.eventPeople??0;
    return {...u,average,events:r.events||[],people:r.people||0,hours:r.hours||0,
      registeredPts:registrationScore(u.registered,u.count),school:u.kind==='书院',
      projectPts:projectScore(count),largePts:Math.min(large,10),large,projects:count,candidates,edit,
      eventPeople:r.eventPeople||0,rate:u.registered/u.count};
  });
  for(const a of all){
    a.order=1+all.filter(b=>b.school===a.school&&b.average>a.average).length;
    a.averagePts=averageScore(a.order,a.school);
    a.base=a.averagePts+a.registeredPts+a.projectPts+a.largePts;
    const {award,deduct,eligible}=a.edit;
    a.total=filled(award)&&award<=20&&filled(deduct)&&eligible==='yes'?Math.max(0,a.base+award-deduct):null;
  }
  return all;
}
const num=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const fmt=v=>num.format(v);
function tag(type,text,css){
  const e=document.createElement(type);
  if(text!=null)e.textContent=text;
  if(css)e.className=css;
  return e;
}
function button(text,fn,css){
  const b=tag('button',text,css);b.type='button';b.onclick=fn;return b;
}
const label=a=>(a.code?String(a.code).padStart(2,'0')+'　':'')+a.name;
export function setupCup(panel,openProject){
  let site='all';
  let school=false,sort='base',data,projects;
  const edits=new Map();
  const filters=tag('div',null,'cup-controls');
  const group=tag('div',null,'vm-annual-switch'),search=tag('input'),order=tag('select');
  const lookup=tag('label','查找单位'),choose=tag('label','排序方式');
  const table=tag('table'),head=tag('thead'),tbody=tag('tbody'),scroll=tag('div',null,'vm-table campus-table cup-scroll');
  const detail=tag('dialog',null,'vm-student cup-dialog');
  detail.setAttribute('aria-label','单位测算明细');
  const stats=tag('dl',null,'vm-summary vm-overview'),note=tag('p',null,'cup-note');
  const header=tag('tr');
  for(const t of ['参评单位','注册率','生均时长','生均排名','项目数','大型活动人数','小计 / 80','试算 / 100'])header.append(tag('th',t));
  head.append(header);table.append(head,tbody);scroll.append(table);
  for(const [key,name] of [['base','四项小计'],['average','生均时长'],['rate','注册率'],['projects','项目数'],['large','大型活动人数'],['total','试算总分'],['code','系号']])order.add(new Option(name,key));
  search.type='search';search.placeholder='学院、书院或系号';search.oninput=()=>render();
  order.onchange=()=>{sort=order.value;render();};
  lookup.append(search);choose.append(order);
  group.append(...['学院组','书院组'].map((name,i)=>button(name,()=>{school=!!i;search.value='';render();})));
  const rules=tag('details'),heading=tag('summary','查看 2026 年分档规则及材料要求');
  rules.append(heading);
  for(const text of [
    '注册率（25 分）　达到 99%、95%、90%、85%、80%、75%、70% 依次计 25、20、17、14、11、8、5 分，低于 70% 计 2 分。',
    '生均时长（25 分）　学院组按第 1、2 至 5、6 至 10、11 至 15、16 至 20、21 至 25、26 名起，依次计 25、20、16、12、8、4、2 分。书院组从第 1 名至第 6 名及以后依次计 25、20、15、10、5、2 分。按未取整均值排名，同值并列并跳过相应名次。',
    '项目管理（20 分）　达到 35、30、25、20、15、10、5 项依次计 20、17、14、11、8、5、2 分，不足 5 项计 1 分。按服务开始日期筛选本年运行中及已结项项目，按活动编号去重，需按附件 3-3 核实立项起始日期及有效性。',
    '大型活动（10 分）　按五类活动名称匹配，学生跨活动去重，每人 1 分。附件 3-4 可补充其他符合条件的活动。',
    '获奖（20 分）　个人、项目各按最高等级去重，省部级及以上每项 5 分，省部级以下且校级以上每项 3 分，校级十佳志愿者、校级优秀志愿服务项目每项 2 分。按附件 3-5 核实。',
    '扣分与资格　未按细则立项且在志愿北京连续打回至少 3 次的项目，每项扣 1 分，扣至零分为止。取消资格的单位不试算总分。'
  ])rules.append(tag('p',text));
  filters.append(group,lookup,choose);
  panel.replaceChildren(note,filters,stats,scroll,rules,detail);
  function show(a){

    const top=tag('div',null,'cup-top');
    top.append(tag('h3',label(a)),button('关闭',()=>detail.close()));
    const info=tag('p','在校生 '+fmt(a.count)+' 人，确认注册 '+fmt(a.registered)+' 人，已采集 '+fmt(a.collected)+' 人。年度服务 '+fmt(a.hours)+' 小时，参与 '+fmt(a.people)+' 人。');
    const overview=tag('p','注册率 '+fmt(100*a.rate)+'%（'+a.registeredPts+' 分），生均 '+fmt(a.average)+' 小时，组内第 '+a.order+' 名（'+a.averagePts+' 分）。');
    const text=tag('p',annualEvents('2026').map((n,i)=>n+' '+(a.events[i]||0)+' 人').join('，')+'。跨活动去重后共 '+a.eventPeople+' 人。');
    const details=tag('details');
    details.append(tag('summary','查看台账候选项目（'+a.candidates.length+' 项）'));
    for(const p of a.candidates){
      const row=tag('div',null,'cup-project');
      row.append(button(p.name,ev=>openProject({activityId:p.id,name:p.name},ev.currentTarget),'campus-name-link'),tag('span',p.start.slice(0,10)+'　'+p.organization));
      details.append(row);
    }
    const form=tag('form'),fields=tag('div',null,'cup-fields'),inputs={};
    for(const [key,name,max] of [['count','有效项目数',99999],['large','大型活动去重人数',a.count],['award','获奖得分（0 至 20）',20],['deduct','扣分项目数',99999]]){
      const field=tag('label',name),input=tag('input');
      input.type='number';input.min='0';input.max=String(max);input.step='1';
      input.placeholder=key==='count'?'台账候选 '+a.candidates.length+' 项':key==='large'?'已识别 '+a.eventPeople+' 人':'待核实';
      input.value=a.edit[key]??'';input.name=key;inputs[key]=input;field.append(input);fields.append(field);
    }
    const eligibility=tag('select'),field=tag('label','参评资格');
    eligibility.add(new Option('待确认',''));eligibility.add(new Option('符合条件','yes'));eligibility.add(new Option('取消资格','no'));
    eligibility.value=a.edit.eligible||'';field.append(eligibility);fields.append(field);
    const estimate=tag('output');
    function values(){
      const edit={eligible:eligibility.value};
      for(const [k,input] of Object.entries(inputs))if(input.value!=='')edit[k]=input.valueAsNumber;
      return edit;
    }
    form.oninput=()=>{
      if(!form.checkValidity()){estimate.textContent="请检查填写范围";return;}
      const e=values(),base=a.registeredPts+a.averagePts+projectScore(e.count??a.candidates.length)+Math.min(e.large??a.eventPeople,10);
      estimate.textContent=e.eligible==='no'?'取消资格，不计总分':e.eligible==='yes'&&filled(e.award)&&filled(e.deduct)?'试算总分 '+Math.max(0,base+e.award-e.deduct)+' 分':'四项小计 '+base+' 分，获奖、扣分与资格确认后计算总分';
    };
    const actions=tag('div',null,'cup-actions');
    actions.append(button('恢复台账数据',()=>{edits.delete(a.id);render();detail.close();}),tag('button','应用试算','primary'));
    form.append(fields,estimate,actions);
    form.onsubmit=e=>{e.preventDefault();edits.set(a.id,values());render();detail.close();};
    const orgNote=String(a.code)==='57'?'杭州校区还需核对当地志愿服务平台记录。':'';
    detail.replaceChildren(top,info,overview,tag('h4','大型活动参与'),text,details,tag('h4','按报送材料试算'),tag('p',orgNote+'前两项留空采用台账数据。获奖和扣分无相应事项时填 0。试算仅在本次打开页面期间保留。'),form);
    form.oninput();detail.showModal();detail.scrollTop=0;
  }
  function render(){
    if(!data)return;
    const rows=cupRows(data,projects,edits,site).filter(a=>a.school===school);
    const filtered=rows.filter(a=>label(a).includes(search.value.trim())).sort((a,b)=>(sort==='code'?0:(b[sort]??-1)-(a[sort]??-1))||Number(a.code)-Number(b.code));
    [...group.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(!!i===school)));
    note.textContent='按全体在校生测算，原方案按团员计算。四项小计仅供对照，不作正式评奖排名。点击单位查看依据并补充材料试算。';
    const sum=k=>rows.reduce((s,r)=>s+r[k],0);
    stats.replaceChildren(...[['组内单位',rows.length,'个'],['在校生',sum('count'),'人'],['生均时长',sum('count')?sum('hours')/sum('count'):0,'小时'],['已试算总分',rows.filter(r=>r.total!=null).length,'个单位']].map(([t,n,u])=>{
      const d=tag('div'),v=tag('dd',fmt(n));v.append(tag('small',' '+u));d.append(tag('dt',t),v);return d;
    }));
    tbody.replaceChildren(...filtered.map(a=>{
      const tr=tag('tr'),first=tag('td');
      first.append(button(label(a),()=>show(a),'campus-name-link'));tr.append(first);
      function score(v,s){const c=tag('td',v);c.append(tag('small',s+' 分'));return c;}
      const project=score((filled(a.edit.count)?'试算 ':'候选 ')+a.projects,a.projectPts);
      tr.append(score(fmt(a.rate*100)+'%',a.registeredPts),score(fmt(a.average)+' 小时',a.averagePts),tag('td','第 '+a.order+' 名'),project,
        score((filled(a.edit.large)?'试算 ':'')+a.large+' 人',a.largePts),tag('td',a.base,'cup-score'),tag('td',a.edit.eligible==='no'?'取消资格':a.total??'待补材料'));
      return tr;
    }));
    if(!filtered.length){const tr=tag('tr'),td=tag('td','没有符合条件的单位');td.colSpan=8;tr.append(td);tbody.append(tr);}
    scroll.scrollTop=0;
  }
  return (source,list,selectedSite)=>{
    site=selectedSite;
    if(data&&data!==source){edits.clear();detail.close();}
    data=source;projects=list;render();
  };
}
