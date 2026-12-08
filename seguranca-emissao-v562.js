(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SegurancaEmissaoV562=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const restrito=role=>role==='banco';
 const roles=['admin','financeiro','banco','cobranca'];
 function motivo(valor,refs,parcelas){
  const n=Number(valor);
  if(!Number.isFinite(n)||n<=0)return 'Informe um valor positivo.';
  if(n<1)return 'Valor abaixo de R$ 1,00: emissão excepcional bloqueada para conferência administrativa.';
  if((refs||[]).some(v=>/^(POC|TESTE|TEST|PILOTO|HOMOLOG)/i.test(String(v||'').trim().replace(/^(?:BRADESCO|BB)[\s_-]+/i,''))))return 'Referência de teste: emissão comercial bloqueada.';
  if(Array.isArray(parcelas)&&parcelas.length){
   const vals=parcelas.map(p=>Number(p.valor));
   if(vals.some(x=>!Number.isFinite(x)||x<1))return 'Há parcela inválida ou inferior a R$ 1,00.';
   if(vals.reduce((s,x)=>s+Math.round(x*100),0)!==Math.round(n*100))return 'A soma das parcelas diverge do total.';
   if(parcelas.some(p=>!validDate(p.vencimento)))return 'Confira os vencimentos das parcelas.';
  }
  return '';
 }
 function validDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(s||'')))return false;const d=new Date(s+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;}
 function bancoCampos(b,body){return b==='bb'?{valor:body.valorOriginal,referencia:body.numeroTituloBeneficiario,documento:body.numero_nf,vence:body.dataVencimento}:{valor:body.valor,referencia:body.seuNumero,documento:body.numero_nf_original,vence:body.vencimento};}
 function motivoBanco(b,body,action){const x=bancoCampos(b,body);return action==='emitir-piloto'?'Emissão piloto em produção bloqueada até autorização administrativa específica.':motivo(x.valor,[x.referencia,x.documento,body.referencia])||(!String(x.referencia||'').trim()?'Informe o número do título.':'')||(!validDate(x.vence)?'Vencimento inválido.':'');}
 return {restrito,roles,motivo,validDate,bancoCampos,motivoBanco};
});