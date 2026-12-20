// Reuse the extension's live controls in the userscript. Only the layout is different.
function arrangeTool(content,mode) {
  const main=content.querySelector('main');
  const find=selector=>main.querySelector(selector);
  const controls=new Map([...main.querySelectorAll('[id]')].map(el=>[el.id,el]));
  const byId=id=>controls.get(id);
  const node=(tag,cls,...children)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    el.append(...children);
    return el;
  };
  const line=(cls,...children)=>node('div',cls,...children);
  const hint=text=>node('p','hint',text);
  const fold=(title,...children)=>node('details','tool-fold',node('summary','',title),...children);
  const label=(text,input)=>node('label','tool-field',text,input);
  const card=node('section','card tool-card');
  const heading=(name,action)=>line('ledger-heading',node('strong','',name),action);
  function metrics(labels) {
    const values=labels.map(()=>node('strong','','0'));
    const box=line('ledger-metrics',...labels.map((name,i)=>line('',name,values[i])));
    box.hidden=true;
    return {box,update(list){
      box.hidden=!list[0];
      list.forEach((value,i)=>{values[i].textContent=value.toLocaleString('zh-CN',{maximumFractionDigits:2});});
    }};
  }
  const chosenFiles=[];
  function picker(input,title) {
    input.setAttribute('aria-label',title);
    const name=node('span','file-name');
    const update=()=>{name.textContent=input.files[0]?.name || title;};
    update();
    input.addEventListener('change',update);
    chosenFiles.push(update);
    return node('span','file-picker',node('span','','选择文件'),name,input);
  }
  const header=find('header');
  main.className='ledger task-'+mode;
  function finish(hooks) {
    main.replaceChildren(header,card);
    return hooks;
  }

  if(mode!=='hours'){
    const activity=mode==='activity';
    const target=byId('target'), connect=byId('connect');
    const counts=byId('counts'),filter=byId('filter');
    const file=picker(byId('workbook'),'选择 Excel 名单');
    const paste=byId('paste').closest('details');
    paste.querySelector('summary').textContent='从 Excel 粘贴名单';
    const confirm=byId('confirm').closest('label');
    const run=byId('start'),retry=byId('retry'),download=byId('download');
    const meter=node('progress');
    meter.id='member-progress';
    meter.setAttribute('aria-label','名单处理进度');
    const stats=metrics(['名单人数','已处理','待处理']);
    const runningHint=byId('notice');
    const resultTable=byId('results').closest('.table-wrap');
    const footerHint=resultTable.parentElement.lastElementChild;
    const review=byId('review-actions'),pages=byId('result-pages');
    if(!activity) resultTable.querySelector('thead th:last-child').textContent='志愿者编号或说明';
    const filterBar=line('result-filters');
    const options=new Map();
    for(const [key,name] of [['all','全部'],['added','已添加'],['existing',activity?'已在活动':'已是成员'],
        ['pending','待处理'],['unknown','待核对'],['invalid','资料有误'],['rejected',activity?'未添加':'官网拒绝'],['problem','需要处理']]){
      if(!filter.querySelector('option[value="'+key+'"]'))filter.add(new Option(name,key));
      const button=node('button','result-chip',name);
      button.type='button';
      button.dataset.state=key;
      button.addEventListener('click',()=>{
        filter.value=key;
        filter.dispatchEvent(new Event('change'));
      });
      options.set(key,{button,name});
      filterBar.append(button);
    }
    filter.hidden=true;
    counts.className='assistive';
    download.textContent='导出结果';
    const noResults=hint('当前分类没有记录。');
    const resultTitle=node('strong','','处理结果');
    const downloads=line('row',download);
    if(!activity){
      const numbers=node('button','','导出编号');
      numbers.id='download-numbers';
      numbers.type='button';
      numbers.hidden=true;
      downloads.prepend(numbers);
    }
    const results=line('tool-results',line('ledger-heading',resultTitle,downloads),filterBar,
      review,noResults,resultTable,pages);
    const settings=fold('处理说明与历史记录',byId('roster-hint'),byId('sheet-hint'),byId('queue-hint'),footerHint,byId('clear-history'));
    const retryMenu=fold('重试未添加项',hint('仅重新提交官网明确拒绝的记录，请先核对失败原因。'),retry);
    const brief=hint(activity?'姓名 + 志愿者编号或证件号码。每批最多 500 人。':'姓名 + 证件号码。证件列请用文本格式。');
    const entry=line('tool-input',file,byId('sheet-label'),brief,paste);
    card.append(heading(activity?'添加岗位志愿者':'添加团体成员',connect),target,
      byId('target-hint'),byId('go-site'),entry,stats.box,meter,counts,filter,
      confirm,line('row tool-run',run,byId('pause')),runningHint,retryMenu,results,settings);
    // app.mjs still sets the accessible activity title on initialisation.
    const title=byId('target-title');
    title.hidden=true;
    header.append(title);
    return finish({members({counts:totals,total,running,pause,loading,reviewBlocks,visible}) {
      const pending=totals.pending || 0;
      const completed=total-pending;
      const problems=(totals.rejected||0)+(totals.invalid||0)+(totals.unknown||0);
      stats.update([total,completed,pending]);
      for(const update of chosenFiles)update();
      entry.hidden=running;
      brief.hidden=!!total;
      results.hidden=!total;
      noResults.hidden=!!visible;
      confirm.hidden=running || !total || !(pending || totals.rejected);
      retryMenu.hidden=running || !totals.rejected;
      settings.hidden=running;
      run.hidden=!total || (!running && !pending);
      run.textContent=running?(pause?'暂停中…':'正在添加…'):reviewBlocks?'请先核对下方记录':
        (completed>(totals.invalid||0)?'继续添加':'开始添加');
      if(!total)filter.value='all';
      resultTitle.textContent=pending || running ? '名单与进度' : '处理结果';
      for(const [key,{button,name}] of options){
        const n=key==='all'?total:key==='problem'?problems:totals[key]||0;
        const selected=filter.value===key;
        button.hidden=!selected && (!n || (key==='problem' && problems===Math.max(totals.unknown||0,totals.rejected||0,totals.invalid||0)));
        button.setAttribute('aria-pressed',String(selected));
        button.textContent=name+' '+n.toLocaleString('zh-CN');
      }
      if(!loading && !total)retryMenu.open=false;
    }});
  }
  const h=name=>byId('hours-'+name);
  const sections=main.querySelectorAll('section.card');
  const method=h('method'),scope=h('scope-label'),methodHint=h('method-hint');
  const file=picker(h('file'),'人员时长清单 · Excel');
  const proof=picker(h('proof'),'选择证明图片');
  const proofUpload=h('proof-upload');
  proofUpload.replaceChildren(proof);
  const columns=h('name-column').closest('details');
  columns.querySelector('summary').textContent='表头识别与列设置';
  const analysis=h('analysis');
  const fileHelp=[columns.nextElementSibling,columns.nextElementSibling.nextElementSibling];
  columns.append(analysis,...fileHelp);
  const settings=fold('岗位与批量下载',h('posts-summary'),h('posts-list'),
    h('download-templates').parentElement);
  const postInfo=node('span','tool-caption');
  settings.querySelector('summary').append(postInfo);
  const help=fold('录入规则与批量审批',...sections[3].querySelectorAll('p'),sections[2].lastElementChild);
  const noteSettings=fold('活动名称与备注',label('活动名称',h('activity-name')),label('备注',h('notes')),h('notes-reset'));
  const summary=metrics(['名单人数','拟录入（小时）','待处理（小时）']);
  const errors=h('file-error'),target=h('target'),context=h('context-hint');
  const confirm=h('confirm').closest('label'),ready=h('ready-preview'),run=h('run');
  const preview=h('preview'),exportRows=h('export'),status=h('status');
  const results=h('results').closest('.table-wrap');
  const proofHint=h('proof-upload').nextElementSibling;
  const sheet=label('工作表',h('sheet'));
  const dateFields=line('tool-grid tool-dates',label('开始日期',h('start')),label('结束日期',h('end')),label('分配顺序',h('order')));
  const proofFields=line('tool-grid',label('证明图片',h('proof-mode')),proofUpload);
  const summaryText=hint('');
  const runHint=h('start-hint');
  const rowsTitle=node('strong','','录入明细');
  const table=line('tool-results',line('ledger-heading',rowsTitle,exportRows),results);
  const fileSection=line('tool-input',file,sheet,errors,columns);
  const dates=line('tool-dates-section',dateFields,proofFields,noteSettings);
  const activity=h('activity-name');
  scope.querySelector('option[value=project]').textContent='项目内勾选的岗位';
  const namePreview=node('span','tool-caption');
  noteSettings.querySelector('summary').append(namePreview);
  help.append(proofHint);
  card.append(heading('录入服务时长',h('connect')),target,context,
    line('tool-grid',label('录入方式',method),scope),methodHint,settings,h('timing-result'),
    fileSection,summary.box,summaryText,dates,h('proof-preview'),confirm,runHint,
    line('row tool-run',ready,run,h('pause')),status,h('unknown'),table,help);
  preview.hidden=true;
  card.append(preview);
  return finish({hours({total,planned,remaining,issues,posts,selected,project,hasProof,hasProgress,running,uncertain,loaded}) {
    sheet.hidden=h('sheet').options.length<2;
    columns.hidden=!loaded;
    methodHint.hidden=method.value!=='batch';
    if(!methodHint.hidden)methodHint.textContent=project?'按勾选岗位提交，审批通过后生效。':'仅提交当前岗位，审批通过后生效。';
    summary.update([total,planned,remaining]);
    summaryText.textContent=issues?issues+' 人有异常，详见录入明细。':'';
    summaryText.hidden=!issues;
    table.hidden=!total;
    dates.hidden=!loaded;
    settings.hidden=!posts;
    postInfo.textContent=posts?'已选 '+selected+' / '+posts+' 个岗位':'';
    if(project && !selected)settings.open=true;
    namePreview.textContent=activity.value || '待填写';
    if(loaded && !activity.value)noteSettings.open=true;
    confirm.hidden=!hasProof || running;
    run.hidden=!ready.hidden || !total || running;
    run.textContent=method.value==='batch'?'提交上级审批':hasProgress?'继续录入':'开始录入';
    ready.textContent='预览证明图片';
    runHint.hidden=!total || running || !ready.hidden || (!run.disabled && !uncertain);
    if(!loaded)columns.open=false;
  }});
}
