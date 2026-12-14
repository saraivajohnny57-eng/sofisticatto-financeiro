'use strict';
const {json,exigirAdmin,supabaseRest}=require('./_utils');
const {apiComToken,listarPrepostagens,listaPrepostResposta}=require('./_correios');
const {identidadeOficial,registroExato}=require('./correios-aereo-v577');
const txt=v=>String(v??'').trim();
const idOk=v=>/^PR[A-Za-z0-9]{10,40}$/.test(v);
const codOk=v=>/^[A-Z]{2}\d{9}BR$/.test(v);
const fail=(m,status=409)=>Object.assign(Error(m),{httpStatus:status});
const base='https://api.correios.com.br/prepostagem';
function alvos(b){
 const id=txt(b.idPrePostagem),codigo=txt(b.codigoObjeto).toUpperCase();
 if((id&&!idOk(id))||(codigo&&!codOk(codigo))||(!id&&!codigo))throw fail('Informe um único ID oficial ou código de rastreio válido.',400);
 return {id,codigo};
}
function estado(v){return txt(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z]/g,'');}
function statusRegistro(item,filtro){
 const s=estado(item?.status??item?.statusPrePostagem??item?.situacao);
 if(['PREPOSTADO','PREATENDIDO','POSTADO','CANCELADO','EXPIRADO'].includes(s))return s;
 if(s&&!/^\d+$/.test(s))return 'DESCONHECIDO';
 return filtro||'DESCONHECIDO';
}
async function consultar(alvo,io={apiComToken,listarPrepostagens}){
 // Consulta oficial por filtros de identidade, nunca por nome/NF. A listagem
 // por situação já utilizada no portal serve como alternativa conservadora.
 const params=new URLSearchParams({page:'0',size:'100'});
 if(alvo.id)params.set('id',alvo.id);else params.set('codigoObjeto',alvo.codigo);
 try{
  const r=await io.apiComToken(base+'/v2/prepostagens?'+params,{},'cartao');
  const item=listaPrepostResposta(r).find(x=>registroExato(x,alvo.id,alvo.codigo));
  if(item){const s=statusRegistro(item);if(s!=='DESCONHECIDO')return {item,status:s};}
 }catch{}
 for(const filtro of ['CANCELADO','POSTADO','PREATENDIDO','PREPOSTADO']){
  for(let page=0;page<3;page++){
   let r;try{r=await io.listarPrepostagens({status:filtro,tipoObjeto:'REGISTRADO',page,size:100});}catch{break;}
   const itens=listaPrepostResposta(r),item=itens.find(x=>registroExato(x,alvo.id,alvo.codigo));
   if(item)return {item,status:statusRegistro(item,filtro)};
   if(itens.length<100||r?.last===true||r?.hasNext===false)break;
  }
 }
 throw fail('Não foi possível confirmar a situação oficial deste objeto. Nenhum cancelamento será presumido.');
}
function preUnica(c,alvo){
 const p=c?.dados?.prepostagem_correios;
 if(!p||!idOk(txt(p.idPrePostagem)))throw fail('Pré-postagem vinculada não localizada.');
 if(Number(p.quantidadeVolumes||1)>1||(Array.isArray(p.prepostagens)&&p.prepostagens.length>1))throw fail('Remessa com vários volumes: cancelamento individual não liberado nesta versão.');
 if((alvo.id&&txt(p.idPrePostagem)!==alvo.id)||(alvo.codigo&&txt(p.codigoObjeto).toUpperCase()!==alvo.codigo))throw fail('O vínculo da coleta não corresponde ao objeto solicitado.');
 if(c.coletado_em||['coletado','cancelado'].includes(txt(c.status).toLowerCase()))throw fail('A coleta já foi encerrada ou retirada. Confira a situação com os Correios.');
 return p;
}
async function localizarColeta(alvo,coletaId){
 const q=new URLSearchParams({select:'id,cliente_nome,numero_nf,status,coletado_em,protocolo_rastreio,dados,atualizado_em',limit:'2'});
 if(coletaId){if(!/^[0-9a-f-]{36}$/i.test(coletaId))throw fail('Coleta inválida.',400);q.set('id','eq.'+coletaId);}
 else q.set('dados->prepostagem_correios->>'+(alvo.id?'idPrePostagem':'codigoObjeto'),'eq.'+(alvo.id||alvo.codigo));
 const rows=await supabaseRest('coleta_agendamentos',{query:'?'+q});
 if(rows?.length!==1)throw fail('Não foi possível identificar uma única coleta vinculada. Abra a pré-postagem pelo Painel de Coletas.');
 return rows[0];
}
async function executarCancelamento(alvo,io){
 const antes=await consultar(alvo,io);
 const ident=identidadeOficial(antes.item);
 if(!idOk(ident.id)||!codOk(ident.codigo))throw fail('A API não confirmou os dois identificadores oficiais.');
 if(antes.status==='CANCELADO')return {status:'CANCELADO',ident,jaCancelado:true};
 if(antes.status!=='PREPOSTADO')throw fail('Situação oficial '+antes.status+': cancelamento não autorizado pelo portal.');
 // Uma única chamada DELETE. Se a resposta se perder, consulta oficial antes de qualquer nova tentativa.
 let erro=null;try{await io.apiComToken(base+'/v1/prepostagens/'+encodeURIComponent(ident.id),{method:'DELETE'},'cartao');}catch(e){erro=e;}
 let depois;try{depois=await consultar({id:ident.id,codigo:ident.codigo},io);}catch{}
 if(depois?.status!=='CANCELADO')throw fail('Cancelamento não confirmado pelos Correios'+(erro?': '+erro.message:'')+'. Consulte novamente o mesmo objeto; não refaça a pré-postagem.',502);
 return {status:'CANCELADO',ident};
}
module.exports=async(req,res)=>{
 if(req.method!=='POST')return json(res,405,{ok:false,erro:'Use POST.'});
 if(!exigirAdmin(req,res))return;
 try{
  const b=req.body||{},alvo=alvos(b),modo=b.modo;
  if(!['consultar','cancelar'].includes(modo))throw fail('Modo inválido.',400);
  const c=await localizarColeta(alvo,txt(b.coletaId)),p=preUnica(c,alvo),exato={id:txt(p.idPrePostagem),codigo:txt(p.codigoObjeto).toUpperCase()};
  if(!codOk(exato.codigo))throw fail('O registro local não possui código de objeto válido.');
  const io={apiComToken,listarPrepostagens};
  if(modo==='consultar'){
   const r=await consultar(exato,io);
   return json(res,200,{ok:true,coletaId:c.id,cliente:c.cliente_nome,nf:c.numero_nf,idPrePostagem:exato.id,codigoObjeto:exato.codigo,status:r.status,podeCancelar:['PREPOSTADO','CANCELADO'].includes(r.status)});
  }
  if(b.confirmado!==true)throw fail('Confirmação explícita necessária.',400);
  const r=await executarCancelamento(exato,io);
  const agora=new Date().toISOString();
  // Só inativa o objeto exato, nunca outros envios com a mesma NF.
  await supabaseRest('logistica_rastreamentos',{method:'PATCH',query:'?protocolo_rastreio=eq.'+encodeURIComponent(exato.codigo)+'&coleta_agendamento_id=eq.'+encodeURIComponent(c.id)+'&status=not.in.(entregue,recebido,cancelado)',body:{status:'cancelado',status_api:'Pré-postagem cancelada oficialmente',ultima_ocorrencia:'Pré-postagem cancelada nos Correios',ultima_ocorrencia_em:agora,atualizado_em:agora,atualizado_por:'correios_cancelamento_v593'}});
  const dados={...c.dados,prepostagem_correios:null,prepostagens_correios_canceladas:[...(Array.isArray(c.dados.prepostagens_correios_canceladas)?c.dados.prepostagens_correios_canceladas:[]),{...p,cancelada_em:agora,statusCorreios:'CANCELADO',motivo:txt(b.motivo).slice(0,300)}]};
  const patch={dados,atualizado_em:agora};
  if(txt(c.protocolo_rastreio).toUpperCase()===exato.codigo)patch.protocolo_rastreio=null;
  const atual=await supabaseRest('coleta_agendamentos',{method:'PATCH',query:'?id=eq.'+encodeURIComponent(c.id)+'&dados->prepostagem_correios->>idPrePostagem=eq.'+encodeURIComponent(exato.id)+(c.atualizado_em?'&atualizado_em=eq.'+encodeURIComponent(c.atualizado_em):''),body:patch});
  if(atual?.length!==1)throw fail('Cancelamento oficial confirmado, mas a coleta mudou. Reabra a coleta para reconciliar; não emita outra etiqueta.',409);
  return json(res,200,{ok:true,cancelado:true,coletaId:c.id,idPrePostagem:exato.id,codigoObjeto:exato.codigo,status:r.status});
 }catch(e){return json(res,e.httpStatus||502,{ok:false,erro:e.message});}
};
module.exports._test={alvos,statusRegistro,preUnica,consultar,executarCancelamento};
