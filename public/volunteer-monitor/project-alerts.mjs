const bands = [
  [1,'单日'], [7,'2–7 天'], [31,'8–31 天'], [90,'32–90 天'], [Infinity,'91 天以上'],
];
function duration(start,end){
  const days=(Date.parse(end?.slice(0,10))-Date.parse(start?.slice(0,10)))/86400000+1;
  return days>0 && Number.isFinite(days) ? days : null;
}
function quartile(values,p){
  const i=(values.length-1)*p, j=Math.floor(i);
  return values[j]+(values[Math.ceil(i)]-values[j])*(i-j);
}
export const defaultReview = Object.freeze({mode:'auto',min:5,hours:20});
export function reviewSettings(input) {
  const {mode,min,hours}=input||{};
  return {mode:mode==='fixed'?'fixed':'auto',
    min:Number.isSafeInteger(min)&&min>=1&&min<=1000000?min:defaultReview.min,
    hours:Number.isFinite(hours)&&hours>=0&&hours<=100000?hours:defaultReview.hours};
}
// Reference groups always span the entire year. Filtering the table must not change a project's threshold.
export function evaluateProjects(rows,settings){
  const {mode,min,hours}=reviewSettings(settings);
  const groups=new Map();
  const projects=rows.map(p=>{
    const days=duration(p.start,p.end);
    const band=days?bands.find(([last])=>days<=last)[1]:'';
    const mean=p.people>0 && Number.isFinite(p.hours)?p.hours/p.people:null;
    if(mean!==null && band && p.people>=min){
      if(!groups.has(band))groups.set(band,[]);
      groups.get(band).push(mean);
    }
    return {...p,mean,days,band};
  });
  const reference=new Map();
  for(const [band,values] of groups){
    values.sort((a,b)=>a-b);
    const q1=quartile(values,.25),q3=quartile(values,.75);
    const threshold=values.length>=20?Math.max(10,q3+1.5*(q3-q1)):null;
    reference.set(band,{threshold,median:quartile(values,.5),size:values.length});
  }
  for(const p of projects){
    const stats=reference.get(p.band);
    p.sample=stats?.size||0;
    p.median=stats?.median??null;
    p.limit=mode==='fixed'?hours:stats?.threshold??null;
    p.eligible=p.mean!==null && p.people>=min && p.limit!==null;
    p.alert=p.eligible && p.mean>p.limit+1e-8;
    p.gap=p.alert?p.mean-p.limit:0;
  }
  return projects;
}

export function storedReview(){
  try{return reviewSettings(JSON.parse(localStorage.getItem('buaa:project-check')));}
  catch{return {...defaultReview};}
}
