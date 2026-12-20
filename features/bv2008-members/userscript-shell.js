/*__DETAIL_SYNC__*/
/*__PROJECT_COLLECTOR__*/
/*__WORKBENCH_UI__*/

(() => {
  if (document.getElementById('buaa-volunteer-batch-panel')) return;
  const version = /*__SCRIPT_VERSION__*/'';
  const marks=/*__WORKBENCH_MARKS__*/{};
  function brand(name,alt,size) {
    const img=document.createElement('img');
    img.src=marks[name];
    img.alt=alt;
    img.width=img.height=size;
    return img;
  }
  const host = document.createElement('div');
  host.id = 'buaa-volunteer-batch-panel';
  host.style.cssText = 'position:fixed;right:14px;top:68px;z-index:2147483000;max-width:calc(100vw - 28px)';
  const shadow = host.attachShadow({mode: 'open'});
  const style = document.createElement('style');
  style.textContent = /*__PANEL_CSS__*/'';
  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'primary';
  launcher.textContent = '志愿北京工作台';
  launcher.id = 'buaa-launcher';
  launcher.setAttribute('aria-controls', 'buaa-panel');
  launcher.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('section');
  panel.id = 'buaa-panel';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'buaa-title');
  panel.innerHTML = `
    <header class="workbench-header">
      <div class="workbench-heading">
        <h1 id="buaa-title">志愿北京工作台</h1>
        <span id="buaa-version" class="hint">${version}</span>
        <button id="buaa-close" type="button">收起</button>
      </div>
      <nav class="workbench-navigation" aria-label="工作台功能">
        <button type="button" data-mode="member">团体成员</button>
        <button type="button" data-mode="activity">活动岗位</button>
        <button type="button" data-mode="hours">时长录入</button>
        <button type="button" data-mode="detail">服务明细</button>
        <button type="button" data-mode="projects">活动台账</button>
      </nav>
      <p id="buaa-switch-notice" role="status" hidden></p>
    </header>
    <div id="buaa-outlet"></div>
    <footer class="workbench-credit">
      <span class="credit-marks"></span>
      <span class="credit-text"><span>设计</span>共青团北京航空航天大学委员会志愿者工作部</span>
    </footer>`;
  const paths = {
    member:'M15 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M18 7v6m-3-3h6',
    activity:'M4 6h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1 M8 3v6m8-6v6M3 11h18m-13 4h3',
    hours:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l4 2',
    detail:'M3 18h4l3-10 4 8 3-6h4 M3 3v18h18',
    projects:'M5 4h14v17H5z M9 8h6m-6 4h6m-6 4h4',
  };
  function glyph(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',paths[name]);
    svg.append(path);
    return svg;
  }
  panel.querySelector('#buaa-title').prepend(brand('buaa','北京航空航天大学校徽',36));
  launcher.prepend(brand('volunteers','',26));
  panel.querySelector('.credit-marks').append(brand('youth-league','中国共产主义青年团团徽',24),brand('volunteers','中国青年志愿者标志',23));
  for (const button of panel.querySelectorAll('[data-mode]')) button.prepend(glyph(button.dataset.mode));
  shadow.append(style, launcher, panel);
  const tabs = Array.from(panel.querySelectorAll('[data-mode]'));
  const outlet = shadow.getElementById('buaa-outlet');
  const notice = shadow.getElementById('buaa-switch-notice');
  const panes = new Map();
  let currentMode = null;
  const preventSwitch = () => Boolean(panes.get(currentMode)?.busy) || Boolean(projects?.busy());
  let projects;
  const detailSync = createVolunteerDetailSync(JSZip);
  document.body.append(host);

  const modeForPage = () => location.hash.startsWith('#/projectActivityManage/myProject/durationInput')
    ? 'hours' : location.hash.startsWith('#/projectActivityManage/myProject/recruitVolunteers') ? 'activity' : 'member';
  function setOpen(open) {
    panel.hidden = !open;
    launcher.hidden = open;
    launcher.setAttribute('aria-expanded', String(open));
  }
  function refresh() {
    if (currentMode === 'detail') detailSync.refresh();
    else if (currentMode === 'projects') projects.refresh();
    else {
      const root = panes.get(currentMode)?.root;
      (root?.getElementById('connect') || root?.getElementById('hours-connect'))?.click();
    }
  }
  function filePicker(input) {
    const container = document.createElement('span');
    const title = document.createElement('span');
    const name = document.createElement('span');
    container.className = 'file-picker';
    title.textContent = '选择文件';
    const update = ()=>{name.textContent = input.files[0]?.name || '志愿者编号名单 · Excel';};
    input.before(container);
    container.append(title,name,input);
    input.addEventListener('change',update);
    update();
  }
  function openMode(selectedMode) {
    setOpen(true);
    if (currentMode === selectedMode) {
      if (!preventSwitch() && !detailSync.busy()) refresh();
      return;
    }
    if (preventSwitch() || detailSync.busy()) {
      notice.textContent = '正在处理当前批次，请暂停后再切换功能。';
      notice.hidden = false;
      return;
    }
    notice.hidden = true;
    currentMode = selectedMode;
    for (const button of tabs) button.setAttribute('aria-pressed', String(button.dataset.mode === selectedMode));
    panel.scrollTop = 0;
    for (const [mode, pane] of panes) pane.element.hidden = mode !== selectedMode;
    if (selectedMode === 'detail') {
      if (!panes.has('detail')) {
        panes.set('detail', {element: detailSync.element});
        filePicker(detailSync.element.querySelector('#detail-file'));
        outlet.append(detailSync.element);
      }
      detailSync.refresh();
      return;
    }
    if (selectedMode === 'projects') {
      if (!projects) {
        projects = createProjectCollector(ExcelJS);
        panes.set('projects',{element:projects.element});
        outlet.append(projects.element);
      }
      projects.refresh();
      return;
    }
    if (panes.has(selectedMode)) {
      refresh();
      return;
    }
    const element = document.createElement('div');
    const root = element.attachShadow({mode: 'open'});
    const content = document.createElement('div');
    content.className = 'workbench-tool';
    content.innerHTML = selectedMode === 'hours' ? /*__HOURS_HTML__*/'' : /*__PANEL_HTML__*/'';
    const workbench=arrangeTool(content,selectedMode);
    root.append(style.cloneNode(true), content);
    outlet.append(element);
    const pane = {element, root, busy: false};
    panes.set(selectedMode, pane);
    const environment = {
      ExcelJS,
      JSZip,
      root,
      version,
      workbench,
      numberReader: selectedMode==='member' ? createMemberNumberReader() : null,
      parameters: new URLSearchParams({mode: selectedMode}),
      setBusy(busy) { pane.busy = busy; },
      storage: {
        async get(key) { return {[key]: await GM.getValue(key)}; },
        getKeys: () => GM.listValues(),
        async remove(keys) { for (const key of keys) await GM.deleteValue(key); },
        async set(values) {
          for (const [key, value] of Object.entries(values)) {
            await GM.setValue(key, JSON.parse(JSON.stringify(value)));
          }
        },
      },
      message(message) {
        const adapter = message.type.startsWith('hours-') ? globalThis.__buaaHoursAdapter
          : message.type.startsWith('activity-') ? globalThis.__buaaActivityAdapter : globalThis.__buaaMemberAdapter;
        return adapter.handle(message);
      },
      readTarget(mode) { return this.message({type: mode + '-target'}); },
      openTarget(url) { setOpen(false); location.href = url; },
    };
    if (selectedMode === 'hours') {
      /*__HOURS_APP__*/
    } else {
      /*__PANEL_APP__*/
    }
  }
  for (const button of tabs) button.addEventListener('click', () => openMode(button.dataset.mode));
  shadow.getElementById('buaa-close').addEventListener('click', () => {
    setOpen(false);
    launcher.focus();
  });
  launcher.addEventListener('click', () => {
    openMode(currentMode ?? modeForPage());
    (tabs.find(tab => tab.dataset.mode === currentMode) || tabs[0]).focus();
  });
  window.addEventListener('hashchange', () => {
    if (currentMode === null || preventSwitch()) return;
    if (currentMode === 'detail') detailSync.refresh();
    else if (currentMode === 'projects') return;
    else if (!panel.hidden && currentMode !== modeForPage()) openMode(modeForPage());
    else refresh();
  });
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('显示志愿北京工作台', () => launcher.click());
    if (location.hostname === 'www.bv2008.cn') {
      GM_registerMenuCommand('打开志愿服务明细', () => openMode('detail'));
    }
  }
})();
