// Read only the roster of the group that received this submission. Never persist a certificate.
const rosterText = value => String(value ?? '').normalize('NFKC').replace(/\s+/g,'').replace(/[•・]/g,'·');
const rosterId = value => {
  if (typeof value==='number' && !Number.isSafeInteger(value)) return '';
  const id=rosterText(value);
  return /^\d{10,20}$/.test(id) ? id : '';
};

function memberFactsMatch(person, record, requireFacts=false) {
  if (!rosterId(record.userNumber) || rosterText(record.name)!==rosterText(person.name)) return false;
  const cert=String(person.cert || '').toUpperCase();
  if (!/^\d{17}[\dX]$/.test(cert)) return !requireFacts;
  const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10).replaceAll('-','');
  const age=Number(today.slice(0,4))-Number(cert.slice(6,10))-Number(today.slice(4)<cert.slice(10,14));
  const sex=Number(cert[16])%2 ? '男' : '女';
  const gender=({'1':'男','2':'女','男':'男','女':'女'})[record.gender];
  const hasAge=/^\d{1,3}$/.test(String(record.age));
  if (requireFacts && (!hasAge || !gender)) return false;
  return (!hasAge || Number(record.age)===age) && (!gender || gender===sex);
}

function readMemberRows() {
  const result=[];
  for(const table of document.querySelectorAll('table')){
    if(!table.getClientRects().length)continue;
    const header=table.querySelector('thead') || table.closest('.ant-table')?.querySelector('.ant-table-header thead');
    if(!header)continue;
    const head=Array.from(header.querySelectorAll('tr:last-child th'),cell=>rosterText(cell.textContent));
    const col=label=>head.findIndex(t=>t===label);
    const id=col('志愿者编号'),name=col('姓名');
    if(id<0 || name<0) continue;
    for(const tr of table.querySelectorAll('tbody tr')){
      if(!tr.getClientRects().length)continue;
      const cells=tr.cells;
      const userNumber=rosterId(cells[id]?.textContent);
      if(!userNumber || !cells[name])continue;
      result.push({userNumber,cell:cells[name],age:rosterText(cells[col('年龄')]?.textContent),
        gender:rosterText(cells[col('性别')]?.textContent)});
    }
  }
  return result;
}

export function freshRosterNumber(rows, before, person) {
  const newRows=rows.filter(row=>!before.has(rosterId(row.userNumber)));
  if(newRows.length!==1)return '';
  const exact=newRows.filter(row=>memberFactsMatch(person,row));
  return exact.length===1 ? rosterId(exact[0].userNumber) : '';
}

export function queriedRosterNumber(result, before, person, started) {
  const rows=result?.dataList;
  if(!Array.isArray(rows) || rows.length!==Number(result.totalCount))return '';
  if(rows.filter(row=>rosterText(row.name)===rosterText(person.name)).length!==1)return '';
  const eligible=rows.filter(row=>{
    if(before.has(rosterId(row.userNumber)) || !memberFactsMatch(person,row,true))return false;
    const raw=String(row.createTime??'').trim();
    if(!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d$/.test(raw))return false;
    const at=Date.parse(raw.replace(' ','T')+'+08:00');
    // The service displays times with several minutes of jitter.
    return at>=started-300000 && at<=Date.now()+300000;
  });
  return eligible.length===1 ? rosterId(eligible[0].userNumber) : '';
}

export function createMemberNumberReader() {
  let baseline;
  function begin(orgId) {
    baseline=null;
    try {
      baseline={orgId:String(orgId),started:Date.now(),before:new Set(readMemberRows().map(r=>r.userNumber))};
    } catch {} // A layout change must not interrupt adding members.
  }
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function after(person) {
    const state=baseline;
    baseline=null;
    if(!state)return {};
    const active=()=>location.hash.split('?')[0]==='#/volunteerManage/myMembers' &&
      globalThis.__buaaMemberAdapter.readGroup()?.id===state.orgId;
    const changed={pause:'添加已成功，但团体或页面已变化，已暂停。'};
    if(!active())return changed;
    if(state.before.size){
      const until=Date.now()+1600;
      while(Date.now()<until){
        if(!active())return changed;
        const rows=readMemberRows();
        const incoming=rows.filter(r=>!state.before.has(r.userNumber));
        // Require continuity of the same table. Do not interpret a page change as an insertion.
        if(incoming.length && (rows.length===1 || rows.some(r=>state.before.has(r.userNumber)))){
          const revealed=[];
          try {
            if(incoming.length===1){
              const cell=incoming[0].cell;
              const eye=cell.querySelector('img[src$="/eye2.png"]');
              if(eye && /[*＊•●]/.test(cell.textContent)){
                eye.click();
                revealed.push(cell);
                await sleep(65);
              }
            }
            if(!active())return changed;
            const now=readMemberRows();
            if(incoming.every(r=>now.some(cur=>cur.cell===r.cell && cur.userNumber===r.userNumber))){
              const volunteerNumber=freshRosterNumber(incoming.map(r=>({...r,name:r.cell.textContent})),state.before,person);
              if(volunteerNumber)return {volunteerNumber,numberSource:'正式成员表新增行'};
            }
          } finally {
            for(const cell of revealed)if(cell.isConnected)cell.querySelector('img[src$="/eye1.png"]')?.click();
          }
          break;
        }
        await sleep(120);
      }
    }
    // If a filter, sorting, or split table hid the new row, use a single official name search.
    // Never scan the entire group, issue another write, or infer an ID from a name alone.
    if(!globalThis.__buaaProjectNative?.module || !/^\d{17}[\dXx]$/.test(person.cert))return {};
    let expired=false, timer;
    const lookup=async()=>{
      const api=await globalThis.__buaaProjectNative.module();
      const functions=Object.values(api).filter(x=>typeof x==='function');
      const store=functions.find(fn=>fn.$id==='core-user');
      const sameGroup=()=>active() && String(store?.().userInfo?.currOrgInfoActive?.orgId)===state.orgId;
      const find=functions.find(fn=>/\/findFormalMember["']|interface_id:["']findFormalMember["']/.test(Function.prototype.toString.call(fn)));
      if(expired || !find || !sameGroup()) return {};
      const params={pageNo:1,pageSize:50,name:person.name};
      let response;
      try { response=await find(params); }
      catch(e){ return readError(null,e); }
      function readError(raw,e) {
        const error=detailApiError('roster',params,raw,e);
        if(error.authorization || error.limited || /频繁|验证码|次数.{0,6}上限/.test(error.message))
          return {pause:'已添加。官网限制查询或登录状态已变化，请核对后继续。'};
        return {};
      }
      if(expired || !sameGroup())return changed;
      const envelope=detailApiEnvelope(response);
      if(![true,'true'].includes(envelope?.success))return readError(response);
      const volunteerNumber=queriedRosterNumber(envelope.data?.resultData,state.before,person,state.started);
      return volunteerNumber ? {volunteerNumber,numberSource:'正式成员查询'} : {};
    };
    try {
      return await Promise.race([lookup(),new Promise(resolve=>{timer=setTimeout(()=>{expired=true;resolve({});},3500);})]);
    } finally { clearTimeout(timer); }
  }
  return {begin,after};
}
