import {onCampus} from './activity-scope.mjs?v=2';
import {buildMonitorDirectory} from './directory.mjs?v=5';
import {chinaDate,dayKey} from './shared-model.mjs?v=4';

export const annualFile = 'annual-summary.bin';
const eventRules = [
  ['世界机器人大会',/世界机器人大会/],
  ['北京马拉松',/北京(?:国际)?马拉松/],
  ['昌平马拉松',/昌平.{0,8}马拉松/],
  ['亦庄人形机器人半程马拉松',/人形机器人.{0,8}马拉松/],
  ['世界 GT 赛车挑战赛',/世界\s*GT\s*赛车|GT\s*世界挑战赛/i],
];
export const annualEvents = year=>year==='2026' ? eventRules.map(([name])=>name) : [];
export const emptyAnnualActivity = () => ({
  hours:0,people:0,months:Array.from({length:12},()=>[0,0]),eventPeople:0,
  events:eventRules.map(()=>0),
});

export function buildAnnualDashboard({roster,departments,registration,index,records}) {
  const {students,byVolunteer} = buildMonitorDirectory(roster,departments,undefined,registration,index);
  const units = new Map();
  const displayNames = new Map(departments.map(({code,name})=>[code,name]));
  for (const {profile,uid} of students) {
    const {unit,code,college,volunteerNumber,volunteerCheckedAt} = profile;
    if (!units.has(unit)) {
      const name = displayNames.get(code) || college;
      units.set(unit,{id:unit,code,name,kind:name.endsWith('书院') ? '书院' : '学院及其他单位',
        count:0,registered:0,unregistered:0,collected:0});
    }
    const result = units.get(unit);
    result.count++;
    if (volunteerNumber) result.registered++;
    else if (volunteerCheckedAt) result.unregistered++;
    if (uid) result.collected++;
  }
  const asOf = chinaDate(index.capturedAt);
  const years = new Map([[asOf.slice(0,4),new Map()]]);
  for (const [uid,rows] of records) {
    const member = byVolunteer.get(uid);
    if (!member) continue;
    const participation = new Map();
    const events = new Set();
    for (const [name,date,hours] of rows) {
      if (!Number.isFinite(hours) || hours<=0) continue;
      const day = dayKey(date);
      if (!day || day>asOf) continue;
      const year = day.slice(0,4);
      const month = Number(day.slice(5,7))-1;
      if (!participation.has(year)) participation.set(year,new Array(12).fill(0));
      participation.get(year)[month] += hours;
      if (year==='2026') {
        eventRules.forEach(([,pattern],i)=>{if (pattern.test(name)) events.add(i);});
      }
    }
    for (const [year,months] of participation) {
      if (!years.has(year)) years.set(year,new Map());
      const yearUnits = years.get(year);
      const unit = member.profile.unit;
      if (!yearUnits.has(unit)) yearUnits.set(unit,emptyAnnualActivity());
      const result = yearUnits.get(unit);
      result.people++;
      const sum=months.reduce((a,b)=>a+b,0);
      const bands=result.bands ||= [0,0,0,0,0];
      bands[sum<10?0:sum<20?1:sum<50?2:sum<100?3:4]++;
      if(months.filter(Boolean).length>=3)result.regular=(result.regular||0)+1;
      for (const [month,hours] of months.entries()) {
        if (!hours) continue;
        result.hours += hours;
        result.months[month][0] += hours;
        result.months[month][1]++;
      }
      if (year==='2026' && events.size) {
        result.eventPeople++;
        for (const event of events) result.events[event]++;
      }
    }
  }
  return {
    version:1,asOf,capturedAt:index.capturedAt,schoolDate:roster.date,
    hasRegistration:Boolean(registration),units:[...units.values()],
    years:Object.fromEntries([...years].map(([year,groups])=>[year,Object.fromEntries(groups)])),
  };
}

