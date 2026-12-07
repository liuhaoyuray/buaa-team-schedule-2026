import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const code = await fs.readFile(new URL('../features/bv2008-members/extension/group-state.js', import.meta.url), 'utf8');

function probe({info, selected, live}) {
  const target = new EventTarget();
  const app = live && {__vue_app__: {config: {globalProperties: {$pinia: {_s: live}}}}};
  const document = {
    querySelector: () => app,
    addEventListener: (...args) => target.addEventListener(...args),
    dispatchEvent: event => target.dispatchEvent(event),
  };
  const sourceWindow = {
    document,
    localStorage: {getItem: key => key === 'zybjpc-user-info' ? info : selected},
  };
  const context = vm.createContext({window: sourceWindow, document, CustomEvent});
  vm.runInContext(code, context);
  return () => {
    let group;
    target.addEventListener('buaa-volunteer-group-result', event => {
      group = JSON.parse(event.detail);
    }, {once: true});
    target.dispatchEvent(new Event('buaa-volunteer-read-group'));
    return group;
  };
}

test('live group state survives absent or stale cache fields and follows a group switch', () => {
  const store = {userInfo: {currOrgInfoActive: {orgId: 'live-a', orgName: '当前团体'}}};
  const read = probe({
    info: JSON.stringify({currOrgInfoActive: {orgId: 'cached', orgName: '缓存团体'}}),
    selected: 'cached',
    live: new Map([['user', store]]),
  });
  assert.deepEqual(read(), {id: 'live-a', name: '当前团体'});
  store.userInfo.currOrgInfoActive = {orgId: 'live-b', orgName: '切换后的团体'};
  assert.deepEqual(read(), {id: 'live-b', name: '切换后的团体'});
  store.userInfo = null;
  assert.equal(read(), null, 'logout must not revive a cached group');
});

test('legacy cache works without userType or a default ID, and supports serialized wrappers', () => {
  const group = {orgId: 'group-a', orgName: '团体甲'};
  assert.deepEqual(probe({info: JSON.stringify({currOrgInfoActive: group})})(), {id: 'group-a', name: '团体甲'});
  assert.deepEqual(probe({info: JSON.stringify({value: {currOrgInfoActive: group}}), selected: '"group-a"'})(),
    {id: 'group-a', name: '团体甲'});
  assert.equal(probe({info: JSON.stringify({currOrgInfoActive: group}), selected: 'another'})(), null);
});

const memberCode = await fs.readFile(new URL('../features/bv2008-members/extension/bv2008.js', import.meta.url), 'utf8');

test('member adapter recognizes explicit registration failures without treating generic failures as registration issues', () => {
  const context = vm.createContext({});
  vm.runInContext(memberCode, context);
  const {classify} = context.__buaaMemberAdapter;
  for (const notice of [
    '该用户尚未注册为志愿者',
    '添加的人尚未注册为志愿者',
    '此用户还未注册',
    '尚未注册成为实名志愿者',
    '志愿者暂未注册',
  ]) {
    const result = classify(notice);
    assert.equal(result.status, 'rejected');
    assert.equal(result.code, 'not-registered');
  }
  const identityFailure = classify('您当前输入的信息有误，请重试');
  assert.equal(identityFailure.status,'rejected');
  assert.equal(identityFailure.code,'invalid-identity');
  assert.match(identityFailure.reason,/姓名和证件号码/);
  assert.equal(classify('网络繁忙，请重试'),null);
  assert.equal(classify('未找到志愿者').code, undefined);
  assert.equal(classify('网络请求超时'), null);
  assert.equal(classify('添加成功').status, 'added');
});
