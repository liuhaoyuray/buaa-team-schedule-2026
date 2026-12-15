(() => {
 'use strict';
 const directory=/*__COLLEGE_DATA__*/;
 const contacts=/*__COLLEGE_CONTACTS__*/;
 const colleges=directory.map(unit=>({...unit,...contacts[unit.code],
  kind:unit.name.endsWith('书院')?'书院':unit.name.endsWith('学院')?'学院':'其他单位'
 })).sort((a,b)=>a.code-b.code);
 let rows=colleges;
 const filters=()=>$('collegeSearch').value.trim()||$('collegeKind').value;
 $('exportColleges').onclick=async()=>{
  const button=$('exportColleges');
  button.disabled=true;
  const selected=rows, title=filters()?'学院名单（筛选结果）':'北航学院系号与分团委联系方式';
  try{
   if(!window.ExcelJS)await import('./vendor/exceljs-4.4.0.min.js');
   const workbook=new window.ExcelJS.Workbook();
   const sheet=workbook.addWorksheet('系号对照');
   sheet.columns=[
    {header:'系号',width:12},{header:'学院 / 书院 / 单位',width:42},
    {header:'分团委书记',width:19},{header:'邮箱',width:34}
   ];
   sheet.addRows(selected.map(({code,name,secretary,email})=>[code,name,secretary||"",email||""]));
   sheet.views=[{state:'frozen',ySplit:1}];
   sheet.autoFilter='A1:D'+sheet.rowCount;
   sheet.getRow(1).height=23;
   sheet.getRow(1).eachCell(cell=>{
    cell.font={bold:true,color:{argb:'FFFFFFFF'}};
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF25455F'}};
   });
   download(title+'.xlsx',await workbook.xlsx.writeBuffer(),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }catch{
   toast('对照表导出失败，请刷新页面后重试。');
  }finally{
   button.disabled=!rows.length;
  }
 };
 const normalize=value=>String(value??'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
 function renderColleges() {
  const q=normalize($('collegeSearch').value);
  const numeric=q.match(/^(?:第)?(\d{1,2})(?:系)?$/);
  const kind=$('collegeKind').value;
  rows=colleges.filter(unit=>(!kind||unit.kind===kind)&&(!q||(numeric
   ? unit.code===Number(numeric[1])
   : [unit.name,unit.alias,unit.secretary,unit.email].some(v=>normalize(v).includes(q)))));
  $('collegeCount').textContent=filters()?'符合条件 '+rows.length+' 个单位，共 '+colleges.length+' 个':'共 '+rows.length+' 个单位';
  $('collegeClear').hidden=!filters();
  $('collegeEmpty').hidden=!!rows.length;
  $('exportColleges').disabled=!rows.length;
  $('exportColleges').textContent=filters()?'导出筛选结果':'导出完整名单';
  $('collegeResults').innerHTML=rows.map(unit=>{
   const email=unit.email?.trim(),code=String(unit.code);
   return '<tr><td><button type="button" title="复制系号" aria-label="复制系号 '+code+'" data-copy-college="'+code+'">'+code.padStart(2,'0')+'</button></td>'
     +'<th scope="row">'+escapeHTML(unit.name)+'</th>'
     +'<td data-label="分团委书记">'+escapeHTML(unit.secretary||'—')+'</td>'
     +'<td data-label="邮箱">'+(email?'<a href="mailto:'+escapeHTML(email)+'">'+escapeHTML(email)+'</a>':'—')+'</td></tr>';
  }).join('');
 }
 $('collegeSearch').oninput=renderColleges;
 $('collegeKind').onchange=renderColleges;
 $('collegeClear').onclick=()=>{
  $('collegeSearch').value='';$('collegeKind').value='';renderColleges();$('collegeSearch').focus();
 };
 $('collegeResults').onclick=async event=>{
  const code=event.target.closest('[data-copy-college]')?.dataset.copyCollege;
  if(!code)return;
  try{await navigator.clipboard.writeText(code);toast('系号 '+code+' 已复制');}
  catch{toast('请手动复制系号 '+code);}
 };
 renderColleges();

 const picker=$('expenseType');
 const categories=[...document.querySelectorAll('#officeView tbody tr')];
 categories.forEach(row=>picker.add(new Option(row.cells[0].textContent)));
 picker.onchange=()=>{
  categories.forEach(row=>row.hidden=!!picker.value&&row.cells[0].textContent!==picker.value);
  $('printGuide').textContent=picker.value?'打印本类指南':'打印指南';
 };
 $('printGuide').onclick=()=>window.print();
})();
