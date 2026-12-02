'use strict';
// Specific maintenance pilot. Candidate two-decimal input units based on observed bank records and CBTT0741 rejection; acceptance unverified.
function candidato(plan){
 const payload=JSON.parse(JSON.stringify(plan.payload));
 payload.dadosPagador.endereco='';
 payload.dadosPagador.cep=0;
 payload.dadosPagador.sufixo=0;
 payload.dadosTitulo.comissaoPermanencia={diasComissaoPermanencia:1,valorComissaoPermanencia:500,codigoComissaoPermanencia:2};
 payload.dadosTitulo.valorMulta=200;
 return payload;
}
function comparar(antes,depois){
 const a=antes?.titulo||antes?.Titulo,b=depois?.titulo||depois?.Titulo;
 if(!a||!b)return {confirmado:false,pendencia:'Consulta anterior ou posterior indisponível.',campos:[]};
 const keys=['snumero','valMoeda','dataEmis','dataVencto','especDocto','bcoDepos','agenDepos','agencCred','codInscrProt','diasProt','qtdDiasDecurPrz','valAbat','valorIof','valDesc1','valDesc2','valDesc3','dataDesc1','dataDesc2','dataDesc3','codValDe1','codValDe2','codValDe3','permitePgtoParcial','qtdePgtoParcial','aceite','debitoAuto','ctrlPartic','enderecoEma','codNegativacao','codigoNegativacao','diasNegativacao'];
 const eq=(x,y)=>x!==undefined&&y!==undefined&&x!==null&&y!==null&&String(x).trim()===String(y).trim();
 const campos=keys.filter(k=>a[k]!==undefined||b[k]!==undefined).map(k=>({campo:k,antes:a[k]??null,depois:b[k]??null,preservado:eq(a[k],b[k])}));
 for(const k of ['snumero','valMoeda','dataEmis','dataVencto','bcoDepos','agenDepos','codInscrProt','diasProt','permitePgtoParcial'])if(!campos.some(x=>x.campo===k))campos.push({campo:k,antes:null,depois:null,preservado:false});
 // Do not send personal address/document in routine UI; retain full before/after in protected audit.
 for(const k of ['cnpj','nome','endereco','cep','cepc'])campos.push({campo:'sacado.'+k,preservado:eq(a.sacado?.[k],b.sacado?.[k]),...(k==='cep'||k==='cepc'?{antes:a.sacado?.[k]??null,depois:b.sacado?.[k]??null}:{})});
 const target={codComisPerm:2,qmoedaComisPerm:500,diasJuros:1,codValMul:2,valMulta:200,qtdeCasMul:2,diasMulta:1};
 const encargos=Object.entries(target).map(([campo,esperado])=>({campo,antes:a[campo]??null,depois:b[campo]??null,esperado,confere:b[campo]!=null&&String(b[campo]).trim()!==''&&Number(b[campo])===esperado}));
 const preservados=campos.every(x=>x.preservado),encargos_ok=encargos.every(x=>x.confere);
 return {confirmado:preservados&&encargos_ok,preservados,encargos_ok,campos,encargos};
}
module.exports={candidato,comparar};