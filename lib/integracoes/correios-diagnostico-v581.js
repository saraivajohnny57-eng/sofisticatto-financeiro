'use strict';
// V581: cópia de diagnóstico, nunca um rótulo para expedição.
// Mantém o PDF oficial de origem intacto; não retira nenhum símbolo de risco.
function podeDiagnosticar(conferencias){
 return Array.isArray(conferencias)&&conferencias.length===1&&conferencias[0].estado==='DIVERGENTE'&&conferencias[0].registroLocalizado===true;
}
async function copiaDiagnostico(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.slice(0,4).toString()!=='%PDF'||buffer.length>15*1024*1024)throw Error('Documento oficial inválido para diagnóstico.');
 const {PDFDocument,StandardFonts,rgb,degrees}=require('pdf-lib');
 const origem=await PDFDocument.load(buffer);
 if(!origem.getPageCount()||origem.getPageCount()>10)throw Error('Quantidade de páginas inesperada para diagnóstico de um objeto.');
 const destino=await PDFDocument.create();
 const fonte=await destino.embedFont(StandardFonts.HelveticaBold);
 const vermelho=rgb(.65,.05,.05), cinza=rgb(.24,.24,.24);
 for(const pg of origem.getPages()){
  const {width,height}=pg.getSize();
  if(!(width>0&&height>0))throw Error('Dimensões do PDF inválidas.');
  const out=destino.addPage([595.28,841.89]);
  const w=595.28,H=841.89,margem=36;
  const escala=Math.min((w-2*margem)/width,(H-155)/height);
  const emb=await destino.embedPage(pg);
  const pw=width*escala,ph=height*escala,x=(w-pw)/2,y=H-100-ph;
  out.drawPage(emb,{x,y,width:pw,height:ph});
  out.drawRectangle({x:0,y:H-78,width:w,height:78,color:rgb(1,.91,.91)});
  out.drawText('DIAGNÓSTICO - NÃO POSTAR',{x:margem,y:H-34,size:21,font:fonte,color:vermelho});
  out.drawText('Divergência no adicional 095. Classificação aérea pendente.',{x:margem,y:H-55,size:12,font:fonte,color:vermelho});
  // Marca explícita também sobre o conteúdo, em cópia separada.
  // O símbolo oficial não é removido nem substituído.
  const aviso='NÃO POSTAR - DIAGNÓSTICO';
  for(const frac of [.22,.50,.78]){
   out.drawText(aviso,{x:x+Math.max(0,pw*.03),y:y+ph*frac,size:Math.max(8,Math.min(25,pw/13)),font:fonte,color:vermelho,opacity:.36,rotate:degrees(14)});
  }
  out.drawText('Somente para conferência. Não utilizar como etiqueta de transporte.',{x:margem,y:23,size:10,font:fonte,color:cinza});
 }
 destino.setTitle('Correios - cópia de diagnóstico - NÃO POSTAR');
 return Buffer.from(await destino.save());
}
module.exports={podeDiagnosticar,copiaDiagnostico};
