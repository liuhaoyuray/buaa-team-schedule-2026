const detailOperations = {
  zoneRecords:'读取下级团体时长记录',timing:'读取活动岗位名单',daily:'查询岗位逐日时长',formal:'核对正式成员',personal:'读取个人明细',
  roster:'读取正式成员名单',
  details:'读取个人时长明细',
  rosterStatus:'查询正式成员表导出状态',
  rosterDownload:'下载正式成员表',
  memberProfile:'读取个人档案',
  memberService:'读取志愿服务汇总',
};

export function detailApiEnvelope(response) {
  if (response && typeof response==='object' && !Object.hasOwn(response,'success') &&
      response.data && typeof response.data==='object' && Object.hasOwn(response.data,'success')) {
    return response.data;
  }
  return response;
}

function detailErrorText(value) {
  if (typeof value!=='string' || /<\/?(?:html|body|head|script)\b/i.test(value)) return '';
  return value.replace(/https?:\/\/\S+/gi,'[链接]')
    .replace(/\bBearer\s+\S+/gi,'[凭据]')
    .replace(/\b[A-Za-z0-9_-]{16,}\b/g,'[已隐藏]')
    .replace(/\b\d{11}[0-9Xx]*\b/g,'[已隐藏]')
    .replace(/\s+/g,' ').trim().slice(0,140);
}

function detailErrorCode(value) {
  const candidate = String(value ?? '');
  return /^[0-9a-z_-]{1,18}$/i.test(candidate) ? candidate : '';
}

export function detailApiError(method,params,response,exception) {
  const body = detailApiEnvelope(exception?.response?.data ?? response);
  const result = body?.data;
  const http = detailErrorCode(exception?.response?.status ?? (body !== response ? response?.status : ''));
  const codes = [result?.resultCode,body?.resultCode,result?.code,body?.code,response?.code,exception?.code,http,body?.status]
    .map(detailErrorCode).filter(code=>code && !['0','200','SUCCESS'].includes(code.toUpperCase()));
  const code = codes[0] || '';
  const text = [result?.resultMsg,result?.resultMessage,result?.message,result?.msg,body?.resultMsg,body?.resultMessage,
    body?.message,body?.msg,result?.errorMessage,body?.errorMessage,typeof body==='string'?body:'',exception?.message].map(detailErrorText).find(Boolean) || '';
  const operation = detailOperations[method] || '请求志愿北京';
  const page = Number(params?.pageNo);
  const place = Number.isSafeInteger(page) && page>0 ? '（第 '+page+' 页）' : '';
  const explanation = text || (response == null && !exception ? '官网没有返回数据' : '官网未说明失败原因');
  const error = Error(operation+place+'失败。'+explanation+(code ? '（代码 '+code+'）' : ''));
  error.code = code;
  error.limited = http==='429' || codes.includes('429');
  error.authorization = ['401','403'].includes(http) || codes.some(value=>['401','403'].includes(value)) ||
    /(?:请先登录|未登录|登录(?:状态|信息)?(?:已)?(?:过期|失效)|请重新登录)/.test(text);
  return error;
}
