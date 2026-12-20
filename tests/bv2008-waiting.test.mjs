import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const source = await fs.readFile(new URL('../features/bv2008-members/extension/bv2008.js', import.meta.url), 'utf8');
function helpers(document) {
  const context = vm.createContext({
    document,
    location: {protocol: 'https:', hostname: 'www.bv2008.cn'},
    MutationObserver: class {observe() {} disconnect() {}},
    setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener() {}, removeEventListener() {},
    getComputedStyle: () => ({visibility: 'visible'}),
  });
  vm.runInContext(source, context);
  return context.__buaaMemberAdapter;
}
const visible = () => ({getClientRects: () => [{}], closest: () => null});

test('ready state is polled even when a property update causes no DOM mutation', async () => {
  const {waitStable} = helpers({body: {}});
  let ready = false;
  setTimeout(() => { ready = true; }, 130);
  assert.equal(await waitStable(() => ready, 1200, 100), true);
});

test('transient validation does not finish a submission or click the button again', async () => {
  let messages = [];
  let open = true;
  let clicks = 0;
  const document = {body: {}, querySelectorAll: () => messages};
  const {submitAndWait} = helpers(document);
  const form = {...visible(), get isConnected() { return open; }, contains: () => false, querySelectorAll: () => []};
  const button = {disabled: false, getAttribute: () => null, classList: {contains: () => false}, click() {
    clicks++;
    const error = {...visible(), textContent: '校验中', matches: () => false};
    const success = {...visible(), textContent: '添加成功', matches: () => false};
    setTimeout(() => { messages = [error]; }, 100);
    setTimeout(() => { messages = []; }, 300);
    setTimeout(() => { messages = [success]; open = false; }, 700);
  }};
  const result = await submitAndWait(form, button, () => false, (_, text) =>
    text === '添加成功' ? {status: 'added'} : {status: 'rejected'});
  assert.equal(result.status, 'added');
  assert.equal(clicks, 1);
});


test('a confirmed registration failure resolves even if the member form remains in a loading state', async () => {
  const document = {body: {}, querySelectorAll: () => []};
  const {submitAndWait} = helpers(document);
  const form = {...visible(), isConnected: true, querySelectorAll: () => [visible()]};
  let rejected = null;
  const button = {click() {
    rejected = {result: {status:'rejected', code:'not-registered'}};
  }};
  const observed = await submitAndWait(form, button, () => false, () => null, () => rejected);
  assert.equal(observed.status, 'rejected');
  assert.equal(observed.code, 'not-registered');
});

test('only a continuously busy unchanged member dialog qualifies for cancellation', async () => {
  const form = {...visible(),isConnected:true,contains:()=>false,querySelector:()=>({}),querySelectorAll:()=>[visible()]};
  const {timing,submitAndWait} = helpers({body:{},querySelectorAll:q=>q.includes('.ant-modal') ? [form] : []});
  timing.memberBusy = 80;
  timing.submit = 900;
  let clicks = 0;
  const attempt = unchanged => submitAndWait(form,{click(){ clicks++; }},()=>false,()=>null,()=>null,{unchanged});
  assert.equal((await attempt(()=>true)).stalled,true);
  const changed = await attempt(()=>false);
  assert.equal(changed.status,'unknown');
  assert.ok(changed.pause);
  assert.equal(clicks,2);
});

test('a site restriction preempts member timeout recovery', async () => {
  let notices=[];
  const {submitAndWait} = helpers({body:{},querySelectorAll:()=>notices});
  const form={...visible(),isConnected:true,contains:()=>false,querySelectorAll:()=>[visible()]};
  const result = await submitAndWait(form,{click(){
    notices=[{...visible(),textContent:'今日添加次数已达到上限'}];
  }},()=>false,()=>null,()=>null,{unchanged:()=>true});
  assert.ok(result.pause);
  assert.equal(result.retrySpinner,undefined);
});

test('a request processing error is reviewable even with a stuck spinner and never triggers resubmission', async () => {
  let messages = [];
  const {classify, submitAndWait, timing} = helpers({body:{}, querySelectorAll:()=>messages});
  timing.submit = 500;
  const form = {...visible(),isConnected:true,contains:()=>false,querySelectorAll:()=>[visible()]};
  let clicks = 0;
  const send = text => submitAndWait(form, {click(){
    clicks++;
    messages = [{...visible(), textContent:text}];
  }}, ()=>false, (_,text)=>classify(text), ()=>null, {unchanged:()=>true});
  for (const text of ['请求未正确处理', '该请求未被正确处理，请稍后重试！']) {
    const result = await send(text);
    assert.equal(result.status, 'unknown');
    assert.equal(result.code, 'request-error');
    assert.match(result.reason,/请求未正确处理/);
    assert.equal(result.pause, undefined);
    assert.equal(result.retrySpinner, undefined);
  }
  assert.equal(clicks,2);
  assert.ok((await send('请求未正确处理，请先登录')).pause);
});

test('a stale request error is ignored on the next submission', async () => {
  const messages = [{...visible(), textContent:'请求未正确处理'}];
  const {classify, submitAndWait, timing} = helpers({body:{}, querySelectorAll:()=>messages});
  timing.submit = 500;
  const form = {...visible(), isConnected:true, contains:()=>false, querySelectorAll:()=>[]};
  const result = await submitAndWait(form, {click(){
    messages.push({...visible(), textContent:'添加成功'});
    form.isConnected = false;
  }}, ()=>false, (_,text)=>classify(text), ()=>null, {unchanged:()=>true});
  assert.equal(result.status,'added');
});
