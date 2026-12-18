// Load the platform's local ZIP library only on an explicit export.
import '../vendor/jszip-3.10.1.min.js';
import {reviewRows} from './review-model.mjs?v=5';

const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml';
const xml=value=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'')
  .replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const safe=v=>String(v).replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,75);
const col=i=>String.fromCharCode(65+i);
// Match the university's annual reporting attachments: a two-row repeating
// heading, monochrome rules and separate Chinese and numeric fonts.
const xf=(font,border=1,align='center',num=0)=>'<xf numFmtId="'+num+'" fontId="'+font+'" fillId="0" borderId="'+border+'" xfId="0" applyFont="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" horizontal="'+align+'" wrapText="1"/></xf>';
const styles=head+'<styleSheet xmlns="'+ns+'"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="4">'+
  ['Times New Roman','小标宋','黑体','仿宋_GB2312'].map((name,i)=>'<font><sz val="'+(i===1?16:12)+'"/><color rgb="FF000000"/><name val="'+name+'"/></font>').join('')+
  '</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'+
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>'+
  ['left','right','top','bottom'].map(side=>'<'+side+' style="thin"><color rgb="FF000000"/></'+side+'>').join('')+
  '<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
  '<cellXfs count="8">'+[xf(0,0),xf(1,0),xf(2),xf(3),xf(0),xf(3,1,'left'),xf(3,0,'left'),xf(0,1,'center',164)].join('')+
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
const dateValue=v=>/^\d{4}-\d\d-\d\d$/.test(v)?Date.parse(v)/86400000+25569:v;
function cell(address,v,style){
  const tag='<c r="'+address+'" s="'+style+'"';
  if(v==null||v==='')return tag+'/>';
  if(typeof v==='number'){
    if(!Number.isFinite(v))throw Error('明细包含无效数值');
    return tag+'><v>'+v+'</v></c>';
  }
  return tag+' t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
}
const lines=(value,width)=>String(value??'').split('\n').reduce((n,t)=>n+Math.max(1,Math.ceil(t.replace(/[^\x00-\x7f]/g,'aa').length/Math.max(3,width-2))),0);
function sheet(columns){
  const cols=columns.filter(Boolean),last=col(cols.length-1),width=cols.reduce((t,c)=>t+c[1],0);
  let n=2,chunk='';
  const blocks=[];
  function row(i,height,s){return '<row r="'+i+'" ht="'+height+'" customHeight="1">'+s+'</row>';}
  return {
    add(values){
      ++n;
      let h=32;
      const cells=cols.map(([,w,k,style],i)=>{
        const v=values[k];
        if(style===3||style===5)h=Math.max(h,lines(v,w)*17+7);
        return cell(col(i)+n,(style===7?dateValue(v):v),style);
      });
      chunk+=row(n,Math.min(404,h),cells.join(''));
      if(chunk.length>524288){blocks.push(new TextEncoder().encode(chunk));chunk='';}
    },
    finish(title,notes){
      const top=head+'<worksheet xmlns="'+ns+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:'+last+(n+notes.length)+'"/>'+
        '<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane xSplit="3" ySplit="2" topLeftCell="D3" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="D3" sqref="D3"/></sheetView></sheetViews>'+
        '<cols>'+cols.map(([,w],i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+
        row(1,Math.max(36,lines(title,width*.7)*25+8),cell('A1',title,1))+
        row(2,42,cols.map(([name],i)=>cell(col(i)+'2',name,2)).join(''));
      const total=n;
      const merged=[1];
      let tail='';
      for(const note of notes){
        merged.push(++n);
        tail+=row(n,Math.max(24,lines(note,width*.89)*17+6),cell('A'+n,note,6));
      }
      tail+='</sheetData><autoFilter ref="A2:'+last+total+'"/><mergeCells count="'+merged.length+'">'+merged.map(i=>'<mergeCell ref="A'+i+':'+last+i+'"/>').join('')+'</mergeCells>'+
        '<printOptions horizontalCentered="1"/><pageMargins left="0.34" right="0.34" top="0.43" bottom="0.53" header="0.2" footer="0.22"/>'+
        '<pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;C— &amp;P —</oddFooter></headerFooter></worksheet>';
      return new Blob([top,...blocks,chunk,tail]);
    }
  };
}

async function workbook(items,q,group){
  const book=new self.JSZip();
  const activity=q.view==='activity',duplicate=q.view==='duplicate',focused=q.area||q.org;
  const common=[['序号',8,0,4],['姓名',11,2,3],['学号',15,1,4],!group&&['学院（书院）',21,3,3]];
  const roster=duplicate?sheet([...common,['参与日期',16,4,7],['每笔时长\n（小时）',12,5,4],
    ['记录一',28,6,3],['记录二',28,7,3],['匹配依据',14,8,3],['学院核查意见',24,9,5]]):sheet([...common,[activity?'活动名称':'参与日期',activity?31:16,4,activity?3:7],
    ['累计时长\n（小时）',12,5,4],['超出时长\n（小时）',12,7,4],['明细\n条数',9,8,4],
    focused&&['所选时长\n（小时）',12,9,4],['学院核查意见',activity?28:40,12,5]]);
  const detail=sheet([['名单序号',11,0,4],...common.slice(1),['参与日期',16,4,7],['活动名称',30,5,3],
    ['志愿时长\n（小时）',12,6,4],['活动归属',12,7,3],['立项单位',29,8,3],
    focused&&['符合筛选',12,10,3],['活动编号',22,12,4]]);
  const people=new Set();
  let count=0;
  for(const [i,item] of items.entries()){
    const {summary,details}=reviewRows(item,q,i+1);
    people.add(summary[1]);
    roster.add(summary);
    for(const r of details){
      if(r[11])r[8]='候选单位（'+r[9]+'）\n'+r[11];
      else if(r[8]&&r[9]==='推定')r[8]+='（推定）';
      else if(!r[8])r[8]='—';
      detail.add(r);
    }
    count+=details.length;
  }
  const period=q.start.slice(0,4)===q.end.slice(0,4)&&q.start.endsWith('-01-01')&&q.end.endsWith('-12-31')?q.start.slice(0,4)+'年度':'';
  const title=(group||'北京航空航天大学')+period+'学生志愿服务'+(duplicate?'疑似重复记时':(activity?'单项活动':'单日')+'时长');
  const conditions=[q.area==='inside'?'校内':q.area==='outside'?'校外':'',q.org==='__uncertain'?'单位存疑或不确定':q.org,q.q?'检索词“'+q.q+'”':''].filter(Boolean);
  const notes=['注：统计期为'+q.start+'至'+q.end+'，'+(duplicate?'同一学生同日两笔等时长记录按活动编号、名称或已复核别名配对。两笔均保留，未扣减时长。':(activity?'同一活动累计':'单日累计')+'超过'+q.limits[q.view]+'小时的记录列入核查范围。')+
    (conditions.length?'本表筛选范围为'+conditions.join('、')+'。':'')];
  book.file('xl/worksheets/sheet1.xml',roster.finish(title+'核查表',[...notes,
    '共涉及'+people.size+'名学生、'+items.length+'条核查事项。请按序号查阅时长明细，核实实际服务时间。如有出入，请在学院核查意见栏注明。']));
  book.file('xl/worksheets/sheet2.xml',detail.finish(title+'明细表',[...notes,
    '本表共'+count+'条明细，名单序号与核查表序号对应。'+(focused?'累计时长包括同一事项的全部明细，符合筛选的明细计入所选时长。':'')+'立项单位标为候选或推定的，仅供核对。']));
  book.file('xl/styles.xml',styles);
  book.file('xl/workbook.xml',head+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="异常名单" sheetId="1" r:id="rId1"/><sheet name="时长明细" sheetId="2" r:id="rId2"/></sheets>'+
    '<definedNames>'+['异常名单','时长明细'].map((name,i)=>'<definedName name="_xlnm.Print_Titles" localSheetId="'+i+'">'+name+'!$1:$2</definedName>').join('')+'</definedNames></workbook>');
  const relations=rs=>head+'<Relationships xmlns="'+pkg+'">'+rs.map(([t,path],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+t+'" Target="'+path+'"/>').join('')+'</Relationships>';
  book.file('_rels/.rels',relations([['officeDocument','xl/workbook.xml']]));
  book.file('xl/_rels/workbook.xml.rels',relations([['worksheet','worksheets/sheet1.xml'],['worksheet','worksheets/sheet2.xml'],['styles','styles.xml']]));
  book.file('[Content_Types].xml',head+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
    [['workbook','sheet.main'],['styles','styles'],['worksheets/sheet1','worksheet'],['worksheets/sheet2','worksheet']].map(([path,type])=>'<Override PartName="/xl/'+path+'.xml" ContentType="'+mime+'.'+type+'+xml"/>').join('')+'</Types>');
  return book.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level:3}});
}

