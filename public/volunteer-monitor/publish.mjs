import { readMonitorData, unlockMonitorData } from './access.mjs';
import { checkMonitorWriteAccess, monitorGitHubRequest, publishMonitorBatch, publishProjectCatalog } from './publish-api.mjs?v=16';
import { projectCatalogFile,projectCatalogKind } from './project-catalog.mjs?v=1';
import { clearDeviceToken, readDeviceToken, rememberDeviceToken, unlockDeviceToken } from './device-publish-token.mjs';
import { publishGroup } from './publish-model.mjs';

const field = id => document.getElementById(id);
const notice = text => { field('status').textContent = lab ? text.replaceAll('令牌','密钥') : text; };
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const tokenField = field('token');
const passwordField = field('password');
const submit = field('publish');
const remember = field('remember-token');
const forget = field('clear-token');
const deviceNotice = field('device-token-status');
const request = location.hash.slice(1);
const automatic = request.startsWith('auto-');
const id = automatic ? request.slice(5) : request;
const cancelWait = field('cancel-wait');
const lab = location.origin==='https://buaavolunteer.cpolar.top';
if(lab){
  field('token-label').textContent='实验室同步密钥';
  field('remember-option').lastChild.textContent=' 同步成功后在此浏览器记住密钥';
  forget.textContent='清除本机密钥';
  field('token-help').textContent='首次使用请填入专用同步密钥。勾选下方选项后，这台设备下次只需输入看板密码。';
  remember.checked=true;
}
async function labRequest(op,token,value) {
  if(!/^buaa-[A-Za-z0-9_-]{43}$/.test(token))throw Error('请使用实验室专用同步密钥。');
  const compressed=value instanceof Blob;
  const response=await fetch('/vm-api/'+op,{
    method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
    headers:{'X-Buaa':'monitor-v1','Authorization':'Bearer '+token,
      'Content-Type':compressed?'application/octet-stream':'application/json'},
    body:compressed?value:JSON.stringify(value),signal:AbortSignal.timeout(compressed?240000:45000)
  });
  if(!response.ok)throw Error(({401:'看板密码不正确。',403:'同步密钥不正确。',409:'另一批数据正在入库，请稍后重试。',413:'批次过大，请分批同步。'})[response.status]||'暂时无法连接实验室服务，请稍后重试。');
  return response.json();
}
async function sendToLab(batch,password,token){
  notice('正在验证同步权限…');
  await labRequest('check',token,{password});
  notice('正在压缩并上传本批数据…');
  const body=await new Response(new Blob([JSON.stringify(batch)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  const {job}=await labRequest('batch',token,body);
  notice('上传完成，正在核对学生并更新统计…');
  for(let i=0;i<180;i++){
    await sleep(3000);
    const status=await labRequest('job',token,{job});
    if(status.state==='done')return status.result;
    if(status.state==='error')throw Error('批次未通过校验，原有看板数据已保留。');
  }
  throw Error('入库尚未确认，请稍后重新提交同一批次。');
}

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

async function waitForDraft({allowWaiting=false,signal} = {}) {
  const expires = Number(id.slice(0,13));
  const deadline = signal ? expires : Math.min(expires,Date.now()+35000);
  let unavailable = 0;
  while (Date.now()<deadline && !signal?.aborted) {
    const draft = await transfer('read');
    if (signal?.aborted) break;
    if (draft.state==='error') throw Error(draft.message || '插件未能准备采集批次。');
    if (draft.state==='cleared' || (signal && draft.state==='missing')) {
      throw new DOMException('本次自动同步已取消或过期。','AbortError');
    }
    if (draft.state==='unavailable' && ++unavailable===6) break;
    if (draft.state!=='unavailable') unavailable = 0;
    if (draft.state==='ready' || (allowWaiting && draft.state==='waiting')) return draft;
    await sleep(signal ? 2500 : 350);
  }
  if (signal?.aborted) throw new DOMException('已取消本次自动同步。','AbortError');
  if (Date.now()>=expires) throw new DOMException('本次同步已过期，请在志愿北京工作台重新打开。','AbortError');
  throw Error('未能读取采集批次。请确认本浏览器的篡改猴已启用，并从志愿北京工作台重新打开。');
}

async function readBatch(draft) {
  const bytes = Uint8Array.from(atob(draft.payload),char=>char.charCodeAt(0));
  const json = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const batch = await new Response(json).json();
  if (batch?.group===publishGroup && batch.kind===projectCatalogKind && batch.projects?.length) {
    field('batch-summary').textContent = '活动台账共有 '+batch.projects.length+' 个活动。';
    field('batch-summary').hidden = false;
    return batch;
  }
  if (batch?.group!==publishGroup || !batch.members?.length) throw Error('采集批次格式异常。');
  const range = batch.scope==='target' ? '目标名单' : batch.scope==='group' ? '全团采集' : '本轮采集';
  field('batch-summary').textContent = range+'批次共有 '+batch.members.length+' 人。';
  field('batch-summary').hidden = false;
  return batch;
}

async function authorizeBeforeCollection(password,github) {
  try {
    await unlockMonitorData(import.meta.url,'directory.bin',password);
  } catch (error) {
    if (error.name==='OperationError') throw Error('监控平台访问密码不正确。');
    throw error;
  }
  await checkMonitorWriteAccess(github);
}

function publishSummary(stats) {
  const details = [];
  if (stats.skipped) details.push(stats.skipped+' 人未通过在校学号核验，已跳过');
  if (stats.stale) details.push(stats.stale+' 人线上数据已是同一版本或更新');
  if (stats.invalid) details.push(stats.invalid+' 人资料或明细需核对');
  return details.length ? ' · '+details.join(' · ') : '';
}

async function checkDeployment(capturedAt,key,summary,projects) {
  for (let attempt=0;attempt<12;attempt++) {
    const directory = await readMonitorData(import.meta.url,projects ? projectCatalogFile : 'directory.bin',key,{
      cache:'no-store',signal:AbortSignal.timeout(5000),
    }).catch(()=>null);
    if (Date.parse(projects ? directory?.publishedAt : directory?.capturedAt)>=Date.parse(capturedAt)) {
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
  const draft = await waitForDraft({allowWaiting:automatic});
  const batch = draft.state==='ready' ? await readBatch(draft) : null;
  field('credentials').hidden = false;
  if (automatic) {
    submit.textContent = '授权并等待采集';
    notice('可先授权，采集完成后自动发布。');
  } else {
    notice(saved ? '输入看板密码即可同步。' : '填写看板密码和令牌后即可同步。');
  }
  let waiting;
  cancelWait.addEventListener('click',()=>{
    waiting?.abort();
    cancelWait.hidden = true;
    void transfer('clear');
  });
  submit.addEventListener('click',async ()=>{
    if (!passwordField.reportValidity() || (!saved && !tokenField.reportValidity())) return;
    const password = passwordField.value;
    let token = tokenField.value.trim();
    const shouldRemember = !saved && !field('remember-option').hidden && remember.checked;
    if (!saved && (!token || /\s/.test(token))) {
      notice(lab?'请输入实验室同步密钥。':'请输入完整的 GitHub 仓库写入令牌。');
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
      const github = lab ? null : monitorGitHubRequest(token);
      let readyBatch = batch;
      if (automatic) {
        notice('正在验证看板密码和写入权限…');
        if(lab)await labRequest('check',token,{password});
        else await authorizeBeforeCollection(password,github);
        if (!readyBatch) {
          field('credentials').hidden = true;
          passwordField.value = tokenField.value = '';
          cancelWait.hidden = false;
          waiting = new AbortController();
          notice('授权完成。请保留本页，志愿北京采集完成后会自动同步。');
          readyBatch = await readBatch(await waitForDraft({signal:waiting.signal}));
          if (waiting.signal.aborted) throw Error('已取消本次自动同步。');
          waiting = null;
          cancelWait.hidden = true;
        }
      }
      const projects = readyBatch.kind===projectCatalogKind;
      const publish = projects ? publishProjectCatalog : publishMonitorBatch;
      const result = lab ? await sendToLab(readyBatch,password,token) : await publish({batch:readyBatch,password,github,progress:notice});
      const details = projects ? '' : publishSummary(result.stats);
      if(lab && !result.capturedAt && shouldRemember){await rememberDeviceToken(password,token);saved=true;showDeviceToken(true);}
      if (!result.capturedAt) {
        notice('本次没有可更新的记录'+details+'。');
        if (automatic) {
          field('credentials').hidden = true;
          passwordField.value = tokenField.value = '';
          void transfer('clear');
        }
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
      const summary = projects ? result.changed+' 个活动' : result.stats.updated+' 人'+details;
      notice('已提交 '+summary+'，正在等待监控平台发布…');
      void transfer('clear');
      if(lab)notice('已同步到实验室看板 · '+summary);
      else await checkDeployment(result.capturedAt,result.key,summary,projects);
    } catch (error) {
      const cancelled = waiting?.signal.aborted || error.name==='AbortError';
      field('credentials').hidden = Boolean(cancelled);
      const message = error.message || '同步失败，采集数据仍可重新提交。';
      notice(saved && error.status===401 ? message+' 请清除本机令牌，再输入有效令牌。' : message);
    } finally {
      waiting = null;
      cancelWait.hidden = true;
      submit.disabled = passwordField.disabled = tokenField.disabled = remember.disabled = forget.disabled = false;
    }
  });
}
openPublisher().catch(error=>notice(error.message));
