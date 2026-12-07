import { readMonitorData } from './access.mjs';
import { monitorGitHubRequest, publishMonitorBatch } from './publish-api.mjs';
import { clearDeviceToken, readDeviceToken, rememberDeviceToken, unlockDeviceToken } from './device-publish-token.mjs';
import { publishGroup } from './publish-model.mjs';

const field = id => document.getElementById(id);
const notice = text => { field('status').textContent = text; };
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const tokenField = field('token');
const passwordField = field('password');
const submit = field('publish');
const remember = field('remember-token');
const forget = field('clear-token');
const deviceNotice = field('device-token-status');
const id = location.hash.slice(1);

function transfer(type) {
  return new Promise(resolve=>{
    function receive(event) {
      let value;
      try { value = JSON.parse(event.detail); } catch { return; }
      if (value.id!==id || value.type!==type) return;
      document.removeEventListener('buaa-monitor-publish-result',receive);
      clearTimeout(timeout);
      resolve(value);
    }
    const timeout = setTimeout(()=>{
      document.removeEventListener('buaa-monitor-publish-result',receive);
      resolve({state:'unavailable'});
    },1000);
    document.addEventListener('buaa-monitor-publish-result',receive);
    document.dispatchEvent(new CustomEvent('buaa-monitor-publish-request',{
      detail:JSON.stringify({id,type}),
    }));
  });
}

async function selectedBatch() {
  let unavailable = 0;
  for (let attempt=0;attempt<90;attempt++) {
    const draft = await transfer('read');
    if (draft.state==='error') throw Error(draft.message || '插件未能准备采集批次。');
    if (draft.state==='cleared' || (draft.state==='unavailable' && ++unavailable===6)) break;
    if (draft.state!=='unavailable') unavailable = 0;
    if (draft.state==='ready') {
      const bytes = Uint8Array.from(atob(draft.payload),char=>char.charCodeAt(0));
      const json = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const batch = await new Response(json).json();
      if (batch?.group!==publishGroup || !batch.members?.length) throw Error('采集批次格式异常。');
      return batch;
    }
    await sleep(350);
  }
  throw Error('未能读取采集批次。请确认本浏览器的篡改猴已启用，并从志愿北京工作台重新打开。');
}

function publishSummary(stats) {
  const details = [];
  if (stats.unlinked) details.push(stats.unlinked+' 人未核实在校身份或姓名有变化');
  if (stats.stale) details.push(stats.stale+' 人线上数据已是同一版本或更新');
  if (stats.invalid) details.push(stats.invalid+' 人资料或明细需核对');
  return details.length ? ' · '+details.join(' · ') : '';
}

async function checkDeployment(capturedAt,key,summary) {
  for (let attempt=0;attempt<12;attempt++) {
    const directory = await readMonitorData(import.meta.url,'directory.bin',key,{
      cache:'no-store',signal:AbortSignal.timeout(5000),
    }).catch(()=>null);
    if (Date.parse(directory?.capturedAt)>=Date.parse(capturedAt)) {
      notice('已同步 '+summary);
      return;
    }
    await sleep(6000);
  }
  notice('已提交 '+summary+'。GitHub Pages 正在发布，稍后刷新监控平台。');
}

function showDeviceToken(saved, message = '') {
  field('new-token').hidden = saved;
  forget.hidden = !saved;
  field('device-token-settings').hidden = !saved && !message;
  deviceNotice.textContent = message || '已在此浏览器加密记住令牌。同步时只需输入看板密码。';
}

async function openPublisher() {
  if (window.top!==window.self) return;
  let saved = false;
  try {
    saved = Boolean(await readDeviceToken());
  } catch {
    field('remember-option').hidden = true;
    showDeviceToken(false,'浏览器暂时无法保存令牌。本次仍可手动输入。');
  }
  if (saved) showDeviceToken(true);
  forget.addEventListener('click',async ()=>{
    forget.disabled = true;
    submit.disabled = true;
    try {
      await clearDeviceToken();
      saved = false;
      tokenField.value = '';
      remember.checked = false;
      showDeviceToken(false,'已清除本机令牌。');
    } catch {
      deviceNotice.textContent = '未能清除本机令牌，请重试。';
    } finally {
      forget.disabled = false;
      submit.disabled = false;
    }
  });
  if (!/^\d{13}-[0-9a-f-]{36}$/.test(id)) {
    notice('请在志愿北京工作台采集完成后，点击「同步到监控平台」。');
    return;
  }
  const batch = await selectedBatch();
  field('batch-summary').textContent = '本轮采集批次共有 '+batch.members.length+' 人。';
  field('batch-summary').hidden = false;
  field('credentials').hidden = false;
  notice(saved ? '输入看板密码即可同步。' : '填写看板密码和令牌后即可同步。');
  submit.addEventListener('click',async ()=>{
    if (!passwordField.reportValidity() || (!saved && !tokenField.reportValidity())) return;
    const password = passwordField.value;
    let token = tokenField.value.trim();
    const shouldRemember = !saved && !field('remember-option').hidden && remember.checked;
    if (!saved && (!token || /\s/.test(token))) {
      notice('请输入完整的 GitHub 仓库写入令牌。');
      return;
    }
    submit.disabled = passwordField.disabled = tokenField.disabled = remember.disabled = forget.disabled = true;
    try {
      if (saved) {
        const stored = await readDeviceToken();
        if (!stored) {
          saved = false;
          showDeviceToken(false,'本机令牌已清除，请重新输入。');
          return;
        }
        try {
          token = await unlockDeviceToken(password,stored);
        } catch {
          throw Error('无法解锁本机令牌，请核对看板密码。若看板密码已更改，可清除旧令牌后重新保存。');
        }
      }
      const result = await publishMonitorBatch({batch,password,github:monitorGitHubRequest(token),progress:notice});
      const details = publishSummary(result.stats);
      if (!result.capturedAt) {
        notice('本次没有需要发布的记录'+details+'。');
        return;
      }
      if (shouldRemember) {
        try {
          await rememberDeviceToken(password,token);
          saved = true;
          showDeviceToken(true);
        } catch {
          showDeviceToken(false,'本次同步已提交，浏览器未能记住令牌。');
        }
      }
      field('credentials').hidden = true;
      field('monitor-link').hidden = false;
      passwordField.value = tokenField.value = '';
      token = '';
      const summary = result.stats.updated+' 人'+details;
      notice('已提交 '+summary+'，正在等待监控平台发布…');
      void transfer('clear');
      await checkDeployment(result.capturedAt,result.key,summary);
    } catch (error) {
      const message = error.message || '同步失败，采集数据仍可重新提交。';
      notice(saved && error.status===401 ? message+' 请清除本机令牌，再输入有效令牌。' : message);
    } finally {
      submit.disabled = passwordField.disabled = tokenField.disabled = remember.disabled = forget.disabled = false;
    }
  });
}
openPublisher().catch(error=>notice(error.message));
