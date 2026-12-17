import test from 'node:test';
import assert from 'node:assert/strict';
import {studentSiteMatches} from '../features/students/site-scope.mjs';
import {clearMemberProgress} from '../features/bv2008-members/extension/member-progress.mjs';
test('Hangzhou units and display aliases are disjoint from the Beijing cohort',()=>{
  for(const name of ['杭州国际创新研究院','57 · 杭州北航国际创新研究院','中法航空学院','中法未来科技学院','中西智能学院']){
    assert.equal(studentSiteMatches(name,'hz'),true);
    assert.equal(studentSiteMatches(name,'bj'),false);
    assert.equal(studentSiteMatches(name,'all'),true);
  }
  for(const name of ['中法工程师学院/国际通用工程学院','北京学院','']){
    assert.equal(studentSiteMatches(name,'bj'),true);
    assert.equal(studentSiteMatches(name,'hz'),false);
  }
});
test('clearing a batch also clears only its own local campus row exclusions',async()=>{
  const key='members:'+'a'.repeat(64),other='members:'+'b'.repeat(64);
  const data=new Set([key+':campus-v1',other+':campus-v1','misc']);
  await clearMemberProgress({getKeys:async()=>[...data],remove:async keys=>keys.forEach(k=>data.delete(k))},key);
  assert.deepEqual([...data],[other+':campus-v1','misc']);
});
