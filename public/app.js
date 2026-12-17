const DATA=window.SCHEDULE_DATA,E=window.ScheduleEngine,$=id=>document.getElementById(id),DAYS=['周一','周二','周三','周四','周五','周六','周日'];
const LABELS={free:'空闲',course:'有课',other:'其他安排',unknown:'信息不完整'},COLORS={free:'#00a087',course:'#3c5488',other:'#4dbbd5',unknown:'#d29a43'};
const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let storeState={contacts:{},rules:{}};try{storeState={...storeState,...JSON.parse(localStorage.getItem('buaa-schedule-2026-settings')||'{}')}}catch{}
let state={view:'query',status:'free',results:[],selectedPerson:DATA.people[0].id,week:6};
const selectedIds=new Set();
let plannerIds=new Set(),plannerResults=[];
const getContact=p=>storeState.contacts[p.id]||p.phone||'';
const saveState=()=>{try{localStorage.setItem('buaa-schedule-2026-settings',JSON.stringify(storeState))}catch{toast('当前浏览器无法保存，请导出设置备份。')}};
function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(window.toastTimeout);window.toastTimeout=setTimeout(()=>$('toast').hidden=true,2500)}
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function weekDate(week,day=1){return E.dateISO(Date.parse(DATA.meta.week1+'T00:00:00Z')+((week-1)*7+day-1)*E.DAY)}
function selectWeek(select){select.innerHTML=Array.from({length:DATA.meta.maxWeek},(_,i)=>`<option value="${i+1}">第 ${i+1} 周 · ${weekDate(i+1).slice(5).replace('-','/')}</option>`).join('');select.value=state.week}
function setView(view){state.view=view;document.querySelectorAll('.view').forEach(n=>n.classList.toggle('active',n.id===view+'View'));document.querySelectorAll('nav button').forEach(n=>n.classList.toggle('active',n.dataset.view===view));if(window.LotteryPanel)window.LotteryPanel.setActive(view==='lottery');const titles={"bvtools":["志愿北京工具箱","安装与使用志愿北京脚本"],"students":["学生信息查询","浏览并筛选在校学生名录。"],"office":["报销指南","按费用类别查看材料清单和填写要点"],"colleges":["学院系号","按系号或名称查询，确认后快速复制。"],"awards":["志愿荣誉","查询历年获奖人员、项目与团队。"],"home":["部门工作台","把两部门的日常协作，安排得更从容。"],"gallery":["活动记录与照片","浏览北航志愿服务活动照片。"],"league":["团统数据","查询团组织和团员统计。"],"teaching-roster":["历届研支团","查询各届成员与服务单位。"],"lottery":["幸运抽奖","志工部与实践部的幸运时刻，开始滚动，点击停止揭晓。"],"query":["时段查询","查看指定时段的课程、空闲人员和联系方式。"],"week":["一周总览","查看每一节的空闲人数，点击格子查看名单。"],"person":["个人课表","按教学周查看课程、地点和备注。"],"directory":["人员名录","查看职务、课表收集情况和联系方式。"],"duty":["值班表","查看已确定的每周值班安排。"],"planner":["共同排期","选好同学，查找能一起参加工作的时间。"],"settings":["数据与校历","查看数据来源，设置停课或补课。"]};$('pageTitle').textContent=titles[view][0];$('pageIntro').textContent=titles[view][1];if(view==='week')renderWeek();if(view==='person')renderPerson();if(view==='settings')renderSettings();if(view==='directory')renderDirectory();if(view==='planner')renderPlanner();if(view==='duty')renderDuty();if(window.WorkspaceApp)window.WorkspaceApp.onView(view)}
function eventsForDisplay(events){const known=events.filter(e=>!e.uncertain),display=events.filter(e=>!e.uncertain||!known.some(k=>k.title===e.title&&k.start===e.start&&k.end===e.end));const map=new Map();for(const e of display){const key=e.title+'|'+e.start+'|'+e.end+'|'+e.uncertain;if(!map.has(key))map.set(key,{...e,rooms:new Set()});if(e.room)map.get(key).rooms.add(e.room)}return [...map.values()].map(e=>({...e,room:[...e.rooms].join(' / ')}))}
function runQueryOriginal(){
 const date=$('date').value,start=$('start').value,end=$('end').value;
 const valid=date&&start&&end&&E.min(end)>E.min(start);$('copyFree').disabled=$('exportQuery').disabled=!valid;
 if(!valid){state.results=[];$('results').innerHTML='<div class="empty">请选择有效的日期和时间；结束时间应晚于开始时间。</div>';$('queryLabel').textContent='等待有效查询';$('weekLabel').textContent='';$('statusTabs').innerHTML='';$('queryNotice').innerHTML='';renderSelection();return}
 const info=E.dayInfo(date,DATA,storeState.rules);state.week=Math.max(1,Math.min(DATA.meta.maxWeek,info.week));
 state.results=E.query(DATA,date,start,end,{department:$('department').value,campus:$('campus').value,college:$('college').value,role:$('role').value,search:$('search').value.trim()},storeState.rules);
 $('queryLabel').textContent=date.replaceAll('-','.')+' '+DAYS[info.day-1]+' '+start+' — '+end;
 $('weekLabel').textContent=info.valid?'第 '+info.week+' 周 · '+(info.week%2?'单周':'双周'):'学期范围之外';
 $('queryNotice').innerHTML=info.special?`<div class="notice">此日期已设置：${info.stop?'课程停课':'上第 '+info.courseWeek+' 周'+DAYS[info.courseDay-1]+'的课程'}。原有值班、组会等仍保留。</div>`:((date>='2026-09-25'&&date<='2026-09-27')||(date>='2026-10-01'&&date<='2026-10-07'))?'<div class="notice">此日期处于节假日期间，教学安排需根据学校通知确认。可在“数据与校历”设置停课或补课。</div>':'';
 const counts=Object.fromEntries(Object.keys(LABELS).map(k=>[k,state.results.filter(r=>r.status===k).length])); $('statusTabs').innerHTML=[...Object.keys(LABELS),'all'].map(k=>`<button data-status="${k}" class="${state.status===k?'active':''}">${k==='all'?'全部':LABELS[k]} <span>${k==='all'?state.results.length:counts[k]}</span></button>`).join('');
 document.querySelectorAll('#statusTabs button').forEach(b=>b.onclick=()=>{state.status=b.dataset.status;runQuery()});renderResults();
 document.querySelectorAll('[data-range]').forEach(b=>b.classList.toggle('selected',b.dataset.range===start+','+end));renderSelection();
}
function renderResultsOriginal(){
 const visible=state.results.filter(r=>state.status==='all'||r.status===state.status).sort((a,b)=>a.person.department.localeCompare(b.person.department,'zh')||a.person.name.localeCompare(b.person.name,'zh'));
 $('results').innerHTML=visible.map(r=>{const p=r.person;return `<article class="person"><div class="person-top"><span class="avatar">${escapeHTML(p.name.slice(-1))}</span><div><button class="person-name" data-person="${p.id}">${escapeHTML(p.name)}</button><div class="muted small">${p.department} · ${escapeHTML(p.role||p.campus)}</div></div><span class="badge ${r.status}">${LABELS[r.status]}</span></div><p class="muted small">${escapeHTML(p.college||'学院尚未提供')}<br>${escapeHTML(p.studentId||'学号尚未提供')} · ${escapeHTML(p.campus)}</p>${r.status==='free'?'<p class="muted small">'+(p.defaultNoClasses?'已按设置默认无课，参加工作请联系本人确认。':'该时段没有课程或其他登记安排。')+'</p>':''}${eventsForDisplay(r.events).map(e=>`<div class="event-line"><strong>${escapeHTML(e.title)}${e.uncertain?' · 按已知时段占用':''}</strong><span class="muted">${e.endUnknown?e.start+' 开始 · 结束时间待确认':e.start+'–'+e.end}${e.room?' · '+escapeHTML(e.room):''}</span></div>`).join('')}${r.reasons.map(t=>`<div class="event-line" style="border-color:#d6b269;color:#997527">${escapeHTML(t)}</div>`).join('')}<div class="contact">${getContact(p)?escapeHTML(getContact(p)):'<span class="muted">未填写联系方式</span>'}<span class="spacer"></span><button data-contact="${p.id}">编辑</button></div><button class="pick-person" data-pick="${p.id}" aria-pressed="${selectedIds.has(p.id)}">${selectedIds.has(p.id)?'已选':'选择'}</button></article>`}).join('')||'<div class="empty">这个条件下没有对应人员，可切换状态或放宽筛选条件。</div>';
 document.querySelectorAll('[data-person]').forEach(b=>b.onclick=()=>{state.selectedPerson=b.dataset.person;$('personSelect').value=state.selectedPerson;$('personWeek').value=state.week;setView('person')});
 document.querySelectorAll('[data-contact]').forEach(b=>b.onclick=()=>openContact(b.dataset.contact));
}
function download(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function copyText(text){try{await navigator.clipboard.writeText(text);toast('已复制名单')}catch{const box=document.createElement('textarea');box.value=text;document.body.append(box);box.select();const ok=document.execCommand('copy');box.remove();if(ok)toast('已复制名单');else{download('空闲名单.txt',text);toast('名单已保存为文本文件')}}}
function querySummary(){return $('queryLabel').textContent+'（'+$('weekLabel').textContent+'）'}
$('copyFree').onclick=()=>{const rows=state.results.filter(r=>r.status==='free');const groups=['志工部','实践部'].map(d=>d+'：'+rows.filter(r=>r.person.department===d).map(r=>r.person.name).join('、'));copyText(querySummary()+'\n空闲：'+rows.length+' 人\n'+groups.join('\n')+'\n请联系本人确认能否参与。')};
$('exportQuery').onclick=()=>{const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"';const rows=[['查询日期','开始','结束','教学周','姓名','部门','学号','学院（书院）','职务','校区','状态','课程或已有安排','说明','联系方式'],...state.results.map(r=>[$('date').value,$('start').value,$('end').value,E.dayInfo($('date').value,DATA).week,r.person.name,r.person.department,r.person.studentId||'',r.person.college||'',r.person.role||'',r.person.campus,LABELS[r.status],eventsForDisplay(r.events).map(e=>e.title+' '+e.start+'-'+e.end+' '+e.room).join('；'),r.reasons.join('；'),getContact(r.person)])];download('时段查询_'+$('date').value+'.csv','\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8')};
function renderWeek(){
 state.week=Number($('weekSelect').value)||state.week;$('prevWeek').disabled=state.week===1;$('nextWeek').disabled=state.week===DATA.meta.maxWeek;$('weekRange').textContent=weekDate(state.week)+' — '+weekDate(state.week,7)+' · '+(state.week%2?'单周':'双周');
 const filter={department:$('weekDept').value,campus:$('weekCampus').value};const total=DATA.people.filter(p=>p.rosterStatus!=='not_in_roster'&&(!filter.department||p.department===filter.department)&&(!filter.campus||p.campus===filter.campus)).length;
 let html='<table class="week-grid"><thead><tr><th>节次 / 时间</th>'+DAYS.map((d,i)=>'<th>'+d+'<br><span class="small">'+weekDate(state.week,i+1).slice(5).replace('-','/')+'</span></th>').join('')+'</tr></thead><tbody>';
 for(const slot of DATA.slots){html+='<tr><td class="time-col"><strong>第 '+slot.period+' 节</strong><br>'+slot.start+'–'+slot.end+'</td>';for(let day=1;day<=7;day++){const result=E.query(DATA,weekDate(state.week,day),slot.start,slot.end,filter,storeState.rules),free=result.filter(r=>r.status==='free').length,unknown=result.filter(r=>r.status==='unknown').length;html+=`<td><button class="heat" data-heat="${day},${slot.period}" style="--heat:hsl(174 37% ${13+22*free/Math.max(total,1)}%)" aria-label="${DAYS[day-1]}第${slot.period}节，${free}人空闲"><strong>${free}<span style="display:inline;font-size:14px"> 人</span></strong><span>${unknown} 人需确认</span></button></td>`}html+='</tr>'}
 $('heatmap').innerHTML=html+'</tbody></table>';document.querySelectorAll('[data-heat]').forEach(b=>b.onclick=()=>{const [day,period]=b.dataset.heat.split(',').map(Number),s=DATA.slots[period-1];openTime(weekDate(state.week,day),s.start,s.end,filter)});
 let ranked=[];for(let day=1;day<=7;day++){for(let hour=8;hour<=20;hour++){const a=String(hour).padStart(2,'0')+':00',b=String(hour+2).padStart(2,'0')+':00';const rs=E.query(DATA,weekDate(state.week,day),a,b,filter,storeState.rules);ranked.push({day,start:a,end:b,count:rs.filter(r=>r.status==='free').length})}}
 ranked.sort((a,b)=>b.count-a.count||a.day-b.day||a.start.localeCompare(b.start));$('ranking').innerHTML=ranked.slice(0,6).map(r=>`<button class="rank-item" data-rank="${r.day},${r.start},${r.end}"><strong>${r.count}</strong>人空闲<br><span class="muted small">${DAYS[r.day-1]} · ${weekDate(state.week,r.day).slice(5)} · ${r.start}–${r.end}</span></button>`).join('');document.querySelectorAll('[data-rank]').forEach(b=>b.onclick=()=>{const [day,start,end]=b.dataset.rank.split(',');openTime(weekDate(state.week,Number(day)),start,end,filter)});
}
function openTime(date,start,end,filter={}){$('date').value=date;$('start').value=start;$('end').value=end;$('department').value=filter.department||'';$('campus').value=filter.campus||'';$('search').value='';$('college').value='';$('role').value='';state.status='free';setView('query');runQuery();window.scrollTo(0,0)}
function renderPerson(){
 const p=DATA.people.find(p=>p.id===$('personSelect').value)||DATA.people[0];state.selectedPerson=p.id;const week=Number($('personWeek').value)||state.week;
 $('sourceLink').href=p.sourceUrl||p.rosterSourceUrl||DATA.meta.rosterSourceUrl;$('sourceLink').textContent=p.hasTimetable===false?'查看任职名单 ↗':'查看当前采用的课表 ↗';
 $('personMeta').innerHTML='<strong style="font-size:23px">'+escapeHTML(p.name)+'</strong> <span class="muted">'+p.department+' · '+p.campus+' · 第 '+week+' 周</span><p class="muted small" style="margin-top:9px">'+escapeHTML(p.studentId||'学号尚未提供')+' · '+escapeHTML(p.college||'学院尚未提供')+' · '+escapeHTML(p.role||'职务尚未提供')+'<br>联系方式：'+escapeHTML(getContact(p)||'尚未提供')+'</p>'+(p.defaultNoClasses?'<div class="notice">'+escapeHTML(p.defaultNoClassesNote)+'</div>':p.hasTimetable===false?'<div class="notice">尚未收集到此人的课表，下面的空白不代表无课。</div>':'')+(p.semesterAssumed?'<div class="notice">原表标题为第 '+p.sourceWeek+' 周，现作为整学期课表使用；课程内明确的周次和单双周仍按标注执行。</div>':'')+(p.rosterNotes?'<p class="muted small">任职备注：'+escapeHTML(p.rosterNotes)+'</p>':'')+((p.timetableSources||[]).length>1?'<p class="small" style="margin-top:10px">课表版本：'+p.timetableSources.map(s=>'<a href="'+s.url+'" target="_blank" rel="noopener">'+(s.selected?'当前采用':'历史版本')+(s.week?' · 原第 '+s.week+' 周':' · 原学期表')+'</a>').join('　')+'</p>':'');
 let html='<table class="week-grid"><thead><tr><th>节次 / 时间</th>'+DAYS.map((d,i)=>'<th>'+d+'<br>'+weekDate(week,i+1).slice(5)+'</th>').join('')+'</tr></thead><tbody>';
 for(const s of DATA.slots){html+='<tr><td class="time-col"><strong>第 '+s.period+' 节</strong><br>'+s.start+'–'+s.end+'</td>';for(let day=1;day<=7;day++){const r=E.evaluate(p,weekDate(week,day),s.start,s.end,DATA,storeState.rules);html+='<td>'+eventsForDisplay(r.events).map(e=>`<div class="course-cell ${e.kind==='other'?'other':''} ${e.uncertain?'uncertain':''}"><strong>${escapeHTML(e.title)}</strong><br><span class="small">${escapeHTML(e.room||'地点未注明')}</span>${e.uncertain?'<br><span class="small">按已知时段占用</span>':''}</div>`).join('')+(!r.events.length?'<span class="cell-free">'+(r.status==='free'?'空闲':'信息不完整')+'</span>':'')+'</td>'}html+='</tr>'}
 $('personalGrid').innerHTML=html+'</tbody></table>';$('personNotes').innerHTML=[...new Set(p.notes)].map(n=>'<li>'+escapeHTML(n)+'</li>').join('')||'<li>原表没有额外备注。</li>';
}
function openContact(id){state.contactPerson=id;$('contactName').textContent=DATA.people.find(p=>p.id===id).name+' · 可填写手机号、微信号或备注';$('contactValue').value=getContact(DATA.people.find(p=>p.id===id));$('contactDialog').showModal()}
$('contactCancel').onclick=()=>$('contactDialog').close();$('contactSave').onclick=()=>{storeState.contacts[state.contactPerson]=$('contactValue').value.trim();saveState();$('contactDialog').close();runQuery();if(state.view==='person')renderPerson();if(state.view==='directory')renderDirectory();toast('联系方式已保存')};$('editContact').onclick=()=>openContact(state.selectedPerson);
function renderSettings(){
 const stats=DATA.meta.departmentStats;
 $('dataQuality').innerHTML='<div class="row" style="margin:20px 0"><strong style="font-size:32px">'+DATA.meta.activePeopleCount+'</strong><span class="muted">位现任同学 · 志工部 '+DATA.meta.volunteerCount+' / 实践部 '+DATA.meta.practiceCount+'</span></div><table><thead><tr><th>部门</th><th>任职人数</th><th>已收课表</th><th>默认无课</th><th>待补课表</th></tr></thead><tbody>'+Object.entries(stats).map(([dept,x])=>'<tr><td>'+dept+'</td><td>'+x.total+'</td><td>'+x.withTimetable+'</td><td>'+(x.defaultNoClasses||0)+'</td><td>'+x.missing.length+'</td></tr>').join('')+'</tbody></table><p class="muted small" style="margin-top:15px">原始课表 '+DATA.meta.sourceCount+' 份；同一人有多份课表时，采用最新一份作为整学期课表。'+(DATA.meta.unmatchedTimetables.length?DATA.meta.unmatchedTimetables.map(escapeHTML).join('、')+' 的课表归属待核对，默认不计入现任人员查询。':'')+'</p><div class="notice">统一口径：单周标题课表均按整学期使用，课程内明确的周次与单双周保留。“部员”与“学生干部”统一显示为“学生干部”。</div>';
 $('rulesList').innerHTML=Object.entries(storeState.rules).sort().map(([date,r])=>`<div class="row" style="margin-bottom:8px"><span class="small">${escapeHTML(date)} · ${r.mode==='stop'?'课程停课':'上第 '+Number(r.week)+' 周'+DAYS[Number(r.day)-1]+'课程'}</span><button data-delete-rule="${escapeHTML(date)}" style="font-size:14px;padding:4px 8px">移除</button></div>`).join('')||'<p class="muted small">尚未添加特殊日期设置。</p>';document.querySelectorAll('[data-delete-rule]').forEach(b=>b.onclick=()=>{delete storeState.rules[b.dataset.deleteRule];saveState();invalidatePlanner();invalidateDuty();renderSettings();runQuery()});
 $('sources').innerHTML='<div class="notice">未收集课表：'+Object.entries(DATA.meta.departmentStats).map(([dept,x])=>dept+'：'+x.missing.map(escapeHTML).join('、')).join('；')+'。默认无课：'+DATA.meta.defaultNoClasses.map(escapeHTML).join('、')+(DATA.meta.unmatchedTimetables.length?'。课表归属待核对：'+DATA.meta.unmatchedTimetables.map(escapeHTML).join('、'):'')+'。</div>'+DATA.people.map(p=>'<div class="source-row"><strong>'+escapeHTML(p.name)+'</strong><span class="muted">'+p.department+'</span><span class="muted small">'+escapeHTML(p.campus)+(p.semesterAssumed?' · 按学期使用':'')+'</span><span>'+((p.timetableSources||[]).length?p.timetableSources.map(s=>'<a href="'+s.url+'" target="_blank" rel="noopener">'+(s.selected?'当前采用':'历史版本')+' ↗</a>').join('　'):'<a href="'+(p.rosterSourceUrl||DATA.meta.rosterSourceUrl)+'" target="_blank" rel="noopener">任职名单 ↗</a>')+'</span></div>').join('');

}
$('saveRule').onclick=()=>{const date=$('ruleDate').value;if(!date){toast('请先选择日期');return}storeState.rules[date]={mode:$('ruleMode').value,week:Number($('ruleWeek').value),day:Number($('ruleDay').value)};saveState();invalidatePlanner();invalidateDuty();renderSettings();runQuery();toast('日期设置已保存')};
$('exportBackup').onclick=()=>download('北航课表查询_设置备份.json',JSON.stringify({type:'buaa-schedule-2026-settings',version:1,...storeState},null,2),'application/json');$('importBackup').onclick=()=>$('backupFile').click();
$('backupFile').onchange=async ev=>{try{const file=ev.target.files[0];if(!file)return;const d=JSON.parse(await file.text());if(d.type!=='buaa-schedule-2026-settings'||!d.contacts||!d.rules)throw Error();const safeContacts=Object.fromEntries(Object.entries(d.contacts).filter(([k,v])=>DATA.people.some(p=>p.id===k)&&typeof v==='string'));const safeRules={};for(const [k,r] of Object.entries(d.rules)){if(/^\d{4}-\d{2}-\d{2}$/.test(k)&&['stop','replace'].includes(r.mode)&&Number(r.week)>=1&&Number(r.week)<=DATA.meta.maxWeek&&Number(r.day)>=1&&Number(r.day)<=7)safeRules[k]={mode:r.mode,week:Number(r.week),day:Number(r.day)}}storeState={contacts:{...storeState.contacts,...safeContacts},rules:{...storeState.rules,...safeRules}};saveState();invalidatePlanner();invalidateDuty();renderSettings();runQuery();toast('设置备份已导入')}catch{toast('这不是有效的课表查询设置备份')}ev.target.value=''};
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{if(b.dataset.view==='week')$('weekSelect').value=state.week;if(b.dataset.view==='person')$('personWeek').value=state.week;setView(b.dataset.view)});
['date','start','end','department','campus','college','role','search'].forEach(id=>$(id).addEventListener(id==='search'?'input':'change',runQuery));document.querySelectorAll('[data-range]').forEach(b=>b.onclick=()=>{[$('start').value,$('end').value]=b.dataset.range.split(',');runQuery()});
$('today').onclick=()=>{$('date').value=today();runQuery()};['weekSelect','weekDept','weekCampus'].forEach(id=>$(id).onchange=renderWeek);$('prevWeek').onclick=()=>{$('weekSelect').value=Math.max(1,state.week-1);renderWeek()};$('nextWeek').onclick=()=>{$('weekSelect').value=Math.min(DATA.meta.maxWeek,state.week+1);renderWeek()};['personSelect','personWeek'].forEach(id=>$(id).onchange=renderPerson);
$('date').value=today();let wi=E.dayInfo($('date').value,DATA).week;state.week=Math.max(1,Math.min(DATA.meta.maxWeek,wi));['weekSelect','personWeek','ruleWeek'].forEach(id=>selectWeek($(id)));$('ruleDate').value=today();$('college').innerHTML='<option value="">全部学院</option>'+[...new Set(DATA.people.map(p=>p.college).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh')).map(c=>'<option>'+escapeHTML(c)+'</option>').join('');$('personSelect').innerHTML=['志工部','实践部','归属待核对'].map(d=>'<optgroup label="'+d+'">'+DATA.people.filter(p=>p.department===d).sort((a,b)=>a.name.localeCompare(b.name,'zh')).map(p=>'<option value="'+p.id+'">'+p.name+' · '+p.campus+'</option>').join('')+'</optgroup>').join('');$('personSelect').value=state.selectedPerson;runQuery();

function directoryPeople(){const dept=$('directoryDept').value,q=$('directorySearch').value.trim(),status=$('directoryStatus').value;return DATA.people.filter(p=>(dept?p.department===dept:p.rosterStatus!=='not_in_roster')&&(!status||(status==='default'?p.defaultNoClasses:status==='yes'?p.hasTimetable:(!p.hasTimetable&&!p.defaultNoClasses)))&&(!q||[p.name,p.studentId,p.college,p.role,getContact(p)].some(v=>String(v||'').includes(q)))).sort((a,b)=>['部长','副部长','学生干部',''].indexOf(a.role||'')-['部长','副部长','学生干部',''].indexOf(b.role||'')||a.name.localeCompare(b.name,'zh'))}
function renderDirectory(){const ps=directoryPeople();$('directoryTable').innerHTML='<table style="min-width:1050px"><thead><tr>'+['姓名','部门','学号','学院 / 书院','职务','校区','课表','联系方式','任职备注',''].map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+ps.map(p=>'<tr><td><button class="person-name" data-directory-person="'+p.id+'">'+escapeHTML(p.name)+'</button></td><td>'+escapeHTML(p.department)+'</td><td>'+escapeHTML(p.studentId||'待提供')+'</td><td>'+escapeHTML(p.college||'待提供')+'</td><td>'+escapeHTML(p.role||'待提供')+'</td><td>'+escapeHTML(p.campus)+'</td><td><span class="badge '+((p.hasTimetable||p.defaultNoClasses)?'free':'unknown')+'">'+(p.defaultNoClasses?'默认无课':p.hasTimetable?'已收集':'未收集')+'</span></td><td>'+escapeHTML(getContact(p)||'待提供')+'</td><td>'+escapeHTML(p.rosterNotes||'—')+'</td><td><button data-directory-contact="'+p.id+'" style="font-size:14px;padding:5px 9px">编辑联系信息</button></td></tr>').join('')+'</tbody></table>';document.querySelectorAll('[data-directory-contact]').forEach(b=>b.onclick=()=>openContact(b.dataset.directoryContact));document.querySelectorAll('[data-directory-person]').forEach(b=>b.onclick=()=>{state.selectedPerson=b.dataset.directoryPerson;$('personSelect').value=state.selectedPerson;$('personWeek').value=state.week;setView('person')})}
$('directoryDept').onchange=renderDirectory;$('directoryStatus').onchange=renderDirectory;$('directorySearch').oninput=renderDirectory;
$('exportPeople').onclick=()=>{const esc=v=>'"'+String(v||'').replaceAll('"','""')+'"';const rows=[['姓名','部门','学号','学院（书院）','职务','电话或联系备注','校区','课表收集','任职备注'],...directoryPeople().map(p=>[p.name,p.department,p.studentId,p.college,p.role,getContact(p),p.campus,p.defaultNoClasses?'默认无课':p.hasTimetable?'已收集':'未收集',p.rosterNotes||''])];download('人员名录.csv','\uFEFF'+rows.map(r=>r.map(esc).join(',')).join('\r\n'),'text/csv;charset=utf-8')};

$('pageFooter').hidden=false;

// Selected people and display preferences are local to this browser.
function persistSelection(){renderSelection();document.querySelectorAll('[data-pick]').forEach(b=>{const active=selectedIds.has(b.dataset.pick);b.setAttribute('aria-pressed',String(active));b.textContent=active?'已选':'选择'})}
function selectionRows(){const date=$('date').value,start=$('start').value,end=$('end').value,valid=date&&start&&end&&E.min(end)>E.min(start);return DATA.people.filter(p=>selectedIds.has(p.id)).map(person=>({person,...(valid?E.evaluate(person,date,start,end,DATA,storeState.rules):{status:'unknown',events:[],reasons:['请先选择有效的日期和时段']})}))}
function renderSelection(){$('openSelection').hidden=!selectedIds.size;$('selectionCount').textContent=selectedIds.size;$('selectionContext').textContent='状态对应：'+($('queryLabel').textContent||'当前时段查询');const rows=selectionRows();$('selectionRows').innerHTML=rows.map(r=>`<div class="selection-row"><div><strong>${escapeHTML(r.person.name)}</strong><span class="badge ${r.status}">${LABELS[r.status]}</span><p class="muted">${escapeHTML(r.person.department)} · ${escapeHTML(r.person.campus)} · ${escapeHTML(getContact(r.person)||'未填写联系方式')}</p>${r.events.length?'<p>'+escapeHTML(eventsForDisplay(r.events).map(e=>e.title+' '+e.start+(e.endUnknown?' 起（结束待确认）':'–'+e.end)).join('；'))+'</p>':''}${r.reasons.length?'<p class="muted">'+escapeHTML(r.reasons.join('；'))+'</p>':''}</div><button data-remove-selection="${r.person.id}">移除</button></div>`).join('')||'<p class="planner-empty">还没有选择同学。<br>在查询结果中选择同学。</p>';$('selectionCopy').disabled=$('selectionExport').disabled=$('selectionToPlanner').disabled=!rows.length;document.querySelectorAll('[data-remove-selection]').forEach(b=>b.onclick=()=>{selectedIds.delete(b.dataset.removeSelection);persistSelection()})}
function selectionText(){const rows=selectionRows();return '已选人员（'+rows.length+' 人）\n'+$('queryLabel').textContent+'\n'+rows.map(r=>r.person.name+'｜'+r.person.department+'｜'+LABELS[r.status]+'｜'+(getContact(r.person)||'联系方式未填写')+(r.events.length?'｜'+eventsForDisplay(r.events).map(e=>e.title+' '+e.start+(e.endUnknown?' 起（结束待确认）':'–'+e.end)).join('；'):'')+(r.reasons.length?'｜'+r.reasons.join('；'):'')).join('\n')+'\n空闲依据现有课表，参加工作前请联系本人确认。'}
function plannerPeople(){const q=$('plannerSearch').value.trim(),dept=$('plannerDept').value;return DATA.people.filter(p=>p.rosterStatus!=='not_in_roster'&&(!dept||p.department===dept)&&(!q||[p.name,p.college,p.studentId].some(v=>String(v||'').includes(q)))).sort((a,b)=>a.department.localeCompare(b.department,'zh')||a.name.localeCompare(b.name,'zh'))}
function renderPlanner(){const ps=plannerPeople();$('plannerPool').innerHTML=ps.map(p=>`<label><input type="checkbox" data-plan-person="${p.id}" ${plannerIds.has(p.id)?'checked':''}><strong>${escapeHTML(p.name)}</strong><small class="${p.hasTimetable||p.defaultNoClasses?'':'no-table'}">${escapeHTML(p.department)} · ${p.defaultNoClasses?'默认无课':p.hasTimetable?'已收课表':'未收课表'}</small></label>`).join('')||'<p class="empty">没有找到对应人员。</p>';const selected=DATA.people.filter(p=>plannerIds.has(p.id));$('plannerSelected').innerHTML='已选择 '+selected.length+' 人'+(selected.length?'：'+selected.map(p=>`<button data-unplan="${p.id}" aria-label="移除${escapeHTML(p.name)}">${escapeHTML(p.name)} ×</button>`).join(''):'');document.querySelectorAll('[data-plan-person]').forEach(n=>n.onchange=()=>{if(n.checked)plannerIds.add(n.dataset.planPerson);else plannerIds.delete(n.dataset.planPerson);renderPlanner();invalidatePlanner()});document.querySelectorAll('[data-unplan]').forEach(b=>b.onclick=()=>{plannerIds.delete(b.dataset.unplan);renderPlanner();invalidatePlanner()})}
function invalidatePlanner(){plannerResults=[];$('plannerResults').innerHTML='';$('plannerResultCount').textContent='';$('plannerResultIntro').textContent='选择已更改，请重新查找。'}
function findPlanner(partial=false){
 const options={ids:[...plannerIds],week:Number($('plannerWeek').value),duration:Number($('plannerDuration').value),start:$('plannerStart').value,end:$('plannerEnd').value,days:[...document.querySelectorAll('#plannerDays input:checked')].map(n=>Number(n.value)),partial};
 if(!options.ids.length){toast('请先选择需要参加的同学');return}if(!options.days.length){toast('请至少选择一天');return}if(!options.start||!options.end||E.min(options.end)-E.min(options.start)<options.duration){toast('时间范围应能容纳所选时长');return}
 plannerResults=E.findCommonSlots(DATA,options,storeState.rules);$('plannerResultCount').textContent=plannerResults.length?'推荐 '+plannerResults.length+' 个时段':'';$('plannerResultIntro').textContent='第 '+options.week+' 周 · 已选 '+options.ids.length+' 人 · 连续 '+options.duration+' 分钟 · '+(partial?'按可参加人数排序':'全部所选人员共同空闲');
 $('plannerResults').innerHTML=plannerResults.map((s,i)=>{const free=s.results.filter(r=>r.status==='free'),busy=s.results.filter(r=>r.status==='course'||r.status==='other'),unknown=s.results.filter(r=>r.status==='unknown');return `<article class="slot-card"><div class="slot-top"><strong>${s.date.replaceAll('-','.')} ${DAYS[s.day-1]}</strong><span class="badge ${s.free===s.total?'free':'course'}">${s.free}/${s.total} 人空闲</span></div><div class="slot-time">${s.start} — ${s.end}</div><p><strong>空闲：</strong>${free.map(r=>escapeHTML(r.person.name)).join('、')}</p>${unknown.length?'<p class="muted">信息不完整：'+unknown.map(r=>escapeHTML(r.person.name)).join('、')+'</p>':''}${busy.length||unknown.length?'<details><summary>查看其余 '+(busy.length+unknown.length)+' 人的安排</summary>'+[...busy,...unknown].map(r=>'<p><strong>'+escapeHTML(r.person.name)+'</strong> · '+LABELS[r.status]+'<br>'+escapeHTML(eventsForDisplay(r.events).map(e=>e.title+' '+e.start+(e.endUnknown?' 起（结束待确认）':'–'+e.end)).join('；')||r.reasons.join('；'))+'</p>').join('')+'</details>':''}<div class="row"><button data-slot-open="${i}">查看全员安排</button></div></article>`}).join('')||'<div class="planner-empty">'+(partial?'这个范围内，没有可确认为空闲的所选同学。':'这个范围内，没有所有所选同学共同空闲的时段。<br>可调整日期、时长，或点击“按可参加人数查找”。')+'</div>';
 document.querySelectorAll('[data-slot-open]').forEach(b=>b.onclick=()=>{const s=plannerResults[Number(b.dataset.slotOpen)];openTime(s.date,s.start,s.end);state.status='all';runQuery()});
}
function setDisplayMode(clear){document.body.classList.toggle('clear-mode',clear);$('displayMode').textContent=clear?'关闭高对比':'开启高对比';$('displayMode').setAttribute('aria-pressed',String(clear));try{localStorage.setItem('buaa-schedule-2026-clear',String(clear))}catch{}}
function setupGlass(){
 // Approximate curved edge refraction. The separate layer leaves all text untouched.
 if(!/Chrome|Chromium|Edg/.test(navigator.userAgent)||!window.ResizeObserver||matchMedia('(prefers-reduced-motion: reduce)').matches||matchMedia('(prefers-reduced-transparency: reduce)').matches)return;
 const aside=document.querySelector('aside'),surface=document.createElement('div');surface.className='lens-surface';surface.setAttribute('aria-hidden','true');aside.prepend(surface);
 let pending;new ResizeObserver(()=>{clearTimeout(pending);pending=setTimeout(()=>{
  const w=Math.round(aside.offsetWidth),h=Math.round(aside.offsetHeight);if(!w||!h)return;const scale=Math.min(1,900/Math.max(w,h)),cw=Math.round(w*scale),ch=Math.round(h*scale),c=document.createElement('canvas');c.width=cw;c.height=ch;const ctx=c.getContext('2d'),im=ctx.createImageData(cw,ch),radius=parseFloat(getComputedStyle(aside).borderRadius)*scale,edge=13*scale;
  for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){const cx=Math.max(radius,Math.min(cw-radius,x)),cy=Math.max(radius,Math.min(ch-radius,y)),dx=x-cx,dy=y-cy,dist=Math.hypot(dx,dy),d=dist>0?radius-dist:Math.min(x,cw-1-x,y,ch-1-y),amount=d>=0&&d<edge?Math.sin(Math.PI*d/edge)*.9:0;let nx=0,ny=0;if(dist>0){nx=dx/dist;ny=dy/dist}else{const ds=[x,cw-1-x,y,ch-1-y],k=ds.indexOf(Math.min(...ds));nx=k===0?-1:k===1?1:0;ny=k===2?-1:k===3?1:0}const i=(y*cw+x)*4;im.data[i]=128+Math.round(nx*amount*110);im.data[i+1]=128+Math.round(ny*amount*110);im.data[i+2]=128;im.data[i+3]=255}ctx.putImageData(im,0,0);
  let svg=$('glassFilters');if(!svg){svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.id='glassFilters';svg.setAttribute('width','0');svg.setAttribute('height','0');svg.setAttribute('aria-hidden','true');svg.style.position='fixed';document.body.append(svg)}svg.innerHTML=`<defs><filter id="navLens" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feImage href="${c.toDataURL()}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/><feDisplacementMap in="SourceGraphic" in2="map" scale="14" xChannelSelector="R" yChannelSelector="G"/></filter></defs>`;surface.style.backdropFilter='url(#navLens) blur(2px) saturate(135%)';
 },150)}).observe(aside);
 let tick=false;document.addEventListener('pointermove',ev=>{if(tick||ev.pointerType==='touch'||document.body.classList.contains('clear-mode'))return;const el=ev.target.closest('aside,.card,.stat');if(!el)return;tick=true;requestAnimationFrame(()=>{const r=el.getBoundingClientRect();el.style.setProperty('--glass-x',Math.round((ev.clientX-r.left)/r.width*100)+'%');el.style.setProperty('--glass-y',Math.round((ev.clientY-r.top)/r.height*100)+'%');tick=false})},{passive:true});
}
$('openSelection').onclick=()=>{renderSelection();$('selectionDialog').showModal()};$('selectionClose').onclick=()=>$('selectionDialog').close();$('selectionClear').onclick=()=>{selectedIds.clear();persistSelection()};$('selectionCopy').onclick=()=>copyText(selectionText());$('selectionExport').onclick=()=>{const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"';const rows=[['日期','开始','结束','姓名','部门','校区','联系方式','状态','已知安排','待确认事项'],...selectionRows().map(r=>[$('date').value,$('start').value,$('end').value,r.person.name,r.person.department,r.person.campus,getContact(r.person),LABELS[r.status],eventsForDisplay(r.events).map(e=>e.title+' '+e.start+(e.endUnknown?' 起（结束待确认）':'–'+e.end)).join('；'),r.reasons.join('；')])];download('已选人员_'+$('date').value+'.csv','\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8')};
function importSelectionToPlanner(){plannerIds=new Set([...selectedIds].filter(id=>DATA.people.some(p=>p.id===id&&p.rosterStatus!=='not_in_roster')));renderPlanner();invalidatePlanner()}
$('selectionToPlanner').onclick=()=>{$('selectionDialog').close();$('plannerWeek').value=state.week;setView('planner');importSelectionToPlanner()};$('plannerClear').onclick=()=>{plannerIds.clear();renderPlanner();invalidatePlanner()};$('plannerSelectVisible').onclick=()=>{plannerPeople().forEach(p=>plannerIds.add(p.id));renderPlanner();invalidatePlanner()};$('plannerSearch').oninput=renderPlanner;$('plannerDept').onchange=renderPlanner;$('plannerFind').onclick=()=>findPlanner(false);$('plannerPartial').onclick=()=>findPlanner(true);['plannerWeek','plannerDuration','plannerStart','plannerEnd'].forEach(id=>$(id).onchange=invalidatePlanner);
$('plannerDays').innerHTML=DAYS.map((d,i)=>`<label><input type="checkbox" value="${i+1}" checked>${d}</label>`).join('');$('plannerDays').onchange=invalidatePlanner;selectWeek($('plannerWeek'));
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-pick]');if(!b)return;const id=b.dataset.pick;if(selectedIds.has(id))selectedIds.delete(id);else selectedIds.add(id);persistSelection()});
let clearMode=false;try{clearMode=localStorage.getItem('buaa-schedule-2026-clear')==='true'}catch{}setDisplayMode(clearMode);$('displayMode').onclick=()=>setDisplayMode(!document.body.classList.contains('clear-mode'));renderSelection();setupGlass();

const DUTY=window.DutyScheduler;let dutyOptions={overrides:{}};try{const saved=JSON.parse(localStorage.getItem('buaa-duty-2026-options')||'{}');dutyOptions.overrides=sanitizeDutyOverrides(saved.overrides||{})}catch{}
let dutyPlan=null,dutySeed=0;
function sanitizeDutyOverrides(raw){const safe={};for(const [id,o] of Object.entries(raw||{})){if(!DATA.people.some(p=>p.id===id)||!o||typeof o!=='object')continue;const item={};if(['学院路','沙河','待确认'].includes(o.campus))item.campus=o.campus;if(['g1','g2','g3','g4','grad','unknown'].includes(o.grade))item.grade=o.grade;if(o.exclude===true)item.exclude=true;if(Object.keys(item).length)safe[id]=item}return safe}
function saveDutyOptions(){try{localStorage.setItem('buaa-duty-2026-options',JSON.stringify(dutyOptions))}catch{toast('当前浏览器无法保存，请导出核对备份')}}
function invalidateDuty(){dutyPlan=null;if($('dutyOutput'))$('dutyOutput').innerHTML='';if($('dutyPending'))$('dutyPending').hidden=false}
function dutySlotLabel(slot){return DAYS[slot.day-1]+' '+slot.label}
function dutyPeopleMap(){return new Map(DATA.people.map(p=>[p.id,p]))}
function dutyRangeText(){return dutyPlan.start+' 至 '+dutyPlan.end}
function dutyStatusText(p){return p.formal?'按已登记安排核验通过':(p.complete?'草案条件满足，资料仍待核对':'值班草案，尚有缺口')}
function renderDuty(){
 const info=DATA.meta.pendingTimetableRefresh;$('dutyDataStatus').textContent=info?'新课表尚未读取：当前课程资料仍为 '+(DATA.meta.timetableUpdated||'2026-10-14')+'。本次人员调整已生效；以下只能生成基于现有资料的草案。':'当前资料更新于 '+(DATA.meta.timetableUpdated||DATA.meta.updated)+'。请核对课程和校区后使用排班结果。';renderDutyRoster();
 const recommended=DATA.people.filter(p=>p.timetableVerification==='recommended_unconfirmed');if(recommended.length)$('dutyDataStatus').textContent+=' '+recommended.map(p=>p.name).join('、')+'上传的是推荐课表，个人实际选课尚未确认，暂不能据此认定可值班。';
}
function computeDuty(variant=false){
 invalidateDuty();try{if($('dutyStart').value<'2026-10-17'||$('dutyEnd').value>DUTY.endDates(DATA).duty)throw Error('请在本次生效日期与本学期范围内选择');if(variant)dutySeed++;dutyPlan=DUTY.generateBest(DATA,{campus:$('dutyCampus').value,start:$('dutyStart').value,end:$('dutyEnd').value,overrides:dutyOptions.overrides,seed:dutySeed},storeState.rules);if(!dutyPlan.audit.valid){const reason=dutyPlan.audit.errors.join('；');dutyPlan=null;throw Error('方案作废：'+reason)}$('dutyPending').hidden=true;renderDutyOutput()}catch(e){toast(e.message||'无法计算排班，请检查日期')}
}
function dutyIssues(p){
 const warnings=[];const ends=DUTY.endDates(DATA);if(p.pending)warnings.push(['新课表未核验','当前使用 '+(DATA.meta.timetableUpdated||'2026-10-14')+' 课程资料，不能据此确认 10 月 17 日后更新文件的课程。']);if(p.end<ends.duty)warnings.push(['仅覆盖部分值班期','当前表截至 '+p.end+'；本学期值班截至 '+ends.duty+'，第18–19周不值班。']);for(const dept of DUTY.DEPTS){const c=p.counts[dept];if(c.arithmeticShortfall)warnings.push([dept+' 的人数不足',c.people+' 人 × 每人最多 2 班 = '+c.capacity+' 人次，少于覆盖 20 格所需的 20 人次，至少缺 '+c.arithmeticShortfall+' 格。'])}
 if(p.campus==='学院路'&&p.counts['实践部'].capacity<30)warnings.push(['双人配置无法接近对半','实践部当前最多可提供 '+p.counts['实践部'].capacity+' 人次；若 1+2 与 2+1 各 10 格，需要每部门各 30 人次。没有通过加班次或启用大四、研究生填补。']);
 if(p.gaps.length)warnings.push(['仍缺 '+p.gaps.length+' 个部门值班名额',p.gaps.map(g=>dutySlotLabel(p.slots[g.slot])+' '+g.department).join('；')]);if(p.shortage.length)warnings.push(['个人班次数未达到目标',p.shortage.map(w=>w.name+'：'+w.assigned.length+'/'+w.min+' 班').join('；')]);if(p.preferences.length)warnings.push(['仍有安排偏好未满足',p.preferences.map(w=>{const ss=w.assigned.map(i=>p.slots[i]),reasons=[];if(ss.length===2&&ss[0].day===ss[1].day)reasons.push('同一天');if(ss.length===2&&ss[0].day===ss[1].day&&Math.abs(ss[0].block-ss[1].block)===1)reasons.push('相邻时段');if(ss.length===2&&ss.every(s=>s.block===0))reasons.push('两次早班');return w.name+'：'+reasons.join('、')}).join('；')]);if(!p.audit.valid)warnings.push(['校验未通过',p.audit.errors.join('；')]);return warnings;
}
function renderDutyOutput(){
 const p=dutyPlan,map=dutyPeopleMap(),issues=dutyIssues(p),teaching=DUTY.endDates(DATA).teaching;const eligible=p.included.length,assigned=p.assignments.length;
 let html='<div class="card"><div class="duty-print-heading">'+escapeHTML(p.campus)+'每周值班草案</div><div class="control-title"><h2>'+escapeHTML(p.campus)+(p.campus==='沙河'?'线上':'线下')+'值班草案</h2><span class="badge '+(p.formal?'free':'unknown')+'">'+dutyStatusText(p)+'</span></div><p class="duty-metadata">核验有效期：<strong>'+dutyRangeText()+'</strong> · 每个固定班次逐日核验<br>课程资料：'+escapeHTML(DATA.meta.timetableUpdated||DATA.meta.updated)+' · 排班按当前页面资料计算；以最新课表及学校通知为准。</p>';
 html+='<div class="duty-summary">'+[[eligible+' 人','可纳入本校区排班'],[assigned+' 班','已安排人次'],[p.both+' / 20','两个部门都有人的时段'],[p.gaps.length+' 处','待补的部门名额']].map(([n,t])=>'<div class="duty-stat"><strong>'+n+'</strong><span>'+t+'</span></div>').join('')+'</div>';
 html+='<p class="duty-summary-note">'+(p.campus==='学院路'?'志工部 2 + 实践部 1：'+p.configs.volunteerDouble+' 格；志工部 1 + 实践部 2：'+p.configs.practiceDouble+' 格；合计 3 人的时段：'+p.total3+'/20。':'两个部门各 1 人：'+p.idealShahe+' 格；至少有 1 人值班的时段：'+p.configs.coveredTimes+'/20。')+'</p>';
 html+='<div class="duty-toolbar"><button id="dutyRecalculate">换一个草案</button><button id="dutyExcel" class="primary">导出 Excel（两部门）</button><button id="dutyExport">导出实际值班 CSV</button><button id="dutyCopy">复制本校区排班说明</button><button id="dutyPrint">打印本校区</button></div>'+(p.end>teaching?'<div class="duty-stale-label">整学期检查包含未收集的考试周，无法自动认定为空闲。可点击上方“预览教学阶段草案”查看截至 '+teaching+' 的排布；该草案不能替代整学期确认。</div>':'')+'<div class="duty-issues">'+issues.map(([title,body])=>'<div class="duty-issue"><strong>'+escapeHTML(title)+'</strong>'+escapeHTML(body)+'</div>').join('')+'</div></div>';
 for(const dept of DUTY.DEPTS){const count=p.assignments.filter(a=>map.get(a.person).department===dept).length;html+='<div class="card duty-department '+(dept==='实践部'?'duty-practice':'')+'"><div class="duty-table-title"><h2>'+dept+'值班表</h2><small>'+count+' 人次 · '+dutyRangeText()+' · 草案</small></div><div class="table-scroll"><table class="duty-table"><thead><tr><th>时段</th>'+DAYS.slice(0,5).map(d=>'<th>'+d+'</th>').join('')+'</tr></thead><tbody>';for(let block=0;block<4;block++){const b=DUTY.BLOCKS[block];html+='<tr><td><strong>'+b.label+'</strong><br><span class="small">'+b.start+'–'+b.end+'</span></td>';for(let day=1;day<=5;day++){const slot=p.grid[(day-1)*4+block],ids=slot.departments[dept],other=slot.departments[DUTY.DEPTS.find(d=>d!==dept)],available=p.included.filter(id=>map.get(id).department===dept&&p.matrix[id][slot.index].available);html+='<td class="'+(!ids.length?'duty-empty':'')+'">'+(ids.length?ids.map(id=>'<span class="duty-person">'+escapeHTML(map.get(id).name)+'</span>').join(''):'<span class="duty-unfilled">待补人</span>')+'<div class="duty-cell-note">本部门 '+ids.length+' 人 · 两部门合计 '+(ids.length+other.length)+' 人</div><button class="duty-candidates" data-duty-slot="'+slot.index+'" data-duty-dept="'+dept+'">核验候选 '+available.length+' 人</button></td>'}html+='</tr>'}html+='</tbody></table></div></div>'}
 html+='<div class="card"><h2>每人班次数与未排原因</h2><p class="muted small" style="margin:10px 0 18px">学院路大三可排 1–2 班，其他纳入人员目标 2 班；沙河所有纳入人员目标 2 班。年级为按学号推定的结果，可在下方核对。</p><div class="table-scroll"><table class="duty-workload"><thead><tr>'+['姓名 / 部门','年级','目标 / 已排','班次','说明'].map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+p.workloads.map(w=>'<tr class="'+(!w.excluded&&w.assigned.length<w.min?'duty-shortage':'')+'"><td><strong>'+escapeHTML(w.name)+'</strong><br>'+escapeHTML(w.department)+'</td><td>'+w.grade+'<br><span class="small muted">'+w.gradeBasis+'</span></td><td>'+ (w.min===w.max?w.min:w.min+'–'+w.max)+' / <strong>'+w.assigned.length+'</strong></td><td>'+w.assigned.map(i=>dutySlotLabel(p.slots[i])).join('<br>')+'</td><td>'+escapeHTML(w.excluded||(!w.availableCount?'有效期内没有可确认的固定空闲时段':w.preferencePenalty?'有早班／同日等偏好未满足':'已核对可用时段'))+'</td></tr>').join('')+'</tbody></table></div></div>';
 $('dutyOutput').innerHTML=html;renderDutyDisplayMarkers();$('dutyRecalculate').onclick=()=>computeDuty(true);$('dutyExport').onclick=exportDuty;$('dutyExcel').onclick=exportDutyExcel;$('dutyCopy').onclick=()=>copyText(dutyReport(dutyPlan));$('dutyPrint').onclick=()=>window.print();document.querySelectorAll('[data-duty-slot]').forEach(b=>b.onclick=()=>showDutyCandidates(Number(b.dataset.dutySlot),b.dataset.dutyDept));
}
function dutyReport(p){const map=dutyPeopleMap();return p.campus+'每周值班草案\n有效期：'+p.start+' 至 '+p.end+'\n课程资料：'+(DATA.meta.timetableUpdated||DATA.meta.updated)+(p.pending?'（新课表尚未核验）':'')+'\n'+p.slots.map(s=>dutySlotLabel(s)+'｜'+DUTY.DEPTS.map(d=>d+'：'+(p.grid[s.index].departments[d].map(id=>map.get(id).name).join('、')||'待补')).join('；')).join('\n')+'\n\n'+dutyIssues(p).map(([a,b])=>a+'：'+b).join('\n')}
function exportDuty(){if(!dutyPlan)return;const esc=v=>'"'+String(v??'').replaceAll('"','""')+'"',rows=[['状态','校区','方式','有效期开始','有效期结束','星期','节次','开始','结束','部门','人员','本部门人数','两部门合计','课程资料日期','提示']];for(const campus of ['学院路','沙河']){const p=campus===dutyPlan.campus?dutyPlan:DUTY.generateBest(DATA,{campus,start:dutyPlan.start,end:dutyPlan.end,overrides:dutyOptions.overrides,seed:dutySeed},storeState.rules),map=dutyPeopleMap();for(const s of p.grid)for(const dept of DUTY.DEPTS){const ids=s.departments[dept];rows.push(['草案',campus,campus==='沙河'?'线上':'线下',p.start,p.end,DAYS[s.day-1],s.label,s.start,s.end,dept,ids.map(id=>map.get(id).name).join('、')||'待补',ids.length,DUTY.DEPTS.reduce((n,d)=>n+s.departments[d].length,0),DATA.meta.timetableUpdated||DATA.meta.updated,p.pending?'新课表尚未核验；不是整学期正式确认表':'以已登记课表与学校通知为准'])}}download('两校区值班草案_'+dutyPlan.start+'.csv','\uFEFF'+rows.map(r=>r.map(esc).join(',')).join('\r\n'),'text/csv;charset=utf-8')}
function showDutyCandidates(index,dept){const p=dutyPlan,s=p.slots[index],map=dutyPeopleMap(),people=p.profiles.filter(q=>q.campus===p.campus&&q.person.department===dept);$('dutyDialogTitle').textContent=dept+' · '+dutySlotLabel(s);$('dutyDialogIntro').textContent='逐次检查 '+p.start+' 至 '+p.end+'，共 '+s.dates.length+' 次。可排表示这些日期内均无已登记课程、其他安排及待确认项。';$('dutyDialogBody').innerHTML=people.map(q=>{const eligible=DUTY.eligibility(q,p.campus),a=p.matrix[q.person.id]?.[index],load=p.assignments.filter(a=>a.person===q.person.id).length;return '<div class="duty-dialog-item"><strong>'+escapeHTML(q.person.name)+'</strong> <span class="badge '+(!eligible&&a?.available?'free':'unknown')+'">'+(eligible?'不纳入':a?.available?'可排':'不可排')+'</span><p>'+escapeHTML(eligible||(a?.available?'已排 '+load+' 班；整个有效期内该时段均无已知安排':a?.reason||'无法核对'))+'</p>'+(a?.conflicts.length?'<details><summary>查看 '+a.conflicts.length+' 个受影响日期</summary><ul>'+a.conflicts.map(c=>'<li>'+c.date+' · '+escapeHTML(c.titles.join('、')||c.reasons.join('；'))+'</li>').join('')+'</ul></details>':'')+'</div>'}).join('')||'<p class="empty">该校区没有此部门人员，请先核对校区信息。</p>';$('dutyDialog').showModal()}
function renderDutyRoster(){const ps=DUTY.profiles(DATA,dutyOptions.overrides);$('dutyUnknownCampus').textContent='校区待确认（不自动加入任何校区）：'+(ps.filter(p=>p.campus==='待确认').map(p=>p.person.name).join('、')||'无');$('dutyRoster').innerHTML='<table class="duty-roster"><thead><tr><th>姓名 / 部门</th><th>资料校区</th><th>核对校区</th><th>资料年级</th><th>核对年级</th><th>本次不参与</th></tr></thead><tbody>'+ps.map(q=>{const p=q.person,o=dutyOptions.overrides[p.id]||{},base=DUTY.gradeOf(p);return '<tr><td><strong>'+escapeHTML(p.name)+'</strong><br>'+p.department+'</td><td>'+escapeHTML(p.campus)+'<br><span class="muted small">'+escapeHTML(p.campusBasis||'资料未注明')+'</span></td><td><select data-duty-campus="'+p.id+'"><option value="">按资料</option>'+['学院路','沙河','待确认'].map(x=>'<option '+(o.campus===x?'selected':'')+'>'+x+'</option>').join('')+'</select></td><td>'+base.label+'<br><span class="muted small">'+base.basis+'</span></td><td><select data-duty-grade="'+p.id+'"><option value="">按学号推定</option>'+Object.entries({g1:'大一',g2:'大二',g3:'大三',g4:'大四及以上',grad:'研究生',unknown:'信息不完整'}).map(([v,t])=>'<option value="'+v+'" '+(o.grade===v?'selected':'')+'>'+t+'</option>').join('')+'</select></td><td><input type="checkbox" aria-label="'+escapeHTML(p.name)+'不参与排班" data-duty-exclude="'+p.id+'" '+(o.exclude?'checked':'')+'></td></tr>'}).join('')+'</tbody></table>';function change(id,key,value){dutyOptions.overrides[id]??={};if(value)dutyOptions.overrides[id][key]=value;else delete dutyOptions.overrides[id][key];dutyOptions.overrides=sanitizeDutyOverrides(dutyOptions.overrides);saveDutyOptions();invalidateDuty();renderDutyRoster()}document.querySelectorAll('[data-duty-campus]').forEach(n=>n.onchange=()=>change(n.dataset.dutyCampus,'campus',n.value));document.querySelectorAll('[data-duty-grade]').forEach(n=>n.onchange=()=>change(n.dataset.dutyGrade,'grade',n.value));document.querySelectorAll('[data-duty-exclude]').forEach(n=>n.onchange=()=>change(n.dataset.dutyExclude,'exclude',n.checked));}
$('dutyGenerate').onclick=()=>computeDuty(false);$('dutyCampus').onchange=()=>{invalidateDuty();computeDuty(false)};['dutyStart','dutyEnd'].forEach(id=>$(id).onchange=invalidateDuty);$('dutyFullTerm').onclick=()=>{$('dutyEnd').value=DUTY.endDates(DATA).duty;computeDuty(false)};$('dutyTeaching').onclick=()=>{$('dutyEnd').value=DUTY.endDates(DATA).teaching;computeDuty(false)};$('dutyDialogClose').onclick=()=>$('dutyDialog').close();$('dutyResetOptions').onclick=()=>{dutyOptions={overrides:{}};saveDutyOptions();invalidateDuty();renderDutyRoster()};$('dutyExportOptions').onclick=()=>download('值班校区年级核对备份.json',JSON.stringify({type:'buaa-duty-2026-options',overrides:dutyOptions.overrides},null,2),'application/json');$('dutyImportOptions').onclick=()=>$('dutyOptionsFile').click();$('dutyOptionsFile').onchange=async ev=>{try{const file=ev.target.files[0];if(!file)return;const d=JSON.parse(await file.text());if(d.type!=='buaa-duty-2026-options'||!d.overrides)throw Error();dutyOptions.overrides=sanitizeDutyOverrides(d.overrides);saveDutyOptions();invalidateDuty();renderDutyRoster();toast('核对备份已导入，请重新计算')}catch{toast('这不是有效的值班核对备份')}ev.target.value=''};

function exportDutyExcel(){
 if(!dutyPlan){toast('请先计算值班表');return}
 try{
  const plans=['学院路','沙河'].map(campus=>campus===dutyPlan.campus?dutyPlan:DUTY.generateBest(DATA,{campus,start:dutyPlan.start,end:dutyPlan.end,overrides:dutyOptions.overrides,seed:dutySeed},storeState.rules));
  for(const plan of plans){const audit=DUTY.verify(DATA,plan,dutyOptions.overrides,storeState.rules);if(!audit.valid)throw Error('方案作废：'+audit.errors.join('；'))}
  const result=window.DutyWorkbook.build(DATA,plans,getContact);
  download('2026秋季值班表_'+dutyPlan.start+'.xlsx',result.bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  toast('已按26秋示例导出两个工作表；大四展示人员无需到岗，不计实际值班');
 }catch(e){toast(e.message||'Excel 导出失败，请重新计算')}
}
function renderDutyDisplayMarkers(){
 if(!dutyPlan||dutyPlan.campus!=='学院路')return;
 const list=DUTY.profiles(DATA,dutyOptions.overrides).filter(q=>q.person.dutyDisplayOnly&&q.person.role!=='部长'&&q.campus==='学院路'&&q.grade.key==='g4'&&!q.excluded);
 for(const q of list){const p=q.person,button=document.querySelector('[data-duty-slot="'+p.dutyDisplayOnly.slot+'"][data-duty-dept="'+p.department+'"]');if(!button)continue;const cell=button.closest('td'),badge=document.createElement('span');badge.className='duty-person duty-display-only';badge.textContent=p.name+'（仅展示）';badge.title='无需到岗，不计实际班次、人数或覆盖';badge.style.cssText='border:1px dashed #8798ad;background:rgba(135,152,173,.10);color:var(--muted)';cell.insertBefore(badge,cell.querySelector('.duty-cell-note'))}
 const metadata=document.querySelector('#dutyOutput .duty-metadata');if(metadata){const note=document.createElement('span');note.style.display='block';note.textContent='大四仅展示：'+list.map(q=>q.person.name).join('、')+'。无需到岗，不计实际值班和缺口覆盖；部长不进入值班格。';metadata.append(note)}
}

/* BUAA_LOTTERY_PLATFORM_INTEGRATION */
(() => {
 'use strict';
 const frame=document.getElementById('lotteryFrame'),shell=document.getElementById('lotteryShell');
 const loading=document.getElementById('lotteryLoading'),button=document.getElementById('lotteryFullscreen');
 const targetOrigin=location.protocol==='file:'?'*':location.origin;
 let active=false,loaded=false;
 function viewport(){
  if(!loaded||!active)return;
  const rect=frame.getBoundingClientRect(),aside=document.querySelector('body>aside');
  const stickyBottom=aside&&getComputedStyle(aside).position==='sticky'?Math.max(0,aside.getBoundingClientRect().bottom+8):0;
  const visibleTop=Math.max(0,rect.top,stickyBottom),visibleBottom=Math.min(innerHeight,rect.bottom,document.querySelector('.ws-mobile-nav')?.getBoundingClientRect().top||innerHeight);
  frame.contentWindow.postMessage({type:'buaa-lottery-viewport',top:Math.max(0,visibleTop-rect.top),height:Math.max(120,visibleBottom-visibleTop)},targetOrigin);
 }
 function notify(){if(loaded){frame.contentWindow.postMessage({type:'buaa-lottery-visibility',active},targetOrigin);viewport();}}
 window.LotteryPanel={setActive(value){
  active=Boolean(value);
  if(active&&!frame.hasAttribute('src'))frame.src='lottery.html?v=20261024-workspace3';
  if(active&&location.hash!=='#lottery')history.replaceState(null,'','#lottery');
  else if(!active&&location.hash==='#lottery')history.replaceState(null,'',location.pathname+location.search);
  requestAnimationFrame(notify);
 }};
 frame.addEventListener('load',()=>{if(!frame.hasAttribute('src'))return;loaded=true;loading.hidden=true;notify();});
 window.addEventListener('message',event=>{
  if(event.source!==frame.contentWindow||(location.protocol!=='file:'&&event.origin!==location.origin))return;
  if(event.data?.type==='buaa-lottery-height'&&Number.isFinite(event.data.height)&&event.data.height>=100&&event.data.height<=10000)frame.style.height=Math.ceil(event.data.height)+'px';
  if(event.data?.type==='buaa-lottery-modal')viewport();
 });
 window.addEventListener('resize',viewport);
 window.addEventListener('scroll',viewport,{passive:true});
 document.addEventListener('fullscreenchange',()=>requestAnimationFrame(viewport));
 button.addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(shell.requestFullscreen)await shell.requestFullscreen();else toast('当前浏览器不支持全屏，可使用浏览器的全屏模式。');}catch{toast('未能进入全屏，请使用浏览器的全屏模式。');}});
 window.addEventListener('hashchange',()=>{if(location.hash==='#lottery')setView('lottery');});
 if(location.hash==='#lottery')setView('lottery');
})();

