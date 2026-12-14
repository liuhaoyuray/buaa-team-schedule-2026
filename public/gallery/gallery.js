import {request,photoUrl} from './collection.mjs?v=1';
const get = id => document.getElementById(id);
const year = get('photoArchiveYear');
const search = get('photoArchiveSearch');
const status = get('photoArchiveStatus');
const albumGrid = get('photoArchiveAlbums');
const albumDialog = get('photoAlbumDialog');
const lightbox = get('photoLightbox');
const mediaURL = file => new URL(file, import.meta.url).href;
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[\s·.、“”\-]/g, '');

let albums;
let selectedAlbum;
let selectedIndex = 0;
let loading = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const nearby=new IntersectionObserver(rows=>{
  for(const {target,isIntersecting} of rows){
    if(!isIntersecting)continue;
    nearby.unobserve(target);target.src=target.dataset.file;
  }
},{rootMargin:'120px'});
function preview(file, description) {
  const image = element('img');
  image.fetchPriority='low';
  image.dataset.file=mediaURL(file);
  nearby.observe(image);
  image.alt = description;
  image.loading = 'lazy';
  image.decoding = 'async';
  return image;
}

function render() {
  const terms = search.value.trim().split(/\s+/).map(normalize).filter(Boolean);
  const visible = albums.filter(album => {
    const keywords = normalize([album.year, album.title, ...(album.aliases ?? [])].join(' '));
    return (!year.value || String(album.year) === year.value) &&
      terms.every(term => keywords.includes(term));
  });
  for(const img of albumGrid.querySelectorAll('img'))nearby.unobserve(img);
  albumGrid.replaceChildren(...visible.map(album => {
    const button = element('button', '', 'photo-album');
    button.type = 'button';
    const copy = element('span', '', 'photo-album-copy');
    copy.append(element('span', (album.day||album.year+'年')+' · '+album.photos.length+' 张'),
      element('strong', album.title));
    button.append(preview(album.photos[0].thumb, ''), copy);
    button.addEventListener('click', () => openAlbum(album));
    return button;
  }));
  const filtering = year.value || terms.length;
  status.textContent = !visible.length ? '没有找到匹配的相册。' :
    filtering ? '找到 ' + visible.length + ' 个相册，' +
      visible.reduce((total, album) => total + album.photos.length, 0) + ' 张照片' : '';
}

function openAlbum(album) {
  selectedAlbum = album;
  get('photoAlbumTitle').textContent = album.title;
  get('photoAlbumCount').textContent = [album.day||album.year+'年',album.host,album.photos.length+' 张照片'].filter(Boolean).join(' · ');
  for(const img of get('photoAlbumGrid').querySelectorAll('img'))nearby.unobserve(img);
  get('photoAlbumGrid').replaceChildren(...album.photos.map((photo, index) => {
    const button = element('button', '', 'photo-thumbnail');
    button.type = 'button';
    button.append(preview(photo.thumb, ''), element('span', photo.caption));
    button.addEventListener('click', () => {
      showPhoto(index);
      lightbox.showModal();
    });
    return button;
  }));
  albumDialog.showModal();
}

function showPhoto(index) {
  const photo = selectedAlbum.photos[index];
  if (!photo) return;
  selectedIndex = index;
  const full = get('photoFullPreview');
  const href = mediaURL(photo.file);
  full.src = href;
  full.alt = photo.caption;
  get('photoFullImage').href = href;
  get('photoFullCaption').textContent = photo.caption;
  get('photoPosition').textContent = (index + 1) + ' / ' + selectedAlbum.photos.length;
  get('photoPrev').disabled = index === 0;
  get('photoNext').disabled = index === selectedAlbum.photos.length - 1;
}

for (const dialog of [albumDialog, lightbox]) {
  dialog.querySelector('[data-photo-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
}
get('photoPrev').addEventListener('click', () => showPhoto(selectedIndex - 1));
get('photoNext').addEventListener('click', () => showPhoto(selectedIndex + 1));
lightbox.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    showPhoto(selectedIndex + (event.key === 'ArrowLeft' ? -1 : 1));
  }
});
year.addEventListener('change', () => { if (albums) render(); });
search.addEventListener('input', () => { if (albums) render(); });

const primary=location.hostname==='buaavolunteer.cpolar.top'||['localhost','127.0.0.1'].includes(location.hostname);
let original;
let published=[];
function updateCatalog(cloud=published){
  published=cloud;
  const previous=year.value;
  albums=[...cloud,...(original||[])].sort((a,b)=>b.year-a.year);
  year.options.length=1;
  for(const value of new Set(albums.map(a=>Number(a.year))))year.add(new Option(value+'年',String(value)));
  if([...year.options].some(o=>o.value===previous))year.value=previous;
  get('photoArchiveTotal').textContent=albums.length+' 场活动 · '+albums.reduce((sum,a)=>sum+a.photos.length,0)+' 张照片';
  render();
}
let serial=0;
async function reload(){
  const seq=++serial;
  if(!primary)return;
  try{
    const {albums:cloud}=await request('catalog');
    if(seq!==serial)return;
    if(cloud.length||published.length)updateCatalog(cloud.map(a=>({...a,year:Number(a.day.slice(0,4)),aliases:[a.host,a.day],
      photos:a.photos.map(p=>({...p,thumb:photoUrl(p.id,true),file:photoUrl(p.id)}))})));
    get('cloudNotice').textContent='';
  }catch{
    const retry=element('button','重试');retry.onclick=reload;
    get('cloudNotice').replaceChildren('线上相册加载失败，历史照片仍可浏览。',retry);
  }
}
let ready;
function prepareDesk(){
  if(!primary)return;
  return ready??=import('./desk.mjs?v=2').then(desk=>desk.init(reload)).catch(e=>{ready=null;throw e;});
}
if(primary){
  for(const id of ['showDesk','openNewEvent'])get(id).onclick=async()=>{
    get('cloudNotice').textContent='正在打开收图管理…';
    try{
      await prepareDesk();
      get('cloudNotice').textContent='';
      if(document.body.dataset.workspaceView==='gallery'&&!get('collectionDesk').open)get(id).click();
    }catch{get('cloudNotice').textContent='暂时无法打开收图管理，请重试。';}
  };
}else{
  const a=element('a','到主站新建活动与收图 ↗');a.href='https://buaavolunteer.cpolar.top/#gallery';
  get('albumActions').replaceChildren(a);
}
async function load(){
  if(document.body.dataset.workspaceView!=='gallery'||loading)return;
  if(original){await reload();return;}
  loading=true;
  if(primary){prepareDesk().catch(()=>{});reload();}
  status.textContent='正在读取相册…';
  try{
    const response=await fetch(mediaURL('albums.json'),{cache:'no-cache',priority:'high'});
    if(!response.ok)throw Error();
    original=await response.json();
    updateCatalog();
  }catch{
    original=null;
    const retry=element('button','重试');retry.onclick=load;
    status.replaceChildren('暂时无法读取相册。',retry);
  }finally{loading=false;}
}
window.addEventListener('focus',()=>{if(original&&document.body.dataset.workspaceView==='gallery'&&!get('collectionDesk').open)reload();});
const routeObserver = new MutationObserver(load);
routeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-workspace-view'] });
load();
