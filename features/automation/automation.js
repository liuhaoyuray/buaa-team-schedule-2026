function setupVolunteerOps(readOps){
 const by=id=>document.getElementById('ops-'+id), panel=document.getElementById('vm-ops');
 if(!panel||panel.dataset.attached)return;panel.dataset.attached='1';
 const fmt=x=>Number(x||0).toLocaleString('zh-CN'), date=t=>t?t.slice(5,16):'暂无记录';
 const put=(id,s)=>by(id).textContent=s;
 const node=(tag,s)=>{const n=document.createElement(tag);n.textContent=s;return n};
 let busy=false,last=0,frequent=false;
 const notice=node('aside',''),title=node('strong',''),advice=node('span',''),check=node('button','刷新状态'),body=node('div','');
 notice.id='ops-login';notice.setAttribute('role','status');notice.hidden=true;
 check.type='button';check.onclick=()=>refresh();
 body.append(title,advice);notice.append(body,check);
 document.getElementById('vm-content').prepend(notice);
 function alertState(status,reason,stale){
   const caption={login:'志愿北京需要登录',verify:'志愿北京等待登录',group:'请选择志愿团体',offline:'采集端未连接',limited:'志愿北京限制访问',denied:'当前团体权限不足',slow:'官网登录响应较慢',interrupted:'官网连接中断',timeout:'官网响应超时',network:'官网网络异常'}[status];
   notice.hidden=!caption&&!stale;
   title.textContent=stale?'正在等待最新状态':caption||'';
   advice.textContent=stale?'上次记录已过期，请刷新查看。':status==='verify'||status==='login'?'打开实验室 BV 桌面的志愿北京窗口，登录后选择北京航空航天大学志愿者联合会。':status==='offline'?'请确认 BV 已登录 Windows，采集浏览器仍在运行。':status==='slow'?'请保留原窗口，避免重复提交。':reason||'';
 }
 let span=15, latest,old;
 for(const tab of by('scale').children)tab.onclick=()=>{
  span=+tab.value;
  for(const b of by('scale').children)b.setAttribute('aria-pressed',b===tab?'true':'false');
  if(latest)telemetry(latest,old);
 };
 function telemetry(x,expired){
  latest=x;old=expired;
  const v=x.host||{},raw=x.flow||{},all=raw.series||[],endtime=all.length?all[all.length-1][0]:0;
  const s=all.filter(pair=>pair[0]>endtime-span*60);
  const base=s.length===all.length?endtime-(raw.seconds||0):all[all.length-s.length-1][0];
  const flow={seconds:endtime-base,processed:s.length===all.length?raw.processed:s.reduce((total,[t,n],i)=>total+Math.round((t-(i?s[i-1][0]:base))*n/60),0)};
  
  const seconds=flow.seconds||0, minutes=Math.floor(seconds/60);
  const rate=seconds>=60&&s.length>1?Math.round(flow.processed*3600/seconds):null;
  put('span',expired?'上次记录':minutes?'近 '+minutes+' 分钟':'采样中');
  put('speed',rate===null?'—':fmt(rate));
  const graph=rate!==null;
  by('spark').hidden=!graph;
  by('spark').setAttribute('visibility',graph?'visible':'hidden');
  by('axis').replaceChildren();
  if(graph){
   const start=base,end=s[s.length-1][0],peak=Math.max(1,...s.map(p=>p[1]));
   const pts=s.map(([t,n])=>[360*(t-start)/(end-start),98-90*n/peak]);
   const line='M0 '+pts[0][1].toFixed(1)+' L'+pts.map(p=>p.map(u=>u.toFixed(1)).join(' ')).join(' L');
   by('line').setAttribute('d',line);by('area').setAttribute('d',line+' L360 98 L0 98 Z');
   const clock=t=>new Date((t+28800)*1000).toISOString().slice(11,16);
   by('axis').append(node('span',clock(start)),node('span','峰值 '+fmt(peak===1&&s.every(p=>!p[1])?0:Math.max(...s.map(p=>p[1])))+' 人/分'),node('span',clock(end)));
   by('spark').setAttribute('aria-label','最近 '+minutes+' 分钟共复查 '+fmt(flow.processed)+' 人');
  }
  put('trend-note',graph?'已处理 '+fmt(flow.processed)+' 人 · 按实际用时折算':'正在积累复查记录，满一分钟后显示速度。');
  const on=Number.isFinite(v.uptime);
  put('os',on?v.os+' · '+fmt(v.cores)+' 逻辑核':'暂无设备数据');
  put('up',on?(expired?'上次运行 ':'已运行 ')+(v.uptime>=86400?Math.floor(v.uptime/86400)+' 天 ':'')+Math.floor(v.uptime/3600)%24+' 小时 '+Math.floor(v.uptime/60)%60+' 分钟':'');
  const meter=(name,level,text,help)=>{
    let box=node('div',''),bar=node('progress','');
    bar.max=100;bar.value=Math.min(100,Math.max(0,level||0));bar.hidden=!Number.isFinite(level);
    bar.setAttribute('aria-label',name+'占用');if(level>=90)box.dataset.high='';
    box.append(node('span',name),node('b',text),bar,node('p',help));return box;
  };
  const valid=Number.isFinite,gb=n=>fmt(n)+' GB';
  by('meters').replaceChildren(
    meter('CPU 使用率',v.cpu,valid(v.cpu)?fmt(v.cpu)+'%':'—',valid(v.cpu)?'最近采样区间均值':'等待下一次采样'),
    meter('内存占用',100*v.ramUsed/v.ram,v.ram?gb(v.ramUsed):'—',v.ram?'总容量 '+gb(v.ram):'尚无数据'),
    meter('数据盘占用',100*(1-v.diskFree/v.disk),v.disk?Math.round(100*(1-v.diskFree/v.disk))+'%':'—',v.disk?'可用 '+gb(v.diskFree)+' / '+gb(v.disk):'尚无数据'));
 }

 function equipment(x,old){
  const d=x.device||{},page=d.page,status=x.portal,
   present=!old&&['members','organization'].includes(page)&&['ready','idle'].includes(status)&&d.firefox&&d.worker,
   login=['verify','login'].includes(status)||page==='login',group=page==='other_group'||status==='group',
   failures=['denied','limited','challenge','offline','expired','elsewhere'];
  const time=t=>t?t.slice(11,19):'';
  function item(name,text,hint,ok){
   const b=node('div','');
   b.dataset.signal=old?'unknown':ok===true?'on':ok===false?'alert':'unknown';
   b.append(node('span',name),node('strong',old?'待确认':text),node('small',old?'上次记录 '+time(x.at):hint));return b;
  }
  const online=!!x.host?.uptime;
  by('signals').replaceChildren(
    item('实验室服务器',online?'在线':'已连接',online?'状态上报 '+time(x.at):'设备参数未上报',online||undefined),
    item('BV 采集程序',d.worker===false?'未运行':status==='offline'?'无响应':d.worker?'运行中':'待确认',d.worker?'启动于 '+date(d.started):'等待进程报告',status==='offline'?false:d.worker),
    item('Firefox',d.firefox===false?'未检测到':d.firefox?'运行中':'待确认',d.firefox?(d.mode==='desktop'?'BV 专用桌面':'后台浏览器'):'等待采集端',d.firefox),
    item('志愿北京',login?'需要登录':group?'待切换团体':failures.includes(status)?'连接异常':present?'已登录':'待核验',present?'页面确认 '+time(d.observed):login?'请在 BV 桌面登录':x.lastVerified?'上次验证 '+date(x.lastVerified):'等待官网响应',login||group||failures.includes(status)?false:present||undefined),
    item('北航志愿者联合会',present?'已进入':group?'未进入':'待确认',present?(page==='members'?'正式成员页':'团体工作区'):login?'登录后选择团体':'等待团体确认',group?false:present||undefined));
 }
 function upcoming(x,old,active,block){
  const plan=x.plan||{},q=plan.queue||[],r=x.review||{},p=x.publication||{},f=x.instant||{},a=x.projects||{};
  const titles={individual:'更新单人时长',registration:'继续复查注册情况',repair:'补查志愿者编号',daily:'比对全员时长',projects:'更新活动台账'};
  const list=by('timeline');list.replaceChildren();
  const row=(when,title,detail)=>{
   const li=node('li',''),inner=node('div','');
   inner.append(node('strong',title),node('small',detail));li.append(node('time',when),inner);list.append(li);
  };
  if(old){row('待更新','等待服务器重新上报','暂时无法确认下一项任务');put('next','上次状态已保留');return}
  const stalled=r.phase==='paused'||r.phase==='stalled'||r.tick==='operator';
  const stopped=block||['offline','login','verify','group','denied','limited','timeout','network'].includes(x.portal);
  const key=q.find(k=>titles[k]&&k!==active);
  const next=stopped?(['verify','login'].includes(x.portal)?'请在 BV 桌面登录志愿北京':x.portal==='group'?'请选择北航志愿者联合会':'等待恢复连接'):key?titles[key]:p.phase==='indexing'&&!active?'索引完成后继续复查':stalled?'注册复查已暂停':active==='projects'&&x.hours?.phase==='waiting'?'继续读取成员名单':r.remaining&&r.tick==='nightly'?'04:00 恢复注册复查':r.remaining&&active==='registration'?'继续处理下一位学生':r.remaining?'继续复查注册情况':r.phase==='complete'?'本轮复查已结束':'等待下一项定时任务';
  const sub=stopped?'恢复后从上次进度接续':key?'已排队，等当前步骤完成':p.phase==='indexing'?'名录正在同步到正式库':r.submitting?'等待官网返回本次提交结果':stalled?'已保留处理进度':active==='registration'?'发现已注册学生后核实编号并查询时长':f.pending?'单人更新优先执行':'按调度顺序自动执行';
  put('next',(stopped?'需要处理':'下一步')+' · '+next);
  const slots=(plan.slots||[]).filter(v=>v.when>x.at&&(v.kind!=='registration'||(r.remaining&&!stalled)));
  if(q.length>1&&!stopped)row('排队中',q.filter(k=>titles[k]).map(k=>titles[k]).join('、'),'按优先级执行');
  else if(stopped)row('已暂停',next,sub);
  else if(active==='registration'&&r.remaining&&!key)row('持续执行','注册复查与编号绑定','00:45 暂停复查，留出夜间采集时间');
  else row(key?'队列首位':'随后',next,sub);
  for(const v of slots.slice(0,3)){
   const t=v.when;
   row((t.slice(0,10)===x.at.slice(0,10)?'今天 ':'明天 ')+t.slice(11,16),titles[v.kind]||'计划任务',v.retry?'异常后重试':v.kind==='projects'?'联合会本级与二级团体':v.kind==='daily'?'比对注册编号，补采变化明细':'00:45 暂停，夜间任务结束后接续');
  }
  if(!slots.length)row('待刷新','等待计划信息','保留当前任务进度');
 }
 function paint(x){
  const r=x.review,p=x.publication,a=x.projects,m=x.members,h=x.hours,f=x.instant;
  if(!x.at||!r||!p||!a||!m||!h||!f)throw Error();
  const done=Math.max(0,r.total-r.remaining),waiting=r.added+r.existing;
  const pendingReview=Math.max(0,done-r.linked-r.unregistered-waiting),pendingText=pendingReview?' · 待核查 '+fmt(pendingReview)+' 人':'';
  const expired=x.stale||Date.now()/1000-x.epoch>210;
  const dev=x.device||{};
  if(!expired&&['idle','ready'].includes(x.portal)){
    if(dev.worker===false||dev.firefox===false)x={...x,portal:'offline'};
    else if(dev.page==='login')x={...x,portal:'login'};
    else if(dev.page==='other_group')x={...x,portal:'group'};
  }
  equipment(x,expired);
  const portalMsg={login:'请在 BV 的 Firefox 登录。',verify:'请在 BV 的 Firefox 登录。',group:'请选择北航志愿者联合会，进入正式成员页。',limited:'官网限制访问，采集已暂停。',offline:'采集端长时间没有响应，请检查 BV 会话。',denied:'官网未授权当前操作。',interrupted:'官网连接中断。',network:'官网网络异常。',timeout:'官网响应超时，已保存进度。',slow:'官网登录响应较慢。',stalled:'采集任务超过 15 分钟没有进度，请检查 BV 浏览器。',unknown:'暂时无法确认采集端状态。'}[x.portal];
  const errors={guard:'时长入库校验未通过，已保留断点。',incomplete:'部分明细不完整，时长采集已暂停。',coverage:'名单覆盖人数不足，暂缓入库。',stale:'官网名单已变更，任务暂停。',pending:'正在等待入库确认，请检查发布服务。',rejected:'官网未受理请求，采集暂停。',window:'本轮运行时间已到，已保存进度。',source:'官网未返回所需数据。',failed:'采集任务中断，请检查日志。',error:'任务中断，请检查日志。',not_ready:'官网暂未准备好。',export:'官网导出未完成，请检查导出任务。',partial:'明细返回不完整，已暂停。',identity:'编号核验未通过，已暂停。',timeout:'官网响应超时，已保存进度。',network:'官网网络异常，任务暂停。',interrupted:'采集连接已中断。'};
  const active=x.portal==='ready'&&!expired&&x.task!=='unknown'?x.task:'',daily=active==='daily',proj=active==='projects',review=active==='registration'||active==='repair'||!active&&r.phase==='working'&&!daily&&!proj&&!portalMsg&&!expired;
  let alerts=[];
  if(expired)alerts.push('状态超过 3 分钟未更新，以下为上次记录。');
  else if(portalMsg)alerts.push(portalMsg);
  else if(errors[x.portal])alerts.push(errors[x.portal]);
  if(!expired&&errors[h.phase]&&!daily&&!alerts.includes(errors[h.phase]))alerts.push(errors[h.phase]);
  if(errors[a.phase]&&!proj)alerts.push(a.phase==='guard'?'活动台账未通过入库校验。':'活动台账更新中断，请查看任务状态。');
  if(r.phase==='paused'&&!portalMsg)alerts.push(({identity:'姓名或证件校验多次失败。',operator:'注册复查已手动暂停。',unclear:'有提交未收到明确回执。',limited:'官网限制访问。',challenge:'请在官网完成验证。',snapshot:'缺少可用的成员快照。',group:'请确认联合会正式成员页。',login:'请重新登录。',form:'添加成员表单未通过提交前检查。',dialog:'添加成员窗口未能打开。',lookup:'编号查询失败。',notice:'官网有提示需要处理。'})[r.reason]||'注册复查暂停，请查看官网提示。');
  if(['expired','stalled','unknown'].includes(r.phase)||['fault','ledger','unclear'].includes(r.tick))alerts.push('注册复查进度异常，请检查任务回执。');
  if(p.phase==='error')alerts.push('学生数据发布失败。');
  if(p.web==='error')alerts.push('实验室网页检查未通过，请检查网页服务和本地文件。');
  alertState(x.portal,portalMsg,expired);
  const loginAction=!expired&&['login','verify','group'].includes(x.portal);
  telemetry(x,expired);
  const fresh=x.initial||{};
  const unresolved=waiting+pendingReview;
  put('review-state',expired?'显示上次记录':unresolved?'注册复查 · '+fmt(unresolved)+' 人待核对':'注册复查 · 无待核对');
  if(fresh.error)alerts.push('首次时长查询有 '+fmt(fresh.error)+' 人未完成，请查看任务状态。');
  const count=(i,n)=>fmt(i)+' / '+fmt(n)+' 人', pc=(i,n)=>(i>=n?100:Math.min(99.9,Math.round(i*1000/n)/10))+'%';
  const hTitle=({checking:'正在读取学生名录',exporting:'正在申请成员名单',waiting:'等待官网生成成员名单',reading:'正在比对成员名单',collecting:'正在采集时长明细',publishing:'正在同步时长明细',ok:'时长采集完成'})[h.phase]||'正在核对学生时长';
  const hFail=!!errors[h.phase]||['login','group','limited','denied'].includes(h.phase);
  const hProgress=h.planned>0?count(h.read,h.planned):h.phase==='ok'?fmt(h.updated)+' 人已更新':fmt(h.total)+' 个编号';
  const hLine='已入库 '+fmt(h.updated)+' 人 · 暂缓 '+fmt(h.held)+' 人 · 不公开 '+fmt(h.private)+' 人';
  const hMeta='已比对 '+fmt(h.checked)+' 个编号'+(h.missing?' · 名单未找到 '+fmt(h.missing)+' 人':'');
  const aDone=a.phase==='ok'||a.phase==='submitted'&&a.success&&a.success>=a.started;
  const aLine='新增 '+fmt(a.added)+' 项 · 更新 '+fmt(Math.max(0,a.changed-a.added))+' 项';
  const aTitle=proj?(a.phase==='details'?'核对项目详情':'读取项目列表'):aDone?'已入库':errors[a.phase]?'已暂停':a.phase==='submitted'?'等待入库':a.phase==='unknown'?'待检查':'待运行';
  const rTitle=r.phase==='complete'?'已完成':r.phase==='paused'?'已暂停':r.phase==='stalled'?'进度停滞':review?(x.task==='repair'?'补查编号':'复查中'):daily?'等待时长任务结束':proj?'等待活动任务结束':portalMsg?'等待恢复':r.tick==='nightly'?'夜间暂停':r.tick==='operator'?'已暂停':r.reason==='indexing'?'同步名录中':active==='individual'?'等待时长查询':'等待继续';
  const reviewQueue=!active&&!expired&&!portalMsg&&!errors[x.portal]&&r.remaining>0&&['paused','stalled','running'].includes(r.phase);
  const warning=alerts.length>0||!!fresh.error;
  panel.dataset.state=warning?'warn':'ok';
  const tab=document.getElementById('vm-ops-tab');
  tab.toggleAttribute('data-warn',warning);
  tab.title=warning?alerts[0]:'自动化运行状态';
  frequent=!expired&&(!!active||['working','running'].includes(r.phase)||p.phase==='indexing'||f.pending>0);
  put('time','更新于 '+x.at.slice(5,19)+(frequent?' · 每 15 秒刷新':' · 每分钟刷新'));
  const relevant=loginAction?alerts.filter(v=>v!==portalMsg):alerts;
  by('action').hidden=!relevant.length;put('action',[...new Set(relevant)].join(' '));
  put('health',expired?'状态待更新':warning?'需要关注':active?'正在执行':'等待调度');
  let phase='任务概况',title='等待下一项任务',desc='活动每 6 小时更新，时长每日 02:10 核对。',nums=[],label='',i=0,n=0,unit='人';
  if(daily||hFail&&!active){
    phase='学生时长';title=daily?(h.phase==='collecting'&&h.priority&&h.read>=h.priority?'正在抽查其余学生明细':hTitle):'时长任务暂停';desc=hMeta;
    if(h.planned){i=h.read;n=h.planned;desc='本轮明细 · 剩余 '+fmt(Math.max(0,n-i))+' 人 · 已比对 '+fmt(h.checked)+' 个编号'}
    else if(h.phase==='waiting'){label='已等待 '+fmt(h.waitMinutes)+' 分钟';desc='官网生成名单后自动比对 '+fmt(h.total)+' 个编号。'}
    else{label='共 '+fmt(h.total)+' 个编号';desc='完成名单比对后显示本轮需要采集的明细人数。'}
    nums=['已入库 '+fmt(h.updated)+' 人','暂缓 '+fmt(h.held)+' 人','资料不公开 '+fmt(h.private)+' 人'];
  }else if(proj){
    phase='活动台账';title=aTitle;label='已读取 '+fmt(a.pages)+' 页';unit='项';
    if(a.phase==='details'){i=a.checked;n=a.planned}
    desc='已浏览 '+fmt(a.seen)+' 项活动，核对联合会本级和二级团体项目。';
    nums=['已读页数 '+fmt(a.pages)+' 页','待核对详情 '+fmt(Math.max(0,a.planned-a.checked))+' 项','已提交 '+fmt(a.submitted)+' 项'];
  }else if(review||reviewQueue){
    phase='注册复查';title=review?(x.task==='repair'?'正在补查新成员编号':'正在复查志愿者注册情况'):'注册复查 · '+rTitle;i=done;n=r.total;desc='剩余 '+fmt(r.remaining)+' 人'+pendingText;
    nums=['仍未注册 '+fmt(r.unregistered)+' 人','已绑定 '+fmt(r.linked)+' 人','待核对 '+fmt(unresolved)+' 人'];
    desc='本轮剩余 '+fmt(r.remaining)+' 人'+(r.submitting?' · 正在等官网回复':'')+(p.phase==='indexing'?' · 同步更新索引':'');
  }else if(active==='individual'){title='正在更新单人时长';label=f.pending?'查询及排队 '+fmt(f.pending)+' 人':'正在核对查询结果'}
  else if(portalMsg||errors[x.portal]){title='自动采集暂停';desc=portalMsg||errors[x.portal]}
  else if(h.phase==='ok'){label='时长已更新 '+fmt(h.updated)+' 人';nums=['最近完成 '+date(h.completed)]}
  if(!active&&['paused','stalled'].includes(r.phase)&&!portalMsg){
    phase='注册复查';title='注册复查已暂停';desc='已保存本轮进度';i=done;n=r.total;
  }
  if(loginAction){phase='志愿北京 · 等待验证';title=x.portal==='group'?'请选择北航志愿者联合会':'需要登录';desc='请打开实验室 BV 桌面的 Firefox，完成官网验证后进入联合会正式成员页。';if(h.planned&&h.phase!=='ok'){label='上次处理 '+hProgress;i=0;n=0}}
  if(!active&&!portalMsg&&!expired&&!errors[x.portal]&&p.phase==='indexing'&&r.remaining&&r.phase!=='paused'){
    phase='数据发布';title='正在更新平台索引';desc='正在将最新数据同步到看板，下方为已保存的注册复查进度。';i=done;n=r.total;
  }
  if(review&&active==='registration'&&r.submitting){desc='正在等待官网回复 · 剩余 '+fmt(r.remaining)+' 人'}
  else if(review&&active==='registration'&&waiting){title='正在查询新成员编号';desc='待查编号 '+fmt(waiting)+' 人 · 剩余 '+fmt(r.remaining)+' 人'}
  if(active==='individual'){desc='正在获取该生的最新服务记录';nums=['首次更新完成 '+fmt(fresh.complete)+' 人','待复核 '+fmt(fresh.incomplete)+' 人','查询异常 '+fmt(fresh.error)+' 人']}
  if(!active&&!expired&&!portalMsg&&!errors[x.portal]&&p.phase!=='indexing'&&x.plan?.queue?.[0]==='individual'){
    phase='单人时长';title='等待查询单人时长';label='正在排队 '+fmt(f.pending)+' 人';i=n=0;nums=[];desc='将优先处理学生明细查询。';
  }
  if(expired){title='等待服务器更新';phase='上次记录';desc='当前进度以最后一次上报为准。'}
  put('phase',phase);put('summary',title);
  put('count',n?(phase==='数据发布'?'复查  ':'')+fmt(i)+' / '+fmt(n)+' '+unit:label);by('progress').setAttribute('aria-label',phase==='数据发布'?'注册复查进度':phase+'进度');put('left',n?pc(i,n):'');
  by('progress').hidden=!n;by('progress').max=n||1;by('progress').value=i;
  put('description',desc);by('numbers').hidden=!nums.length;
  by('numbers').replaceChildren(...nums.map(text=>{const part=node('span',''),k=text.indexOf(' ');part.append(node('small',text.slice(0,k)),node('strong',text.slice(k+1)));return part}));
  upcoming(x,expired,active,!!portalMsg||!!errors[x.portal]);
  const card=(title,state,total,line,last,warn=false)=>{
   const box=node('article',''),head=node('div','');if(warn)box.dataset.warn='';
   head.append(node('strong',title),node('span',state));box.append(head,node('b',total),node('p',line),node('p',last));return box;
  };
  const cards=[
   card('学生时长',daily?hTitle:hFail?'已暂停':h.phase==='ok'?'已完成':'待运行',hProgress,'比对 '+fmt(h.checked)+' 人 · 更新 '+fmt(h.updated)+' 人',(h.phase==='ok'?'完成于 ':'最近进度 ')+date(h.at),hFail),
   card('活动台账',aTitle,'已读 '+fmt(a.seen)+' 项',aDone?aLine:'已提交 '+fmt(a.submitted)+' 项',aDone?'完成于 '+date(a.success||a.at):'最近进度 '+date(a.at),!!errors[a.phase]),
   card('注册复查',rTitle,count(done,r.total),'剩余 '+fmt(r.remaining)+' 人 · 最近进度 '+date(r.at),'未注册 '+fmt(r.unregistered)+' 人 · 已绑定 '+fmt(r.linked)+' 人'+pendingText,r.phase==='paused'||r.phase==='stalled'||pendingReview>0),
   card('团体成员','随名单更新',fmt(m.total)+' 名成员','新增 '+fmt(m.new)+' 人 · 已核实 '+fmt(m.verifiedMembers)+' 人','名单生成 '+date(m.exportTime)),
   null,
   card('平台发布',p.phase==='indexing'?'更新索引中':p.phase==='error'?'发布异常':['current','ready'].includes(p.phase)?'索引已就绪':'待确认',p.web==='error'?'网页检查异常':p.web==='ok'?'实验室网页正常':'网页待检查','网页最近检查通过 '+date(p.web==='ok'?p.webAt:p.lastWeb),p.done?'复查结果同步于 '+date(p.at):'等待本轮注册复查结果',p.web==='error'||p.phase==='error')
  ];
  const first=fmt(fresh.complete)+' / '+fmt(fresh.total)+' 人';
  const line=fresh.total?'等待查询 '+fmt(fresh.waiting)+' 人 · 待复核 '+fmt(fresh.incomplete)+' 人':'编号入库后自动查询';
  const init=card('新成员首次查时长',fresh.error?'有异常':fresh.waiting||fresh.incomplete?'核对中':fresh.total?'已完成':'等待入库',fresh.total?first:'暂无任务',line,'不公开 '+fmt(fresh.private)+' 人 · 查询异常 '+fmt(fresh.error)+' 人',!!fresh.error);
  if(fresh.total&&!fresh.waiting&&!fresh.incomplete&&!fresh.error)init.dataset.ok='';
  cards[4]=init;
  cards[2].append(node('p','待查编号 '+fmt(waiting)+' 人 · 未收到回复 '+fmt(r.unknown)+' 人'));
  cards[0].append(node('p','暂缓 '+fmt(h.held)+' 人 · 不公开 '+fmt(h.private)+' 人 · 单人排队 '+fmt(f.pending)+' 人'));
  cards[3].append(node('p','名单未找到 '+fmt(h.missing)+' 人'));
  cards[1].append(node('p','每 6 小时更新'+(a.pages?' · 已读 '+fmt(a.pages)+' 页':'')));
  cards[3].append(node('p','比对时已关联 '+fmt(m.bound)+' 个编号'));
  cards[5].append(node('p','已处理 '+fmt(p.done)+' 条复查回执'));
  if(fresh.total){
   const bar=node('progress','');bar.max=fresh.total;bar.value=fresh.complete||0;bar.setAttribute('aria-label','首次时长查询进度');init.append(bar);
  }
  if(a.planned&&proj&&a.phase==='details'){
    const bar=node('progress','');bar.max=a.planned;bar.value=a.checked||0;bar.setAttribute('aria-label','项目核对进度');cards[1].append(bar);
  }
  const liveIndex=proj?1:daily?0:review?2:p.phase==='indexing'?5:-1;
  if(liveIndex>=0)cards[liveIndex].dataset.active='';
  if(aDone)cards[1].dataset.ok='';
  if(h.phase==='ok'&&!daily)cards[0].dataset.ok='';

  if(p.web==='ok'&&p.phase!=='error')cards[5].dataset.ok='';
  if(r.phase==='complete'&&!pendingReview)cards[2].dataset.ok='';
  for(const [idx,val,max] of [[0,h.read,h.planned],[2,done,r.total]]){
    if(max){let bar=node('progress','');bar.max=max;bar.value=val||0;bar.setAttribute('aria-label',idx?'注册复查进度':'时长明细进度');cards[idx].append(bar)}
  }
  const symbols=[
   'M12 3a9 9 0 1 0 .1 0M12 7v5l3 2',
   'M4 6h16v14H4zM8 3v5m8-5v5M4 11h16m-11 4 2 2 4-4',
   'M10 3a4 4 0 1 0 .1 0M3 20v-2a6 5 0 0 1 7-5m3 4 3 3 6-7',
   'M9 3a4 4 0 1 0 .1 0M2 20v-2a7 5 0 0 1 14 0v2M16 4a4 4 0 0 1 0 7m2 3q4 1 4 6',
   'M9 3a4 4 0 1 0 .1 0M2 20v-2a7 5 0 0 1 8-5m7-2a5 5 0 1 0 .1 0M17 14v2l2 1',
   'M6 18a5 5 0 0 1 0-10A7 7 0 0 1 19 9a5 5 0 0 1 0 9M12 21V11m-4 4 4-4 4 4'];
  cards.forEach((c,i)=>{
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    for(const [a,v] of Object.entries({d:symbols[i],stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round',fill:'none'}))path.setAttribute(a,v);
    svg.append(path);c.querySelector('strong').prepend(svg);
  });
  if(expired)for(const c of cards){
    delete c.dataset.active;delete c.dataset.ok;c.querySelector('span').textContent='上次记录';
  }
  by('grid').replaceChildren(...[2,4,0,1,3,5].map(i=>cards[i]));
 }
 async function refresh(){
  if(busy||document.hidden)return;
  busy=true;check.disabled=true;by('update').disabled=true;
  try{paint(await readOps());last=Date.now()}
  catch{old=true;equipment(latest||{},true);upcoming(latest||{},true);alertState('',null,true);put('health','连接失败');put('phase','读取失败');by('progress').hidden=true;put('left','');put('count','');put('description','上次任务数据已保留');put('next','联网后自动重新读取');by('numbers').hidden=true;document.getElementById('vm-ops-tab').setAttribute('data-warn','');panel.dataset.state='warn';put('summary','状态暂不可用');by('action').hidden=false;put('action','无法读取最新记录，稍后将自动重试。');put('time','连接失败 · 下方为上次记录');put('span','上次记录');put('review-state','上次记录');for(const c of by('grid').children){delete c.dataset.active;delete c.dataset.ok;c.querySelector('span').textContent='上次记录'}}
  finally{busy=false;check.disabled=false;by('update').disabled=false}
 }
 by('update').onclick=refresh;
 panel.addEventListener('ops-show',()=>{if(Date.now()-last>15000)refresh()});
 const visible=()=>document.getElementById('vm-content').getClientRects().length>0&&!document.hidden;
 const tick=()=>{if(visible()&&Date.now()-last>=(frequent&&!panel.hidden?13000:56000))refresh()};
 const resume=()=>{if(visible()&&!panel.hidden&&Date.now()-last>3000)refresh();else tick()};
 document.addEventListener('visibilitychange',resume);
 window.addEventListener('online',()=>{if(visible())refresh()});
 new IntersectionObserver(entries=>{if(entries.some(v=>v.isIntersecting))tick()}).observe(panel);
 setInterval(tick,15000);
 setTimeout(tick,1500);
}
