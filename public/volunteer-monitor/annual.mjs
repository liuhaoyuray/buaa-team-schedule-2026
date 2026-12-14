import {readMonitorData} from './access.mjs?v=2';
import {annualEvents,annualFile,emptyAnnualActivity} from './annual-model.mjs?v=1';

const countFormat = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const percentFormat = new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:1});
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

export function setupAnnualDashboard(panel,key,defaultYear) {
  const get = selector=>panel.querySelector('#vm-annual-'+selector);
  const year = get('year'), kind = get('kind'), unit = get('unit'), order = get('order');
  const status = get('status'), retry = get('retry');
  const sorts = {
    registration:row=>ratio(row.registered,row.count),
    participation:row=>ratio(row.people,row.count),
    hours:row=>row.hours,
    average:row=>ratio(row.hours,row.count),
  };
  const noActivity = emptyAnnualActivity();
  let payload, signature, request, interval, selectedMonth;

  function updateUnits() {
    const selected = unit.value;
    unit.replaceChildren(new Option('全部', ''),...payload.units.filter(row=>!kind.value || row.kind===kind.value)
      .map(row=>new Option(unitLabel(row),row.id)));
    if ([...unit.options].some(option=>option.value===selected)) unit.value = selected;
  }

  function showMonth(month,rows) {
    selectedMonth = month;
    for (const [i,button] of Array.from(get('chart').children).entries()) {
      button.setAttribute('aria-pressed',String(i===month));
    }
    const [hours,people] = rows[month];
    const partial = year.value===payload.asOf.slice(0,4) && month+1===Number(payload.asOf.slice(5,7));
    get('month').textContent = (month+1)+' 月 · '+fmt(hours)+' 小时 · '+fmt(people)+' 人'+
      (partial ? ' · 截至 '+payload.asOf : '');
  }

  function render() {
    const yearData = payload.years[year.value];
    const rows = payload.units.filter(row=>!kind.value || row.kind===kind.value)
      .map(row=>({...row,...(yearData[row.id] || noActivity)}));
    const scope = unit.value ? rows.filter(row=>row.id===unit.value) : rows;
    const total = combine(scope);
    const hasRegistration = payload.hasRegistration;
    const unknown = total.count-total.registered-total.unregistered;
    get('title').textContent = unit.value ? scope[0].name+'年度志愿服务' : (kind.value || '全校')+'年度志愿服务';
    get('stats').replaceChildren(
      stat('在校学生',fmt(total.count),null,'人'),
      stat('已确认注册比例',hasRegistration ? pc(total.registered,total.count) : '—',
        hasRegistration ? fmt(total.registered)+' 人 · 状态未确认 '+fmt(unknown)+' 人' : '注册资料暂不可用'),
      stat('年度参与人数',fmt(total.people),pc(total.people,total.count)+' 在校生参与率','人'),
      stat('年度总时长',fmt(total.hours),null,'小时'),
      stat('生均时长',total.count ? fmt(total.hours/total.count) : '—',null,total.count ? '小时' : ''),
      stat('明细覆盖率',pc(total.collected,total.count),fmt(total.collected)+' 人已采集')
    );
    const peak = Math.max(...total.months.map(([hours])=>hours));
    get('chart').replaceChildren(...total.months.map(([hours,people],month)=>{
      const button = element('button',null,'vm-month');
      button.type = 'button';
      button.title = (month+1)+' 月 · '+fmt(hours)+' 小时 · '+fmt(people)+' 人';
      button.setAttribute('aria-label',button.title);
      const bar = element('span',null,'vm-month-bar');
      bar.style.setProperty('--level',String(peak ? hours/peak : 0));
      button.append(bar,element('span',(month+1)+'月'));
      button.addEventListener('click',()=>showMonth(month,total.months));
      return button;
    }));
    showMonth(selectedMonth ?? total.months.findIndex(([hours])=>hours===peak),total.months);

    const sort = sorts[order.value];
    if (sort) rows.sort((a,b)=>sort(b)-sort(a));
    get('rows').replaceChildren(...rows.map(row=>{
      const tr = element('tr');
      if (row.id===unit.value) tr.setAttribute('aria-current','true');
      const button = element('button',unitLabel(row),'campus-name-link');
      button.type = 'button';
      button.addEventListener('click',()=>{
        unit.value = row.id;
        selectedMonth = undefined;
        render();
        unit.focus();
      });
      const heading = element('td',null,'campus-name-column');
      heading.append(button);
      tr.append(heading,...[
        fmt(row.count),hasRegistration ? fmt(row.registered)+' · '+pc(row.registered,row.count) : '—',
        fmt(row.people)+' · '+pc(row.people,row.count),fmt(row.hours)+' 小时',
        fmt(ratio(row.hours,row.count))+' 小时',pc(row.collected,row.count),
      ].map(value=>element('td',value,'campus-numeric')));
      return tr;
    }));
    const events = annualEvents(year.value);
    get('events').hidden = !events.length;
    if (events.length) {
      get('events-total').textContent = '至少纳入一项活动线索 '+fmt(total.eventPeople)+' 人';
      get('events-list').replaceChildren(...events.map((label,i)=>stat(label,fmt(total.events[i])+' 人')));
    }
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
      const nextSignature = JSON.stringify(value);
      if (nextSignature===signature) return;
      const years = Object.keys(value.years).sort((a,b)=>b.localeCompare(a));
      const previousYear = year.value || String(defaultYear);
      payload = value;
      payload.units.sort((a,b)=>(a.code ?? 9999)-(b.code ?? 9999) || collator.compare(a.name,b.name));
      year.replaceChildren(...years.map(value=>new Option(value+' 年',value)));
      year.value = years.includes(previousYear) ? previousYear : years[0];
      updateUnits();
      get('date').textContent = '时长截至 '+value.asOf+' · 在校名录 '+value.schoolDate;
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
    if (input!==order) selectedMonth = undefined;
    render();
  });
  retry.addEventListener('click',refresh);
  return {
    open() {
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
