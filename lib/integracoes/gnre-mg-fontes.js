'use strict';
// Somente documentos públicos fixos. Nenhum campo fiscal do cliente é enviado.
const {createHash}=require('node:crypto');
const sef='https://www.fazenda.mg.gov.br';
const portaria='/empresas/legislacao_tributaria/portarias/2026/port_saif091_2026';
const documentos={
 receitas:sef+'/empresas/impostos/icms/tabela.html',
 portaria:sef+portaria+'.html',
 alteracao:sef+portaria.replace('091','101')+'.html',
 anexo:sef+'/export/sites/fazenda'+portaria+'_anexo.pdf'
};
async function consultar(id,url,tentativa=0){
 const resp=await fetch(url,{signal:AbortSignal.timeout(tentativa?14000:9000),redirect:'error',headers:{Accept:id==='anexo'?'application/pdf':'text/html'}}).catch(()=>null);
 if(!resp||resp.status>=500){
  if(!tentativa)return consultar(id,url,1);
  throw Error('indisponível');
 }
 const max=id==='anexo'?8000000:1500000;
 if(!resp.ok||!resp.body||Number(resp.headers.get('content-length'))>max)throw Error('resposta');
 const partes=[];let bytes=0;
 for await(const parte of resp.body){
  bytes+=parte.length;
  if(bytes>max)throw Error('limite');
  partes.push(parte);
 }
 const buf=Buffer.concat(partes);
 let dado=buf;
 if(id==='anexo'){
  if(bytes<8000||!buf.subarray(0,5).equals(Buffer.from('%PDF-'))||!buf.subarray(-1024).includes('%%EOF'))throw Error('pdf');
 }else{
  const html=new TextDecoder(/iso-8859|windows-1252/i.test(resp.headers.get('content-type')||buf.subarray(0,900).toString())?'latin1':'utf8').decode(buf);
  const texto=h=>h.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim();
  if(id==='receitas'){
   const row=(html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)||[]).map(texto).find(s=>/\bST\b.*momento da entrada\s*\/\s*sa/i.test(s));
   if(!row)throw Error('tabela');
   dado=row;
  }else{
   dado=texto(html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' '));
   if(!/SAIF.{0,40}\b0?91\b/i.test(dado)||!/PMPF/i.test(dado)||!dado.includes('2026')||(id==='alteracao'&&!/SAIF.{0,40}\b101\b/i.test(dado)))throw Error('portaria');
  }
 }
 const r={id,versao:createHash('sha256').update(dado).digest('hex')};
 if(id==='receitas')r.codigo=/\b313\s*-\s*7\b/.test(dado)?'313-7':null;
 return r;
}
let cache,ate=0,emCurso;
async function atualizar(){
 const fontes=await Promise.all(Object.entries(documentos).map(([id,url])=>consultar(id,url).catch(()=>({id,versao:null}))));
 cache={fontes,consultado:new Date().toISOString()};
 ate=Date.now()+(fontes.every(f=>f.versao)?21600000:600000);
 return cache;
}
module.exports=async(req,res)=>{
 if(req.method!=='GET')return res.status(405).json({ok:false});
 if(Date.now()>=ate)emCurso??=atualizar().finally(()=>{emCurso=null});
 const data=emCurso?await emCurso:cache;
 res.setHeader('Cache-Control','public, max-age=300, s-maxage=600');
 return res.status(200).json(data);
};
