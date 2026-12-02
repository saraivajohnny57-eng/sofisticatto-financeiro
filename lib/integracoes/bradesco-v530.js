'use strict';
const target={codComisPerm:2,qmoedaComisPerm:500,diasJuros:1,codValMul:2,valMulta:200,qtdeCasMul:2,diasMulta:1};
const zeros=['codComisPerm','valPerm','qmoedaComisPerm','diasJuros','codValMul','valMulta','diasMulta'];
function numeric(t,k,v){return t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===v;}
const camposEncargos=[...new Set([...zeros,...Object.keys(target)])];
const presente=(t,k)=>t?.[k]!=null&&String(t[k]).trim()!==''&&/^\d+$/.test(String(t[k]).trim());
function partes(t){
 const jurosZero=['codComisPerm','valPerm','qmoedaComisPerm','diasJuros'].every(k=>numeric(t,k,0));
 const jurosAlvo=numeric(t,'codComisPerm',2)&&numeric(t,'qmoedaComisPerm',500)&&numeric(t,'diasJuros',1)&&numeric(t,'valPerm',0);
 const multaZero=['codValMul','valMulta','diasMulta'].every(k=>numeric(t,k,0))&&numeric(t,'qtdeCasMul',2);
 const multaAlvo=numeric(t,'codValMul',2)&&numeric(t,'valMulta',200)&&numeric(t,'diasMulta',1)&&numeric(t,'qtdeCasMul',2);
 return {jurosZero,jurosAlvo,multaZero,multaAlvo};
}
function estado(t){
 if(!t||typeof t!=='object')return 'RETORNO_INCOMPLETO';
 if(Object.entries(target).every(([k,v])=>numeric(t,k,v)))return 'JA_REGULARIZADO';
 if(!camposEncargos.every(k=>presente(t,k)))return 'ENCARGOS_RETORNO_INCOMPLETO';
 const p=partes(t);
 if(p.jurosZero&&p.multaZero)return 'ZERADOS';
 if((p.jurosZero&&p.multaAlvo)||(p.jurosAlvo&&p.multaZero))return 'PARCIAL_PADRAO_CONFIRMADO';
 return 'ENCARGOS_DIVERGENTES';
}
// V533: modalidade diária histórica; não equivale exatamente a 5% após truncamento.
function jurosDiariosConferidos(t,valorLocal){
 if(!t||!camposEncargos.every(k=>presente(t,k)))return false;
 if(!presente(t,'valMoeda')||valorLocal==null||String(valorLocal).trim()==='')return false;
 const centavos=Number(t.valMoeda),local=Math.round(Number(valorLocal)*100);
 if(!Number.isSafeInteger(centavos)||centavos<=0||centavos!==local)return false;
 const diario=Math.floor(centavos/600);
 return diario>0&&numeric(t,'codComisPerm',1)&&numeric(t,'valPerm',diario)&&numeric(t,'qmoedaComisPerm',diario)&&numeric(t,'diasJuros',1)&&partes(t).multaAlvo;
}
function cepPreservavel(p){
 const a=String(p?.cep??'').trim(),b=String(p?.cepc??'').trim();
 return /^\d{1,5}$/.test(a)&&/^\d{1,3}$/.test(b)&&Number(a)>0;
}
function referenciaConfere(banco,local){
 const a=String(banco??''),b=String(local??'').replace(/^BRADESCO-/i,'');
 return /^\d[A-Z0-9]{0,14}(?:-\d{2,3})?$/.test(a)&&a===b;
}
function diagnostico(t,sit,local){
 const p=t?.sacado||{},cep=v=>v==null?null:String(v).trim().length;
 return {encargos:Object.fromEntries(camposEncargos.map(k=>[k,presente(t,k)?Number(t[k]):null])),campos_ausentes:camposEncargos.filter(k=>!presente(t,k)),situacao:{codigo:sit.codStatus,descricao:String(sit.descricao||'').slice(0,80),pago:!!sit.pago,baixado:!!sit.baixado,descontado:!!sit.descontado},referencia_banco:String(t?.snumero??'').slice(0,30),referencia_local:String(local?.referencia??'').slice(0,40),cep:{digitos_prefixo:cep(p.cep),digitos_sufixo:cep(p.cepc),formato_preservavel:cepPreservavel(p)}};
}
function aceite(r){return r?.http_status===200&&Number(r.data?.status??r.http_status)===200&&String(r.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(r.data?.mensagem||r.data?.message||''));}
function comparar(a,b){return require('./bradesco-v528').comparar(a,b);}
module.exports={estado,aceite,comparar,partes,cepPreservavel,referenciaConfere,diagnostico,jurosDiariosConferidos};