/* AWARDS_HEIGHT */
window.addEventListener("message",e=>{const f=document.querySelector(".awards-frame");if(f&&e.source===f.contentWindow&&e.origin===location.origin&&e.data?.type==="awards-height"&&Number.isFinite(e.data.height))f.style.height=Math.min(30000,Math.max(850,e.data.height))+"px"});
/* WORKSPACE_UPGRADE_START */
function renderResults(){renderResultsOriginal();if(window.WorkspaceApp)window.WorkspaceApp.refreshQuery();}
function runQuery(){runQueryOriginal();if(window.WorkspaceApp)window.WorkspaceApp.refreshQuery();}
(() => {
 'use strict';
 const routes=[{"id":"home","label":"工作台首页","short":"首页","description":"打开常用操作","aliases":"","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z\"/></svg>","group":""},{"id":"query","label":"查空闲","short":"查空闲","description":"按日期、时段查询空闲人员","aliases":"时段查询 查课表","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/></svg>","group":"人员与排班"},{"id":"week","label":"一周空闲总览","short":"周总览","description":"按教学周比较各节次的空闲人数","aliases":"一周总览","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 3v4m10-4v4M3 11h18m-12 0v10m6-10v10\"/></svg>","group":"人员与排班"},{"id":"planner","label":"共同排期","short":"共同排期","description":"为选中的同学找共同空闲的时间","aliases":"","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 3v4m10-4v4M3 11h18m-12 5 2 2 4-4\"/></svg>","group":"人员与排班"},{"id":"duty","label":"值班表","short":"值班表","description":"查看、下载两部门每周安排","aliases":"值班安排","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"5\" y=\"4\" width=\"14\" height=\"17\" rx=\"2\"/><path d=\"M9 4V2m6 2V2M8 10h8m-8 4h8m-8 4h4\"/></svg>","group":"人员与排班"},{"id":"person","label":"个人课表","short":"个人课表","description":"按姓名和教学周查看课程","aliases":"","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"4\" y=\"3\" width=\"16\" height=\"18\" rx=\"2\"/><path d=\"M8 8h8m-8 4h8m-8 4h5\"/></svg>","group":"人员与排班"},{"id":"directory","label":"部门人员名录","short":"部门名录","description":"查找两部门成员及联系方式","aliases":"","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"9\" cy=\"8\" r=\"3\"/><path d=\"M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v2\"/></svg>","group":"人员与排班"},{"id":"students","label":"学生信息查询","short":"学生查询","description":"查询学籍与志愿者编号","aliases":"学生名录 学籍 历史学号","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><circle cx=\"8\" cy=\"10\" r=\"1.5\"/><path d=\"M5 15a3 3 0 0 1 6 0m2-5h5m-5 4h5\"/></svg>","group":"志愿服务"},{"id":"volunteer-monitor","label":"志愿服务数据中心","short":"数据中心","description":"年度看板、时长与异常核查","aliases":"志愿北京 学生志愿时长监控 自动同步 时长异常","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 4v16h18M6 15l4-4 4 2 6-6\"/></svg>","group":"志愿服务","href":"volunteer-monitor/"},{"id":"bvtools","label":"志愿北京工具箱","short":"工具箱","description":"添加成员、录入时长、同步活动","aliases":"志愿时长导入 录时长 批量时长 批量添加志愿者 篡改猴 插件","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"15\" rx=\"3\"/><path d=\"M7 10h10M7 15h4m5-2v4m-2-2h4\"/></svg>","group":"志愿服务"},{"id":"office","label":"报销指南","short":"报销指南","description":"按费用类别查看材料清单和填写要点","aliases":"报销材料 发票 交通 快递 餐费 加班餐 采购 劳务 财务","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"4\" y=\"3\" width=\"16\" height=\"18\" rx=\"2\"/><path d=\"M8 8h8m-8 4h5m0 4h3m-8 0h1\"/></svg>","group":"事务与档案"},{"id":"colleges","label":"学院名单","short":"学院名单","description":"查询系号、分团委书记和邮箱","aliases":"物资签领表 学院代码 分团委书记 邮箱","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m3 9 9-5 9 5-9 5zM6 11v6c3 3 9 3 12 0v-6m3-2v8\"/></svg>","group":"事务与档案"},{"id":"awards","label":"志愿服务荣誉库","short":"荣誉库","description":"查找历年获奖人员、项目和团队","aliases":"志愿荣誉 五星级","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"8\" r=\"5\"/><path d=\"m8 12-2 9 6-3 6 3-2-9\"/></svg>","group":"志愿服务"},{"id":"teaching-roster","label":"历届研支团","short":"研支团","description":"按届次查询北航研支团成员及服务单位","aliases":"研究生支教团 历届支教名单 派出志愿者","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 5h6a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H3zM21 5h-6a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h6z\"/></svg>","group":"志愿服务"},{"id":"league","label":"团统数据","short":"团统数据","description":"查询和导出各学院团员统计","aliases":"团员 研究生 本科生","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 20V4m0 16h16M8 16v-4m5 4V8m5 8v-6\"/></svg>","group":"事务与档案"},{"id":"gallery","label":"活动记录与照片","short":"照片墙","description":"新建活动、收集与浏览照片","aliases":"照片档案 照片墙 相册 投稿 收图 上传照片 九三","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"8\" cy=\"9\" r=\"1.5\"/><path d=\"m3 17 5-4 4 3 4-5 5 5\"/></svg>","group":"事务与档案"},{"id":"lottery","label":"幸运抽奖","short":"抽奖","description":"选择人员名单，开始现场抽奖","aliases":"","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 10h16v11H4zM3 6h18v4H3zM12 6v15m0-15H8a2 2 0 1 1 2-2l2 2Zm0 0h4a2 2 0 1 0-2-2l-2 2Z\"/></svg>","group":"事务与档案"},{"id":"settings","label":"校历与数据设置","short":"校历设置","description":"查看课表来源，设置停课或补课日期","aliases":"数据与校历","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7h16M4 12h16M4 17h16M8 5v4m8 1v4m-6 1v4\"/></svg>","group":"事务与档案"},{"id":"monitor-annual","label":"年度看板","short":"年度看板","description":"全校志愿服务统计与学院对比","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 3v4m10-4v4M3 11h18m-12 0v10m6-10v10\"/></svg>","group":"志愿服务数据中心","aliases":"志愿时长","href":"volunteer-monitor/#annual","deep":true},{"id":"monitor-activity","label":"活动异常","short":"活动异常","description":"按项目累计时长筛查","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 3v4m10-4v4M3 11h18m-12 5 2 2 4-4\"/></svg>","group":"志愿服务数据中心","aliases":"志愿时长","href":"volunteer-monitor/#activity","deep":true},{"id":"monitor-day","label":"单日异常","short":"单日异常","description":"按单日累计时长筛查","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/></svg>","group":"志愿服务数据中心","aliases":"志愿时长","href":"volunteer-monitor/#day","deep":true},{"id":"monitor-cup","label":"理纯杯辅助评审","short":"理纯杯","description":"分组查看指标与试算得分","icon":"<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"8\" r=\"5\"/><path d=\"m8 12-2 9 6-3 6 3-2-9\"/></svg>","group":"志愿服务数据中心","aliases":"志愿时长","href":"volunteer-monitor/#cup","deep":true}];
 const routeById=new Map(routes.map(item=>[item.id,item]));
 const active=DATA.people.filter(p=>p.rosterStatus!=='not_in_roster'),byId=new Map(active.map(p=>[p.id,p]));
 const fields=['date','start','end','department','campus','college','role','search'];
 const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
 const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true}catch{toast('当前浏览器无法保存，请及时导出需要的资料。');return false}};
 let saved=read('buaa-workspace-queries-v3',[]);if(!Array.isArray(saved))saved=[];
 saved=saved.filter(q=>q&&typeof q.id==='string'&&q.fields&&typeof q.fields.date==='string'&&typeof q.label==='string').slice(0,8);
 let prefs=read('buaa-workspace-query-prefs-v3',{});if(!prefs||typeof prefs!=='object')prefs={};
 let sort=['department','name','campus'].includes(prefs.sort)?prefs.sort:'department',compact=prefs.compact===true,pageNumber=1,lastSignature='',visibleCards=[],hits=[],hitIndex=0;
 const pageSize=12;
 function route(view, addHistory=false){
  const destination=routeById.get(view);
  if(!destination)return;
  for(const id of ['wsSearchDialog','wsMoreDialog'])if($(id).open)$(id).close();
  if(destination.href){
   if(addHistory)window.open(destination.href,'_blank','noopener,noreferrer');
   else location.replace(destination.href);
   return;
  }
  if(addHistory&&location.hash!=='#'+view)history.pushState(null,'','#'+view);
  if(view==='week')$('weekSelect').value=state.week;
  if(view==='person')$('personWeek').value=state.week;
  setView(view);

 }
 function markCurrent(view){
  document.querySelectorAll('nav [data-ws-route], .ws-more-routes [data-ws-route], .ws-mobile-nav [data-ws-route]').forEach(link=>{
   const current=link.dataset.wsRoute===view;
   link.classList.toggle('active',current);
   if(current)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  });
  $('wsMoreButton').classList.toggle('active',!document.querySelector('.ws-mobile-nav [aria-current="page"]'));
 }
 function onView(view){
  const {label,description,group}=routeById.get(view);
  document.body.dataset.workspaceView=view;
  $('wsBreadcrumb').textContent=label;
  $('wsArea').textContent=group;
  $('pageTitle').textContent=label;
  $('pageIntro').textContent=description;
  markCurrent(view);
  if(location.hash!=='#'+view)history.replaceState(null,'','#'+view);
  if(view==='home')refreshHome();if(view==='query')refreshQuery();
  window.scrollTo({top:0,behavior:'instant'});
 }
 function refreshHome(){
  const date=today(),info=E.dayInfo(date,DATA,storeState.rules);
  const [year,month,day]=date.split('-').map(Number);
  $('wsGreeting').textContent=year+'年'+month+'月'+day+'日'+(info.valid?' · 第 '+info.week+' 教学周':'');
  renderSaved();
 }
 const queryData=()=>({fields:Object.fromEntries(fields.map(id=>[id,$(id).value])),status:state.status});
 function renderSaved(){
  const chips=saved.map(q=>'<span class="ws-saved-chip"><button data-ws-saved="'+escapeHTML(q.id)+'">'+escapeHTML(q.label)+'</button><button data-ws-remove="'+escapeHTML(q.id)+'" aria-label="删除收藏 '+escapeHTML(q.label)+'">×</button></span>').join('');
  $('wsQuerySaved').hidden=$('wsHomeFavorites').hidden=!saved.length;
  $('wsQuerySaved').innerHTML=chips;
  $('wsHomeSaved').innerHTML=chips;
 }
 function applySaved(id){const q=saved.find(x=>x.id===id);if(!q)return;for(const id of fields){const value=String(q.fields[id]??'').slice(0,200);if($(id).tagName==='SELECT')$(id).value=[...$(id).options].some(o=>o.value===value)?value:'';else $(id).value=value;}state.status=Object.hasOwn(LABELS,q.status)||q.status==='all'?q.status:'free';runQuery();route('query',true);}
 function refreshQuery(){
  const signature=JSON.stringify(queryData());if(signature!==lastSignature){pageNumber=1;lastSignature=signature;}
  const cards=[...$('results').querySelectorAll(':scope > .person')];
  const personOf=node=>byId.get(node.querySelector('[data-person]')?.dataset.person);
  const compare=(a,b)=>String(a??'').localeCompare(String(b??''),'zh');
  cards.sort((a,b)=>{const x=personOf(a),y=personOf(b);if(!x||!y)return 0;return (sort==='department'?compare(x.department,y.department):sort==='campus'?compare(x.campus,y.campus):0)||compare(x.name,y.name);});
  cards.forEach(n=>$('results').append(n));
  const pages=Math.max(1,Math.ceil(cards.length/pageSize));pageNumber=Math.min(Math.max(1,pageNumber),pages);
  cards.forEach((n,i)=>n.hidden=i<(pageNumber-1)*pageSize||i>=pageNumber*pageSize);visibleCards=cards.filter(n=>!n.hidden);
  $('results').classList.toggle('ws-compact',compact);$('wsResultSort').value=sort;$('wsDensity').setAttribute('aria-pressed',String(compact));$('wsDensity').textContent=compact?'舒展显示':'紧凑显示';
  $('wsResultCount').textContent=cards.length?'共 '+cards.length+' 人 · 显示 '+((pageNumber-1)*pageSize+1)+'–'+Math.min(pageNumber*pageSize,cards.length):'当前条件下暂无人员';
  const activeFilters=['campus','college','role','search'].filter(id=>$(id).value.trim()).length;
  $('wsFilterCount').textContent=activeFilters?' · 已选 '+activeFilters+' 项':'';
  $('wsSelectPage').disabled=!visibleCards.some(n=>state.results.some(r=>r.person.id===personOf(n)?.id&&r.status==='free'));
  const valid=$('date').value&&$('start').value&&$('end').value&&E.min($('end').value)>E.min($('start').value);
  $('wsSaveQuery').disabled=$('wsShareQuery').disabled=!valid;
  $('wsPagination').innerHTML=cards.length>pageSize?'<span>每页 '+pageSize+' 人</span><div><button data-ws-page="'+(pageNumber-1)+'" '+(pageNumber===1?'disabled':'')+' aria-label="上一页">←</button>'+Array.from({length:pages},(_,i)=>'<button data-ws-page="'+(i+1)+'" class="'+(pageNumber===i+1?'active':'')+'" aria-current="'+(pageNumber===i+1?'page':'false')+'">'+(i+1)+'</button>').join('')+'<button data-ws-page="'+(pageNumber+1)+'" '+(pageNumber===pages?'disabled':'')+' aria-label="下一页">→</button></div>':'';
 }
 function renderSearch(){
  const q=$('wsGlobalSearch').value.trim().toLocaleLowerCase();
  const choices=q?[...routes].sort((a,b)=>Number(b.label.includes(q))-Number(a.label.includes(q))):routes;
  hits=[...choices.filter(r=>[r.label,r.description,r.group,r.aliases].join(' ').toLocaleLowerCase().includes(q)).map(r=>({type:'route',id:r.id,title:r.label,sub:r.description,icon:r.icon})),...active.filter(p=>q&&[p.name,p.college,p.studentId,getContact(p)].some(v=>String(v||'').toLocaleLowerCase().includes(q))).sort((a,b)=>a.name.localeCompare(b.name,'zh')).map(p=>({type:'person',id:p.id,title:p.name,sub:p.department+' · '+p.campus+' · '+(p.college||''),icon:p.name.slice(-1)}))].slice(0,12);
  hitIndex=Math.min(Math.max(0,hitIndex),Math.max(0,hits.length-1));
  $('wsSearchResults').innerHTML=hits.map((h,i)=>'<button id="wsSearchOption'+i+'" data-ws-hit="'+i+'" role="option" aria-selected="'+(i===hitIndex)+'"><span class="ws-search-icon">'+(h.type==='route'?h.icon:escapeHTML(h.icon))+'</span><span><strong>'+escapeHTML(h.title)+'</strong><small>'+escapeHTML(h.sub)+'</small></span><b>'+(h.type==='person'?'课表 ↗':'↗')+'</b></button>').join('')||'<div class="ws-empty">没有找到结果，试试姓名、学号或功能名。</div>';
  if(hits.length)$('wsGlobalSearch').setAttribute('aria-activedescendant','wsSearchOption'+hitIndex);else $('wsGlobalSearch').removeAttribute('aria-activedescendant');
 }
 function openSearch(){if($('wsMoreDialog').open)$('wsMoreDialog').close();$('wsGlobalSearch').value='';hitIndex=0;renderSearch();if(!$('wsSearchDialog').open)$('wsSearchDialog').showModal();$('wsGlobalSearch').focus();}
 function chooseHit(index){const h=hits[index];if(!h)return;if(h.type==='person'){state.selectedPerson=h.id;$('personSelect').value=h.id;$('personWeek').value=state.week;route('person',true);}else route(h.id,true);}
 document.addEventListener('click',event=>{
  const b=event.target.closest('button, a[data-ws-route]');if(!b)return;
  if(b.dataset.wsRoute){
   if(b.tagName==='A'&&(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey))return;
   if(b.tagName==='A'&&routeById.get(b.dataset.wsRoute)?.href){
    if($('wsMoreDialog').open)$('wsMoreDialog').close();
    return;
   }
   event.preventDefault();route(b.dataset.wsRoute,true);
  }
  else if(b.dataset.wsClose)$(b.dataset.wsClose).close();
  else if(b.dataset.wsSaved)applySaved(b.dataset.wsSaved);
  else if(b.dataset.wsRemove){saved=saved.filter(q=>q.id!==b.dataset.wsRemove);save('buaa-workspace-queries-v3',saved);renderSaved();}
  else if(b.dataset.wsPage){pageNumber=Number(b.dataset.wsPage);refreshQuery();$('wsQueryTools').scrollIntoView({block:'start'});}
  else if(b.dataset.wsHit!==undefined)chooseHit(Number(b.dataset.wsHit));
 });
 const narrow=matchMedia('(max-width:850px)');
 function positionSearch(){
  document.querySelector(narrow.matches?'body > aside':'.ws-command-actions').append($('wsSearchLaunch'));
 }
 narrow.addEventListener('change',positionSearch);
 positionSearch();
 const mobileBar=document.querySelector('.ws-mobile-nav');
 const mobileButtons=[...mobileBar.querySelectorAll('[data-ws-route]')].slice(1);
 const defaultNav=mobileButtons.map(b=>b.dataset.wsRoute);
 const navKey='buaa-workspace-mobile-v1';
 function validatedNav(value){
  return Array.isArray(value)&&value.length===defaultNav.length&&new Set(value).size===value.length&&
    value.every(id=>id!=='home'&&routeById.has(id))?value:[...defaultNav];
 }
 let shortcuts=validatedNav(read(navKey,null));
 const homeGrid=$('wsHomeQuick'), desktopQuick=[...homeGrid.children];
 const availableLinks=new Map([...document.querySelectorAll('.ws-more-routes [data-ws-route]')].map(a=>[a.dataset.wsRoute,a]));
 function renderQuick(){
  for(const [id,a] of availableLinks){
   const r=routeById.get(id);
   a.setAttribute('aria-label',r.label);
   a.querySelector('strong').textContent=narrow.matches&&r.label.length>6?r.short:r.label;
  }
  if(!narrow.matches){homeGrid.replaceChildren(...desktopQuick);return;}
  const priority=['students','colleges','planner','gallery','directory','person','query','duty','volunteer-monitor','week','bvtools','office'];
  const picks=priority.filter(id=>!shortcuts.includes(id)).slice(0,6);
  homeGrid.replaceChildren(...picks.map(id=>availableLinks.get(id).cloneNode(true)));
  for(const a of homeGrid.children){a.classList.remove('active');a.removeAttribute('aria-current');}
 }
 const editor=$('wsNavEditor'), editButton=$('wsEditNav'), more=$('wsMoreDialog');
 const slotFields=mobileButtons.map((_,index)=>{
  const label=document.createElement('label'),icon=document.createElement('span'),select=document.createElement('select');
  select.setAttribute('aria-label','快捷入口 '+(index+1));
  const monitor=document.createElement('optgroup');
  monitor.label='直达数据中心';
  for(const r of routes)if(r.id!=='home')(r.deep?monitor:select).append(new Option(r.label,r.id));
  select.append(monitor);
  select.onchange=()=>{
   const previous=select.dataset.current;
   const other=slotFields.find(s=>s!==select&&s.value===select.value);
   if(other)other.value=previous;
   syncPreview();
  };
  label.append(icon,select);editor.querySelector('.ws-slot-list').append(label);
  return select;
 });
 function syncPreview(){
  for(const select of slotFields){
   select.dataset.current=select.value;
   select.previousElementSibling.innerHTML=routeById.get(select.value).icon;
  }
 }
 function setDraft(value){slotFields.forEach((s,i)=>s.value=value[i]);syncPreview();}
 function editNav(open){
  editor.hidden=!open;
  more.classList.toggle('editing-nav',open);
  editButton.textContent=open?'取消':'编辑底栏';
  editButton.setAttribute('aria-expanded',String(open));
  $('wsMoreTitle').textContent=open?'编辑底栏':'全部功能';
  if(open)setDraft(shortcuts);
  more.scrollTop=0;
 }
 function applyBar(){
  mobileButtons.forEach((button,i)=>{
   const r=routeById.get(shortcuts[i]);
   button.dataset.wsRoute=r.id;button.setAttribute('aria-label',r.label);
   button.innerHTML=r.icon+'<span>'+r.short+'</span>';
  });
  renderQuick();markCurrent(state.view);
 }
 function openMore(){
  editNav(false);more.showModal();more.scrollTop=0;
 }
 editButton.onclick=()=>editNav(editor.hidden);
 $('wsResetNav').onclick=()=>setDraft(defaultNav);
 editor.onsubmit=event=>{
  event.preventDefault();
  const updated=validatedNav(slotFields.map(s=>s.value));
  shortcuts=updated;
  applyBar();more.close();
  try{localStorage.setItem(navKey,JSON.stringify(updated));toast('底栏已更新');}
  catch{toast('浏览器未允许保存，底栏仅在本次打开时生效');}
 };
 window.addEventListener('storage',event=>{
  if(event.key===navKey||event.key===null){shortcuts=validatedNav(read(navKey,null));applyBar();}
 });
 narrow.addEventListener('change',()=>{editNav(false);renderQuick();});
 applyBar();
 $('wsHomeMore').onclick=()=>{openMore();editNav(true);};
 $('wsMoreButton').onclick=openMore;
 if($('officeMore'))$('officeMore').onclick=openMore;
 $('wsSearchLaunch').onclick=openSearch;
 $('wsMoreSearch').onclick=openSearch;
 $('wsGlobalSearch').oninput=()=>{hitIndex=0;renderSearch();};
 $('wsGlobalSearch').onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();hitIndex=(hitIndex+(e.key==='ArrowDown'?1:-1)+Math.max(hits.length,1))%Math.max(hits.length,1);renderSearch();$('wsSearchOption'+hitIndex)?.scrollIntoView({block:'nearest'});}if(e.key==='Enter'){e.preventDefault();chooseHit(hitIndex);}};
 document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openSearch();}else if(e.key==='/'&&!e.target.closest('input,textarea,select,[contenteditable=true]')&&!document.querySelector('dialog[open]')){e.preventDefault();openSearch();}});
 window.addEventListener('message',e=>{if(e.source===$('lotteryFrame').contentWindow&&(location.protocol==='file:'||e.origin===location.origin)&&e.data?.type==='buaa-workspace-search')openSearch();});
 $('wsResultSort').onchange=()=>{sort=$('wsResultSort').value;save('buaa-workspace-query-prefs-v3',{sort,compact});refreshQuery();};
 $('wsDensity').onclick=()=>{compact=!compact;save('buaa-workspace-query-prefs-v3',{sort,compact});refreshQuery();};
 function toggleMulti(on){
  $('queryView').classList.toggle('ws-selecting',on);
  $('wsMulti').textContent=on?'结束多选':'多选';
  $('wsMulti').setAttribute('aria-pressed',String(on));
  if(!on){selectedIds.clear();persistSelection();}
 }
 $('wsMulti').onclick=()=>toggleMulti(!$('queryView').classList.contains('ws-selecting'));
 $('wsSelectPage').onclick=()=>{toggleMulti(true);let added=0;for(const card of visibleCards){const id=card.querySelector('[data-person]').dataset.person;if(state.results.some(r=>r.person.id===id&&r.status==='free')&&!selectedIds.has(id)){selectedIds.add(id);added++;}}persistSelection();toast(added?'已选中 '+added+' 位空闲同学':'本页空闲同学已全部选中');};
 $('wsSaveQuery').onclick=()=>{const q=queryData();if(saved.some(x=>JSON.stringify({fields:x.fields,status:x.status})===JSON.stringify(q))){toast('这个查询已经收藏');return;}if(saved.length>=8){toast('最多保存8个查询，请先移除不再使用的收藏。');return;}const label=q.fields.date.slice(5)+' '+q.fields.start+'–'+q.fields.end+' · '+(q.fields.department||'两部门');saved.unshift({id:Date.now().toString(36),label,...q});save('buaa-workspace-queries-v3',saved);renderSaved();toast('查询已收藏');};
 $('wsShareQuery').onclick=async()=>{const url=new URL(location.href);url.search='';for(const field of fields.filter(f=>f!=='search'))if($(field).value)url.searchParams.set(field,$(field).value);url.searchParams.set('status',state.status);url.hash='query';try{await navigator.clipboard.writeText(url.href);toast('查询链接已复制，链接不包含搜索词或联系方式。');}catch{download('查询链接.txt',url.href);toast('查询链接已保存为文本。');}};
 $('exportQuery').textContent='导出筛选结果';$('exportQuery').title='导出当前状态下的全部人员，包含所有分页';
 $('exportQuery').onclick=()=>{
  const cell=value=>'"'+String(value??'').replaceAll('"','""')+'"';
  const rows=[['查询日期','开始','结束','教学周','姓名','部门','学号','学院（书院）','职务','校区','状态','课程或已有安排','说明','联系方式'],...state.results.filter(r=>state.status==='all'||r.status===state.status).map(r=>[$('date').value,$('start').value,$('end').value,E.dayInfo($('date').value,DATA,storeState.rules).week,r.person.name,r.person.department,r.person.studentId||'',r.person.college||'',r.person.role||'',r.person.campus,LABELS[r.status],eventsForDisplay(r.events).map(e=>e.title+' '+e.start+'-'+e.end+' '+e.room).join('；'),r.reasons.join('；'),getContact(r.person)])];
  download('时段查询_'+$('date').value+'_'+(LABELS[state.status]||'全部')+'.csv','\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
 };
 $('copyFree').textContent='复制全部空闲';
 window.WorkspaceApp={onView,refreshQuery,refreshHome,route,openSearch};
 renderSaved();refreshQuery();refreshHome();
 let initial=(location.hash==='#hours'?'bvtools':location.hash.slice(1));if(!routeById.has(initial))initial='home';
 if(initial==='query'){const params=new URLSearchParams(location.search);for(const field of fields.filter(f=>f!=='search')){const value=params.get(field);if(!value||value.length>200)continue;const input=$(field);if(input.tagName==='SELECT'){if([...input.options].some(o=>o.value===value))input.value=value;}else if((field==='date'&&/^\d{4}-\d{2}-\d{2}$/.test(value))||(['start','end'].includes(field)&&/^\d{2}:\d{2}$/.test(value)))input.value=value;}if(Object.hasOwn(LABELS,params.get('status'))||params.get('status')==='all')state.status=params.get('status');runQuery();}
 route(initial);
 window.addEventListener('hashchange',()=>{const target=(location.hash==='#hours'?'bvtools':location.hash.slice(1));if(routeById.has(target)&&state.view!==target)route(target);});
})();

