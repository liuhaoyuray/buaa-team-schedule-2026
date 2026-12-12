/*__DETAIL_SYNC__*/
/*__PROJECT_COLLECTOR__*/

(() => {
  if (document.getElementById('buaa-volunteer-batch-panel')) return;
  const version = /*__SCRIPT_VERSION__*/'';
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
    <div id="buaa-outlet"></div>`;
  shadow.append(style, launcher, panel);
  const tabs = Array.from(panel.querySelectorAll('[data-mode]'));
  const outlet = shadow.getElementById('buaa-outlet');
  const notice = shadow.getElementById('buaa-switch-notice');
  const panes = new Map();
  let currentMode = null;
  const preventSwitch = () => Boolean(panes.get(currentMode)?.busy) || Boolean(projects?.busy());
  let projects;
  const detailSync = createVolunteerDetailSync(JSZip, () =>
    !preventSwitch() && (panel.hidden || currentMode !== 'detail'));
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
  function openMode(selectedMode) {
    setOpen(true);
    if (currentMode === selectedMode) {
      if (selectedMode === 'detail' || !preventSwitch()) refresh();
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
    root.append(style.cloneNode(true), content);
    outlet.append(element);
    const pane = {element, root, busy: false};
    panes.set(selectedMode, pane);
    const environment = {
      ExcelJS,
      JSZip,
      root,
      version,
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
