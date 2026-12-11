'use strict';
// V577 — Não altera a declaração do operador, nem remove marcas do PDF oficial.
function codigo095(lista){
 if(!Array.isArray(lista))return null;
 return lista.some(x=>String(x?.codigoServicoAdicional??x?.codigo??x??'').replace(/\D/g,'').padStart(3,'0')==='095');
}
function classificacao(esperado,gravado){
 if(typeof esperado!=='boolean'||typeof gravado!=='boolean')return 'PENDENTE';
 return esperado===gravado?'CONFIRMADA':'DIVERGENTE';
}
// V582: nunca vincular a classificação de outro objeto por coincidência parcial.
function identidadeOficial(registro){
 const txt=x=>String(x??'').trim();
 return {id:txt(registro?.id??registro?.idPrePostagem??registro?.idPrepostagem??registro?.codigoPrePostagem??registro?.prePostagemId??registro?.prepostagemId),codigo:txt(registro?.codigoObjeto??registro?.codObjeto??registro?.codigoRastreio??registro?.eticket??registro?.objeto?.codigo).toUpperCase()};
}
function registroExato(registro,id,codigo){
 const r=identidadeOficial(registro),i=String(id??'').trim(),o=String(codigo??'').trim().toUpperCase();
 return !!i&&r.id===i&&(!o||r.codigo===o);
}
function expectativa(pre,id){
 if(!pre)return null;
 const volumes=Array.isArray(pre.prepostagens)?pre.prepostagens:[];
 const v=volumes.find(x=>String(x.idPrePostagem)===id);
 if(!v&&String(pre.idPrePostagem)!==id)return null;
 const dg=v?.diagnosticoAereo||pre.diagnosticoAereo||{};
 const esperado=typeof dg.codigo095Enviado==='boolean'?dg.codigo095Enviado:typeof pre.restricaoAereaConfirmada==='boolean'?pre.restricaoAereaConfirmada:null;
 const incompleto=pre.emissaoParcialV577===true||(Number(pre.quantidadeVolumes)>0&&Number(pre.quantidadeVolumes)>Math.max(volumes.length,1));
 const inconsistente=typeof pre.restricaoAereaConfirmada==='boolean'&&typeof dg.codigo095Enviado==='boolean'&&pre.restricaoAereaConfirmada!==dg.codigo095Enviado;
 return {esperado,incompleto,inconsistente,codigoObjeto:String(v?.codigoObjeto||(String(pre.idPrePostagem)===id?pre.codigoObjeto:'')||'').trim().toUpperCase(),divergenciaAnterior:dg.divergenciaRegistro===true||esperado===false&&(dg.codigo095Retornado===true||dg.registroCorreios?.codigo095Gravado===true)};
}
function avaliar(esperado,registro){
 if(!registro)return {estado:'PENDENTE',codigo095Gravado:null};
 const gravado=codigo095(registro.listaServicoAdicional);
 return {estado:classificacao(esperado,gravado),codigo095Gravado:gravado};
}
// A ausência da lista no registro NÃO comprova ausência de risco.
// Com registro localizado, declaração explícita de ausência de risco e sem evidência
// contraditória, pode-se recuperar o PDF OFICIAL INALTERADO para conferência.
function decidirRotulo(esperado,registro,divergenciaAnterior=false){
 const a=avaliar(esperado,registro);
 if(divergenciaAnterior)return {...a,estado:'DIVERGENTE',rotuloParaConferencia:false};
 if(a.estado==='CONFIRMADA')return {...a,rotuloParaConferencia:false};
 if(a.estado==='PENDENTE'&&registro&&esperado===false&&registro.listaServicoAdicional==null)
  return {...a,estado:'SEM_095_INFORMADO',rotuloParaConferencia:true};
 return {...a,rotuloParaConferencia:false};
}
module.exports={codigo095,classificacao,expectativa,avaliar,decidirRotulo,identidadeOficial,registroExato};
