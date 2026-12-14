import '../vendor/exceljs-4.4.0.min.js';
self.onmessage=async({data})=>{
  const rows=[];
  for(const file of data){
    try{
      if(!/\.xlsx$/i.test(file.name)||file.size>24*1024**2)throw Error();
      const book=new self.ExcelJS.Workbook();
      await book.xlsx.load(await file.arrayBuffer());
      const sheet=book.getWorksheet('异常名单');
      if(!sheet||sheet.getCell('O3').text!=='核验标识'||sheet.getCell('M3').text!=='核查结果'){
        rows.push({issue:file.name+' · 缺少核验标识，请使用主站新版导出表。'});continue;
      }
      sheet.eachRow((row,n)=>{
        if(n<4)return;
        const fields=Array.from({length:15},(_,i)=>row.getCell(i+1).value);
        const ref=file.name+' · 第 '+n+' 行';
        if(fields.some(v=>v!=null&&typeof v!=='string'&&typeof v!=='number')){
          rows.push({issue:ref+' · 包含公式或不支持的内容'});return;
        }
        rows.push({ref,fields});
      });
    }catch{rows.push({issue:file.name+' · 无法读取，请使用未加密的 Excel 核查表。'});}
  }
  self.postMessage(rows);
};
