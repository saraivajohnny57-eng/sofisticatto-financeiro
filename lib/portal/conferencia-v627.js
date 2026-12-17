'use strict';
// Data sem hora. O campo numérico dtPagto pode perder o zero inicial.
function dataBradesco(v){
 const s=String(v??'').trim();
 let iso;
 if(/^20\d{2}-\d{2}-\d{2}$/.test(s))iso=s;
 else{
  if(!/^(?:\d{7,8}|\d{2}\/\d{2}\/\d{4})$/.test(s))return null;
  const d=s.replace(/\//g,'').padStart(8,'0');
  if(/^20\d\d$/.test(d.slice(4)))iso=d.slice(4)+'-'+d.slice(2,4)+'-'+d.slice(0,2);
  else if(/^20\d{6}$/.test(s))iso=s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6);
  else return null;
 }
 const t=Date.parse(iso+'T12:00:00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===iso?iso:null;
}
function validarEmissao(entrada,banco){
 for(const nome of ['juros','multa']){
  for(const k of [nome+'_percentual',nome+'Percentual']){
   if(!Object.prototype.hasOwnProperty.call(entrada,k))continue; // piloto usa o padrão do servidor
   const s=String(entrada[k]??'').trim().replace(',','.');
   if(!/^\d+(?:\.\d{1,4})?$/.test(s)||!(Number(s)>0)||Number(s)>(nome==='multa'?2:100))
    throw Error('Revise '+nome+' antes de emitir. Informe um percentual válido maior que zero.');
   if(banco==='bradesco'&&/\.\d{2}\d*[1-9]/.test(s))
    throw Error('Informe '+nome+' com no máximo duas casas decimais para o Bradesco.');
  }
 }
}
// Guardar apenas valores explícitos, nunca derivar a confirmação do pedido enviado.
function evidenciaBB(d){
 const ler=(...valores)=>{
  for(const v of valores)if(['number','string'].includes(typeof v)&&/^\d+([.,]\d+)?$/.test(String(v).trim())){
   const n=Number(String(v).replace(',','.'));if(Number.isFinite(n))return n;
  }
  return null;
 };
 const j=ler(d?.percentualJuroMora,d?.percentualJurosMora,d?.percentualJuroMoraTitulo,d?.jurosMora?.porcentagem);
 const m=ler(d?.percentualMulta,d?.percentualMultaTitulo,d?.multa?.porcentagem);
 return j===null&&m===null?null:{juros:j,multa:m};
}
module.exports={dataBradesco,validarEmissao,evidenciaBB};
