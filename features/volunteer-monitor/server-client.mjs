export function dashboardClient(get) {
  let token='', sequence=0, controller, debounce, unitsReady=false;
  const busy=get('busy'), label=get('busy-label'), retry=get('retry');
  async function post(op,params={},signal,retryRead=true) {
    const abort=new AbortController();
    const cancel=()=>abort.abort();
    signal?.addEventListener('abort',cancel,{once:true});
    const timeout=setTimeout(cancel,retryRead ? 12000 : 24000);
    try {
      const response=await fetch('/vm-api/'+op,{
        method:'POST',priority:'high',credentials:'omit',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json','X-Buaa':'monitor-v1',...(token?{Authorization:'Bearer '+token}:{})},
        body:JSON.stringify(params),signal:abort.signal
      });
      if([502,503,504].includes(response.status))throw new TypeError('network');
      if(response.status===401) {
        if(op==='login'||op==='private') throw Error('密码不正确或登录已过期。');
        location.reload();
        throw Error('登录已过期，请重新打开。');
      }
      if(response.status===429)throw Error('请求较多，请稍后再试。');
      if(!response.ok)throw Error('服务暂时不可用，请重试。');
      if(op==='login'){get('step').textContent='正在接收统计和学生名单…';get('progress').value=2;}
      return await response.json();
    } catch(error) {
      if(error.name==='AbortError'||error.name==='TypeError'){
        if(retryRead && !signal?.aborted){
          if(op==='list')label.textContent='连接较慢，正在重试…';
          if(op==='login')get('step').textContent='连接较慢，正在重新打开…';
          return post(op,params,signal,false);
        }
        throw Error('连接超时或中断，请重试。');
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort',cancel);
    }
  }
  function cancel(){
    sequence++;
    clearTimeout(debounce);
    controller?.abort();
    busy.hidden=true;
  }
  function query(view,page,limits,onReady,delayed=false){
    cancel();
    const seq=sequence;
    const catalog=view==='catalog';
    const q=get(catalog?'catalog-query':'search').value;
    const data={q,view,limits,page,size:Number(get('page-size').value),...(catalog?{
      unit:get('catalog-unit').value,scope:get('catalog-scope').value,status:get('catalog-state').value,units:!unitsReady,
    }:{
      college:get('college').value,stage:get('stage').value,grade:get('grade').value,
      start:get('start').value,end:get('end').value,
    })};
    const begin=async()=>{
      controller=new AbortController();
      label.textContent=({activity:'正在统计活动时长…',day:'正在统计单日时长…',catalog:'正在查询活动台账…',changes:'正在读取最近变化…'})[view]||'正在查询学生…';
      busy.hidden=false;
      retry.hidden=true;
      busy.querySelector('progress').hidden=false;
      try{
        const result=await post('list',data,controller.signal);
        if(seq!==sequence)return;
        if(result.units){
          const field=get('catalog-unit');
          field.replaceChildren(new Option('全部单位',''),...result.units.map(u=>new Option(u,u)));
          unitsReady=true;
        }
        busy.hidden=true;
        onReady(result);
      }catch(error){
        if(seq!==sequence)return;
        get('count').textContent='查询未完成';
        label.textContent=error.message;
        busy.hidden=retry.hidden=false;
        busy.querySelector('progress').hidden=true;
        retry.onclick=begin;
      }
    };
    debounce=setTimeout(begin,delayed?280:0);
  }
  return {post,query,cancel,async login(password,size){
    const result=await post('login',{password,size});
    token=result.token;
    return result;
  }};
}
