'use strict';
const target={codComisPerm:2,qmoedaComisPerm:500,diasJuros:1,codValMul:2,valMulta:200,qtdeCasMul:2,diasMulta:1};
const zeros=['codComisPerm','valPerm','qmoedaComisPerm','diasJuros','codValMul','valMulta','diasMulta'];
function numeric(t,k,v){return t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===v;}
function estado(t){if(!t||typeof t!=='object')return 'RETORNO_INCOMPLETO';if(Object.entries(target).every(([k,v])=>numeric(t,k,v)))return 'JA_REGULARIZADO';return zeros.every(k=>numeric(t,k,0))&&numeric(t,'qtdeCasMul',2)?'ZERADOS':'ENCARGOS_EXISTENTES_OU_INCOMPLETOS';}
function aceite(r){return r?.http_status===200&&Number(r.data?.status??r.http_status)===200&&String(r.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(r.data?.mensagem||r.data?.message||''));}
function comparar(a,b){return require('./bradesco-v528').comparar(a,b);}
module.exports={estado,aceite,comparar};
