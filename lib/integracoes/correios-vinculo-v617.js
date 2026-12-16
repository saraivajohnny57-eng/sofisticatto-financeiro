'use strict';
const portal=require('../portal/secure');
const {listarPrepostagens,listaPrepostResposta}=require('./_correios');
const dig=v=>String(v??'').replace(/\D/g,'');
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const codigo=v=>String(v||'').toUpperCase().replace(/\s/g,'');
const objeto=v=>/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(v);
const numero=v=>dig(v).replace(/^0+/,'');
const valido=v=>/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const ativos=['PREPOSTADO','PREATENDIDO','POSTADO'];
const fiscal=k=>k.length===44?numero(k.slice(25,34)):'';
function falha(msg,status=409){throw Object.assign(new Error(msg),{publico:status});}

function comparar(x,alvo,status){
 const dest=x.destinatario||x.objeto?.destinatario||{};
 const doc=x.notaFiscal||{};
 const chave=dig(x.chaveNFe||x.chaveNfe||x.chaveNotaFiscal||x.chaveAcessoNFe||doc.chaveNFe||doc.chave);
 const nf=numero(x.numeroNotaFiscal||x.numeroNFe||x.numeroNfe||x.numeroNF||doc.numero||(typeof doc!=='object'?doc:''))||fiscal(chave);
 const nome=String(dest.nome||dest.razaoSocial||x.nomeDestinatario||'').slice(0,130);
 const cep=dig(dest.endereco?.cep||dest.cep||x.cepDestinatario||x.cepDestino);
 const id=String(x.id||x.idPrePostagem||x.idPrepostagem||x.prePostagemId||'').trim();
 const cod=codigo(x.codigoObjeto||x.codObjeto||x.codigoRastreio||x.eticket||x.objeto?.codigo);
 const igual=(a,b)=>Boolean(a&&b&&a===b);
 const chaveOk=chave.length===44&&igual(chave,alvo.chave);
 const nfOk=igual(nf,alvo.nf), nomeOk=igual(norm(nome),alvo.nome),cepOk=igual(cep,alvo.cep);
 const codOk=igual(cod,alvo.codigo);
 if(!(chaveOk||nfOk||codOk||(nomeOk&&(cepOk||!cep||!alvo.cep))))return null;
 if(chave.length===44&&alvo.chave&&chave!==alvo.chave&&!codOk)return null;
 if(nf&&alvo.nf&&!nfOk&&!codOk&&!chaveOk)return null;
 const conflito=(alvo.codigo&&alvo.volumes===1&&!codOk)||(chave.length===44&&alvo.chave&&!chaveOk)||(nf&&alvo.nf&&!nfOk)||
   (cep.length===8&&alvo.cep&&!cepOk)||(alvo.fixo&&alvo.volumes===1&&cod!==alvo.fixo)||
   (chave.length===44&&nf&&fiscal(chave)!==nf);
 const motivo=conflito?'Dados divergentes':!valido(id)||!objeto(cod)?'ID ou objeto ausente':
   !(chaveOk||(nfOk&&(nomeOk||cepOk))||(codOk&&(nomeOk||cepOk||nfOk)))?'Confirme pelo código do objeto':'';
 return {id,codigoObjeto:cod,nf,nome,cep,status,chaveOk,nomeOk,cepOk,nfOk,codOk,motivo,
   codigoServico:dig(x.codigoServico||x.servico?.codigo),data:String(x.dataHoraCriacao||x.dataCriacao||x.dataPrePostagem||'').slice(0,25)};
}
async function buscar(alvo,listar=listarPrepostagens){
 const grupos=await Promise.all(ativos.map(async status=>{
  const resultados=[];
  for(let page=0;page<12;page++){
   let d;
   try{d=await listar({status,tipoObjeto:'REGISTRADO',page,size:100});}
   catch(e){
    // Certas versões do contrato aceitam apenas PREPOSTADO para objetos registrados.
    if(status==='PREATENDIDO'&&!page&&e.httpStatus===400&&/PREATENDIDO/.test(norm(e.message))&&/INVALID|NAO PERMITID|NAO SUPORTAD/.test(norm(e.message)))return [];
    throw e;
   }
   if(!Array.isArray(d)&&!['itens','items','content','prePostagens','prepostagens','objetos'].some(k=>Array.isArray(d?.[k])))throw Error('Formato inesperado');
   const itens=listaPrepostResposta(d);
   for(const x of itens){
    const st=norm(x.statusPrePostagem||x.status?.descricao||(typeof x.status==='string'?x.status:'')).replace(/ /g,'');
    if(/CANCEL|EXPIR|EXCLUID/.test(st))continue;
    const c=comparar(x,alvo,ativos.includes(st)?st:status);
    if(c)resultados.push(c);
   }
   const total=d.page?.totalPages??d.totalPages??d.totalPaginas;
   const next=d.hasNext??d.temProximaPagina??(typeof d.last==='boolean'?!d.last:total!=null?page+1<Number(total):itens.length>=100);
   if(!next)return resultados;
  }
  falha('Consulta incompleta. Confira as pré-postagens nos Correios antes de continuar.',503);
 }));
 const map=new Map();
 for(const c of grupos.flat()){
  const k=c.id||c.codigoObjeto;
  const anterior=map.get(k);
  if(anterior&&(anterior.codigoObjeto!==c.codigoObjeto||anterior.motivo!==c.motivo))falha('Os Correios retornaram registros inconsistentes. Atualize a consulta.');
  map.set(k,c);
 }
 return [...map.values()].sort((a,b)=>Number(b.codOk)-Number(a.codOk)||Number(b.chaveOk)-Number(a.chaveOk));
}
async function rows(params,opts){
 const r=await portal.db('/rest/v1/coleta_agendamentos?'+new URLSearchParams(params),opts);
 const data=await r.json();
 if(!Array.isArray(data))throw Error('Resposta inválida');
 return data;
}
async function executar(req){
 if(req.method!=='POST'||!portal.sameOrigin(req))falha('Solicitação inválida.',403);
 const user=await portal.activeUser(req);
 if(!['admin','financeiro'].includes(user?.tipo))falha('Entre como administrador ou financeiro.',403);
 const b=req.body||{},id=String(b.coletaId||'');
 if(!valido(id))falha('Coleta inválida.',400);
 const [a]=await rows({id:'eq.'+id,select:'*,frete_transportadoras(nome)'});
 if(!a||!/correios|coreios/i.test(a.frete_transportadoras?.nome||a.dados?.transportadora_nome||''))falha('Coleta dos Correios não encontrada.');
 const d=a.dados||{};
 if(d.prepostagem_correios?.idPrePostagem)falha('Esta coleta já possui pré-postagem. Atualize o painel.');
 const chave=dig(a.chave_nfe||d.chave_nfe||d.chave_nf);
 const k=dig(b.chave)||chave;
 if(k&&(k.length!==44||k.slice(20,22)!=='55'||(chave.length===44&&k!==chave)))falha('Confira a chave da NF-e da coleta.');
 const nf=numero(a.numero_nf||d.numero_nf)||fiscal(k);
 if(k&&nf!==fiscal(k))falha('A chave e a NF da coleta divergem. Corrija a coleta antes de continuar.');
 const fixo=objeto(codigo(a.protocolo_rastreio))?codigo(a.protocolo_rastreio):'';
 const alvo={nf,chave:k,nome:norm(a.cliente_nome||d.razao_destino),cep:dig(d.cep_destino),codigo:codigo(b.codigo)||fixo,fixo,volumes:Math.max(1,parseInt(a.volumes||d.volumes,10)||1)};
 if(alvo.codigo&&!objeto(alvo.codigo))falha('Confira o código do objeto.',400);
 if(!nf&&!alvo.codigo&&!(alvo.nome&&alvo.cep))falha('Informe o código do objeto ou complete a NF da coleta.');
 const candidatos=await buscar(alvo);
 if(!b.selecao)return {ok:true,candidatos,volumes:alvo.volumes,nf};
 if(!Array.isArray(b.selecao)||b.selecao.length!==alvo.volumes||alvo.volumes>30)falha('Selecione um objeto por volume.');
 const escolhidos=b.selecao.map(v=>candidatos.find(c=>c.id===v.id&&c.codigoObjeto===v.codigoObjeto&&!c.motivo));
 if(escolhidos.some(x=>!x)||new Set(escolhidos.map(c=>c.codigoObjeto)).size!==alvo.volumes||
   (fixo&&!escolhidos.some(c=>c.codigoObjeto===fixo)))falha('Seleção inválida ou desatualizada. Faça nova consulta.');
 const outros=escolhidos.flatMap(c=>['protocolo_rastreio.eq.'+c.codigoObjeto,'dados->prepostagem_correios->>idPrePostagem.eq.'+c.id,
   'dados->prepostagem_correios->prepostagens.cs.'+JSON.stringify([{idPrePostagem:c.id}])]);
 for(let i=0;i<outros.length;i+=15){
  if((await rows({select:'id',id:'neq.'+id,or:'('+outros.slice(i,i+15).join(',')+')',limit:'1'})).length)falha('Objeto já vinculado a outra coleta.');
 }
 const agora=new Date().toISOString();
 const volumes=escolhidos.map((c,i)=>({idPrePostagem:c.id,codigoObjeto:c.codigoObjeto,codigoServico:c.codigoServico,statusCorreios:c.status,volumeNumero:i+1}));
 const pre={...volumes[0],prepostagens:volumes,quantidadeVolumes:volumes.length,origem:'correios_externa',vinculado_em:agora,vinculado_por:user.id};
 const dados={...d,prepostagem_correios:pre};
 if(k)dados.chave_nfe=k;
 if(nf)dados.numero_nf=nf;
 if(pre.codigoServico)dados.codigo_servico_correios=pre.codigoServico;
 const patch={dados,protocolo_rastreio:pre.codigoObjeto,atualizado_em:agora};
 const gravado=await rows({id:'eq.'+id,select:'id',atualizado_em:a.atualizado_em?'eq.'+a.atualizado_em:'is.null',
  'dados->prepostagem_correios->>idPrePostagem':'is.null'},{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(patch)});
 if(gravado.length!==1)falha('A coleta foi alterada. Atualize o painel para conferir.');
 return {ok:true,pre};
}
async function handler(req,res){
 try{return res.status(200).json(await executar(req));}
 catch(e){return res.status(e.publico||503).json({ok:false,erro:e.publico?e.message:'Não foi possível confirmar os dados. Atualize o painel e consulte os Correios antes de repetir.'});}
}
module.exports={handler,comparar,buscar,executar};
