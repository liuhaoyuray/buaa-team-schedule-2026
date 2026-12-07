import test from 'node:test';
import assert from 'node:assert/strict';
import {detailApiEnvelope, detailApiError} from '../features/bv2008-members/detail-response.mjs';

test('extracts the operation and nested business failure from a successful HTTP transport',()=>{
  const business = {success:false,code:200,data:{resultCode:'50001',resultMsg:'当前分页参数不支持'}};
  const response = {status:200,data:business};
  assert.equal(detailApiEnvelope(response),business);
  const error = detailApiError('details',{pageNo:2},response);
  assert.equal(error.code,'50001');
  assert.match(error.message,/读取个人时长明细（第 2 页）失败.*当前分页参数不支持.*50001/);
  assert.equal(error.authorization,false);
});

test('keeps request failures distinct and redacts credentials echoed by the server',()=>{
  const auth = detailApiError('roster',{},null,{response:{status:401,data:{message:'请重新登录'}}});
  assert.equal(auth.authorization,true);
  assert.match(auth.message,/读取正式成员名单/);
  const limited = detailApiError('rosterStatus',{},null,{response:{status:429,data:{msg:'稍后重试'}}});
  assert.equal(limited.limited,true);
  const echoed = detailApiError('rosterDownload',{},null,{
    response:{status:500,data:{msg:'Bearer example-private-auth-token https://example.com/private 19900000001'}},
  });
  assert.doesNotMatch(echoed.message,/private|19900000001|https/);
  assert.match(echoed.message,/下载正式成员表/);
});