window.addEventListener('message', event => {
  const studentFrame = document.querySelector('.student-directory-frame');
  if (event.origin === location.origin && event.source === studentFrame?.contentWindow &&
      event.data?.type === 'student-directory-height' && Number.isFinite(event.data.height)) {
    studentFrame.style.height = Math.max(260, Math.min(2400, event.data.height)) + 'px';
    return;
  }
  const frame = document.querySelector('.teaching-roster-frame');
  if (event.origin !== location.origin || event.source !== frame?.contentWindow) return;
  if (event.data?.type === 'teaching-roster-height' && Number.isFinite(event.data.height)) {
    frame.style.height = Math.max(350, Math.min(event.data.height + 2, 4000)) + 'px';
  }
});

window.addEventListener("message",e=>{const f=document.querySelector(".league-frame");if(f&&e.source===f.contentWindow&&e.origin===location.origin&&e.data?.type==="league-height"&&Number.isFinite(e.data.height))f.style.height=Math.min(30000,Math.max(850,e.data.height))+"px"});
/* WORKSPACE_UPGRADE_END */
/* OFFICE_UPGRADE_START */
(() => {
 'use strict';
 const directory=[{"code":1,"name":"材料科学与工程学院"},{"code":2,"name":"电子信息工程学院"},{"code":3,"name":"自动化科学与电气工程学院"},{"code":4,"name":"能源与动力工程学院"},{"code":5,"name":"航空科学与工程学院"},{"code":6,"name":"计算机学院"},{"code":7,"name":"机械工程及自动化学院"},{"code":8,"name":"经济管理学院"},{"code":9,"name":"数学科学学院"},{"code":10,"name":"生物与医学工程学院"},{"code":11,"name":"人文社会科学学院"},{"code":12,"name":"外国语学院"},{"code":13,"name":"交通科学与工程学院"},{"code":14,"name":"可靠性与系统工程学院"},{"code":15,"name":"宇航学院"},{"code":16,"name":"飞行学院"},{"code":17,"name":"仪器科学与光电工程学院"},{"code":18,"name":"北京学院"},{"code":19,"name":"物理学院"},{"code":20,"name":"法学院"},{"code":21,"name":"软件学院"},{"code":23,"name":"沈元学院"},{"code":24,"name":"中法工程师学院"},{"code":26,"name":"新媒体艺术与设计学院"},{"code":27,"name":"化学学院"},{"code":28,"name":"马克思主义学院"},{"code":29,"name":"人文与社会科学高等研究院"},{"code":30,"name":"空间与地球科学学院"},{"code":31,"name":"无人系统研究院"},{"code":32,"name":"航空发动机研究院"},{"code":33,"name":"体育部"},{"code":39,"name":"网络空间安全学院"},{"code":41,"name":"集成电路科学与工程学院"},{"code":42,"name":"人工智能学院"},{"code":43,"name":"前沿科学技术创新研究院"},{"code":45,"name":"医学科学与工程学院"},{"code":57,"name":"杭州北航国际创新研究院"},{"code":60,"name":"中法航空学院"},{"code":61,"name":"中法未来科技学院"},{"code":63,"name":"中西智能学院"},{"code":71,"name":"传源书院"},{"code":73,"name":"士谔书院"},{"code":74,"name":"冯如书院"},{"code":75,"name":"士嘉书院"},{"code":76,"name":"守锷书院"},{"code":77,"name":"致真书院"},{"code":78,"name":"项目制"},{"code":79,"name":"知行书院"}];
 const contacts={
  "1": {
    "secretary": "丛龙达",
    "email": "11274@buaa.edu.cn"
  },
  "2": {
    "secretary": "聂静",
    "email": "niejing02@buaa.edu.cn"
  },
  "3": {
    "secretary": "乔娇",
    "email": "qiaojiao@buaa.edu.cn"
  },
  "4": {
    "secretary": "李明智",
    "email": "lmzhi91@163.com"
  },
  "5": {
    "secretary": "高磊",
    "email": "buaagl@buaa.edu.cn"
  },
  "6": {
    "secretary": "付强",
    "email": "fuq@buaa.edu.cn"
  },
  "7": {
    "secretary": "齐特",
    "email": "10771@buaa.edu.cn"
  },
  "8": {
    "secretary": "陶雨芊",
    "email": "taoyq@buaa.edu.cn"
  },
  "9": {
    "secretary": "李思瑶",
    "email": "lisiyao@buaa.edu.cn"
  },
  "10": {
    "secretary": "杨贤达",
    "email": "yangxianda@buaa.edu.cn"
  },
  "11": {
    "secretary": "黄焘",
    "email": "huangtao3908@163.com"
  },
  "12": {
    "secretary": "毋艺臻",
    "email": "wyz10406@buaa.edu.cn"
  },
  "13": {
    "secretary": "张迎晨",
    "email": "zhangyingchen@buaa.edu.cn"
  },
  "14": {
    "secretary": "常昊婧",
    "email": "chj199184@163.com"
  },
  "15": {
    "secretary": "王立东",
    "email": "buaawld@163.com"
  },
  "16": {
    "secretary": "邓子承",
    "email": "dengzicheng@buaa.edu.cn"
  },
  "17": {
    "secretary": "伊志豪",
    "email": "zhihaoyi@buaa.edu.cn"
  },
  "19": {
    "secretary": "宋树洋",
    "email": "daniel_song@buaa.edu.cn"
  },
  "20": {
    "secretary": "范卓怡",
    "email": "fanzy@buaa.edu.cn"
  },
  "21": {
    "secretary": "李慧",
    "email": "lihui21@buaa.edu.cn"
  },
  "23": {
    "secretary": "陈炜",
    "email": "chenwei11@buaa.edu.cn"
  },
  "24": {
    "secretary": "张莉",
    "email": "zhangli@buaa.edu.cn",
    "alias": "中法工程师学院/国际通用工程学院"
  },
  "26": {
    "secretary": "管天玉",
    "email": "guantianyu0820@buaa.edu.cn"
  },
  "27": {
    "secretary": "王飞扬",
    "email": "wangfeiyangaixx@163.com"
  },
  "28": {
    "secretary": "任政",
    "email": "lzrqg98@163.com"
  },
  "29": {
    "secretary": "张晓明",
    "email": "10759@buaa.edu.cn"
  },
  "30": {
    "secretary": "门雪洁",
    "email": "mxj827@buaa.edu.cn",
    "alias": "空间与环境学院"
  },
  "31": {
    "secretary": "王丹",
    "email": "bhwangdan@buaa.edu.cn"
  },
  "32": {
    "secretary": "井彦祺",
    "email": "jingyanqi@buaa.edu.cn"
  },
  "39": {
    "secretary": "杜逸雯",
    "email": "duyiwen@buaa.edu.cn"
  },
  "41": {
    "secretary": "丁瑞云",
    "email": "dingruiyun@buaa.edu.cn"
  },
  "42": {
    "secretary": "姜姗",
    "email": "jiangshan0317@buaa.edu.cn",
    "alias": "人工智能研究院"
  },
  "45": {
    "secretary": "孙磊",
    "email": "sun_lei@buaa.edu.cn"
  },
  "71": {
    "secretary": "姜骁霄",
    "email": "jiangxiaoxiao@buaa.edu.cn"
  },
  "73": {
    "secretary": "郑婷予",
    "email": "ztyxnsy@163.com"
  },
  "74": {
    "secretary": "何其超",
    "email": "heqichao@buaa.edu.cn"
  },
  "75": {
    "secretary": "申永超",
    "email": "xxgl@buaa.edu.cn"
  },
  "76": {
    "secretary": "王琳",
    "email": "wlccdq@163.com"
  },
  "77": {
    "secretary": "夏梦彤",
    "email": "11272@buaa.edu.cn"
  },
  "79": {
    "secretary": "李子晗",
    "email": "lzh21@buaa.edu.cn"
  },
  "57": {
    "secretary": "王瑛迪",
    "email": "wang_yingdi@buaa.edu.cn",
    "alias": "杭州国际创新研究院"
  }
}
;
 const colleges=directory.map(unit=>({...unit,...contacts[unit.code],
  kind:unit.name.endsWith('书院')?'书院':unit.name.endsWith('学院')?'学院':'其他单位'
 })).sort((a,b)=>a.code-b.code);
 let rows=colleges;
 const filters=()=>$('collegeSearch').value.trim()||$('collegeKind').value;
 $('exportColleges').onclick=async()=>{
  const button=$('exportColleges');
  button.disabled=true;
  const selected=rows, title=filters()?'学院名单（筛选结果）':'北航学院系号与分团委联系方式';
  try{
   if(!window.ExcelJS)await import('./vendor/exceljs-4.4.0.min.js');
   const workbook=new window.ExcelJS.Workbook();
   const sheet=workbook.addWorksheet('系号对照');
   sheet.columns=[
    {header:'系号',width:12},{header:'学院 / 书院 / 单位',width:42},
    {header:'分团委书记',width:19},{header:'邮箱',width:34}
   ];
   sheet.addRows(selected.map(({code,name,secretary,email})=>[code,name,secretary||"",email||""]));
   sheet.views=[{state:'frozen',ySplit:1}];
   sheet.autoFilter='A1:D'+sheet.rowCount;
   sheet.getRow(1).height=23;
   sheet.getRow(1).eachCell(cell=>{
    cell.font={bold:true,color:{argb:'FFFFFFFF'}};
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF25455F'}};
   });
   download(title+'.xlsx',await workbook.xlsx.writeBuffer(),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }catch{
   toast('对照表导出失败，请刷新页面后重试。');
  }finally{
   button.disabled=!rows.length;
  }
 };
 const normalize=value=>String(value??'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
 function renderColleges() {
  const q=normalize($('collegeSearch').value);
  const numeric=q.match(/^(?:第)?(\d{1,2})(?:系)?$/);
  const kind=$('collegeKind').value;
  rows=colleges.filter(unit=>(!kind||unit.kind===kind)&&(!q||(numeric
   ? unit.code===Number(numeric[1])
   : [unit.name,unit.alias,unit.secretary,unit.email].some(v=>normalize(v).includes(q)))));
  $('collegeCount').textContent=filters()?'符合条件 '+rows.length+' 个单位，共 '+colleges.length+' 个':'共 '+rows.length+' 个单位';
  $('collegeClear').hidden=!filters();
  $('collegeEmpty').hidden=!!rows.length;
  $('exportColleges').disabled=!rows.length;
  $('exportColleges').textContent=filters()?'导出筛选结果':'导出完整名单';
  $('collegeResults').innerHTML=rows.map(unit=>{
   const email=unit.email?.trim(),code=String(unit.code);
   return '<tr><td><button type="button" title="复制系号" aria-label="复制系号 '+code+'" data-copy-college="'+code+'">'+code.padStart(2,'0')+'</button></td>'
     +'<th scope="row">'+escapeHTML(unit.name)+'</th>'
     +'<td data-label="分团委书记">'+escapeHTML(unit.secretary||'—')+'</td>'
     +'<td data-label="邮箱">'+(email?'<a href="mailto:'+escapeHTML(email)+'">'+escapeHTML(email)+'</a>':'—')+'</td></tr>';
  }).join('');
 }
 $('collegeSearch').oninput=renderColleges;
 $('collegeKind').onchange=renderColleges;
 $('collegeClear').onclick=()=>{
  $('collegeSearch').value='';$('collegeKind').value='';renderColleges();$('collegeSearch').focus();
 };
 $('collegeResults').onclick=async event=>{
  const code=event.target.closest('[data-copy-college]')?.dataset.copyCollege;
  if(!code)return;
  try{await navigator.clipboard.writeText(code);toast('系号 '+code+' 已复制');}
  catch{toast('请手动复制系号 '+code);}
 };
 renderColleges();

 const picker=$('expenseType');
 const categories=[...document.querySelectorAll('#officeView tbody tr')];
 categories.forEach(row=>picker.add(new Option(row.cells[0].textContent)));
 picker.onchange=()=>{
  categories.forEach(row=>row.hidden=!!picker.value&&row.cells[0].textContent!==picker.value);
  $('printGuide').textContent=picker.value?'打印本类指南':'打印指南';
 };
 $('printGuide').onclick=()=>window.print();
})();

/* OFFICE_UPGRADE_END */
/* CONFIRMED_DUTY_START */
(() => {
  'use strict';

  const official = {
  "source": "26秋值班表.xlsx",
  "titles": {
    "志工部": "2026-2027学年春季学期 共青团北京航空航天大学委员会 志愿者工作部 学生干部值班表",
    "实践部": "2026-2027学年春季学期 共青团北京航空航天大学委员会 社会实践部 学生干部值班表"
  },
  "sheets": {
    "志工部": [
      [
        "张天睿\n寇德江（线上）",
        "杨  宸\n胡涵婷\n梁  惠（线上）",
        "李泓澄\n万释鸿",
        "于佳宁\n邵飞涵（线上）",
        "于欣彤\n韩雨宸\n朱  岩（线上）"
      ],
      [
        "张予凡\n贾紫茹",
        "张睿滢\n陈奕霖（线上）",
        "何  熠\n向瑞博\n赵蕾（线上）",
        "张天睿\n张景涵",
        "孙楷睿\n张予凡\n梁  惠（线上）"
      ],
      [
        "刘沐然\n赵  蕾（线上）",
        "陈韵竹\n郑舒文（线上）",
        "赵依然\n邵飞涵（线上）\n朱  岩（线上）",
        "邵文然\n杨宸铖（线上）",
        "余思蕊\n方梓诺\n寇德江（线上）"
      ],
      [
        "王东源\n贾若羽\n杨宸铖（线上）",
        "刘沐然\n方梓诺\n赵涵宽（线上）",
        "于佳宁\n李  敏\n郑舒文（线上）",
        "孙楷睿\n贾紫茹\n陈奕霖（线上）",
        "姬  米\n赵涵宽（线上）"
      ]
    ],
    "实践部": [
      [
        "樊祎菲\n邱  硕\n史英超（线上）",
        "钟  翔\n胡成明（线上）",
        "孙鹤嘉\n杨昊霖\n唐佳宇（线上）",
        "刘  佳\n李  璨\n祝楷焜（线上）",
        "周婧一\n邹霖柯（线上）"
      ],
      [
        "张依柔\n刘允成（线上）",
        "邹  简\n李柏如\n罗灿林（线上）",
        "周婧一\n邹霖柯（线上）",
        "张依柔\n徐嘉璐\n罗灿林（线上）",
        "张宸瑶\n刘允成（线上）"
      ],
      [
        "王  显\n孙鹤嘉\n胡成明（线上）",
        "苏德那\n王  显\n李  姮（线上）",
        "苏德那\n徐嘉璐",
        "纪刘炀\n杨昊霖\n李  姮（线上）",
        "邱  硕\n陈家宝"
      ],
      [
        "刘  佳\n邓博文（线上）",
        "纪刘炀\n唐佳宇（线上）",
        "钟  翔\n边琳杰\n史英超（线上）",
        "李柏如\n邓博文（线上）",
        "邹  简\n李  楠\n祝楷焜（线上）"
      ]
    ]
  }
}
;
  const departments = Object.keys(official.sheets);
  const weekdays = ['星期一', '星期二', '星期三', '星期四', '星期五'];
  const slots = [
    {label: '1–2节', start: '08:00', end: '09:35'},
    {label: '3–5节', start: '09:50', end: '12:15'},
    {label: '6–7节', start: '14:00', end: '15:35'},
    {label: '8–10节', start: '15:50', end: '18:15'},
  ];
  const shanghaiClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const cells = Object.fromEntries(departments.map(department => [
    department,
    official.sheets[department].map(row => row.map(value => String(value ?? '')
      .split(/\r?\n/).map(name => name.replace(/\s+/g, '')).filter(Boolean).join('\n'))),
  ]));
  const dutyNames = value => value.split('\n').filter(Boolean).map(v=>v.replace(/[（(]线上[）)]$/,''));
  const names = Object.fromEntries(departments.map(department=>[department,
    [...new Set(cells[department].flat().flatMap(dutyNames))].sort((a,b)=>a.localeCompare(b,'zh'))]));
  const pinKey='buaa-pinned-duty-'+DATA.meta.week1;
  let pinned=null;
  try{
    const saved=JSON.parse(localStorage.getItem(pinKey));
    if(saved&&departments.includes(saved.department)&&names[saved.department].includes(saved.name))pinned=saved;
  }catch{}
  let current = pinned?.department||departments[0];
  let visibleSlot = null;

  function statusAt(instant) {
    const parts = Object.fromEntries(shanghaiClock.formatToParts(instant).map(({type, value}) => [type, value]));
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    const time = `${parts.hour}:${parts.minute}`;
    const day = scheduledDay(date);
    const slot = slots.findIndex(({start, end}) => time >= start && time < end);
    return {time, date, slot, day, active: day !== null && slot >= 0 && hasDuty(slot, day)};
  }

  function scheduledDay(date) {
    const info = E.dayInfo(date, DATA, storeState.rules);
    const firstDay = DATA.meta.dutyModule?.start ?? DATA.meta.week1;
    const endWeek = DATA.meta.dutyModule?.endWeek ?? DATA.meta.teachingWeeks;
    return date >= firstDay && info.valid && info.week <= endWeek && info.day <= weekdays.length && !info.stop ? info.day - 1 : null;
  }

  function hasDuty(slot, day) {
    return departments.some(department => Boolean(cells[department][slot]?.[day]));
  }

  function nextDuty({date, time},match=hasDuty) {
    const start = Date.parse(DATA.meta.week1 + 'T00:00:00Z');
    const endWeek = Math.min(DATA.meta.maxWeek, DATA.meta.dutyModule?.endWeek ?? DATA.meta.teachingWeeks);
    const dayMs = 86400000;
    const last = start + (endWeek * 7 - 1) * dayMs;
    const scanFrom = Date.parse((DATA.meta.dutyModule?.start ?? DATA.meta.week1) + 'T00:00:00Z');
    for (let ms = Math.max(Date.parse(date + 'T00:00:00Z'), scanFrom); ms <= last; ms += dayMs) {
      const candidate = new Date(ms).toISOString().slice(0, 10);
      const day = scheduledDay(candidate);
      if (day === null) continue;
      const slot = slots.findIndex((shift, index) => (candidate !== date || shift.start > time) && match(index, day));
      if (slot >= 0) return {date: candidate, day, slot};
    }
    return null;
  }

  function shiftLabel(shift, today) {
    const [, month, day] = shift.date.split('-').map(Number);
    const relative = shift.date === today ? '今天' : month + '月' + day + '日';
    const {start, end} = slots[shift.slot];
    return relative + '（' + weekdays[shift.day] + '）' + start + '–' + end;
  }

  const person=$('dutyPerson');
  function fillPeople(selected=''){
    person.replaceChildren(new Option('按姓名查班次',''));
    for(const name of names[current])person.add(new Option(name,name));
    person.value=selected;
  }
  fillPeople(pinned?.name);
  function personalShift(status,department,name){
    const match=(slot,day)=>dutyNames(cells[department][slot][day]).includes(name);
    const now=status.active&&match(status.slot,status.day);
    const shift=now?status:nextDuty(status,match);
    if(!shift)return {text:'本学期暂无后续班次'};
    const row=cells[department][shift.slot][shift.day];
    const online=row.split('\n').some(v=>dutyNames(v)[0]===name&&/[（(]线上[）)]$/.test(v));
    return {day:shift.day,text:(now?'正在值班':'下一班')+' · '+shiftLabel(shift,status.date)+(online?' · 线上':'')};
  }
  function isPinned(){return pinned?.department===current&&pinned.name===person.value;}
  function personalView(status){
    const name=person.value;
    $('dutyPersonal').hidden=!name;
    if(name){
      $('dutyPersonalTitle').textContent=name+'的班次';
      $('dutyPersonalNext').textContent=personalShift(status,current,name).text;
      const week=[];
      weekdays.forEach((weekday,day)=>slots.forEach(({label},slot)=>{
        const value=cells[current][slot][day].split('\n').find(v=>dutyNames(v)[0]===name);
        if(value)week.push(weekday+' '+label+(value!==name?'（线上）':''));
      }));
      $('dutyPersonalWeek').textContent='每周安排　'+week.join('、');
      $('dutyPin').textContent=isPinned()?'取消固定':'固定到首页';
      $('dutyPin').setAttribute('aria-pressed',String(isPinned()));
    }
    const home=$('wsPinnedDuty');
    home.hidden=!pinned;
    if(pinned){
      home.querySelector('strong').textContent=pinned.name+' · '+pinned.department;
      home.querySelector('span').textContent=personalShift(status,pinned.department,pinned.name).text;
    }
  }
  const dayPicker=$('dutyDay');
  const today=statusAt(new Date());
  dayPicker.add(new Option('全周',''));
  weekdays.forEach((label,i)=>dayPicker.add(new Option(label,String(i))));
  dayPicker.value=String(today.day??nextDuty(today)?.day??0);
  dayPicker.onchange=()=>renderTable(statusAt(new Date()));
  function focusShift(){
    const status=statusAt(new Date());
    dayPicker.value=String(person.value?(personalShift(status,current,person.value).day??''):(status.day??nextDuty(status)?.day??''));
    renderTable(status);
  }
  person.onchange=focusShift;
  $('dutyPin').onclick=()=>{
    if(!person.value)return;
    const updated=isPinned()?null:{name:person.value,department:current};
    try{
      if(updated)localStorage.setItem(pinKey,JSON.stringify(updated));
      else localStorage.removeItem(pinKey);
    }catch{toast('浏览器未允许保存，请检查设置');return;}
    pinned=updated;personalView(statusAt(new Date()));
    toast(pinned?'已固定到本机首页':'已取消固定');
  };
  $('wsPinnedDuty').onclick=()=>{
    if(!pinned)return;
    current=pinned.department;fillPeople(pinned.name);focusShift();
    window.WorkspaceApp.route('duty',true);
  };
  function renderTable(status) {
    personalView(status);
    document.querySelectorAll('[data-confirmed-dept]').forEach(button => {
      const selected = button.dataset.confirmedDept === current;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    const outside=i=>dayPicker.value!==''&&Number(dayPicker.value)!==i?' data-other-day':'';
    const head = weekdays.map((label,i) => '<th scope="col"'+outside(i)+'>' + label + '</th>').join('');
    $('confirmedDutyTable').classList.toggle('day-only',dayPicker.value!=='');
    const body = cells[current].map((row, slotIndex) => {
      const {label, start, end} = slots[slotIndex];
      const html = row.map((value, dayIndex) => {
        const now = status.active && status.slot === slotIndex && status.day === dayIndex;
        return '<td'+outside(dayIndex) + (now ? ' class="confirmed-duty-now" aria-current="time"' : '') + '>'
          + (value?value.split('\n').map(v=>person.value&&dutyNames(v)[0]===person.value?'<mark>'+escapeHTML(v)+'</mark>':escapeHTML(v)).join('\n'):'—') + '</td>';
      }).join('');
      return '<tr><th scope="row">' + label + '<br>' + start + '–' + end + '</th>' + html + '</tr>';
    }).join('');
    $('confirmedDutyTable').innerHTML = '<table><thead><tr><th scope="col">时间</th>' + head
      + '</tr></thead><tbody>' + body + '</tbody></table>';
  }

  function refresh() {
    const status = statusAt(new Date());
    const {active, date, time, slot} = status;
    const shift = active ? status : nextDuty(status);
    const clock = '北京时间 ' + time;
    $('wsDutyTitle').textContent = active ? '当前值班' : shift ? '下一班' : '值班安排';
    $('wsDutyTime').textContent = clock + ' · ' +
      (shift ? shiftLabel(shift, date) : '本学期暂无后续值班');
    for (const department of departments) {
      const target = document.querySelector('[data-current-duty="' + department + '"]');
      const people = shift && cells[department][shift.slot]?.[shift.day];
      target.textContent = people ? people.split('\n').join('、') : shift ? '该时段暂无安排' : '—';
    }
    const key = active ? date + ':' + slot : '';
    if (key !== visibleSlot) {
      visibleSlot = key;
      renderTable(status);
    }else if(pinned||person.value)personalView(status);
  }

  document.querySelectorAll('[data-confirmed-dept]').forEach(button => {
    button.onclick = () => {
      if(current!==button.dataset.confirmedDept){current=button.dataset.confirmedDept;fillPeople();}
      renderTable(statusAt(new Date()));
    };
  });
  $('confirmedDutyExport').onclick = () => {
    const quote = value => '"' + String(value ?? '').replaceAll('"', '""') + '"';
    const rows = departments.flatMap(department => [
      [department, ...weekdays],
      ...cells[department].map((row, index) => {
        const {label, start, end} = slots[index];
        return [label + ' ' + start + '–' + end, ...row];
      }),
      [],
    ]);
    download('已确定值班表.csv', '\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  };

  if(pinned)focusShift();
  refresh();
  setInterval(refresh, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();

/* CONFIRMED_DUTY_END */