// The directory only describes student affiliations in its own year.
export function hasYearRoster(annual,year) {
  return /^\d{4}-\d{2}-\d{2}$/.test(annual.schoolDate||'') && annual.schoolDate.slice(0,4)===String(year);
}

export function projectUnit(project,units) {
  if(project.scope==='own')return 'central';
  const org=project.organization.replace(/^(北京航空航天大学|北航)/,'');
  const aliases={
    '交通学院志愿服务队':'13','航空学院1205党支部志愿服务队':'05','数学院研会志愿服务队':'09',
    '材料学院学生会':'01','能源与动力学院140415':'04','新媒体志愿服务队':'26',
    '人工智能研究院志愿服务队':'42','国际通用工程学院志愿服务队':'24',
  };
  const matched=units.filter(u=>org.startsWith(u.name));
  if(matched.length===1)return matched[0].id;
  const alias=Object.prototype.hasOwnProperty.call(aliases,org)?aliases[org]:null;
  return alias && units.some(u=>u.id===alias)?alias:'other';
}

export function annualProjects(annual,projects,records,students,resolve) {
  const owners=new Map(students.filter(m=>m.uid).map(m=>[m.uid,m.profile.unit]));
  const years={},metrics=new Map(),byHost=[];
  annual.activityScope=true;
  for(const groups of Object.values(annual.years))for(const group of Object.values(groups)){
    group.inside=group.outside=group.insideCount=group.outsideCount=group.uncertain=group.matchedHours=0;
  }
  const limit=annual.asOf;
  for(const p of projects){
    const host=projectUnit(p,annual.units);
    const start=p.serviceStart?.slice(0,10),end=p.serviceEnd?.slice(0,10);
    if(!start||!end||end<start)continue;
    for(const y of Object.keys(annual.years)){
      const through=y+'-12-31';
      if(start>through||end<y+'-01-01')continue;
      if(!years[y])years[y]=[];
      const row=[p.id,host,0,0,0,0];
      years[y].push(row);
      metrics.set(y+':'+p.id,{row,seen:new Set()});
    }
  }
  for(const [uid,items] of records){
    const unit=owners.get(uid);
    if(!unit)continue;
    for(const [name,date,hours,,id] of items){
      if(!(hours>0))continue;
      const day=dayKey(date);
      if(!day||day>limit)continue;
      const link=resolve(id,name,day,hours,uid);
      const year=day.slice(0,4);
      const group=annual.years[year]?.[unit];
      if(group){
        const key=onCampus(link)?'inside':'outside';
        group[key]+=hours;group[key+'Count']++;
        if(link?.method==='uncertain')group.uncertain+=hours;
      }
      if(!link||link.method==='uncertain')continue;
      if(group)group.matchedHours+=hours;
      const hit=metrics.get(year+':'+link.id);
      // An inferred host may be known even without a unique project in this service year.
      if(!hit){
        if(link.organization){
          const host=projectUnit({organization:link.organization,scope:link.hostScope},annual.units);
          byHost.push([year,host,hours]);
        }
        continue;
      }
      const {seen,row}=hit;
      row[3]+=hours;
      if(link.method==='id')row[5]+=hours;
      if(!seen.has(uid)){
        seen.add(uid);
        row[2]++;
        if(hasYearRoster(annual,year)&&unit!==row[1]&&row[1]!=='other'&&row[1]!=='central')row[4]++;
      }
    }
  }
  annual.hosts={};
  for(const [y,entries] of Object.entries(years)){
    const groups=annual.hosts[y]={};
    for(const [,host,people,hours,external,verified] of entries){
      const g=groups[host] ||= {count:0,people:0,hours:0,external:0,verified:0};
      g.count++;g.people+=people;g.hours+=hours;g.external+=external;g.verified+=verified;
    }
  }
  for(const [year,host,hours] of byHost){
    const groups=annual.hosts[year] ||= {};
    const g=groups[host] ||= {count:0,people:0,hours:0,external:0,verified:0};
    g.hostOnly=(g.hostOnly||0)+hours;
    g.hours+=hours;
  }
  return years;
}
