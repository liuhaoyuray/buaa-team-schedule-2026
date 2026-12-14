import {el,request,photoUrl} from './collection.mjs?v=1';
const get=id=>document.getElementById(id);
const desk=get('collectionDesk'),msg=get('deskMsg'),create=get('deskCreate'),choice=get('deskEvents'),content=get('deskContent');
let token='',albums=[],current='',creating=false,pending=true,busy=false;
const call=(action,data)=>request(action,data,token);
function signedIn(){
  get('deskLogin').hidden=!!token;
  get('deskWork').hidden=!token;
}
function run(fn){
  return async ev=>{
    ev?.preventDefault();
    if(busy)return;
    busy=true;
    for(const b of desk.querySelectorAll('button:not(#deskClose):not(#deskLogout):not([disabled])')){b.disabled=true;b.dataset.processing='';}
    msg.textContent='处理中…';
    try{const note=await fn();msg.textContent=note||'';}
    catch(e){
      msg.textContent=e.message;
      if(e.message.includes('过期')){token='';signedIn();}
    }finally{
      busy=false;
      for(const b of desk.querySelectorAll('[data-processing]')){b.disabled=false;delete b.dataset.processing;}
    }
  };
}
function button(label,fn,css){
  const b=el('button',label,css);b.type='button';b.onclick=run(fn);return b;
}
function render(){
  create.hidden=!creating&&!!albums.length;
  get('selectEvent').hidden=!albums.length;
  choice.replaceChildren(...albums.map(a=>new Option(a.day+' · '+a.title+'（待审 '+a.photos.filter(p=>!p.visible).length+'）',a.id)));
  content.replaceChildren();
  if(!albums.length)return;
  const a=albums.find(a=>a.id===current)||albums[0];
  current=choice.value=a.id;
  const link=new URL('./contribute.html',import.meta.url);
  link.hash=a.invite;
  const tools=el('div','','tools');
  if(a.collecting){
    tools.append(button('复制收图链接',async()=>{
      try{await navigator.clipboard.writeText(link.href);return '已复制。收到链接的人可直接投稿。';}
      catch{window.prompt('复制收图链接',link.href);}
    },'fill'));
    const add=el('a','上传照片 ↗');add.href=link.href;add.target='_blank';add.rel='noopener noreferrer';tools.append(add);
  }
  const change=async(action,ids=[])=>{
    await call(action,{event:a.id,ids});
    await refresh();
    if(['publish','hide','cover'].includes(action))reload();
    return '已更新';
  };
  tools.append(button(a.collecting?'停止收图':'重新开放收图',()=>{
    if(!a.collecting||confirm('停止后，原收图链接将永久失效。已收到的照片不受影响。'))return change('toggle');
  }));
  if(!a.photos.length)tools.append(button('删除空相册',()=>{if(confirm('删除这个空相册？'))return change('empty');}));
  content.append(tools,el('p',a.collecting?'把链接发给参与者，审核通过后照片才会公开。':'已停止收图。重新开放将生成新链接。'));
  const filters=el('div','','tools'),selected=new Set();
  for(const state of [true,false]){
    const n=a.photos.filter(p=>!p.visible===state).length;
    const btn=button((state?'待审核 ':'已公开 ')+n,()=>{pending=state;render();});
    btn.setAttribute('aria-pressed',String(state===pending));filters.append(btn);
  }
  content.append(filters);
  const items=a.photos.filter(p=>!p.visible===pending);
  if(!items.length){content.append(el('p',pending?'暂无待审核照片。':'还没有已公开的照片。'));return;}
  const grid=el('div','','review-grid');
  const publish=button('公开所选',()=>{
    if(selected.size&&confirm('确认将所选 '+selected.size+' 张照片公开到活动照片墙？'))return change('publish',[...selected]);
  },'fill');
  const mark=()=>{
    publish.disabled=selected.size===0;
    publish.textContent='公开所选（'+selected.size+'）';
  };
  if(pending){filters.append(publish);mark();}
  const previews=[];
  let active=0;
  function next(){
    if(!previews.length||active>=2)return;
    active++;
    loadImage(previews.shift()).finally(()=>{active--;next();});
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      observer.unobserve(entry.target);
      previews.push(entry.target);next();
    }
  },{root:desk});
  async function loadImage(img){
    if(!img.isConnected||!token)return;
    try{
      const data=await call('preview',{id:img.dataset.id});
      img.src='data:image/jpeg;base64,'+data.jpeg;
    }catch{img.alt='点击重试预览';}
  }
  for(const item of items){
    const box=el('section'),img=el('img'),pic=el('button'),cap=el('label'),bar=el('div','','tools');
    img.alt=item.caption;img.dataset.id=item.id;
    pic.type='button';pic.className='proof';pic.append(img);
    pic.onclick=run(async()=>{
      const src=pending?'data:image/jpeg;base64,'+(await call('preview',{id:item.id,full:true})).jpeg:photoUrl(item.id);
      const modal=el('dialog','','collection picture-modal'),large=el('img');
      large.src=src;large.alt=item.caption;
      const close=el('button','关闭');close.onclick=()=>modal.close();
      modal.append(close,large,el('p',item.caption));document.body.append(modal);
      modal.onclose=()=>modal.remove();modal.showModal();
    });
    if(pending){
      observer.observe(img);
      const check=el('input');check.type='checkbox';
      check.onchange=()=>{if(check.checked)selected.add(item.id);else selected.delete(item.id);mark();};
      cap.append(check);
      bar.append(button('公开',()=>{if(confirm('确认公开这张照片？'))return change('publish',[item.id]);}),
        button('退回并删除',()=>{if(confirm('从投稿中永久删除这一张照片？'))return change('discard',[item.id]);},'danger'));
    }else{
      img.src=photoUrl(item.id,true);img.loading='lazy';
      bar.append(button('设为封面',()=>change('cover',[item.id])),button('撤下',()=>change('hide',[item.id])));
    }
    cap.append(item.caption);
    box.append(pic,cap,bar);grid.append(box);
  }
  content.append(grid);
}
let reload;
async function refresh(){
  const expected=token;
  const result=await call('manage');
  if(!token||token!==expected)return;
  albums=result.albums;
  render();
}
export function init(reloadAlbums){
  reload=reloadAlbums;
  get('deskClose').onclick=()=>desk.close();
  desk.addEventListener('close',()=>{get('deskPassword').value='';});
  function open(make){
    creating=make;
    msg.textContent='';
    signedIn();
    desk.showModal();
    if(token)run(refresh)();
  }
  get('showDesk').onclick=()=>open(false);
  get('openNewEvent').onclick=()=>open(true);
  get('deskLogin').onsubmit=run(async()=>{
    const password=get('deskPassword').value;
    get('deskPassword').value='';
    token=(await call('login',{password})).token;
    try{await refresh();}finally{signedIn();}
  });
  choice.onchange=()=>{current=choice.value;pending=true;creating=false;render();};
  get('deskNew').onclick=()=>{creating=create.hidden;create.hidden=!creating;if(creating)get('deskName').focus();};
  get('deskDate').value=new Date(Date.now()+28800000).toISOString().slice(0,10);
  get('deskRefresh').onclick=run(refresh);
  get('deskLogout').onclick=()=>{
    const session=token;
    token='';content.replaceChildren();choice.replaceChildren();albums=[];signedIn();desk.close();
    if(session)request('logout',{},session).catch(()=>{});
  };
  create.onsubmit=run(async()=>{
    const r=await call('create',{title:get('deskName').value,day:get('deskDate').value,host:get('deskHost').value});
    current=r.id;creating=false;pending=true;get('deskName').value='';
    await refresh();return '活动已创建，可复制收图链接或直接上传。';
  });
}
