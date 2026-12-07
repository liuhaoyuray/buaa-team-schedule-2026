import { readMonitorData } from './access.mjs';
import { monitorGitHubRequest, publishMonitorBatch } from './publish-api.mjs';
import { publishGroup } from './publish-model.mjs';

const field = id => document.getElementById(id);
const notice = text => { field('status').textContent = text; };
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const tokenField = field('token');
const passwordField = field('password');
const submit = field('publish');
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

async function openPublisher() {
  if (window.top!==window.self || !/^\d{13}-[0-9a-f-]{36}$/.test(id)) {
    notice('请在志愿北京工作台采集完成后，点击「同步到监控平台」。');
    return;
  }
  const batch = await selectedBatch();
  field('batch-summary').textContent = '本轮采集批次共有 '+batch.members.length+' 人。';
  field('batch-summary').hidden = false;
  field('credentials').hidden = false;
  notice('填写凭据后即可发布。');
  submit.addEventListener('click',async ()=>{
    if (!passwordField.reportValidity() || !tokenField.reportValidity()) return;
    const password = passwordField.value;
    const token = tokenField.value.trim();
    if (!token || /\s/.test(token)) {
      notice('请输入完整的 GitHub 仓库写入令牌。');
      return;
    }
    submit.disabled = passwordField.disabled = tokenField.disabled = true;
    try {
      const result = await publishMonitorBatch({batch,password,github:monitorGitHubRequest(token),progress:notice});
      const details = publishSummary(result.stats);
      if (!result.capturedAt) {
        notice('本次没有需要发布的记录'+details+'。');
        return;
      }
      field('credentials').hidden = true;
      field('monitor-link').hidden = false;
      passwordField.value = tokenField.value = '';
      const summary = result.stats.updated+' 人'+details;
      notice('已提交 '+summary+'，正在等待监控平台发布…');
      void transfer('clear');
      await checkDeployment(result.capturedAt,result.key,summary);
    } catch (error) {
      notice(error.message || '同步失败，采集数据仍可重新提交。');
    } finally {
      submit.disabled = passwordField.disabled = tokenField.disabled = false;
    }
  });
}
openPublisher().catch(error=>notice(error.message));
