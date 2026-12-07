'use strict';
// V550 — arquivo pontual, separado do cursor; sem retransmissões ou chamadas automáticas.
const crypto=require('node:crypto'),zlib=require('node:zlib');
const portal=require('../portal/secure');
const consumo=require('./sefaz-consumo-v560');
const TABLE='sofisticatto_dfe_arquivo_pontual';
const S=v=>String(v??'').trim();
const MAX_XML=512000;
function fail(message,status=422){throw Object.assign(Error(message),{safe:true,status})}
function keyValid(k){if(!/^\d{44}$/.test(k)||k.slice(20,22)!=='55')return false;let sum=0,w=2;for(let i=42;i>=0;i--){sum+=Number(k[i])*w;w=w===9?2:w+1}const d=11-sum%11;return Number(k[43])===(d>=10?0:d)}
function queryValid(mode,v){return mode==='consChNFe'?keyValid(v):mode==='consNSU'&&/^\d{15}$/.test(v)&&v!=='000000000000000'}
function parseImport(xml,cnpj,{xmlCampo,xmlBloco}){
 if(typeof xml!=='string'||Buffer.byteLength(xml)>MAX_XML||/<!DOCTYPE|<!ENTITY/i.test(xml)||!/^<\??(?:xml\b|nfeProc\b)/i.test(xml.trim()))fail('XML inválido ou acima de 512 KB.');
 if(!/<(?:[\w-]+:)?nfeProc\b/.test(xml)||[...xml.matchAll(/<(?:[\w-]+:)?infNFe\b/g)].length!==1||[...xml.matchAll(/<(?:[\w-]+:)?infProt\b/g)].length!==1)fail('Importe uma NF-e processada com protocolo, não resumo, evento ou DANFE.');
 const inf=xmlBloco(xml,'infNFe'),dest=xmlBloco(inf,'dest'),emit=xmlBloco(inf,'emit'),ide=xmlBloco(inf,'ide'),prot=xmlBloco(xml,'infProt'),k=(xml.match(/<(?:(?:[\w-]+):)?infNFe\b[^>]*\bId=["']NFe(\d{44})["']/)||[])[1];
 if(!keyValid(k||'')||xmlCampo(dest,'CNPJ')!==cnpj||xmlCampo(emit,'CNPJ')!==k.slice(6,20)||xmlCampo(ide,'mod')!=='55'||xmlCampo(ide,'tpAmb')!=='1'||xmlCampo(prot,'tpAmb')!=='1'||xmlCampo(prot,'chNFe')!==k||!['100','150'].includes(xmlCampo(prot,'cStat'))||!/^\d{15}$/.test(xmlCampo(prot,'nProt')))fail('NF-e não corresponde ao destinatário ou não contém protocolo de produção compatível.');
 return {chave_acesso:k,nsu:null,tipo_documento:'procNFe_importado',xml_armazenamento:zlib.gzipSync(Buffer.from(xml)).toString('base64')};
}
function record(d,cnpj,origem){
 if(!keyValid(d.chave_acesso||''))fail('Chave inválida no documento.');
 const raw=zlib.gunzipSync(Buffer.from(d.xml_armazenamento,'base64'),{maxOutputLength:1048576});
 return {cnpj_consultado:cnpj,ambiente:'producao',chave_acesso:d.chave_acesso,nsu:d.nsu||null,tipo_documento:d.tipo_documento,origem,sha256:crypto.createHash('sha256').update(raw).digest('hex'),xml_armazenamento:d.xml_armazenamento};
}
function filterDocs(result,mode,v,cnpj){
 return (result.documentos||[]).filter(d=>keyValid(d.chave_acesso||'')&&(mode==='consChNFe'?d.chave_acesso===v:d.nsu===v)&&(!/^procNFe/i.test(d.tipo_documento)||d.destinatario_cnpj===cnpj));
}
async function handler(req,res,ctx){
 const {rest,cnpj,ambiente,fiscalAtivo,json,cursorFiscal,caminho,dataFutura,tlsDaEmpresa,pedirSoap,xmlEnvelopar,parseDistDFe,gravarCheckpoint}=ctx;
 if(!portal.sameOrigin(req)||!['admin','financeiro'].includes(portal.session(req)?.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
 if(!fiscalAtivo||ambiente!=='producao')return json(res,409,{ok:false,erro:'Arquivo fiscal independente de produção obrigatório.'});
 const scope='&cnpj_consultado=eq.'+cnpj+'&ambiente=eq.producao',action=String(req.query?.operacao||'');
 try{
  if(req.method==='GET'&&action==='pontual-listar'){
   const chave=S(req.query?.chave);if(chave&&!keyValid(chave))fail('Chave inválida.');
   const docs=await rest(TABLE,{query:'?select=id,chave_acesso,nsu,tipo_documento,origem,recebido_em'+scope+(chave?'&chave_acesso=eq.'+chave:'')+'&order=recebido_em.desc&limit=50'});
   return json(res,200,{ok:true,documentos:docs,consultas_sefaz:0});
  }
  if(req.method==='GET'&&action==='pontual-xml'){
   const id=S(req.query?.id);if(!/^[a-f0-9-]{36}$/i.test(id))fail('ID inválido.');
   const rows=await rest(TABLE,{query:'?select=chave_acesso,xml_armazenamento&id=eq.'+id+scope+'&limit=1'});
   if(!rows?.[0])fail('Documento não encontrado.',404);
   const xml=zlib.gunzipSync(Buffer.from(rows[0].xml_armazenamento,'base64'),{maxOutputLength:1048576});
   res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/xml; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename="DFE_'+rows[0].chave_acesso+'.xml"');
   return res.status(200).send(xml);
  }
  if(req.method!=='POST')fail('Método inválido.',405);
  const save=async docs=>{if(docs.length)await rest(TABLE,{method:'POST',query:'?on_conflict=cnpj_consultado,ambiente,origem,sha256',prefer:'resolution=ignore-duplicates,return=minimal',body:docs});};
  if(action==='pontual-importar'){
   const d=parseImport(req.body?.xml,cnpj,ctx);await save([record(d,cnpj,'importacao_local')]);
   return json(res,200,{ok:true,chave:d.chave_acesso,origem:'importacao_local',aviso:'XML arquivado por importação. Estrutura e protocolo conferidos localmente; autenticidade/situação atual não consultadas na SEFAZ. Nenhuma manifestação enviada.'});
  }
  if(action!=='pontual-consultar')fail('Operação inválida.',400);
  const mode=S(req.body?.modo),v=S(req.body?.valor);
  if(!queryValid(mode,v)||req.body?.confirmar!==true)fail('Informe a chave ou NSU válido e confirme uma consulta individual.');
  // O mesmo bloqueio persistido do distNSU protege os três modos.
  // Recuperação autorizada: teto de 10 tentativas por janela deslizante de 65 minutos.
  await rest(TABLE,{query:'?select=id'+scope+'&limit=1'});
  const c=await cursorFiscal(cnpj,ambiente);
  if(c.proxima_consulta_em&&Date.parse(c.proxima_consulta_em)>Date.now())return json(res,429,{ok:false,erro:'Intervalo DF-e ainda ativo para todos os modos.',proxima_consulta_em:c.proxima_consulta_em});
  const recovery=req.body?.recuperacao===true;
  if(recovery&&(mode!=='consNSU'||!consumo.inGap(c,v)))fail('Recuperação em sequência permitida somente para NSU faltante da lacuna pendente.',409);
  if(recovery){
   const existing='&nsu=eq.'+v+'&cnpj_consultado=eq.'+cnpj+'&ambiente=eq.producao';
   const [d,p]=await Promise.all([rest('sofisticatto_dfe_documentos',{query:'?select=nsu&modelo=eq.nfe'+existing+'&limit=1'}),rest(TABLE,{query:'?select=nsu&origem=in.(consNSU,consChNFe)'+existing+'&limit=1'})]);
   if(!Array.isArray(d)||!Array.isArray(p))fail('Arquivo fiscal indisponível.',503);
   if(d.length||p.length)return json(res,200,{ok:true,ja_arquivado:true,arquivados:0,consultas_sefaz:0,aviso:'NSU já arquivado; nenhuma consulta realizada.'});
  }
  const cert=await tlsDaEmpresa(),ate=dataFutura(65),now=new Date().toISOString();
  const b=consumo.budget(c.consultas_pontuais_v560,Date.parse(now));
  if(!b.remaining)return json(res,429,{ok:false,erro:'Limite interno de 10 consultas por 65 minutos atingido.',proxima_consulta_em:b.next});
  const reserved=[...b.active,now];
  // CAS sobre o bloqueio lido: não reutilizar saldo de uma leitura anterior após outra chamada concluir.
  const oldLock=c.proxima_consulta_em?'&proxima_consulta_em=eq.'+encodeURIComponent(c.proxima_consulta_em):'&proxima_consulta_em=is.null';
  const gapRef=recovery?'&sincronizacao_nsu->>nsu=eq.'+encodeURIComponent(c.sincronizacao_nsu.nsu):'';
  const lock=await rest('sofisticatto_dfe_cursor',{method:'PATCH',query:caminho(cnpj,ambiente)+'&ultimo_nsu=eq.'+encodeURIComponent(c.ultimo_nsu)+oldLock+gapRef+'&or=(proxima_consulta_em.is.null,proxima_consulta_em.lte.'+encodeURIComponent(now)+')',body:{proxima_consulta_em:ate,consultas_pontuais_v560:reserved}});
  if(!Array.isArray(lock)||lock.length!==1)return json(res,429,{ok:false,erro:'Outra consulta está em curso. Verifique a configuração.'});
  let result;try{result=parseDistDFe(await pedirSoap(ambiente,xmlEnvelopar(cnpj,v,ambiente,mode),cert.op),{permitirSemNsu:mode==='consChNFe'});}catch(e){return json(res,502,{ok:false,erro:'Retorno DF-e não confirmado. Não repita.',proxima_consulta_em:ate})}
  if(result.codigo==='656'){
   const prox=dataFutura(70);
   await gravarCheckpoint(cnpj,ambiente,{proxima_consulta_em:prox});
   return json(res,429,{ok:false,codigo_sefaz:'656',motivo:result.motivo,erro:'Consumo indevido. Não repita nenhum modo de consulta.',proxima_consulta_em:prox});
  }
  if(!['137','138'].includes(result.codigo))return json(res,422,{ok:false,codigo_sefaz:result.codigo,motivo:result.motivo,proxima_consulta_em:ate});
  const accepted=filterDocs(result,mode,v,cnpj);
  await save(accepted.map(d=>record(d,cnpj,mode)));
  let next=ate,continuar=false;
  if(recovery&&result.codigo==='138'&&accepted.length===1){
   const confirmed=await rest(TABLE,{query:'?select=nsu&nsu=eq.'+v+scope+'&origem=in.(consNSU,consChNFe)&limit=1'});
   if(!Array.isArray(confirmed)||!confirmed.length)fail('Arquivamento não confirmado; não repita.',503);
   next=consumo.nextAfterSuccess(reserved);
   const cas=await rest('sofisticatto_dfe_cursor',{method:'PATCH',query:caminho(cnpj,ambiente)+'&ultimo_nsu=eq.'+encodeURIComponent(c.ultimo_nsu)+'&proxima_consulta_em=eq.'+encodeURIComponent(ate)+'&sincronizacao_nsu->>nsu=eq.'+encodeURIComponent(c.sincronizacao_nsu.nsu),body:{proxima_consulta_em:next}});
   if(!Array.isArray(cas)||cas.length!==1)fail('Documento arquivado, mas bloqueio não confirmado; interrompa a sequência.',409);
   continuar=consumo.budget(reserved).remaining>0;
  }
  return json(res,200,{ok:true,codigo_sefaz:result.codigo,motivo:result.motivo,recebidos:result.documentos.length,arquivados:accepted.length,proxima_consulta_em:next,continuar,consultas_restantes:consumo.budget(reserved).remaining,documentos:accepted.map(d=>({nsu:d.nsu,tipo:d.tipo_documento,numero_nf:d.chave_acesso.slice(25,34)})),cursor_alterado:false,aviso:'Consulta pontual finalizada. O NSU incremental não foi alterado. Nenhuma manifestação transmitida.'});
 }catch(e){return json(res,e.safe?e.status:503,{ok:false,erro:e.safe?e.message:'Operação não confirmada. Verifique o arquivo e a configuração antes de repetir.'})}
}
module.exports={handler,_test:{queryValid,keyValid,parseImport,filterDocs}};
