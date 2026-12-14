import {request,el} from './collection.mjs?v=1';
const get=id=>document.getElementById(id);
const invite=location.hash.slice(1);
const queue=[],files=get('files');
const control=get('submit'),result=get('result');
try{
  if(!invite)throw Error('请使用活动负责人发来的完整收图链接。');
  const {title,host,day}=await request('info',{invite});
  get('heading').textContent=title;
  get('meta').textContent=[day,host].filter(Boolean).join(' · ');
  get('send').hidden=false;
}catch(e){get('heading').textContent='暂时无法投稿';get('meta').textContent=e.message;}
function update(){
  const n=queue.filter(x=>!x.done).length;
  control.disabled=!n;
  control.textContent=n?'提交 '+n+' 张照片':'提交审核';
}
files.onchange=()=>{
  result.textContent='';
  for(const f of files.files){
    if(!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>25*1024**2){
      result.textContent='已跳过格式不支持或超过 25 MB 的照片。';continue;
    }
    if(queue.some(x=>x.f.name===f.name&&x.f.size===f.size&&x.f.lastModified===f.lastModified))continue;
    const line=el('article'),img=el('img'),caption=el('input'),status=el('small'),remove=el('button','移除');
    caption.placeholder='写一句照片说明（可选）';caption.maxLength=80;caption.setAttribute('aria-label','照片说明');
    img.src=URL.createObjectURL(f);img.loading='lazy';img.alt=f.name;
    remove.type='button';
    const item={f,img,caption,status,remove};
    remove.onclick=()=>{URL.revokeObjectURL(img.src);line.remove();queue.splice(queue.indexOf(item),1);update();};
    queue.push(item);line.append(img,caption,remove,status);get('queue').append(line);
  }
  files.value='';update();
};
async function jpeg(img){
  img.loading='eager';
  await img.decode();
  const scale=Math.min(1,2560/Math.max(img.naturalWidth,img.naturalHeight));
  const c=el('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  let data=c.toDataURL('image/jpeg',.92);
  if(data.length>5500000)data=c.toDataURL('image/jpeg',.76);
  c.width=c.height=0;
  if(!data.startsWith('data:image/jpeg;')||data.length>5500000)throw Error('照片过大或无法读取');
  return data.split(',')[1];
}
get('send').onsubmit=async e=>{
  e.preventDefault();
  if(control.disabled||!get('consent').checked)return;
  control.disabled=files.disabled=get('consent').disabled=true;
  for(const x of queue)x.remove.disabled=x.caption.disabled=true;
  const remain=queue.filter(x=>!x.done);
  let success=0,repeated=0;
  for(const [i,x] of remain.entries()){
    result.textContent='正在提交 '+(i+1)+' / '+remain.length;
    x.status.textContent='处理中…';
    try{
      const r=await request('submit',{invite,consent:true,file:await jpeg(x.img),caption:x.caption.value});
      x.status.textContent=r.duplicate?'已收录，无需重复上传':'已提交，等待审核';
      x.done=true;
      if(r.duplicate)repeated++;else success++;
    }catch(err){x.status.textContent=err.name==='EncodingError'?'照片无法读取':err.message;}
  }
  for(const x of queue){x.remove.disabled=false;x.caption.disabled=!!x.done;}
  files.disabled=get('consent').disabled=false;
  result.textContent='已提交 '+success+' 张'+(repeated?'，重复 '+repeated+' 张':'')+(remain.some(x=>!x.done)?'，可重试未完成的照片。':'。');
  update();
};
