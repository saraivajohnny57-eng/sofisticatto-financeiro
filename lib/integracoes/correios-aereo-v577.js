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
// V583 — valida a declaração no JSON efetivamente transmitido, inclusive em reenvios de compatibilidade.
function erroDeclaracaoV583(msg){return Object.assign(new Error(msg),{httpStatus:422,codigo:'CORREIOS_DECLARACAO_DIVERGENTE_LOCAL'});}
function codigoAdicionalV583(x){
 const raw=String(x?.codigoServicoAdicional??x?.codigo??x??'').trim();
 if(!/^\d{1,3}$/.test(raw))throw erroDeclaracaoV583('Código de serviço adicional inválido. Confira a declaração antes de enviar.');
 return raw.padStart(3,'0');
}
function adicionaisDeclaradosV583(lista,risco){
 if(typeof risco!=='boolean')throw erroDeclaracaoV583('Escolha SIM ou NÃO para a restrição aérea.');
 if(lista!=null&&!Array.isArray(lista))throw erroDeclaracaoV583('Lista de adicionais inválida.');
 const itens=(lista||[]).map(x=>({...(x&&typeof x==='object'?x:{}),codigoServicoAdicional:codigoAdicionalV583(x)}));
 if(!risco&&itens.some(x=>x.codigoServicoAdicional==='095'))throw erroDeclaracaoV583('A solicitação contém 095 mas a declaração foi NÃO. Nada foi enviado aos Correios. Confira os produtos e a escolha.');
 const outros=itens.filter(x=>x.codigoServicoAdicional!=='095');
 if(risco)outros.push({codigoServicoAdicional:'095'});
 return outros;
}
function validarEnvioV583(payload,risco){
 if(typeof risco!=='boolean'||payload?.cienteObjetoNaoProibido!=='1')throw erroDeclaracaoV583('Declaração do operador não confirmada.');
 const lista=payload.listaServicoAdicional;
 if(lista!==undefined&&!Array.isArray(lista))throw erroDeclaracaoV583('Lista final de adicionais inválida.');
 const codigos=(lista||[]).map(codigoAdicionalV583);
 const n=codigos.filter(x=>x==='095').length;
 if(n!==(risco?1:0))throw erroDeclaracaoV583('A declaração final não corresponde ao adicional 095. Envio interrompido antes da chamada oficial.');
 if(!risco&&!codigos.length&&Object.prototype.hasOwnProperty.call(payload,'listaServicoAdicional'))throw erroDeclaracaoV583('A lista vazia deve ser omitida quando não houver adicionais.');
 return {declaracaoRisco:risco?'SIM':'NAO',codigo095Enviado:n===1,codigosAdicionais:codigos,listaOmitida:lista===undefined};
}
// V584: somente divergência conservadora atual, objeto ativo e identidade dupla comprovada.
function podeRotuloTerrestreV584(conferencias){
 return Array.isArray(conferencias)&&conferencias.length===1&&conferencias.every(x=>x.estado==='DIVERGENTE'&&x.codigo095Enviado===false&&x.codigo095Gravado===true&&x.registroLocalizado===true&&x.registroAtivoV584===true&&x.identidadeDuplaV584===true);
}
module.exports={codigo095,classificacao,expectativa,avaliar,decidirRotulo,identidadeOficial,registroExato,adicionaisDeclaradosV583,validarEnvioV583,podeRotuloTerrestreV584};
