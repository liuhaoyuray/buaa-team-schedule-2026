import {reviewMatch,resolveFinding} from './review-model.mjs?v=1';
import {activityResolver,onCampus,linkReason,linkGrade} from './activity-scope.mjs?v=3';
import {dashboardClient} from './server-client.mjs?v=4';
import {chinaDate, dayKey, sharedRecord, recordRange, defaultMonitorLimits, ageFromSchoolBirthDate} from './shared-model.mjs?v=4';
import {decryptMonitorData, monitorDataBytes, monitorDataKey, readMonitorData} from './access.mjs?v=2';
import {readMonitorStudentBlock, recordBlockKey} from './record-files.mjs?v=1';
import {createPrivateDirectory,privateStudentFields} from '../students/private-directory.mjs?v=2';
import {departmentText} from '../students/directory-model.mjs?v=6';
import {validateRoster} from '../students/model.mjs';
import {buildMonitorDirectory,summarizeMonitorStudents} from './directory.mjs?v=5';
import {yearlyFindingsEntry} from './findings-model.mjs?v=1';
import {officialActivityPath,projectActivityId,projectCatalogFile} from './project-catalog.mjs?v=4';

const root = document.getElementById('volunteer-monitorView');
if (root) init(root);

function init(root) {
  const get = name => root.querySelector('#vm-' + name);
  const service=document.documentElement.dataset.vmApi==='1'?dashboardClient(get):null;
  let privateOpen=false;
  function progress(stage,text) {
    get('loader').hidden=false;
    get('step').textContent=text;
    get('progress').hidden=false;
    get('progress').value=stage;
    get('progress').setAttribute('aria-valuetext',text);
  }
  const format = new Intl.NumberFormat('zh-CN', {maximumFractionDigits:3});
  const stamp = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const yearNow = Number(chinaDate().slice(0,4));
  const limitKey = 'buaa:volunteer-monitor:limits';
  const validLimit = value => Number.isFinite(value) && value>=0;
  let limits = {...defaultMonitorLimits};
  try {
    const saved = JSON.parse(localStorage.getItem(limitKey));
    if (validLimit(saved?.activity) && validLimit(saved?.day)) limits = saved;
  } catch {}
  for (const kind of ['activity','day']) get(kind+'-limit').value = limits[kind];
  const averageFormat = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
  const limitFormat = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:20});
  let view = 'students', page = 0, directoryData, accessKey;
  let students = [], byVolunteer = new Map(), cachedRange = '', cache, worker, requestId = 0, findingError = '';
  const findingsCache = new Map();
  let student, activeMember, studentPage = 0, studentRequest = 0;
  const schoolDirectoryUrl = new URL('../students/index.html',import.meta.url);
  const privateDirectory = createPrivateDirectory(schoolDirectoryUrl);
  const schoolAgeDirectory = createPrivateDirectory(schoolDirectoryUrl);
  let schoolAgeReady, dashboardRequest, graduateProfilesRequest;
  let annualController, annualModule;
  let projectRequest = 0, projectCatalogRequest, projectTrigger;
  const gender = value=>({1:'男',2:'女',3:'未知'}[value] || value);
  const detailFiles = new Map();
  const detailPageSize = 25;
  const sum = records => records.reduce((hours,row)=>hours+row.hours,0);
  const time = value => Number.isFinite(Date.parse(value)) ? stamp.format(new Date(value)) : '—';

  function node(tag, text, css) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (css) el.className = css;
    return el;
  }
  function td(row, value, missing = '—') {
    const cell = node('td');
    if (value instanceof Node) cell.append(value);
    else cell.textContent = value == null || value === '' ? missing : value;
    row.append(cell);
    return cell;
  }
  function setYear(year) {
    get('start').value = year + '-01-01';
    get('end').value = year + '-12-31';
  }
  function linkLabel(link){
    const grade=linkGrade(link);
    if(grade==='uncertain')return link.rule==='G'?'不确定':'存疑';
    return grade==='inferred'?'推定':'';
  }
  function unitText(link){
    return link?.candidates?.join(' ／ ')||link?.organization||'';
  }
  const verdicts=['待核查','核实无误','需更正','已更正'];
  const checkFilter=get('verdict');
  for(const name of verdicts)get('decision').add(new Option(name,name));
  let saving=false;
  function editReview(review){
    const form=get('resolution');
    form.hidden=!review;
    if(!review)return;
    get('decision').value=review.verdict;
    get('remark').value=review.note;
    get('save-msg').textContent=review.changed?'上次更新 '+stamp.format(new Date(review.changed*1000)):'';
    form.onsubmit=async event=>{
      event.preventDefault();
      if(saving)return;
      saving=true;
      get('inspect-close').disabled=get('save').disabled=true;
      get('save-msg').textContent='正在保存…';
      try{
        const verdict=get('decision').value;
        await service.post('review',{...review,verdict,note:get('remark').value.trim()},undefined,false);
        get('inspect').close();
        get('case-notice').textContent='已保存为「'+verdict+'」';
        render();
      }catch(err){get('save-msg').textContent=err.message;}
      finally{saving=false;get('inspect-close').disabled=get('save').disabled=false;}
    };
  }
  get('inspect').addEventListener('cancel',e=>{if(saving)e.preventDefault();});
  function workload(data){
    const panel=get('progress-panel');
    panel.hidden=!data;
    if(!data)return;
    const schools=new Map(), counts=Object.fromEntries(verdicts.map(v=>[v,0]));
    let all=0;
    for(const [college,result,n] of data){
      counts[result]+=n;
      all+=n;
      const school=schools.get(college)||{college,total:0,todo:0,fix:0};
      school.total+=n;
      if(result===verdicts[0])school.todo+=n;
      if(result===verdicts[2])school.fix+=n;
      schools.set(college,school);
    }
    const done=counts['核实无误']+counts['已更正'];
    get('done').textContent='已办结 '+format.format(done)+' / '+format.format(all);
    get('done-meter').max=all||1;
    get('done-meter').value=done;
    get('case-filters').replaceChildren(...['',...verdicts].map(v=>{
      const btn=node('button',v||'全部');btn.type='button';
      btn.append(node('b',format.format(v?counts[v]:all)));
      btn.setAttribute('aria-pressed',String(checkFilter.value===v));
      btn.onclick=()=>{checkFilter.value=v;page=0;render();};
      return btn;
    }));
    const sorted=[...schools.values()].sort((a,b)=>b.todo+b.fix-a.todo-a.fix||b.total-a.total);
    const rank=get('by-school');
    rank.hidden=!!get('college').value||!sorted.length;
    get('rank').replaceChildren(...sorted.map(s=>{
      const btn=node('button');btn.type='button';
      const bar=node('meter');bar.min=0;bar.max=sorted[0].todo+sorted[0].fix||1;bar.value=s.todo+s.fix;
      bar.setAttribute('aria-label','未办结 '+bar.value+' 条');
      btn.append(node('strong',s.college),bar,node('span',s.todo+' 待核查 · '+s.fix+' 需更正'),node('b',s.total+' 条 ›'));
      btn.onclick=()=>{get('college').value=s.college;checkFilter.value='';rank.open=false;page=0;render();};
      return btn;
    }));
  }
  get('clear-all').onclick=()=>{
    for(const id of ['college','search','finding-area','finding-org','verdict'])get(id).value='';
    get('by-school').open=false;
    changeScope();
  };
  let inspection=0;
  function recordsDetails(item) {
    const button=node('button',format.format(item.records.length)+' 条明细','vm-review-link');
    button.type='button';
    button.setAttribute('aria-haspopup','dialog');
    button.onclick=()=>inspect(item);
    return button;
  }
  async function inspect({member,records,label,hours,review}){
    editReview(review);
    const sequence=++inspection;
    const activity=view==='activity', limit=limits[view];
    const kind=activity?'活动累计':'单日累计';
    const dialog=get('inspect');
    get('inspect-person').textContent=[member.name,member.student.id,member.student.college].filter(Boolean).join('　');
    get('inspect-title').textContent=label;
    const gap=hours-limit;
    get('inspect-summary').replaceChildren(...[[kind,hours],['核查阈值',limit],['超出时长',gap]].map(([text,value])=>{
      const cell=node('div');
      cell.append(node('dt',text),node('dd',format.format(value)+' 小时'));
      return cell;
    }));
    const rows=[...records].sort((a,b)=>activity?b.date.localeCompare(a.date)||b.hours-a.hours:b.hours-a.hours);
    const dates=new Set(rows.map(r=>r.date));
    const chart=get('inspect-chart'),list=get('inspect-list');
    const days=[...dates].sort();
    if(days.length>1&&days[0].slice(0,4)===days.at(-1).slice(0,4))days[days.length-1]=days.at(-1).slice(5);
    get('inspect-range').textContent=activity?days[0]+(days.length>1?' 至 '+days.at(-1):'')+'　·　'+days.length+' 个服务日':'按时长从高到低排列';
    get('inspect-size').textContent=rows.length+' 条记录';
    list.replaceChildren();
    list.scrollTop=0;
    chart.replaceChildren();
    const track=node('div',null,'vm-review-track');
    const over=node('i');
    over.style.width=Math.max(0,Math.min(100,gap/hours*100))+'%';
    track.append(over);chart.append(track);
    chart.setAttribute('aria-label','阈值内 '+format.format(limit)+' 小时，超出 '+format.format(gap)+' 小时');
    dialog.showModal();
    get('inspect-close').focus();
    const max=rows.reduce((m,r)=>Math.max(m,r.hours),0)||1;
    const paint=ready=>{
      const frag=document.createDocumentFragment();
      const common=get('inspect-common');
      common.replaceChildren();
      const same=ready&&activity&&rows.length>1&&rows.every(r=>JSON.stringify(r.project)===JSON.stringify(rows[0].project));
      for(const record of rows){
        const el=node('li'),left=node('div'),right=node('div',null,'vm-review-hours');
        const title=node('div',null,'vm-review-name');
        if(activity)title.append(record.date);
        else title.append(activityTitle(record)||'未提供活动名称');
        const info=node('div',null,'vm-review-info');
        const link=record.project,badge=linkLabel(link);
        if(ready&&(!same||record===rows[0])){
          info.append(node('span',onCampus(link)?'校内':'校外',onCampus(link)?'vm-inside':'vm-outside'));
          if(activity&&link?.id)info.append(activityTitle({...record,name:link.organization}));
          else if(unitText(link))info.append(node('span',unitText(link)));
          if(badge)info.append(node('small',badge,link.method==='uncertain'?'vm-doubt':'vm-inferred'));
          info.title=linkReason(link);
          if(badge)info.append(node('small',info.title,'vm-review-reason'));
        }
        if(ready&&(areaFilter.value||orgFilter.value)&&!same){
          const match=reviewMatch(link,activeScope());
          info.append(node('small',match?'符合筛选':'关联明细',match?'vm-match':'vm-related'));
        }
        left.append(title);
        if(info.childNodes.length)(same?common:left).append(info);
        const meter=node('div',null,'vm-review-meter'),fill=node('i');
        fill.style.width=record.hours/max*100+'%';meter.append(fill);
        right.append(node('strong',format.format(record.hours)+' 小时'),meter);
        el.append(left,right);frag.append(el);
      }
      list.replaceChildren(frag);
      get('inspect-status').textContent=ready?'':'正在读取活动归属…';
    };
    paint(!!service);
    if(!service){
      try{
        const catalog=await readProjects();
        if(sequence!==inspection||!dialog.open)return;
        for(const row of rows)row.project=catalog.resolve(row.activityId,row.name,row.date,row.hours,member.uid);
        paint(true);
      }catch{
        if(sequence===inspection)get('inspect-status').textContent='台账暂不可用，以下展示原始明细。';
      }
    }
  }
  function profileFields(container,fields) {
    container.replaceChildren(...fields.map(([label,value])=>{
      const item = node('div');
      const field = node('dd');
      if (value instanceof Node) field.append(value);
      else field.textContent = value ?? '';
      item.append(node('dt',label),field);
      return item;
    }));
  }

  function renderAge(field,birthDate) {
    const age = ageFromSchoolBirthDate(birthDate);
    field.textContent = age===null ? '—' : format.format(age)+' 岁';
  }

  async function showSchoolAge(member,request,field) {
    try {
      if (!await schoolAgeReady || request!==studentRequest) return;
      const values = await schoolAgeDirectory.forStudent(member.student.id);
      if (request===studentRequest) renderAge(field,values?.[1]);
    } catch {}
  }

  async function showPrivate(member,request,password) {
    const section = get('private');
    const fields = get('private-fields');
    const form = get('private-form');
    const status = get('private-status');
    fields.replaceChildren();
    fields.hidden = true;
    section.hidden = false;
    form.hidden = service ? privateOpen : privateDirectory.unlocked;
    status.textContent = '';
    if (!form.hidden && !password) return;
    const id = member.student.id;
    try {
      const values = service ? await service.post('private',{id,password}) : await privateDirectory.forStudent(id);
      if(service) privateOpen=true;
      if (request!==studentRequest || !get('student').open) return;
      form.hidden=true;
      if (!values?.length) {
        status.textContent = '在校名录暂未找到该学号的敏感资料。';
        return;
      }
      profileFields(fields,privateStudentFields(values));
      renderAge(get('school-age'),values[1]);
      fields.hidden = false;
    } catch (error) {
      if (request===studentRequest) status.textContent = service?error.message:'暂时无法读取敏感资料。';
    }
  }
  function readProjects() {
    if (!projectCatalogRequest || Date.now()-projectCatalogRequest.at>60000) {
      const pending = readMonitorData(import.meta.url,projectCatalogFile,accessKey,{
        cache:'no-cache',priority:'high',signal:AbortSignal.timeout(90000),
      }).then(catalog=>{
        if (catalog.version!==1 || !Array.isArray(catalog.projects)) throw Error('活动台账格式异常。');
        const map=new Map(catalog.projects.map(row=>[row.id,row]));
        map.resolve=activityResolver(catalog.projects,catalog.reviews);
        return map;
      });
      projectCatalogRequest = {pending,at:Date.now()};
    }
    return projectCatalogRequest.pending;
  }

  async function annualProjectsFor(year,summary){
    if(service)return service.post('annual',{projects:year});
    const catalog=await readProjects();
    const values=new Map((summary.projectYears?.[year]||[]).map(([id,...metrics])=>[id,metrics]));
    const list=[];
    for(const p of catalog.values()){
      const data=values.get(p.id);
      if(year!=='all'&&!data && !(p.serviceStart?.slice(0,4)<=year && p.serviceEnd?.slice(0,4)>=year))continue;
      list.push([p.id,p.name,p.organization,p.scope,p.status,p.serviceStart,p.serviceEnd,...(data||[])]);
    }
    return list;
  }
  function activityTitle(record){
    const link=record.project;
    const id=projectActivityId(link?.id || record.activityId);
    if(!id)return record.name;
    const button=node('button',record.name||'查看活动详情','campus-name-link');
    button.type='button';
    button.setAttribute('aria-haspopup','dialog');
    button.addEventListener('click',()=>showProject({activityId:id,name:record.name,method:link?.method,link},button));
    return button;
  }
  function hideProject() {
    get('project-dialog').close();
    projectRequest++;
    get('project-detail').hidden = true;
    projectTrigger = null;
  }

  async function showProject(record,button) {
    const id = projectActivityId(record.activityId);
    if (!id) return;
    const request = ++projectRequest;
    projectTrigger = button;
    get('project-title').textContent = record.name || '活动详情';
    get('project-fields').replaceChildren();
    get('project-description').textContent = '';
    get('project-original').hidden = true;
    get('project-status').textContent = '正在读取活动台账…';
    get('project-detail').hidden = false;
    get('project-dialog').showModal();
    get('project-title').focus();
    try {
      const project = service ? await service.post('project',{id}) : (await readProjects()).get(id);
      if (request!==projectRequest) return;
      if (!project) {
        get('project-status').textContent = '这项活动的编号已核实，台账中暂未找到详情。';
        return;
      }
      get('project-status').textContent = record.method&&record.method!=='id'?linkReason(record.link)+(linkGrade(record.link)==='inferred'?'。此项目为推定结果。':'。'):'';
      get('project-title').textContent = project.name;
      profileFields(get('project-fields'),[
        ['活动 ID',project.id],['立项单位',project.organization],['状态',project.status],
        ['活动开始时间',project.serviceStart],['活动结束时间',project.serviceEnd],
        ['服务日期',project.serviceTime?.includes('、')||!project.serviceStart ? project.serviceTime:''],
        ['报名开始时间',project.registrationStart],['报名结束时间',project.registrationEnd],
        ['项目',project.projectName],['子项目',project.subprojectName],['地点',project.location || project.region],
        ['服务类别',project.category],['服务对象',project.beneficiaries],
      ].filter(([,value])=>value));
      get('project-description').textContent = project.description || '';
      get('project-original').href = 'https://www.bv2008.cn'+officialActivityPath+id;
      get('project-original').hidden = false;
    } catch {
      if (request!==projectRequest) return;
      projectCatalogRequest = null;
      get('project-status').textContent = '活动台账暂不可用，请稍后重新打开。';
    }
  }

  function renderStudent() {
    if (!student) return;
    const year = get('student-year').value;
    const pool = year ? student.records.filter(row=>row.normalizedDate.startsWith(year+'-')) : student.records;
    const filter=get('student-scope');
    const ready=service||student.scopeReady;
    filter.disabled=!ready||!student.records.length;
    const records=!ready||!filter.value?pool:pool.filter(({project:p})=>{
      if(filter.value==='uncertain')return p?.method==='uncertain';
      if(filter.value==='inferred')return linkGrade(p)==='inferred';
      if(filter.value==='matched')return ['verified','matched'].includes(linkGrade(p));
      return onCampus(p)===(filter.value==='inside');
    });
    const inside=sum(pool.filter(r=>onCampus(r.project)));
    get('student-split').textContent=!pool.length?'':ready?
      '所选年份　校内 '+format.format(inside)+' 小时　·　校外 '+format.format(sum(pool)-inside)+' 小时　｜　按联合会本级和二级团体台账划分，含存疑候选。':
      student.scopeError?'台账加载失败，暂不判定校内外。':'正在读取立项单位…';
    studentPage = Math.max(0,Math.min(studentPage,Math.ceil(records.length/detailPageSize)-1));
    get('student-total').textContent = student.uid ? format.format(sum(records)) + ' 小时 · ' + format.format(records.length) + ' 条' : '';
    get('student-year').disabled = !student.records.length;
    get('student-rows').replaceChildren(...records.slice(studentPage*detailPageSize,(studentPage+1)*detailPageSize).map(record=>{
      const row = node('tr');
      td(row,record.date);
      td(row,activityTitle(record));
      const link=record.project;
      const unit=td(row,unitText(link),'—');
      const label=linkLabel(link);
      if(link)unit.title=linkReason(link);
      if(label){
        const badge=node('small',label,link.method==='uncertain'?'vm-doubt':'vm-inferred');
        badge.title=linkReason(link);
        unit.append(badge);
        if(link.method==='uncertain')unit.append(node('small',linkReason(link),'vm-candidate'));
      }
      const tag=node('span',ready?(onCampus(link)?'校内':'校外'):'—',ready?(onCampus(link)?'vm-inside':'vm-outside'):'');
      if(ready)tag.title=linkReason(link);
      td(row,tag);
      td(row,format.format(record.hours));td(row,record.notes);
      return row;
    }));
    get('student-empty').hidden = records.length > 0;
    get('student-count').textContent = records.length ? '第 '+(studentPage+1)+' / '+Math.ceil(records.length/detailPageSize)+' 页' : '';
    get('student-prev').disabled = studentPage === 0;
    get('student-next').disabled = (studentPage+1)*detailPageSize >= records.length;
  }
  async function readStudentRecords(member) {
    const file = directoryData.chunks[member.uid[0]];
    if (!file) throw Error('个人明细暂不可用，请重新打开。');
    const blocks = directoryData.recordBlocks?.[file];
    const cacheKey = blocks ? file+'/'+recordBlockKey(member.uid) : file;
    let pending = detailFiles.get(cacheKey);
    if (!pending) {
      pending = readMonitorStudentBlock(import.meta.url,file,accessKey,blocks,member.uid)
        .then(rows=>new Map(rows)).catch(error=>{detailFiles.delete(cacheKey);throw error;});
      detailFiles.set(cacheKey,pending);
    }
    const records = (await pending).get(member.uid);
    if (!records) throw Error('个人明细暂不可用，请重新打开。');
    return records.map(raw=>{
      const record = sharedRecord(raw);
      return {...record,normalizedDate:dayKey(record.date)};
    });
  }
  async function openStudent(member) {
    const request = ++studentRequest;
    hideProject();
    activeMember = member;
    student = null;
    studentPage = 0;
    get('student-name').textContent = member.name;
    const profile = member.profile;
    const info = member.info || {};
    const school = member.student;
    profileFields(get('student-fields'),[
      ['志愿者编号',member.volunteerLabel],['明细采集时间',info.checkedAt && time(info.checkedAt)],
      ...(!profile.sex && info.gender ? [['志愿北京性别',gender(info.gender)]] : []),
    ]);
    const schoolAge = node('span','—');
    schoolAge.id = 'vm-school-age';
    const schoolFields = [
      ['学号',school.id],['系号',departmentText(profile.code)],['学院／书院',school.college],
      ['培养层次',profile.stage],['入学年级',profile.year && profile.year+'级'],
      ['专业',profile.major],['性别',profile.sex],['年龄',schoolAge],['学习方式',profile.mode],
    ];
    profileFields(get('school-fields'),schoolFields);
    get('student-year').replaceChildren(new Option('全部年份',''));
    get('student-rows').replaceChildren();
    get('student-scope').value='';
    get('student-scope').disabled=true;
    get('student-split').textContent='';
    get('student-empty').hidden = true;
    get('student-count').textContent = '';
    get('student-total').textContent = member.uid && member.count!==0 ? '正在加载个人明细…' : '';
    get('student-year').disabled = true;
    get('student-prev').disabled = get('student-next').disabled = true;
    const dialog = get('student');
    if (!dialog.open) dialog.showModal();
    if (!service && (profile.stage==='硕士生' || profile.stage==='博士生')) {
      void showGraduateProfile(school.id,schoolFields,request);
    }
    if(!service) void showSchoolAge(member,request,schoolAge);
    void showPrivate(member,request);
    if (!service && (!member.uid || member.count===0)) {
      student = {...member,records:[]};
      renderStudent();
      return;
    }
    try {
      const result=service?await service.post('student',{id:school.id}):null;
      const records = result ? result.records.map((raw,i)=>({...sharedRecord(raw),normalizedDate:dayKey(raw[1]),project:result.links?.[i]})) : await readStudentRecords(member);
      if(result && request===studentRequest){
        if(result.age!=null)schoolAge.textContent=result.age+' 岁';
        if(profile.stage==='硕士生'||profile.stage==='博士生')graduateFields(schoolFields,result.graduate);
      }
      if (request !== studentRequest) return;
      records.sort((a,b)=>b.normalizedDate.localeCompare(a.normalizedDate));
      student = {...member,records};
      if(!service)void readProjects().then(map=>{
        if(request!==studentRequest)return;
        for(const row of records)row.project=map.resolve(row.activityId,row.name,row.normalizedDate,row.hours,member.uid);
        student.scopeReady=true;
        renderStudent();
      }).catch(()=>{if(request===studentRequest){student.scopeError=true;renderStudent();}});
      const years = [...new Set(records.map(row=>row.normalizedDate.slice(0,4)).filter(Boolean))].sort((a,b)=>b.localeCompare(a));
      get('student-year').replaceChildren(new Option('全部年份',''),...years.map(year=>new Option(year+' 年',year)));
      renderStudent();
    } catch (error) {
      if (request === studentRequest) get('student-total').textContent = error.message;
    }
  }
  function studentCells(row, member) {
    const button = node('button',member.name,'vm-name campus-name-link');
    button.type = 'button';
    button.setAttribute('aria-haspopup','dialog');
    button.addEventListener('click',()=>openStudent(member));
    td(row,button).className = 'campus-name-column';
    td(row,member.student.id).className = 'campus-numeric';
  }
  let staticCatalog,loadingCatalog=false,catalogError=false;
  let reviewSet,exporting=false;
  const areaFilter=get('finding-area'),orgFilter=get('finding-org');
  const activeScope=()=>({area:areaFilter.value,org:orgFilter.value});
  function showUnits(units){
    const value=orgFilter.value;
    orgFilter.options.length=2;
    for(const name of units)orgFilter.add(new Option(name,name));
    orgFilter.value=value;
  }
  function prepareUnits(){
    if(service||staticCatalog||loadingCatalog||catalogError)return;
    loadingCatalog=true;
    orgFilter.disabled=true;
    readProjects().then(map=>{
      staticCatalog=map;
      showUnits([...new Set([...map.values()].map(p=>p.organization))].sort((a,b)=>a.localeCompare(b,'zh-CN')));
    }).catch(()=>{catalogError=true;projectCatalogRequest=null;}).finally(()=>{
      loadingCatalog=false;
      orgFilter.disabled=areaFilter.value==='outside';
      if(view==='activity'||view==='day')render();
    });
  }
  function enableDownloads(){
    for(const name of ['export','split-export','feedback'])get(name).disabled=exporting||!reviewSet;
  }
  get('feedback').hidden=!service;
  get('feedback').onclick=()=>get('returned').click();
  get('returned').onchange=async event=>{
    const files=Array.from(event.target.files);event.target.value='';
    if(exporting||!reviewSet||!files.length)return;
    const ref=reviewSet,dialog=get('verify'),message=get('verify-msg'),commit=get('confirm-import');
    const cancel=get('cancel-import'),lines=get('verify-lines'),title=get('verify-summary');
    let worker,writing=false,closed=false;
    const abort=new AbortController();
    exporting=true;enableDownloads();
    title.textContent='正在读取 '+files.length+' 份反馈表…';
    commit.disabled=true;commit.textContent='确认更新';message.textContent='';lines.replaceChildren();
    cancel.onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(writing)e.preventDefault();};
    dialog.onclose=()=>{
      closed=true;abort.abort();worker?.terminate();
      exporting=false;enableDownloads();
      lines.replaceChildren();commit.onclick=null;
    };
    dialog.showModal();
    try{
      const rows=await new Promise((ok,fail)=>{
        worker=new Worker(new URL('feedback-worker.mjs?v=1',import.meta.url),{type:'module'});
        worker.onmessage=e=>ok(e.data);
        worker.onerror=()=>fail(Error('表格读取失败，请检查文件或刷新重试。'));
        abort.signal.addEventListener('abort',()=>fail(Error('已取消')),{once:true});
        worker.postMessage(files);
      });
      worker.terminate();
      const live=new Map(),dup=new Map();
      for(const {fields:f} of rows)if(f?.[14])dup.set(f[14],(dup.get(f[14])||0)+1);
      for(let n=0,index=0;dup.size&&n<ref.total;index++){
        title.textContent='正在核对当前筛选范围内的异常…';
        const result=await service.post('list',{...ref.query,page:index,reviewExport:true,feedback:true,snapshot:ref.snapshot},abort.signal,false);
        if(closed)return;
        if(result.total!==ref.total||result.snapshot!==ref.snapshot||!result.items.length||result.page!==index)throw Error('筛选结果已更新，请刷新再试。');
        for(const item of result.items)if(dup.has(item.review.marker))live.set(item.review.marker,item);
        n+=result.items.length;
      }
      const changes=[],skips=[],preview=[];
      let unchanged=0;
      for(const {ref:line,fields:f,issue} of rows){
        if(issue){skips.push(issue);continue;}
        const m=f[14],entry=live.get(m),verdict=String(f[12]||'').trim(),note=String(f[13]??'').trim();
        if(!verdict&&!note){unchanged++;continue;}
        if(!entry){skips.push(line+' · 不在当前筛选内，或明细、核查结果已变化');continue;}
        const {member,review}=entry;
        if(dup.get(m)>1){skips.push(line+' · 重复反馈，未合并');continue;}
        if(String(f[1])!==String(member.student.id)||f[2]!==member.name||f[3]!==member.student.college||f[4]!==entry.label||Number(f[5])!==entry.hours||Number(f[8])!==entry.size){
          skips.push(line+' · 学生或异常信息被改动');continue;
        }
        if(!verdicts.includes(verdict)||note.length>240){skips.push(line+' · 请检查结果或备注长度');continue;}
        if(review.verdict===verdict&&review.note===note){unchanged++;continue;}
        changes.push({key:review.key,ticket:review.ticket,version:review.version,verdict,note});
        preview.push([member.student.college,member.name,member.student.id,entry.label,review.verdict+' → '+verdict,note].filter(Boolean).join(' · '));
      }
      title.textContent='可更新 '+changes.length+' 条 · 无变化 '+unchanged+' 条 · 跳过 '+skips.length+' 项';
      const entries=[...skips.map(t=>[t,'skip']),...preview.map(t=>[t,''])];
      let n=0;
      function more(){
        const batch=entries.slice(n,n+100);n+=batch.length;
        lines.append(...batch.map(([t,c])=>node('p',t,c)));
        if(n<entries.length){const b=node('button','继续查看');b.onclick=()=>{b.remove();more();};lines.append(b);}
      }
      more();
      if(!changes.length)return;
      commit.disabled=false;commit.textContent='确认更新 '+changes.length+' 条';
      commit.onclick=async()=>{
        writing=true;cancel.disabled=commit.disabled=true;
        try{
          message.textContent='正在保存…';
          await service.post('review',{changes},undefined,false);
          get('case-notice').textContent='已回填 '+changes.length+' 条学院反馈';
          dialog.close();render();
        }catch(e){message.textContent=e.message;}
        finally{writing=false;cancel.disabled=false;}
      };
    }catch(e){if(!closed){title.textContent='未写入反馈';message.textContent=e.message;}}
  };
  function startExport(split){
    if(exporting||!reviewSet)return;
    const {query,total,items,snapshot}=reviewSet;
    const status=get('export-status');
    const aborter=new AbortController();
    let job,finished=false;
    function end(message){
      if(finished)return;
      finished=true;
      aborter.abort();
      job?.terminate();
      exporting=false;
      enableDownloads();
      status.textContent=message;
    }
    async function run(){
      exporting=true;
      enableDownloads();
      status.textContent='正在读取全部 '+format.format(total)+' 条异常…';
      job=new Worker(new URL('review-worker.mjs?v=2',import.meta.url),{type:'module'});
      job.onerror=()=>end('导出组件加载失败，请刷新后重试。');
      job.onmessage=({data})=>{
        if(data.error)return end(data.error);
        if(data.progress){status.textContent=data.progress;return;}
        const url=URL.createObjectURL(new Blob([data.content],{type:data.type}));
        const a=node('a');a.download=data.file;a.href=url;
        document.body.append(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
        end('已生成 '+format.format(total)+' 条异常及完整明细'+(split?'，按学生所属学院分包。':'。'));
      };
      let n=0,index=0;
      while(n<total&&!finished){
        let batch;
        if(service){
          const res=await service.post('list',{...query,page:index,reviewExport:true,snapshot},aborter.signal,false);
          if(res.snapshot!==snapshot||res.total!==total||res.page!==index||!res.items?.length||res.items.length>total-n)
            throw Error('数据已经更新，请刷新后重新导出。');
          batch=res.items;
        }else{
          batch=items.slice(n,n+1000).map(hit=>{
            const {records,member,label,hours}=resolveFinding(hit,staticCatalog);
            return {records,label,hours,member:{name:member.name,student:member.student}};
          });
        }
        if(finished)return;
        job.postMessage({items:batch});
        n+=batch.length;index++;
        status.textContent='已读取 '+format.format(n)+' / '+format.format(total)+' 条异常';
        if(!service)await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(finished)return;
      status.textContent='正在生成核查文件…';
      job.postMessage({query,split,total});
    }
    run().catch(error=>end(error.message||'导出失败，请重试。'));
  }
  get('export').onclick=()=>startExport(false);
  get('split-export').onclick=()=>startExport(true);
  function changeScope(){
    if(areaFilter.value==='outside')orgFilter.value='';
    orgFilter.disabled=loadingCatalog||areaFilter.value==='outside';
    if(catalogError)catalogError=false;
    page=0;render();
  }
  areaFilter.onchange=orgFilter.onchange=changeScope;
  get('finding-reset').onclick=()=>{areaFilter.value=orgFilter.value='';changeScope();};
  function compile(range) {
    const entry = byVolunteer.size===directoryData.students.length ?
      yearlyFindingsEntry(directoryData.yearFindings,range,limits) : null;
    const key = [range.start,range.end,limits.activity,limits.day,entry ? view : 'full'].join('/');
    if (key === cachedRange) return cache;
    cachedRange = key;
    findingError = '';
    cache = findingsCache.get(key) || null;
    const id = ++requestId;
    if (cache) return cache;
    const initial = !worker;
    if (initial) {
      worker = new Worker(new URL('findings-worker.mjs?v=6',import.meta.url),{type:'module'});
      worker.addEventListener('message',({data})=>{
        if (data.id !== requestId) return;
        cache = data.result;
        findingError = data.error || '';
        if (cache) {
          findingsCache.set(cachedRange,cache);
          if (findingsCache.size>6) findingsCache.delete(findingsCache.keys().next().value);
        }
        render();
      });
      worker.addEventListener('error',()=>{
        findingError = '统计暂不可用，请刷新页面。';
        render();
      });
    }
    worker.postMessage({id,range,limits,view,entry,initial:initial ? {
      key:accessKey,files:Object.values(directoryData.chunks),blocks:directoryData.recordBlocks,
      allowed:new Set(byVolunteer.keys()),
    } : undefined});
    return null;
  }
  function readFilter(directory) {
    const q = get('search').value.normalize('NFKC').trim().toLowerCase();
    const college = get('college').value;
    const stage = directory && get('stage').value;
    const grade = directory && get('grade').value;
    if (!q && !college && !stage && !grade) return null;
    return (member,label) => (!college || member.student.college===college) &&
      (!stage || member.profile.stage===stage) && (!grade || String(member.profile.year)===grade) &&
      (!q || [member.name,member.student.id,member.student.college,departmentText(member.profile.code),member.volunteerLabel,member.profile.major,label]
        .some(text=>String(text ?? '').normalize('NFKC').toLowerCase().includes(q)));
  }

  function render(result,delayed=false) {
    if(service && !result)service.cancel();
    reviewSet=null;enableDownloads();
    if(!exporting)get('export-status').textContent='';
    const findings=view==='activity'||view==='day';
    get('finding-filters').hidden=get('downloads').hidden=!findings;
    if(findings){
      if(result?.orgChoices)showUnits(result.orgChoices);
      prepareUnits();
    }
    if(!findings||!service)get('progress-panel').hidden=true;
    else if(result)workload(result.workload);
    const annual = view==='annual';
    for (const name of ['source','overview','directory-filters','results']) get(name).hidden = annual;
    get('annual').hidden = !annual;
    root.dataset.view=view;
    get('source').hidden=get('overview').hidden=view!=='students';
    if (annual) {
      get('stats').hidden = get('limits').hidden = true;
      if (annualController) annualController.open();
      else if (!annualModule && accessKey) {
        get('annual-status').textContent = '正在读取年度汇总…';
        annualModule = import('./annual.mjs?v=6').then(({setupAnnualDashboard})=>{
          annualController = setupAnnualDashboard(get('annual'),service?()=>service.post('annual'):accessKey,yearNow,annualProjectsFor,showProject);
          if (view==='annual') annualController.open();
        }).catch(()=>{
          annualModule = null;
          get('annual-status').textContent = '暂时无法打开年度看板，请重新点击年度看板。';
        });
      }
      return;
    }
    annualController?.close();
    const directory = view === 'students';
    get('stats').hidden = directory;
    get('limits').hidden = view!=='activity' && view!=='day';
    for (const item of root.querySelectorAll('[data-vm-period]')) item.hidden = directory;
    for (const item of root.querySelectorAll('[data-vm-directory]')) item.hidden = !directory;
    get('search').placeholder = directory ? '姓名、学号、志愿者编号或专业' : '姓名、学号或活动';
    const rule = view==='activity' ? '所选日期内，同一活动累计超过 '+limitFormat.format(limits.activity)+' 小时。' :
      view==='day' ? '按参与日期累计，单日超过 '+limitFormat.format(limits.day)+' 小时。' :
      '';
    const scope=activeScope();
    const focused=findings&&!!(scope.area||scope.org);
    get('rule').textContent = rule+(focused?' 只列出含符合条件明细的异常，累计时长和导出明细保留完整核查依据。':'');
    get('rule').hidden = !rule;
    const filter = readFilter(directory);
    const range = {start:get('start').value,end:get('end').value};
    const valid = Boolean(dayKey(range.start) && dayKey(range.end) && range.start <= range.end);
    if(service && directoryData && !result && (directory || valid))return requestPage(delayed);
    const period = directory||(!service&&focused&&!staticCatalog)?null:result||(!directory && directoryData && valid ? compile(range) : null);
    let items = [];
    if(result) items=result.items;
    else if (directory) {
      items = filter ? students.filter(member=>filter(member)) : students;
    } else if (period) {
      items = period[view].map(hit=>({...hit,member:byVolunteer.get(hit.uid)}))
        .filter(hit=>hit.member && (!filter || filter(hit.member,hit.label)));
      if(focused)items=items.filter(hit=>resolveFinding(hit,staticCatalog).records.some(r=>reviewMatch(r.project,scope)));
    }
    if(!directory){
      const college=get('college').value;
      const filtered=focused||!!checkFilter.value||!!college||!!get('search').value.trim();
      if(period&&items.length&&(service?result.snapshot:staticCatalog)){
        reviewSet={items,total:result?.total??items.length,snapshot:result?.snapshot,
          query:result?.query||{view,limits:{...limits},college,...scope,...range,q:get('search').value.trim()}};
        enableDownloads();
      }
      if(!service&&catalogError)get('export-status').textContent='台账未加载，归属筛选和导出暂不可用。点击清除归属筛选重试。';
      const labels=filtered?[(college||checkFilter.value||'筛选结果')+' · 涉及学生',view==='activity'?'活动异常记录':'单日异常记录','合计超出（小时）']:
        ['全校 · 有记录人数','活动超阈值记录','单日超阈值记录'];
      const values=!period?[]:filtered?[
        result?.filtered?.people??new Set(items.map(r=>r.uid)).size,result?.total??items.length,
        result?.filtered?.excess??items.reduce((s,r)=>s+r.hours-limits[view],0)
      ]:[period.observed,period.counts?.activity??period.activity.length,period.counts?.day??period.day.length];
      ['observed','activity','day'].forEach((key,i)=>{
        get(key).previousElementSibling.textContent=labels[i];
        get(key).textContent=values[i]==null?'—':format.format(values[i]);
      });
    }
    const columns = directory ? ['姓名','学号','系号','学院／书院','培养层次','入学年级','志愿者编号','明细条数','累计时长（小时）'] :
      ['姓名','学号','学院',view==='activity'?'活动':'参与日期','累计时长','明细'];
    const empty = !directoryData ? '正在加载数据。' : !directory && !valid ? '请选择有效的日期区间。' :
      directory ? '没有符合条件的在校生。' : !period ?
        findingError || (catalogError?'台账读取失败。':'正在计算异常…') : '没有符合条件的记录。';
    const count = !directory && valid && !period && !findingError ?
      '正在读取…' : '共 ' + format.format(result?.total ?? items.length) + (directory?' 人':' 条');
    let lastUnit;
    renderTable(columns,items,item=>{
      const row = node('tr');
      const member = directory ? item : item.member;
      studentCells(row,member);
      if (directory) {
        if (lastUnit && lastUnit!==member.profile.unit) row.className = 'campus-group-start';
        lastUnit = member.profile.unit;
        td(row,departmentText(member.profile.code)).className = 'campus-numeric';
        td(row,member.student.college);
        td(row,member.profile.stage);td(row,member.profile.year && member.profile.year+'级');
        td(row,member.volunteerLabel,'').className = 'campus-numeric';
        td(row,member.count==null ? '' : format.format(member.count),'').className = 'campus-numeric';
        td(row,member.hours==null ? '' : format.format(member.hours),'').className = 'campus-numeric';
      } else {
        td(row,member.student.college);
        const title=td(row,item.label);
        if(focused){
          const selected=item.records.filter(r=>reviewMatch(r.project,scope));
          title.append(node('small','筛中 '+selected.length+' 笔 · '+format.format(sum(selected))+' 小时','vm-selected-hours'));
        }
        const amount=td(row,node('strong',format.format(item.hours)+' 小时'),'');
        amount.className='vm-excess';
        amount.append(node('small','超出 '+format.format(item.hours-limits[view])+' 小时'));
        const detail=td(row,recordsDetails(item));
        if(item.review){
          const badge=node('small',item.review.verdict,'vm-verdict');
          badge.dataset.state=String(verdicts.indexOf(item.review.verdict));
          badge.title=item.review.note;
          detail.append(badge);
        }
      }
      return row;
    },count,empty,result?.total);
  }

  function requestPage(delayed) {
    get('table').hidden=get('pager').hidden=get('empty').hidden=true;
    get('count').textContent='正在读取…';
    for(const key of ['observed','activity','day'])get(key).textContent='—';
    service.query(view,page,limits,result=>{page=result.page;render(result);},delayed);
  }
  function renderTable(columns,items,makeRow,count,empty,total) {
    const heading = node('tr');
    for (const name of columns) {
      const cell = node('th',name);cell.scope='col';heading.append(cell);
      if (name==='姓名') cell.className = 'campus-name-column';
    }
    get('head').replaceChildren(heading);
    const pageSize = Number(get('page-size').value);
    const pages = Math.max(1,Math.ceil((total??items.length)/pageSize));
    page = Math.max(0,Math.min(page,pages-1));
    get('rows').replaceChildren(...(total==null?items.slice(page*pageSize,(page+1)*pageSize):items).map(makeRow));
    get('empty').hidden = Boolean(items.length) || !empty;
    get('empty').textContent = empty;
    get('count').textContent = count;
    get('table').hidden = !items.length;
    get('table').scrollTop = 0;
    get('pager').hidden = pages===1;
    get('page-info').textContent = '第 '+(page+1)+' / '+format.format(pages)+' 页';
    get('page-number').max = pages;
    get('page-number').value = page+1;
    get('prev').disabled = page===0;
    get('next').disabled = (page+1)*pageSize >= (total??items.length);
  }

  async function schoolFile(name) {
    const response = await fetch(new URL('../students/'+name,import.meta.url),{cache:'no-cache'});
    if (!response.ok) throw Error('暂时无法读取在校名录。');
    return response.json();
  }

  async function showGraduateProfile(id,fields,request) {
    graduateProfilesRequest ||= schoolFile('graduate-profiles.json').catch(()=>{
      graduateProfilesRequest = null;
      return null;
    });
    const graduate = await graduateProfilesRequest;
    if (request!==studentRequest || !get('student').open) return;
    graduateFields(fields,graduate?.version===1 ? graduate.profiles?.[id] || [] : []);
  }
  function graduateFields(fields,[majorCode='',discipline='',programYears='',admissionMonth='',degreeType='',training='']) {
    profileFields(get('school-fields'),[...fields,['专业代码',majorCode],['学科门类',discipline],
      ['学制',programYears],['入学年月',admissionMonth],['学位类型',degreeType],['培养方式',training]]);
  }

  function prepareDashboard() {
    if (dashboardRequest && Date.now()-dashboardRequest.startedAt<60000) return dashboardRequest;
    const encrypted = monitorDataBytes(import.meta.url,'directory.bin',{cache:'no-cache'});
    const school = Promise.all([
      schoolFile('roster.current.json').catch(()=>schoolFile('roster.json')),
      schoolFile('college-codes.json'),schoolFile('volunteer-status.json').catch(()=>null),
    ]);
    const request = {startedAt:Date.now(),encrypted,school};
    dashboardRequest = request;
    void Promise.all([encrypted,school]).catch(()=>{
      if (dashboardRequest===request) dashboardRequest = undefined;
    });
    return request;
  }

  async function load(password) {
    progress(1,service?'正在验证并读取首屏…':'正在读取学生名录和时长索引…');
    if(service){
      const {meta,result}=await service.login(password,Number(get('page-size').value));
      progress(3,'正在显示统计和学生名单…');
      accessKey=true;
      directoryData=meta;
      configure(meta,true,result);
      return;
    }
    const {encrypted,school} = prepareDashboard();
    const unlocked = encrypted.then(async bytes=>{
      const key = await monitorDataKey(password,bytes.subarray(0,16),['decrypt']);
      return {key,value:await decryptMonitorData('directory.bin',bytes,key)};
    });
    const [{key,value:source},[rawRoster,departments,volunteer]] = await Promise.all([unlocked,school]);
    if (source.version!==1 || !Array.isArray(source.students) || !Array.isArray(source.changes) ||
        !Array.isArray(source.years) || !source.chunks) throw Error('发布格式异常。');
    progress(2,'正在核对在校名单…');
    const roster = validateRoster(rawRoster);
    const registration = volunteer?.version===1 ? volunteer : undefined;
    const directory = buildMonitorDirectory(roster,departments,undefined,registration,source);
    ({students,byVolunteer} = directory);
    const firstStudentId=students[0]?.student.id;
    if(firstStudentId)schoolAgeReady=schoolAgeDirectory.unlock(firstStudentId,password).catch(()=>false);
    accessKey=key;
    directoryData=source;
    progress(3,'正在显示统计和学生名单…');
    configure({summary:summarizeMonitorStudents(students),rosterDate:roster.date,years:source.years,capturedAt:source.capturedAt,
      colleges:new Map(students.map(row=>[row.student.college,departmentText(row.profile.code)])),
      stages:[...new Set(students.map(row=>row.profile.stage))],
      grades:[...new Set(students.map(row=>row.profile.year))].sort((a,b)=>b-a)},registration);
  }
  function configure(source,registration,result) {
    const {summary,colleges,stages,grades}=source;
    get('total-students').textContent = format.format(summary.total);
    get('retrieved-students').textContent = registration ? format.format(summary.registered+summary.unregistered) : '—';
    get('registered-students').textContent = registration ? format.format(summary.registered) : '—';
    get('unregistered-students').textContent = registration ? format.format(summary.unregistered) : '—';
    get('total-hours').textContent = format.format(summary.hours);
    get('average-hours').textContent = summary.average===null ? '—' : averageFormat.format(summary.average);
    get('average-basis').textContent = summary.collected ? '按已采集明细的 '+format.format(summary.collected)+' 人计算' : '按已采集明细人数计算';
    const years = new Set([yearNow,...source.years]);
    get('year').replaceChildren(...[...years].sort((a,b)=>b-a).map(year=>new Option(year+' 年',String(year))),
      new Option('自定义区间','custom'));
    get('year').value = String(yearNow);
    for (const [college,code] of colleges) get('college').add(new Option([code,college].filter(Boolean).join(' · '),college));
    for (const stage of stages) get('stage').add(new Option(stage,stage));
    for (const year of grades) get('grade').add(new Option(year+'级',year));
    const stamps = [
      ['时长更新于',time(source.capturedAt),source.capturedAt],
      ['在校名录',source.rosterDate,source.rosterDate],
    ];
    get('status').replaceChildren(...stamps.map(([label,value,date])=>{
      const field = node('span',label+' ');
      const dateText = node('time',value);
      dateText.dateTime = date;
      field.append(dateText);
      return field;
    }));
    render(result);
    const route=location.hash.slice(1);
    if(['annual','day','activity'].includes(route))root.querySelector('[data-vm-tab="'+route+'"]').click();
  }

  get('year').append(new Option(yearNow+' 年',String(yearNow)),new Option('自定义区间','custom'));
  setYear(yearNow);
  get('limits').addEventListener('submit',event=>{
    event.preventDefault();
    const activity = get('activity-limit').valueAsNumber;
    const day = get('day-limit').valueAsNumber;
    if (!validLimit(activity) || !validLimit(day)) return;
    limits = {activity,day};
    try { localStorage.setItem(limitKey,JSON.stringify(limits)); } catch {}
    page = 0;
    render();
  });
  get('year').addEventListener('change',()=>{
    if (get('year').value!=='custom') setYear(get('year').value);
    page=0;
    render();
  });
  for (const name of ['start','end','college','search','grade','stage']) get(name).addEventListener('input',()=>{
    if (name==='start' || name==='end') get('year').value='custom';
    page=0;
    render(undefined,name==='search');
  });
  for (const button of root.querySelectorAll('[data-vm-tab]')) button.addEventListener('click',()=>{
    get('case-notice').textContent='';
    get('by-school').open=false;
    view=button.dataset.vmTab;
    page=0;
    root.querySelectorAll('[data-vm-tab]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)));
    render();
  });
  get('prev').addEventListener('click',()=>{page--;render();});
  get('next').addEventListener('click',()=>{page++;render();});
  get('page-size').addEventListener('change',()=>{page=0;render();});
  get('jump').addEventListener('submit',event=>{
    event.preventDefault();
    const target = get('page-number').valueAsNumber;
    if (Number.isInteger(target)) {page=target-1;render();}
  });
  for(const control of ['student-year','student-scope'])get(control).addEventListener('change',()=>{studentPage=0;renderStudent();});
  get('student-prev').addEventListener('click',()=>{studentPage--;renderStudent();});
  get('student-next').addEventListener('click',()=>{studentPage++;renderStudent();});
  get('inspect-close').onclick=()=>get('inspect').close();
  get('inspect').addEventListener('close',()=>{inspection++;get('inspect-list').replaceChildren();});
  get('project-dialog').addEventListener('cancel',event=>{
    event.preventDefault();
    hideProject();
  });
  get('project-close').addEventListener('click',()=>{
    const button = projectTrigger;
    hideProject();
    button?.focus();
  });
  get('student').addEventListener('close',()=>{
    studentRequest++;
    hideProject();
    activeMember = student = null;
    get('private-fields').replaceChildren();
    get('private-password').value = '';
  });
  get('private-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const member = activeMember;
    const request = studentRequest;
    const field = get('private-password');
    if (!member?.student || field.disabled) return;
    field.disabled = true;
    const password = field.value;
    field.value = '';
    try {
      if(service)await showPrivate(member,request,password);
      else if (await privateDirectory.unlock(member.student.id,password) && request===studentRequest) await showPrivate(member,request);
    } catch (error) {
      if (request===studentRequest) get('private-status').textContent = error.name==='OperationError'
        ? '密码不正确。' : '敏感资料暂不可用。';
    } finally {
      field.disabled = false;
    }
  });
  render();
  get('unlock').disabled=false;
  get('loader').hidden=true;
  if(!service){
    get('password').addEventListener('focus',prepareDashboard);
    prepareDashboard();
  }
  get('access-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const field = get('password');
    const button = get('unlock');
    if (button.disabled) return;
    button.disabled = true;
    get('access-status').textContent = '';
    get('reload').hidden=true;
    try {
      await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
      await load(field.value);
      progress(4,'加载完成');
      await new Promise(resolve=>setTimeout(resolve,140));
      field.value = '';
      get('access').hidden = true;
      get('content').hidden = false;
      get('search').focus({preventScroll:true});
    } catch (error) {
      get('access-status').textContent = error.name === 'OperationError' ? '密码不正确。' : (error.message || '暂时无法打开看板。');
      get('loader').hidden=true;
      field.select();
    } finally {
      button.disabled = false;
    }
  });
}
