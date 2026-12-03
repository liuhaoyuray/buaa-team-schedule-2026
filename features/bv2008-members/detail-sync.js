function createVolunteerDetailSync(shadow, JSZip) {
  const hostName = 'www.bv2008.cn';
  const groupName = '北京航空航天大学志愿者联合会';
  const rosterSize = 50;
  const detailSize = 200;
  const concurrency = 4;
  const minInterval = 250;
  let dbPromise;
  let active = false;
  let stop = false;
  let pauseReason = '';
  let nextStart = 0;

  const onRoster = () => location.hostname === hostName &&
    location.hash.split('?')[0] === '#/volunteerManage/myMembers';
  const sameRun = (runId) => IDBKeyRange.only(runId);

  function database() {
    dbPromise ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('buaa-volunteer-detail-sync-v1', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('state');
        request.result.createObjectStore('details', {keyPath: 'uid'}).createIndex('runId', 'runId');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error('浏览器存储仍被旧页面占用。'));
    });
    return dbPromise;
  }

  async function dbRequest(store, operation, mode = 'readonly') {
    const db = await database();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = operation(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || request.error);
    });
  }

  const loadRun = () => dbRequest('state', store => store.get('run'));
  const saveRun = run => dbRequest('state', store => store.put(run, 'run'), 'readwrite');
  const completed = runId => dbRequest('details', store => store.index('runId').getAllKeys(sameRun(runId)));
  const saveDetail = result => dbRequest('details', store => store.put(result), 'readwrite');

  function pause(reason) {
    stop = true;
    pauseReason ||= reason;
    throw Error(pauseReason);
  }

  async function siteApi() {
    if (!onRoster()) throw Error('请先进入「志愿者管理 → 我的成员 → 正式成员」。');
    const api = await globalThis.__buaaProjectNative.module();
    const exports = Object.values(api).filter(value => typeof value === 'function');
    const operation = marker => exports.find(fn => {
      const body = Function.prototype.toString.call(fn);
      return body.includes('/' + marker + '"') || body.includes('interface_id:"' + marker + '"');
    });
    const store = exports.find(fn => fn.$id === 'core-user');
    const roster = operation('findFormalMember');
    const details = operation('selUserDetailByUid');
    if (!store || !roster || !details) throw Error('官网接口有变化，需要重新核对。');
    const group = () => store().userInfo?.currOrgInfoActive;
    const current = group();
    if (current?.orgName !== groupName || !current.orgId) {
      throw Error('请切换到北京航空航天大学志愿者联合会的团体后台。');
    }
    const groupId = String(current.orgId);
    const check = () => {
      const selected = group();
      if (!onRoster() || selected?.orgName !== groupName || String(selected.orgId) !== groupId) {
        pause('当前页面或团体已切换。回到本团体「我的成员」可继续。');
      }
    };
    return {
      groupId, check, roster, details,
      rosterStatus: operation('getMemberExportTask'),
      rosterDownload: operation('downloadMemberExportTask'),
      rosterExport: operation('exportMemberOptimize'),
    };
  }

  function validatePage(value, listKey, countKey, page, size) {
    const total = Number(value?.[countKey]);
    const items = value?.[listKey] ?? [];
    const expected = Math.min(size, Math.max(0, total - (page - 1) * size));
    if (value?.[countKey] == null || !Number.isSafeInteger(total) || total < 0 ||
        !Array.isArray(items) || items.length !== expected) {
      throw Error('官网分页条数与公布的总数不一致。');
    }
    return {items, total};
  }

  async function request(site, method, params) {
    if (stop) throw Error(pauseReason);
    const now = performance.now();
    const slot = Math.max(now, nextStart);
    nextStart = slot + minInterval;
    if (slot > now) await new Promise(resolve => setTimeout(resolve, slot - now));
    if (stop) throw Error(pauseReason);
    site.check();
    try {
      const response = await site[method](params);
      site.check();
      if (!response?.success) {
        const error = Error('官网未返回成功。');
        error.code = String(response?.code ?? response?.data?.resultCode ?? response?.status ?? '');
        throw error;
      }
      return response.data?.resultData;
    } catch (error) {
      const code = String(error.response?.status ?? error.code ?? '');
      if (code === '429') pause('官网限制了请求频率。已保存进度，请稍后继续。');
      if (code === '401' || code === '403') pause('登录或团体权限有变化。重新进入团体后台后可继续。');
      throw error;
    }
  }

  async function retry(action) {
    try {
      return await action();
    } catch (first) {
      if (stop) throw first;
      await new Promise(resolve => setTimeout(resolve, 850));
      return action();
    }
  }

  async function listMembers(site) {
    const members = [];
    const seen = new Set();
    let total = null;
    for (let page = 1; total === null || members.length < total; page += 1) {
      const result = await retry(async () => validatePage(
        await request(site, 'roster', {pageNo: page, pageSize: rosterSize}),
        'dataList', 'totalCount', page, rosterSize,
      ));
      total ??= result.total;
      if (result.total !== total) throw Error('采集期间正式成员人数发生变化，请重新读取名单。');
      for (const row of result.items) {
        const uid = String(row.uid ?? '');
        if (!uid || seen.has(uid)) throw Error('正式成员名单出现缺失或重复编号，请重新读取名单。');
        seen.add(uid);
        members.push({
          uid,
          number: String(row.userNumber ?? ''),
          name: String(row.name ?? ''),
          gender: row.gender ?? '',
          age: row.age ?? '',
          role: row.role ?? '',
          region: [row.city, row.district].filter(Boolean).join(' / '),
          joinedAt: row.createTime ?? '',
          groupHours: row.totalDuration ?? '',
          groupYearHours: row.thisYearTotalDuration ?? '',
        });
      }
      status('读取正式成员名单：' + members.length + ' / ' + total);
    }
    return members;
  }

  async function readDetail(site, uid, size) {
    const records = [];
    let total = null;
    for (let page = 1; total === null || records.length < total; page += 1) {
      const data = await request(site, 'details', {uid, pageNo: page, pageSize: size});
      const result = validatePage(data, 'userActivityList', 'activityCount', page, size);
      total ??= result.total;
      if (result.total !== total) throw Error('该成员明细总数发生变化。');
      for (const row of result.items) {
        const hours = row.duration_hour;
        if (hours == null || String(hours).trim() === '' || !Number.isFinite(Number(hours))) {
          throw Error('该成员有无法核对的时长值。');
        }
        records.push({
          name: row.activity_name ?? '',
          date: row.time ?? '',
          hours: Number(hours),
          notes: row.notes ?? '',
        });
      }
    }
    return records;
  }

  function readMember(site, uid) {
    return retry(async () => {
      try {
        return await readDetail(site, uid, detailSize);
      } catch (error) {
        if (stop) throw error;
        if (error.code !== '50001' && !error.message.includes('分页条数')) throw error;
        return readDetail(site, uid, rosterSize);
      }
    });
  }

  const dialog = document.createElement('dialog');
  dialog.style.cssText = 'width:min(535px,calc(100vw - 36px));border:1px solid #718baa;border-radius:10px;padding:20px;color:#172b41;background:#f6f9fc';
  dialog.innerHTML = '<h2>志愿服务时长同步</h2><p>按正式成员采集个人服务时长。采集时保持「我的成员」标签页打开，切换其他标签页可继续后台读取。</p><p role="status" aria-live="polite"></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" data-action="probe">试读</button><button type="button" class="primary" data-action="start">开始或继续同步</button><button type="button" data-action="pause">暂停</button><button type="button" data-action="export">导出 ZIP</button><button type="button" data-action="new">新一轮同步</button><button type="button" data-action="close">关闭</button></div>';
  shadow.append(dialog);
  const message = dialog.querySelector('[role=status]');
  const buttons = Object.fromEntries([...dialog.querySelectorAll('[data-action]')].map(button => [button.dataset.action, button]));
  function status(text) { message.textContent = text; }
  function controls(run, done) {
    buttons.pause.disabled = !active || stop;
    buttons.start.disabled = active || (run != null && done === run.members.length);
    buttons.probe.disabled = active;
    buttons.export.disabled = active || !run;
    buttons.new.disabled = active || !run || done !== run.members.length;
  }
  async function info() {
    const run = await loadRun();
    const done = run ? (await completed(run.id)).length : 0;
    controls(run, done);
    return {run, done};
  }

  async function sync(site, refresh) {
    let run = await loadRun();
    if (run && run.groupId !== site.groupId) throw Error('本地进度所属团体与当前团体不一致。');
    if (!run || refresh) {
      if (refresh && run && (await completed(run.id)).length !== run.members.length) {
        throw Error('请先完成当前同步。');
      }
      const members = await listMembers(site);
      run = {id: crypto.randomUUID(), groupId: site.groupId, startedAt: new Date().toISOString(), members};
      await saveRun(run);
    }
    const existing = new Set(await completed(run.id));
    const jobs = run.members.filter(member => !existing.has(member.uid));
    const failures = [];
    let done = existing.size;
    let next = 0;
    let fatal;
    status('正在同步个人时长：' + done + ' / ' + run.members.length);
    async function worker() {
      while (!stop && next < jobs.length) {
        const member = jobs[next++];
        try {
          const records = await readMember(site, member.uid);
          if (stop) return;
          await saveDetail({uid: member.uid, runId: run.id, records, checkedAt: new Date().toISOString()});
          done += 1;
        } catch (error) {
          if (!stop) {
            failures.push(member.uid);
            if (failures.length >= 12) {
              stop = true;
              pauseReason = '本轮多次读取失败，已暂停并保存成功记录。';
              fatal = error;
            }
          }
        }
        status('已保存 ' + done + ' / ' + run.members.length + ' 人；本轮失败 ' + failures.length + ' 人');
      }
    }
    await Promise.all(Array.from({length: concurrency}, () => worker()));
    if (fatal) status(pauseReason + ' ' + fatal.message);
    else if (stop) status(pauseReason + ' 已保存 ' + done + ' / ' + run.members.length + ' 人。');
    else status('已保存 ' + done + ' / ' + run.members.length + ' 人。' +
      (failures.length ? '再次点击「开始或继续同步」可补采。' : '可以导出。'));
  }

  function csvValue(value) {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }

  async function exportZip() {
    const run = await loadRun();
    if (!run) throw Error('还没有已读取的名单。');
    const snapshots = await dbRequest('details', store => store.index('runId').getAll(sameRun(run.id)));
    const byId = new Map(snapshots.map(result => [result.uid, result]));
    const members = [['志愿者编号', '姓名', '性别代码', '年龄', '角色代码', '区域代码', '申请时间', '本团体总时长', '本团体今年时长', '个人明细核验状态', '个人明细条数', '个人明细时长', '来源成员ID']];
    const details = [['志愿者编号', '活动名称', '参与日期', '活动时长（小时）', '备注', '来源成员ID']];
    for (const member of run.members) {
      const snapshot = byId.get(member.uid);
      const rows = snapshot?.records ?? [];
      members.push([
        member.number, member.name, member.gender, member.age, member.role, member.region,
        member.joinedAt, member.groupHours, member.groupYearHours, snapshot ? '已核验' : '待同步',
        snapshot ? rows.length : '', snapshot ? rows.reduce((total, row) => total + row.hours, 0) : '', member.uid,
      ]);
      for (const row of rows) details.push([member.number, row.name, row.date, row.hours, row.notes, member.uid]);
    }
    const file = new JSZip();
    for (const [name, rows] of [['正式成员.csv', members], ['个人时长明细.csv', details]]) {
      file.file(name, '\uFEFF' + rows.map(row => row.map(csvValue).join(',')).join('\r\n'));
    }
    const complete = snapshots.length === run.members.length;
    file.file('采集状态.json', JSON.stringify({
      group: groupName, startedAt: run.startedAt, exportedAt: new Date().toISOString(),
      complete, memberCount: run.members.length, completedCount: snapshots.length, recordCount: details.length - 1,
    }, null, 2));
    const blob = await file.generateAsync({type: 'blob', compression: 'STORE'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = '志愿北京个人时长-' + (complete ? '全量' : '部分') + '-' + new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Shanghai'}).format(new Date(run.startedAt)) + '.zip';
    shadow.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    status('已生成 ' + snapshots.length + ' 人的明细导出。');
  }

  async function locked(task, collect = false) {
    if (active) return;
    active = true;
    stop = false;
    pauseReason = '';
    nextStart = 0;
    controls(null, 0);
    buttons.pause.disabled = !collect;
    try {
      await navigator.locks.request('buaa-volunteer-detail-sync', {ifAvailable: true}, async lock => {
        if (!lock) throw Error('另一个「我的成员」页面正在读取或导出。');
        await task();
      });
    } catch (error) {
      status(error.message || '操作失败。');
    } finally {
      active = false;
      await info().catch(error => status(error.message));
    }
  }

  buttons.start.addEventListener('click', () => locked(async () => sync(await siteApi(), false), true));
  buttons.new.addEventListener('click', () => locked(async () => sync(await siteApi(), true), true));
  buttons.pause.addEventListener('click', () => {
    stop = true;
    pauseReason = '已暂停。';
    buttons.pause.disabled = true;
    status('正在保存已完成的记录并暂停。');
  });
  buttons.probe.addEventListener('click', () => locked(async () => {
    status('正在试读名单和一位成员的明细。');
    const site = await siteApi();
    const roster = validatePage(await request(site, 'roster', {pageNo: 1, pageSize: rosterSize}), 'dataList', 'totalCount', 1, rosterSize);
    const member = roster.items.find(row => Number(row.totalDuration) > 0) ?? roster.items[0];
    if (!member) throw Error('当前团体暂无正式成员。');
    const detail = validatePage(await request(site, 'details', {uid: member.uid, pageNo: 1, pageSize: detailSize}), 'userActivityList', 'activityCount', 1, detailSize);
    status('试读成功：名单 ' + roster.total + ' 人，成员明细首批 ' + detail.items.length + ' / ' + detail.total + ' 条。');
  }));
  buttons.export.addEventListener('click', () => locked(exportZip));
  buttons.close.addEventListener('click', () => dialog.close());

  const autoInterval = 3 * 60 * 1000;
  const autoBatchSize = 240;
  const rosterInterval = 24 * 60 * 60 * 1000;
  const rosterVersion = run => run.id + ':' + (run.rosterAt || run.startedAt);
  const rosterIdentityCheck = 2 * 60 * 1000;
  const rosterExportCooldown = 30 * 60 * 1000;
  const named = value => value && !/[＊*×•]/.test(value);

  async function rosterNames(run, site) {
    if (!site.rosterStatus || !site.rosterDownload || !site.rosterExport ||
        run.members.every(member => named(member.name))) return null;
    const base = rosterVersion(run);
    return navigator.locks.request('buaa-volunteer-roster-names', {ifAvailable: true}, async lock => {
      const old = await dbRequest('state', store => store.get('rosterNames'));
      if (!lock || (old?.base === base && (old.complete || old.nextCheck > Date.now()))) {
        return old?.base === base ? old : null;
      }
      const state = {
        base, entries: old?.entries ?? [], complete: false,
        taskId: old?.taskId ?? '', requested: old?.requested || 0,
        nextCheck: Date.now() + rosterIdentityCheck,
      };
      try {
        const task = await request(site, 'rosterStatus', {});
        const taskId = String(task?.taskId || '');
        const expected = new Set(run.members.map(member => member.number).filter(Boolean));
        if (task?.status === '2' && taskId && taskId !== state.taskId) {
          site.check();
          const blob = await site.rosterDownload({});
          if (!blob?.arrayBuffer || blob.size > 20 * 1024 * 1024) throw Error('正式成员导出格式异常。');
          const workbook = new ExcelJS.Workbook();
          await workbook.xlsx.load(await blob.arrayBuffer());
          const sheet = workbook.worksheets[0];
          const headers = new Map();
          sheet.getRow(1).eachCell((cell, column) => headers.set(cell.text.trim(), column));
          const nameColumn = headers.get('姓名');
          const idColumn = headers.get('志愿者编号');
          if (!nameColumn || !idColumn) throw Error('正式成员导出缺少姓名或志愿者编号。');
          const found = new Map();
          const conflicts = new Set();
          sheet.eachRow((row, index) => {
            if (index === 1) return;
            const number = row.getCell(idColumn).text.trim();
            const name = row.getCell(nameColumn).text.trim();
            if (!expected.has(number) || !named(name)) return;
            if (found.has(number) && found.get(number) !== name) conflicts.add(number);
            found.set(number, name);
          });
          for (const id of conflicts) found.delete(id);
          site.check();
          state.entries = [...found];
          state.taskId = taskId;
        }
        const available = new Set(state.entries.map(([number]) => number));
        state.complete = run.members.every(member => named(member.name) || available.has(member.number));
        if (!state.complete && !['0', '1'].includes(task?.status) &&
            Date.now() - state.requested > rosterExportCooldown) {
          state.requested = Date.now();
          await request(site, 'rosterExport', {ids: []});
        }
      } catch (error) {
        if (stop) throw error;
        state.nextCheck = Date.now() + rosterIdentityCheck;
      }
      await dbRequest('state', store => store.put(state, 'rosterNames'), 'readwrite');
      return state;
    });
  }

  async function announceRoster(run, site) {
    const identities = await rosterNames(run, site);
    const names = new Map(identities?.entries || []);
    const revision = rosterVersion(run) + ':' + (identities?.taskId || 'base');
    const prior = await GM.getValue(monitorKeys.roster);
    if (prior?.revision !== revision) {
      const members = run.members.map(({uid, name, number}) => ({uid, name: names.get(number) || name, number}));
      await GM.setValue(monitorKeys.roster, {revision, members});
    }
    return revision;
  }

  async function monitorScope(run, revision, previous) {
    if (previous?.enabled === false) return previous;
    if (previous?.revision === revision && Date.now() - (previous.schoolAt || 0) < rosterInterval) return previous;
    const available = await GM.getValue(monitorKeys.roster);
    if (available?.revision !== revision || !available.members.some(member => named(member.name))) return null;
    try {
      let cached = await dbRequest('state', store => store.get('schoolRoster'));
      if (!cached || Date.now() - cached.loadedAt >= rosterInterval) {
        const response = await fetch('https://liuhaoyuray.github.io/buaa-team-schedule-2026/students/roster.json', {credentials: 'omit'});
        if (!response.ok) throw Error('工作台在校名册暂未加载。');
        const value = validateMonitorSchool(await response.json());
        cached = {records: value.records, loadedAt: Date.now()};
        await dbRequest('state', store => store.put(cached,'schoolRoster'), 'readwrite');
      }
      const latest = await GM.getValue(monitorKeys.scope);
      if (latest?.enabled === false) return latest;
      const confirmed = latest?.confirmed || previous?.confirmed || {};
      const members = matchStudents(cached.records, available.members, confirmed);
      const uids = members.filter(member => member.match === 'confirmed' || member.match === 'candidate').map(member => member.uid);
      const scope = {revision, enabled: true, schoolAt: cached.loadedAt, confirmed, uids};
      await GM.setValue(monitorKeys.scope, scope);
      return scope;
    } catch {
      if (!previous) return null;
      const current = new Set(run.members.map(member => member.uid));
      return {...previous, revision, uids: previous.uids.filter(uid => current.has(uid))};
    }
  }


  async function autoReport(revision, scope, snapshots) {
    const wanted = new Set(scope.uids);
    const findings = [];
    const changes = [];
    let checked = 0;
    let latest = '';
    const cutoff = new Date(Date.now() - 7 * 86400000).toISOString();
    for (const snapshot of snapshots.values()) {
      if (!wanted.has(snapshot.uid)) continue;
      checked += 1;
      latest = snapshot.checkedAt > latest ? snapshot.checkedAt : latest;
      const result = volunteerFindings(snapshot);
      if (result.activity.length || result.day.length) findings.push(result);
      changes.push(...(snapshot.changes || []).filter(change => change.seenAt >= cutoff));
    }
    changes.sort((a, b) => b.seenAt.localeCompare(a.seenAt));
    await GM.setValue(monitorKeys.report, {
      revision: crypto.randomUUID(), rosterRevision: revision,
      watched: scope.uids.length, checked, latest, findings, changes: changes.slice(0, 600),
    });
  }

  async function automaticSync() {
    if (!onRoster() || active) return;
    const heartbeat = async (state, description = '') => GM.setValue(monitorKeys.progress, {
      time: new Date().toISOString(), state, description,
    });
    active = true;
    stop = false;
    pauseReason = '';
    nextStart = 0;
    controls(null, 0);
    buttons.pause.disabled = false;
    try {
      await navigator.locks.request('buaa-volunteer-detail-sync', {ifAvailable: true}, async lock => {
        if (!lock) {
          const run = await loadRun();
          if (run) {
            const site = await siteApi();
            if (run.groupId !== site.groupId) throw Error('本机同步状态与当前团体不同。');
            const revision = await announceRoster(run, site);
            const scope = await monitorScope(run, revision, await GM.getValue(monitorKeys.scope));
            if (scope?.enabled && scope.revision === revision) {
              const currentMembers = new Set(run.members.map(member => member.uid));
              const snapshots = await dbRequest('details', store => store.index('runId').getAll(sameRun(run.id)));
              await autoReport(revision, {...scope, uids: scope.uids.filter(uid => currentMembers.has(uid))},
                new Map(snapshots.map(result => [result.uid, result])));
            }
          }
          await heartbeat('syncing', '正在读取另一标签页已保存的采集结果。');
          return;
        }
        let run = await loadRun();
        const [previousScope, state] = await Promise.all([
          GM.getValue(monitorKeys.scope), dbRequest('state', store => store.get('auto')),
        ]);
        if (previousScope?.enabled === false) {
          if (run) await announceRoster(run, await siteApi());
          await heartbeat('disabled');
          return;
        }
        const site = await siteApi();
        if (run && run.groupId !== site.groupId) throw Error('本机同步状态与当前团体不同。');
        if (!run || Date.now() - Date.parse(run.rosterAt || run.startedAt) > rosterInterval) {
          await heartbeat('roster', '正在读取正式成员名单。');
          const members = await listMembers(site);
          const now = new Date().toISOString();
          run = {...(run || {id: crypto.randomUUID(), groupId: site.groupId, startedAt: now}), rosterAt: now, members};
          await saveRun(run);
        }
        const revision = await announceRoster(run, site);
        const scope = await monitorScope(run, revision, previousScope);
        if (!scope || scope.revision !== revision) {
          await heartbeat('matching', '正在准备正式成员姓名和在校名册。');
          return;
        }
        if (!scope.uids.length) {
          await heartbeat('matching', '当前范围还没有可监控的成员。');
          return;
        }
        const scopeId = JSON.stringify(scope.uids);
        if (state?.revision === revision && state.scopeId === scopeId && state.due > Date.now()) {
          await heartbeat('scheduled');
          return;
        }
        const groupMembers = new Set(run.members.map(member => member.uid));
        const effectiveScope = {...scope, uids: scope.uids.filter(uid => groupMembers.has(uid))};
        const snapshots = new Map((await dbRequest('details', store => store.index('runId').getAll(sameRun(run.id))))
          .map(result => [result.uid, result]));
        const failedUntil = {...(state?.revision === revision ? state.failedUntil : {})};
        const pending = effectiveScope.uids.filter(uid => (failedUntil[uid] || 0) <= Date.now()).sort((a, b) =>
          (snapshots.get(a)?.checkedAt || '').localeCompare(snapshots.get(b)?.checkedAt || ''));
        const due = Date.now() + autoInterval;
        await autoReport(revision, effectiveScope, snapshots);
        await heartbeat('syncing', '正在读取本批在校范围的个人明细。');
        let next = 0;
        let failures = 0;
        let done = 0;
        const total = Math.min(autoBatchSize, pending.length);
        async function worker() {
          while (!stop && next < total) {
            const uid = pending[next++];
            try {
              const records = await readMember(site, uid);
              if (stop) return;
              const previous = snapshots.get(uid);
              const checkedAt = new Date().toISOString();
              const result = {uid, runId: run.id, records, checkedAt};
              result.changes = [...(previous?.changes || []), ...volunteerChanges(previous, result, checkedAt)].slice(-100);
              await saveDetail(result);
              snapshots.set(uid, result);
              delete failedUntil[uid];
              done += 1;
            } catch {
              if (!stop) failedUntil[uid] = Date.now() + 20 * 60 * 1000;
              if (!stop && ++failures >= 8) {
                stop = true;
                pauseReason = '官网多次读取失败，保留已同步内容，稍后重试。';
              }
            }
            status('自动同步本批：' + done + ' / ' + total);
          }
        }
        await Promise.all(Array.from({length: concurrency}, () => worker()));
        await autoReport(revision, effectiveScope, snapshots);
        const nextDue = stop ? Date.now() + 10 * 60 * 1000 : Math.max(due, Date.now() + 20000);
        await dbRequest('state', store => store.put({revision, scopeId, due: nextDue, failedUntil}, 'auto'), 'readwrite');
        await heartbeat(stop ? 'paused' : 'scheduled', pauseReason || '本批已保存 ' + done + ' 人。');
      });
    } catch (error) {
      await heartbeat('paused', error.message || '同步暂不可用。').catch(() => {});
    } finally {
      active = false;
      await info().catch(error => status(error.message));
    }
  }

  if (typeof GM !== 'undefined' && location.hostname === hostName) {
    const tick = () => automaticSync().catch(() => {});
    setInterval(tick, 30000);
    setTimeout(tick, 3000);
  }

  return {
    onRoster,
    open() {
      if (!onRoster()) {
        location.hash = '/volunteerManage/myMembers';
        return;
      }
      if (!dialog.open) dialog.showModal();
      if (!active) info().then(({run, done}) => {
        status(run ? '本地已保存 ' + done + ' / ' + run.members.length + ' 人。' : '可先试读，再开始同步。');
      }).catch(error => status(error.message));
    },
  };
}
