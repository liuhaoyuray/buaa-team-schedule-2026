export async function request(action,data={},token=''){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000);
  try{
    const res=await fetch('/vm-api/photos',{method:'POST',priority:action==='preview'?'low':'high',signal:ctrl.signal,cache:'no-store',credentials:'omit',redirect:'error',
      headers:{'Content-Type':'application/json','X-Buaa':'monitor-v1',...(token?{Authorization:'Bearer '+token}:{})},
      body:JSON.stringify({action,...data})});
    if(!res.ok)throw Error(({400:'请检查填写内容和图片格式。',401:'密码不正确或管理登录已过期。',404:'收图已结束，或链接已失效。',409:'活动重复或内容已变化，请刷新后确认。',413:'图片过大，请换一张。',429:'提交较多，请稍后再试。',507:'相册空间不足，请联系负责人。'})[res.status]||'相册服务暂不可用。');
    return await res.json();
  }catch(err){
    if(err.name==='AbortError'||err instanceof TypeError)throw Error('连接中断，请重试。');
    throw err;
  }finally{clearTimeout(timer);}
}
export function el(tag,txt,css){
  const e=document.createElement(tag);if(txt)e.textContent=txt;if(css)e.className=css;return e;
}
export const photoUrl=(id,small=false)=>'/vm-api/media/'+id+(small?'-sm':'-full');