const received=[];
self.onmessage=async({data})=>{
  try{
    if(data.items){for(const item of data.items)received.push(item);return;}
    const {query:q,split,total}=data;
    if(received.length!==total||!total)throw Error('记录数变化，请刷新后重新导出。');
    const title=(q.view==='duplicate'?'疑似重复记时核查表_':(q.view==='activity'?'活动':'单日')+'志愿服务时长核查表_')+q.start+'至'+q.end+(q.area==='inside'?'_校内':q.area==='outside'?'_校外':'')+(q.org?'_'+safe(q.org==='__uncertain'?'单位待定':q.org):'');
    let content,file;
    if(split){
      const groups=new Map(),archive=new self.JSZip();
      for(const item of received){
        const college=item.member.student.college||'未填学院';
        if(!groups.has(college))groups.set(college,[]);
        groups.get(college).push(item);
      }
      let i=0;
      for(const [college,items] of groups){
        self.postMessage({progress:'正在生成学院核查表 '+(++i)+' / '+groups.size});
        archive.file(String(i).padStart(2,'0')+'_'+safe(college)+'_'+title+'.xlsx',await workbook(items,q,college));
      }
      content=await archive.generateAsync({type:'uint8array'});
      file=title+'_分学院.zip';
    }else{
      content=await workbook(received,q,q.college);
      file=(q.college?safe(q.college)+'_':'')+title+'.xlsx';
    }
    self.postMessage({file,content,type:split?'application/zip':mime+'.sheet'},[content.buffer]);
  }catch(error){self.postMessage({error:error.message||'文件生成失败，请重试。'});}
};
