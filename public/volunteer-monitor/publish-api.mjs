import { decryptMonitorData, monitorDataKey } from './access.mjs';
import { mergeMonitorBatch } from './publish-model.mjs?v=7';
import { monitorChunkNames, planVolunteerMonitorView } from './view-model.mjs?v=7';
import { packMonitorRecords } from './record-files.mjs?v=1';
import { yearlyFindingFiles } from './findings-model.mjs?v=1';
import { annualFile } from './annual-model.mjs?v=1';
import { mergeProjectCatalog,projectCatalogFile } from './project-catalog.mjs?v=1';

const repository = 'https://api.github.com/repos/liuhaoyuray/buaa-team-schedule-2026';
const archivePath = '.sync/volunteer-monitor-snapshot.bin';
const publicDirectory = 'public/volunteer-monitor/';
const encoder = new TextEncoder();
const chunkName = /^u?[0-9a-f]-[0-9a-f]{16}\.bin$/;
const findingName = /^\d{4}-(activity|day)-[0-9a-f]{16}\.bin$/;
const sha = /^[0-9a-f]{40}$/;

export async function monitorDigest(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
  return Array.from(bytes, byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function encodeMonitorBytes(name, value, salt, key) {
  const json = new Blob([JSON.stringify(value)+'\n']).stream();
  const gzip = await new Response(json.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({
    name:'AES-GCM',iv,additionalData:encoder.encode(name),
  }, key, gzip));
  const bytes = new Uint8Array(salt.length+iv.length+cipher.length);
  bytes.set(salt);
  bytes.set(iv,salt.length);
  bytes.set(cipher,salt.length+iv.length);
  return bytes;
}

function toBase64(bytes) {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  const chunks = [];
  for (let start=0;start<bytes.length;start+=16384) {
    chunks.push(String.fromCharCode(...bytes.subarray(start,start+16384)));
  }
  return btoa(chunks.join(''));
}

export function monitorGitHubRequest(token, request = fetch) {
  return async function github(endpoint, {method='GET',data,raw=false} = {}) {
    const uploadingBlob = method==='POST' && endpoint==='/git/blobs';
    const timeout = uploadingBlob ? 180000 : 90000;
    const maxAttempts = method==='GET' || uploadingBlob ? 2 : 1;
    const body = data ? JSON.stringify(data) : undefined;
    for (let attempt=1; ; attempt++) {
      try {
        const response = await request(repository+endpoint,{
          method,headers:{
            Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json',
            Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',
            ...(data?{'Content-Type':'application/json'}:{}),
          },body,cache:'no-store',credentials:'omit',redirect:'error',
          signal:AbortSignal.timeout(timeout),
        });
        if (!response.ok) {
          const messages = {
            401:'GitHub 写入令牌无效或已过期。',
            403:'GitHub 拒绝访问。请核对令牌对该仓库的 Contents 读写权限。',
            404:'GitHub 上的文件不可读，请核对仓库权限。',
            429:'GitHub 暂时限制了请求频率，请稍后重试。',
          };
          if (response.status===403 && response.headers.get('x-ratelimit-remaining')==='0') {
            throw Error(messages[429]);
          }
          const error = Error(messages[response.status] || 'GitHub 提交失败（'+response.status+'）。');
          error.status = response.status;
          error.temporary = [408,500,502,503,504].includes(response.status);
          if (error.temporary) await response.body?.cancel().catch(()=>{});
          throw error;
        }
        return raw ? new Uint8Array(await response.arrayBuffer()) : await response.json();
      } catch (cause) {
        const timedOut = cause.name==='TimeoutError' || cause.name==='AbortError';
        const networkError = cause instanceof TypeError;
        const temporary = timedOut || networkError || cause.temporary;
        if (temporary && attempt<maxAttempts) {
          await new Promise(resolve=>setTimeout(resolve,750));
          continue;
        }
        if (!timedOut && !networkError) throw cause;
        const action = uploadingBlob ? '上传时长数据' : method==='GET' ? '读取线上数据' : '提交发布版本';
        const error = Error('GitHub '+action+(timedOut ? '超时' : '时网络中断')+'。已采集数据可直接重试同步。',{cause});
        error.temporary = true;
        throw error;
      }
    }
  };
}

export async function checkMonitorWriteAccess(github) {
  // Content-addressed and unreferenced. This checks Contents write without moving a branch.
  const check = await github('/git/blobs',{method:'POST',data:{
    content:'Volunteer monitor publish permission check\n',encoding:'utf-8',
  }});
  if (!sha.test(check.sha)) throw Error('GitHub 未能确认仓库写入权限。');
}

export async function publishProjectCatalog({batch,password,github,progress=()=>{}}) {
  const path = publicDirectory+projectCatalogFile;
  for (let attempt=0;attempt<3;attempt++) {
    progress('正在合并线上活动台账…');
    const {object:{sha:head}} = await github('/git/ref/heads/main');
    if (!sha.test(head)) throw Error('无法读取 GitHub 主分支。');
    const file = name=>github('/contents/'+name+'?ref='+head,{raw:true});
    const [base,directory,before] = await Promise.all([
      github('/git/commits/'+head),file(publicDirectory+'directory.bin'),
      file(path).catch(error=>{if (error.status!==404) throw error; return null;}),
    ]);
    const salt = directory.subarray(0,16);
    const key = await monitorDataKey(password,salt,['encrypt','decrypt']);
    let previous;
    try {
      if (before) previous = await decryptMonitorData(projectCatalogFile,before,key);
      else await decryptMonitorData('directory.bin',directory,key);
    } catch (error) {
      if (error.name==='OperationError') throw Error('监控平台访问密码不正确，或线上数据正在切换。');
      throw error;
    }
    const {changed,catalog} = mergeProjectCatalog(previous,batch);
    if (!changed) return {changed};
    const content = toBase64(await encodeMonitorBytes(projectCatalogFile,catalog,salt,key));
    progress('正在加密并上传 '+changed+' 个活动…');
    const {sha:blob} = await github('/git/blobs',{method:'POST',data:{content,encoding:'base64'}});
    if (!sha.test(blob)) throw Error('GitHub 未返回有效的台账文件版本。');
    const tree = await github('/git/trees',{method:'POST',data:{base_tree:base.tree.sha,
      tree:[{path,mode:'100644',type:'blob',sha:blob}]}});
    const commit = await github('/git/commits',{method:'POST',data:{
      message:'同步志愿北京活动台账',tree:tree.sha,parents:[head],
    }});
    try {
      await github('/git/refs/heads/main',{method:'PATCH',data:{sha:commit.sha,force:false}});
    } catch (error) {
      if (![409,422].includes(error.status) && !error.temporary) throw error;
      const {object} = await github('/git/ref/heads/main');
      if (object.sha!==commit.sha) {
        if (attempt===2 || (object.sha===head && !error.temporary)) throw error;
        continue;
      }
    }
    return {changed,capturedAt:catalog.publishedAt,key};
  }
}

export async function publishMonitorBatch({batch,password,github,progress=()=>{}}) {
  let passwordKey;
  let passwordSalt;
  for (let attempt=0;attempt<3;attempt++) {
    progress(attempt ? '仓库已有新提交，正在合并到最新版本…' : '正在读取线上数据并合并采集结果…');
    const {object:{sha:head}} = await github('/git/ref/heads/main');
    if (!sha.test(head)) throw Error('无法读取 GitHub 主分支。');
    const file = path => github('/contents/'+path+'?ref='+head,{raw:true});
    const [base,archive,directory,rosterBytes,departmentsBytes,registrationBytes] = await Promise.all([
      github('/git/commits/'+head),file(archivePath),file(publicDirectory+'directory.bin'),
      file('features/students/roster.json'),file('public/students/college-codes.json'),
      file('public/students/volunteer-status.json').catch(error=>{
        if (error.status!==404) throw error;
        return null;
      }),
    ]);
    if (archive.length<45 || directory.length<45) throw Error('线上监控文件格式异常。');
    const salt = archive.subarray(0,16);
    if (!passwordKey || !salt.every((value,index)=>value===passwordSalt[index])) {
      passwordKey = await monitorDataKey(password,salt,['encrypt','decrypt']);
      passwordSalt = salt;
    }
    let previous, index;
    try {
      [previous,index] = await Promise.all([
        decryptMonitorData('snapshot.bin',archive,passwordKey),
        decryptMonitorData('directory.bin',directory,passwordKey),
      ]);
    } catch (error) {
      if (error.name==='OperationError') throw Error('监控平台访问密码不正确，或线上数据正在切换。');
      throw error;
    }
    const parse = bytes=>JSON.parse(new TextDecoder().decode(bytes));
    const roster = parse(rosterBytes);
    const {snapshot,stats,scope} = await mergeMonitorBatch(previous,roster,batch,monitorDigest);
    if (!stats.updated && !stats.removed) return {stats};
    const registration = registrationBytes ? parse(registrationBytes) : null;
    const prepared = await planVolunteerMonitorView(snapshot,scope,index,monitorDigest,{
      roster,departments:parse(departmentsBytes),registration:registration?.version===1 ? registration : undefined,
    });
    const oldNames = new Set([...monitorChunkNames(index),...(index.previousFiles || [])]);
    const retained = new Set([...prepared.records.keys(),...prepared.index.previousFiles]);
    const oldFindings = new Set([...yearlyFindingFiles(index),...(index.previousFindings || [])]);
    const retainedFindings = new Set([...prepared.findings.keys(),...prepared.index.previousFindings]);
    const encode = (name,value)=>encodeMonitorBytes(name,value,salt,passwordKey);
    const tree = [];
    async function stage(path,bytes) {
      const {sha:blobSha} = await github('/git/blobs',{method:'POST',data:{content:toBase64(bytes),encoding:'base64'}});
      if (!sha.test(blobSha)) throw Error('GitHub 未返回有效的文件版本。');
      tree.push({path,mode:'100644',type:'blob',sha:blobSha});
    }
    const recordWrites = [...prepared.records].filter(([name])=>!oldNames.has(name) || !prepared.index.recordBlocks[name]);
    const findingWrites = [...prepared.findings].filter(([name])=>!oldFindings.has(name));
    const fileCount = recordWrites.length+findingWrites.length+4;
    progress('正在加密并上传 '+stats.updated+' 人的时长明细（0/'+fileCount+' 个文件）…');
    for (let offset=0;offset<recordWrites.length;offset+=2) {
      await Promise.all(recordWrites.slice(offset,offset+2).map(async ([name,rows])=>{
        const pack = await packMonitorRecords(name,rows,encode);
        prepared.index.recordBlocks[name] = pack.blocks;
        await stage(publicDirectory+'records/'+name,pack.bytes);
      }));
      progress('正在上传时长明细（'+tree.length+'/'+fileCount+' 个文件）…');
    }
    for (let offset=0;offset<findingWrites.length;offset+=2) {
      await Promise.all(findingWrites.slice(offset,offset+2).map(async ([name,rows])=>{
        const relative = 'findings/'+name;
        await stage(publicDirectory+relative,await encode(relative,rows));
      }));
      progress('正在上传异常统计（'+tree.length+'/'+fileCount+' 个文件）…');
    }
    await Promise.all([
      [archivePath,'snapshot.bin',snapshot],
      [publicDirectory+'directory.bin','directory.bin',prepared.index],
      [publicDirectory+'campus-scope.bin','campus-scope.bin',scope],
      [publicDirectory+annualFile,annualFile,prepared.annual],
    ].map(async ([path,name,value])=>stage(path,await encode(name,value))));
    for (const name of oldNames) {
      if (chunkName.test(name) && !retained.has(name)) {
        tree.push({path:publicDirectory+'records/'+name,mode:'100644',type:'blob',sha:null});
      }
    }
    for (const name of oldFindings) {
      if (findingName.test(name) && !retainedFindings.has(name)) {
        tree.push({path:publicDirectory+'findings/'+name,mode:'100644',type:'blob',sha:null});
      }
    }
    progress('时长文件上传完成，正在提交发布版本…');
    const newTree = await github('/git/trees',{method:'POST',data:{base_tree:base.tree.sha,tree}});
    const commit = await github('/git/commits',{method:'POST',data:{
      message:'同步学生志愿时长监控',tree:newTree.sha,parents:[head],
    }});
    try {
      await github('/git/refs/heads/main',{method:'PATCH',data:{sha:commit.sha,force:false}});
      return {stats,capturedAt:snapshot.capturedAt,key:passwordKey};
    } catch (error) {
      if (![409,422].includes(error.status) && !error.temporary) throw error;
      const {object} = await github('/git/ref/heads/main');
      if (object.sha===commit.sha) return {stats,capturedAt:snapshot.capturedAt,key:passwordKey};
      if (attempt===2 || (object.sha===head && !error.temporary)) throw error;
    }
  }
}
