// Load the platform's local ZIP library only on an explicit export.
import '../vendor/jszip-3.10.1.min.js';
import {reviewRows} from './review-model.mjs?v=2';

const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml';
const xml=value=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'')
  .replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const safe=v=>String(v).replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,75);
const col=i=>String.fromCharCode(65+i);
const style=(font,fill,align='left')=>'<xf numFmtId="0" fontId="'+font+'" fillId="'+fill+'" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" horizontal="'+align+'" wrapText="1"/></xf>';
const styles=head+'<styleSheet xmlns="'+ns+'"><fonts count="4">'+
  ['183550','FFFFFF','43637E','924215'].map((color,i)=>'<font>'+(i===1||i===3?'<b/>':'')+'<sz val="'+(i===1?11:10)+'"/><color rgb="FF'+color+'"/><name val="等线"/></font>').join('')+
  '</fonts><fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
  ['174773','E8F1FA','F4F8FC','FFF1DE','E6F7F0','FFF8DC'].map(c=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+c+'"/><bgColor indexed="64"/></patternFill></fill>').join('')+
  '</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
  '<cellXfs count="10">'+[style(0,0),style(1,2),style(2,3),style(0,4),style(3,5,'center'),style(0,6,'center'),style(0,7),style(0,0,'center'),style(0,4,'center'),style(2,4)].join('')+
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function sheet(headers,widths,summary){
  const last=col(headers.length-1);
  let n=3,chunk='';
  const blocks=[];
  function row(idx,cells,height){
    const styleFor=(v,i)=>{
      if(idx<=3)return idx===2?2:1;
      if(summary&&i>=12)return 6;
      if(summary&&i===7)return 4;
      if(!summary&&i===10)return v==='是'?5:9;
      if(!summary&&i===9&&['不确定','存疑','推定'].includes(v))return 4;
      if(typeof v==='number'||i===0)return idx%2?8:7;
      return idx%2?3:0;
    };
    // Input strings always use inlineStr, including leading =, +, - and @.
    return '<row r="'+idx+'" ht="'+height+'" customHeight="1">'+cells.map((v,i)=>{
      const tag='<c r="'+col(i)+idx+'" s="'+styleFor(v,i)+'"';
      if(typeof v==='number'){
        if(!Number.isFinite(v))throw Error('明细包含无效时长。');
        return tag+'><v>'+v+'</v></c>';
      }
      return tag+' t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
    }).join('')+'</row>';
  }
  return {
    add(cells){
      const height=Math.min(150,Math.max(31,...cells.map((v,i)=>Math.ceil(String(v).replace(/[^\x00-\x7f]/g,'aa').length/(widths[i]-3))*16+5)));
      chunk+=row(++n,cells,height);
      if(chunk.length>524288){blocks.push(new TextEncoder().encode(chunk));chunk='';}
    },
    finish(title,subtitle){
      const start=head+'<worksheet xmlns="'+ns+'"><dimension ref="A1:'+last+n+'"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane xSplit="3" ySplit="3" topLeftCell="D4" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="D4" sqref="D4"/></sheetView></sheetViews>'+
        '<cols>'+widths.map((w,i)=>'<col '+(summary&&i===14?'hidden="1" ':'')+'min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+
        row(1,[title],30)+row(2,[subtitle],35)+row(3,headers,31);
      const end='</sheetData><autoFilter ref="A3:'+last+n+'"/><mergeCells count="2"><mergeCell ref="A1:'+last+'1"/><mergeCell ref="A2:'+last+'2"/></mergeCells>'+
        (summary?'<dataValidations count="1"><dataValidation type="list" allowBlank="1" sqref="M4:M'+n+'"><formula1>"待核查,核实无误,需更正,已更正"</formula1></dataValidation></dataValidations>':'')+
        '<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/></worksheet>';
      return new Blob([start,...blocks,chunk,end]);
    }
  };
}

async function workbook(items,q,group){
  const book=new self.JSZip();
  const common=['核查编号','学号','姓名','学生所属学院／书院'];
  const activity=q.view==='activity';
  const roster=sheet([...common,activity?'异常活动名称':'异常参与日','累计时长（小时）','阈值（小时）','超出（小时）','明细条数','筛中时长（小时）','筛中归属','筛中立项单位','核查结果','核查备注','核验标识'],
    [14,17,17,31,activity?42:18,20,16,16,13,21,18,45,16,32,10],true);
  const detail=sheet([...common,'参与日期','活动名称','时长（小时）','活动归属','立项单位','匹配情况','符合筛选','候选单位（未确定）','关联活动 ID','匹配依据'],
    [14,17,17,31,17,42,16,14,44,16,15,46,26,49],false);
  const people=new Set();
  let count=0;
  for(const [i,item] of items.entries()){
    const {summary,details}=reviewRows(item,q,i+1);
    people.add(summary[1]);
    roster.add([...summary,item.review?.marker||'']);
    for(const row of details)detail.add(row);
    count+=details.length;
  }
  const conditions=[q.start+' 至 '+q.end,(activity?'同一活动累计':'同一参与日累计')+'超过 '+q.limits[q.view]+' 小时',group||'全部学院',
    q.area==='inside'?'校内':q.area==='outside'?'校外':'全部归属',q.org==='__uncertain'?'单位存疑或不确定':q.org||'全部立项单位',q.verdict||'',q.q?'搜索「'+q.q+'」':''].filter(Boolean).join('  ·  ');
  const title='北航志愿服务数据中心    '+(activity?'活动':'单日')+'时长核查    '+people.size+' 人  /  '+items.length+' 条异常  /  '+count+' 条明细';
  book.file('xl/worksheets/sheet1.xml',roster.finish(title,conditions+'。按核查编号查阅完整明细。仅填写黄色列，保留核验标识以便回填。'));
  book.file('xl/worksheets/sheet2.xml',detail.finish(title,conditions+'。同一编号保留全部时长依据，“符合筛选”标明命中归属和立项单位的记录。'));
  book.file('xl/styles.xml',styles);
  book.file('xl/workbook.xml',head+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="异常名单" sheetId="1" r:id="rId1"/><sheet name="时长明细" sheetId="2" r:id="rId2"/></sheets></workbook>');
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
    const title=(q.view==='activity'?'活动':'单日')+'时长异常_'+(q.verdict?safe(q.verdict)+'_':'')+q.start+'至'+q.end+(q.area==='inside'?'_校内':q.area==='outside'?'_校外':'')+(q.org?'_'+safe(q.org==='__uncertain'?'单位待定':q.org):'');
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
