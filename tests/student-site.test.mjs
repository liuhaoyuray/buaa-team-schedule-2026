import test from 'node:test';
import assert from 'node:assert/strict';
import {studentSiteMatches} from '../features/students/site-scope.mjs';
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
