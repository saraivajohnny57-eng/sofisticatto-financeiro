const financeiro=require('../portal/financeiro-config');
/**
 * SEFAZ/NF-e V477 — Distribuição DF-e por NSU (somente leitura).
 * Sem jobs automáticos. Uma requisição = no máximo um lote oficial de 50 docs.
 * Destinatário usa resumo da NF-e até ocorrer manifestação fiscal válida.
 */
'use strict';
const https=require('https');
const tls=require('tls');
const crypto=require('crypto');
const zlib=require('zlib');
const {exigirAdmin,json,supabaseRest}=require('./_utils');
const gnre=require('./gnre-certificado');
const manifestacao=require('./sefaz-manifestacao-v549');
const pontual=require('./sefaz-pontual-v550');
const recuperacao=require('./sefaz-recuperacao-v559');
const TABELA_DOC='sofisticatto_dfe_documentos';
const TABELA_NS='sofisticatto_dfe_cursor';
// V544 — apenas as oito tabelas da Central Fiscal usam a conexão independente.
const FISCAL_TABLES=Object.freeze([TABELA_NS,TABELA_DOC,'sofisticatto_fiscal_eventos','sofisticatto_fiscal_solicitacoes','sofisticatto_fiscal_apuracoes','sofisticatto_fiscal_apuracao_itens','sofisticatto_fiscal_guias','sofisticatto_fiscal_auditoria']);
const fiscalAtivo=()=>process.env.FISCAL_DFE_INDEPENDENTE==='true';
const URLS=Object.freeze({
 producao:'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
 homologacao:'https://hom1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx'
});
const NS="http://www.portalfiscal.inf.br/nfe";
const WS="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe";
function cnpjValido(v){
 const d=String(v||'').replace(/\D/g,'');if(!/^\d{14}$/.test(d)||/^(\d)\1{13}$/.test(d))return false;
 for(let t=12;t<14;t++){const pesos=t===12?[5,4,3,2,9,8,7,6,5,4,3,2]:[6,5,4,3,2,9,8,7,6,5,4,3,2];const soma=pesos.reduce((s,p,i)=>s+Number(d[i])*p,0);const dv=(soma*10)%11;if(Number(d[t])!==(dv===10?0:dv))return false}
 return true;
}
function xmlCampo(xml,campo){
 const m=String(xml||'').match(new RegExp('<(?:[\\w-]+:)?'+campo+'(?:\\s[^>]*)?>([^<]*)<\\/(?:[\\w-]+:)?'+campo+'>','i'));
 return m?m[1].trim().replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'"):'';
}
function xmlBloco(xml,tag){
 const m=String(xml||'').match(new RegExp('<(?:[\\w-]+:)?'+tag+'\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?'+tag+'>','i'));
 return m?m[1]:'';
}
function xmlEnvelopar(cnpj,nsu,ambiente,modo='distNSU'){
 if(!cnpjValido(cnpj)||!['producao','homologacao'].includes(ambiente)||(modo==='distNSU'?!/^\d{15}$/.test(nsu):!pontual._test.queryValid(modo,nsu)))throw Error('Identificadores fiscais inválidos');
 const tp=ambiente==='producao'?'1':'2';
 const pedido=modo==='consChNFe'?'<consChNFe><chNFe>'+nsu+'</chNFe></consChNFe>':modo==='consNSU'?'<consNSU><NSU>'+nsu+'</NSU></consNSU>':'<distNSU><ultNSU>'+nsu+'</ultNSU></distNSU>';
 const xml='<distDFeInt xmlns="'+NS+'" versao="1.01"><tpAmb>'+tp+'</tpAmb><cUFAutor>52</cUFAutor><CNPJ>'+cnpj+'</CNPJ>'+pedido+'</distDFeInt>';
 return '<?xml version="1.0" encoding="utf-8"?>'+
 '<soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body>'+
 '<nfeDistDFeInteresse xmlns="'+WS+'"><nfeDadosMsg>'+xml+'</nfeDadosMsg></nfeDistDFeInteresse>'+
 '</soap12:Body></soap12:Envelope>';
}
function parseDistDFe(texto,{permitirSemNsu=false}={}){
 const t=String(texto||'');if(t.length>3*1024*1024||/<!DOCTYPE|<!ENTITY/i.test(t))throw Error('Envelope XML excedeu o limite ou contém declaração não aceita');
 const bloco=xmlBloco(t,'retDistDFeInt');
 if(!bloco)throw Error('A resposta da SEFAZ não contém retDistDFeInt');
 const cStat=xmlCampo(bloco,'cStat'),motivo=xmlCampo(bloco,'xMotivo').slice(0,250);
 const ult=xmlCampo(bloco,'ultNSU'),max=xmlCampo(bloco,'maxNSU');
 const docs=[];
 const re=/<(?:[\w-]+:)?docZip\b([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?docZip>/gi;
 let m;
 while((m=re.exec(bloco))){
  if(docs.length>=50)throw Error('Lote excede o limite oficial de 50 documentos');
  const atr=m[1],nsu=(atr.match(/\bNSU="(\d{1,15})"/i)||[])[1],schema=(atr.match(/\bschema="([^"]{1,100})"/i)||[])[1];
  const b64=m[2].trim();
  if((!nsu&&!permitirSemNsu)||!schema||!/^[\w.-]+\.xsd$/i.test(schema)||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)||b64.length>900000)throw Error('Documento compactado possui formato inválido');
  const xml=zlib.gunzipSync(Buffer.from(b64,'base64'),{maxOutputLength:1024*1024}).toString('utf8');
  if(!/^<\?xml[\s\S]*?\?>\s*</.test(xml)&&!/^</.test(xml.trim()))throw Error('Documento XML compactado inválido');
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('DTD não permitida');
  const chave=xmlCampo(xml,'chNFe')||((xml.match(/\bId="NFe(\d{44})"/)||[])[1])||null;
  const emit=xmlBloco(xml,'emit'),dest=xmlBloco(xml,'dest');
  const resumo=/^resNFe/i.test(schema);
  docs.push({
   nsu:nsu?nsu.padStart(15,'0'):null,
   chave_acesso:chave&&/^\d{44}$/.test(chave)?chave:null,
   tipo_documento:String(schema).slice(0,100),
   emitente_cnpj:resumo?xmlCampo(xml,'CNPJ')||null:xmlCampo(emit,'CNPJ')||null,
   destinatario_cnpj:resumo?null:xmlCampo(dest,'CNPJ')||null,
   xml_armazenamento:b64
  });
 }
 if(!/^\d{3}$/.test(cStat)|| (ult&&!/^\d{1,15}$/.test(ult))||(max&&!/^\d{1,15}$/.test(max)))throw Error('Resposta fiscal fora do contrato de retorno');
 return {codigo:cStat,motivo,ultimo_nsu:ult?ult.padStart(15,'0'):null,max_nsu:max?max.padStart(15,'0'):null,documentos:docs};
}
async function restFiscal(tabela,{method='GET',query='',body,prefer='return=representation'}={}){
 const separado=(FISCAL_TABLES.includes(tabela)||tabela==='sofisticatto_dfe_arquivo_pontual')&&fiscalAtivo();
 if(FISCAL_TABLES.includes(tabela)&&!separado&&![TABELA_NS,TABELA_DOC].includes(tabela))throw Error('Banco fiscal independente ainda desativado');
 const url=String(separado?process.env.FISCAL_SUPABASE_URL||'':financeiro.raw().url||'').replace(/\/$/,'');
 const key=String(separado?process.env.FISCAL_SUPABASE_SERVICE_ROLE_KEY||'':financeiro.raw().key||'');
 if(separado&&(url!=='https://wlsfdjcrruupcixqaqgz.supabase.co'||!key||key.startsWith('sb_publishable_')))throw Error('Banco fiscal independente não configurado');
 if(!url||!key)throw Error('Banco Financeiro02 não configurado no servidor');
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
 try{
  const r=await fetch(url+'/rest/v1/'+tabela+query,{method,headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json',Prefer:prefer},redirect:'error',body:body===undefined?undefined:JSON.stringify(body),signal:controller.signal});
  const texto=await r.text();if(!r.ok)throw Error('Banco fiscal recusou operação HTTP '+r.status);
  return texto?JSON.parse(texto):[];
 }finally{clearTimeout(timeout)}
}
async function tlsDaEmpresa(){
 const cred=await gnre.credenciais();
 const op=cred.key&&cred.cert?{key:cred.key,cert:cred.cert}:cred.pfx?.length&&cred.passphrase?{pfx:cred.pfx,passphrase:cred.passphrase}:null;
 if(!op)throw Error('Certificado A1 não cadastrado no servidor');
 const ctx=tls.createSecureContext(op),der=ctx.context.getCertificate();
 if(!der)throw Error('Certificado A1 não possui certificado X.509 legível');
 const x=new crypto.X509Certificate(der),valido=Date.parse(x.validFrom)<=Date.now()&&Date.now()<=Date.parse(x.validTo);
 if(!valido)throw Error('Certificado A1 fora da validade');
 return {op,validade:x.validTo,origem:cred.origem||'servidor'};
}
function pedirSoap(ambiente,xml,cert){
 const u=new URL(URLS[ambiente]);
 return new Promise((resolve,reject)=>{
  const chunks=[];let count=0;
  const req=https.request(u,{method:'POST',...cert,rejectUnauthorized:true,minVersion:'TLSv1.2',timeout:22000,
   headers:{'Content-Type':'application/soap+xml; charset=utf-8; action="'+WS+'/nfeDistDFeInteresse"','Accept':'application/xml,text/xml','Content-Length':Buffer.byteLength(xml)}},res=>{
   res.on('data',b=>{count+=b.length;if(count>3*1024*1024){req.destroy(new Error('Resposta acima de 3 MB'));return}chunks.push(b)});
   res.on('end',()=>{const body=Buffer.concat(chunks).toString('utf8');if(res.statusCode!==200)reject(new Error('Web Service SEFAZ HTTP '+res.statusCode));else resolve(body)});
   res.on('error',reject);
  });
  req.on('timeout',()=>req.destroy(Object.assign(new Error('Tempo limite SEFAZ'),{code:'ETIMEDOUT'})));
  req.on('error',reject);req.end(xml);
 });
}
function caminho(cnpj,ambiente){
 return '?cnpj=eq.'+encodeURIComponent(cnpj)+'&modelo=eq.nfe&ambiente=eq.'+encodeURIComponent(ambiente);
}
function dataFutura(minutos){return new Date(Date.now()+minutos*60000).toISOString()}
// NT 2014.002: ao chegar ao maior NSU ou não haver documentos, aguardar >=1 hora.
// Com fila pendente, continuar somente a partir do ultimo NSU confirmado, um lote manual por vez.
function intervaloFiscal(resultado){
 const codigo=String(resultado?.codigo||'');
 if(codigo==='656')return {minutos:70,fila_pendente:false,motivo:'bloqueio_sefaz'};
 if(codigo==='137')return {minutos:65,fila_pendente:false,motivo:'sem_documentos'};
 if(codigo==='138'){
  const ult=String(resultado?.ultimo_nsu||''),max=String(resultado?.max_nsu||'');
  const pendente=/^\d{15}$/.test(ult)&&/^\d{15}$/.test(max)&&BigInt(ult)<BigInt(max);
  return {minutos:pendente?1:65,fila_pendente:pendente,motivo:pendente?'continuar_nsu':'fim_fila'};
 }
 return {minutos:20,fila_pendente:false,motivo:'verificar_retorno'};
}
async function cursorFiscal(cnpj,ambiente){
 const q=caminho(cnpj,ambiente);
 const rows=await restFiscal(TABELA_NS,{query:'?select=*&'+q.slice(1)+'&limit=1'});
 if(rows?.length)return rows[0];
 // Não reiniciar silenciosamente o NSU após migração de produção.
 if(fiscalAtivo()&&ambiente==='producao')throw Error('Cursor fiscal de produção ausente');
 await restFiscal(TABELA_NS,{method:'POST',query:'?on_conflict=cnpj,modelo,ambiente',
  prefer:'resolution=ignore-duplicates,return=minimal',body:{cnpj,modelo:'nfe',ambiente,ultimo_nsu:'000000000000000'}});
 return (await restFiscal(TABELA_NS,{query:'?select=*&'+q.slice(1)+'&limit=1'}))[0];
}
async function gravarCheckpoint(cnpj,ambiente,campos){
 return restFiscal(TABELA_NS,{method:'PATCH',query:caminho(cnpj,ambiente),body:{...campos,atualizado_em:new Date().toISOString()}});
}
function codigoTransporte(e){
 const c=String(e?.code||'');
 if(c==='ETIMEDOUT'||c==='ECONNRESET'||c==='ENOTFOUND'||c==='EAI_AGAIN')return c;
 return 'FALHA_COMUNICACAO';
}

/** Auditoria da central fiscal (sem chamada à SEFAZ, transmissão, emissão ou mutação). */
function resumoModulosFiscalV481({cnpj_ok,certificado_valido,cursor,documentos,cert_db,gnre_arquivo,gnre_homologacao,banco_ok,agora=Date.now()}){
 const bloqueio=cursor?.proxima_consulta_em||null;
 const aguardando=Number.isFinite(Date.parse(bloqueio||''))&&Date.parse(bloqueio)>agora;
 return [
  {id:'geral',situacao:'painel_operacional',detalhe:'Navegação e relatório de diagnóstico somente leitura.'},
  {id:'nfe',situacao:!banco_ok||!cnpj_ok||!certificado_valido?'configuracao_pendente':aguardando?'intervalo_sefaz_ativo':'consulta_disponivel_sob_demanda',
   detalhe:!banco_ok?'Verificar o acesso ao armazenamento DF-e e o cursor fiscal.':!certificado_valido?'Verificar certificado A1 e cadeia de confiança.':aguardando?'Aguardar liberação: '+bloqueio:'A consulta real ainda deve ser confirmada por cStat 137 ou 138.',
   ultimo_nsu:cursor?.ultimo_nsu||null,max_nsu:cursor?.max_nsu||null,proxima_consulta_em:bloqueio,
   documentos_ja_registrados:documentos===true},
  {id:'manifestacao',situacao:'quatro_eventos_individuais_em_validacao',detalhe:'Eventos 210210, 210200, 210220 e 210240, com confirmação individual, consulta prévia de histórico oficial e reserva por NF-e; lote real e retificação bloqueados.'},
  {id:'eventos',situacao:'contrato_eventos_pendente',detalhe:'Eventos de IBS/CBS dependem de leiautes oficiais específicos, validação e autorização; não são transmitidos.'},
  {id:'cbs',situacao:'integracao_api_v2_pendente',detalhe:'API CBS v2 publicada; integração autenticada e credencial própria da Receita ainda não configuradas.'},
  {id:'ibs',situacao:'integracao_cgibs_pendente',detalhe:'Manual de API do IBS identificado no CGIBS; acesso/habilitação e contrato ainda não integrados.'},
  {id:'guias',situacao:'emissao_desativada',detalhe:'DARF/CBS depende de API oficial, credencial e dados tributários conferidos; nenhuma guia emitida.'},
  {id:'gnre',situacao:cert_db&&gnre_arquivo?'historico_existente_sem_comprovacao_de_emissao_real':'integracao_existente_validacao_pendente',
   detalhe:'GNRE mantém seu módulo independente. '+(gnre_arquivo?'Existe guia em arquivo. ':'Nenhuma guia identificada em arquivo. ')+(gnre_homologacao?'Existe histórico de homologação.':'Homologação ainda não comprovada.')},
  {id:'consumo',situacao:'sem_automacao',detalhe:'Diagnóstico manual sem consultas fiscais, emissão de guias, gravações ou rotinas em segundo plano.'}
 ];
}
async function auditoriaFiscalV481(res,cnpj,ambiente){
 const q=(t,query)=>restFiscal(t,{query}).then(v=>({ok:true,registros:Array.isArray(v)?v:[]})).catch(()=>({ok:false,registros:[]}));
 const [cursor,docs,certDb,gnreArq,gnreHom,cert]=await Promise.all([
  q(TABELA_NS,'?select=ultimo_nsu,max_nsu,proxima_consulta_em&'+caminho(cnpj,ambiente).slice(1)+'&limit=1'),
  q(TABELA_DOC,'?select=nsu&cnpj_consultado=eq.'+encodeURIComponent(cnpj)+'&modelo=eq.nfe&ambiente=eq.'+ambiente+'&limit=1'),
  q('gnre_certificados','?select=id&id=eq.principal&limit=1'),
  q('gnre_guias_arquivo','?select=id,situacao,ambiente&order=id.desc&limit=1'),
  q('gnre_homologacao_execucoes','?select=id,estado&order=id.desc&limit=1'),
  tlsDaEmpresa().then(v=>({valido:true,validade:v.validade})).catch(()=>({valido:false,validade:null}))
 ]);
 const extra=fiscalAtivo()?await Promise.all(FISCAL_TABLES.slice(2).map(async t=>[t,(await q(t,'?select=id&limit=1')).ok])):[];
 const acessoFiscal=Object.fromEntries([[TABELA_NS,cursor.ok],[TABELA_DOC,docs.ok],...extra]);
 const banco_ok=cursor.ok&&docs.ok&&(!fiscalAtivo()||ambiente!=='producao'||cursor.registros.length===1);
 return json(res,200,{
  ok:true,versao:'544',ambiente,checagem:'somente_leitura',
  tabelas_fiscais:acessoFiscal,conexao_fiscal_confirmada:fiscalAtivo()&&FISCAL_TABLES.every(t=>acessoFiscal[t]===true),cursor_producao_preservado:ambiente==='producao'&&cursor.registros.length===1,
  consultas_sefaz_executadas:0,guias_emitidas:0,eventos_transmitidos:0,
  armazenamento_dfe:process.env.FISCAL_DFE_INDEPENDENTE==='true'?'fiscal_independente':'financeiro02',
  acessos_banco:{cursor:cursor.ok,documentos:docs.ok,certificado:certDb.ok,gnre_arquivo:gnreArq.ok,gnre_homologacao:gnreHom.ok},
  certificado:{valido:cert.valido,validade:cert.validade},
  modulos:resumoModulosFiscalV481({cnpj_ok:cnpjValido(cnpj),certificado_valido:cert.valido,cursor:cursor.registros[0]||null,
   documentos:docs.registros.length>0,cert_db:certDb.registros.length>0,gnre_arquivo:gnreArq.registros.length>0,
   gnre_homologacao:gnreHom.registros.length>0,banco_ok})
 });
}

function planoSincronizacaoV545(c,b){
 const p=c?.sincronizacao_nsu;
 if(!p||!/^\d{15}$/.test(p.nsu)||!/^\d{15}$/.test(c.ultimo_nsu)||p.nsu===c.ultimo_nsu)return null;
 if(b?.confirmar!==true||b.nsu!==p.nsu||b.anterior!==c.ultimo_nsu||b.referencia!==p.registrado_em)return null;
 if(BigInt(p.nsu)<BigInt(c.ultimo_nsu))return null;
 const registro={anterior:c.ultimo_nsu,novo:p.nsu,origem:p.origem,referencia:p.registrado_em,confirmado_em:new Date().toISOString(),documentos_anteriores:'nao_comprovados_no_portal',recuperacao_historica:'intervalo_preservado'};
 return {ultimo_nsu:p.nsu,max_nsu:null,sincronizacao_nsu:null,historico_sincronizacao_nsu:[...(Array.isArray(c.historico_sincronizacao_nsu)?c.historico_sincronizacao_nsu:[]),registro],atualizado_em:registro.confirmado_em};
}

async function handler(req,res){
 if(!['GET','POST'].includes(req.method))return json(res,405,{ok:false,erro:'Método não permitido'});
 if(!exigirAdmin(req,res))return;
 const action=String(req.query?.operacao||'status');
 const ambiente=String(req.query?.ambiente||req.body?.ambiente||'producao');
 const cnpj=String(process.env.SOFISTICATTO_CNPJ||'').replace(/\D/g,'');
 if(!['producao','homologacao'].includes(ambiente)||!cnpjValido(cnpj))
  return json(res,422,{ok:false,erro:'Ambiente ou CNPJ da indústria não configurado corretamente'});
 try{
  if(action.startsWith('pontual-'))return pontual.handler(req,res,{rest:restFiscal,cnpj,ambiente,fiscalAtivo:fiscalAtivo(),json,cursorFiscal,caminho,dataFutura,tlsDaEmpresa,pedirSoap,xmlEnvelopar,parseDistDFe,gravarCheckpoint,xmlCampo,xmlBloco});
  if(action.startsWith('manifestacao-'))return manifestacao.handler(req,res,{rest:restFiscal,cnpj,ambiente,fiscalAtivo:fiscalAtivo(),json});
  if(req.method==='GET'){
   if(action==='auditoria')return await auditoriaFiscalV481(res,cnpj,ambiente);
   if(action==='auditar-lacuna'){
    if(!fiscalAtivo()||ambiente!=='producao')return json(res,409,{ok:false,erro:'Auditoria exige banco fiscal independente de produção.'});
    const c=await cursorFiscal(cnpj,ambiente),intervalos=recuperacao.recoveryRanges(c);
    const id=String(req.query?.intervalo||''),inicio=String(req.query?.inicio||'');
    const page=recuperacao.recoveryPage(c,id,inicio);
    if(!page){if(id||inicio)return json(res,400,{ok:false,erro:'Intervalo histórico ou página inválida. Atualize a auditoria.'});return json(res,200,{ok:true,lacuna:{ativo:false},intervalos,consultas_sefaz:0})}
    const start=page.inicio,end=page.fim;
    const range='&nsu=gte.'+start+'&nsu=lte.'+end+'&cnpj_consultado=eq.'+cnpj+'&ambiente=eq.producao';
    const [d,p]=await Promise.all([restFiscal(TABELA_DOC,{query:'?select=nsu&modelo=eq.nfe'+range+'&limit=1001'}),restFiscal('sofisticatto_dfe_arquivo_pontual',{query:'?select=nsu&origem=in.(consNSU,consChNFe)'+range+'&limit=1001'})]);
    if(!Array.isArray(d)||!Array.isArray(p)||d.length>1000||p.length>1000)return json(res,409,{ok:false,erro:'Arquivo acima do limite da auditoria; conferência manual necessária.'});
    const plano=recuperacao.gapPlan(page.anterior,page.fim,[...d,...p]);
    return json(res,200,{ok:true,lacuna:{...plano,intervalo:page.range,inicio:page.inicio,fim:page.fim,anterior_pagina:page.anterior_pagina,proxima_pagina:page.proxima_pagina},intervalos,consultas_sefaz:0,aviso:'Ausência local não comprova existência ou disponibilidade na SEFAZ. O cursor e bloqueio foram preservados.'});
   }
   if(action==='xml'){
    const nsu=String(req.query?.nsu||'');
    if(!/^\d{15}$/.test(nsu))return json(res,400,{ok:false,erro:'NSU inválido'});
    const items=await restFiscal(TABELA_DOC,{query:'?select=chave_acesso,tipo_documento,xml_armazenamento&cnpj_consultado=eq.'+cnpj+'&modelo=eq.nfe&ambiente=eq.'+ambiente+'&nsu=eq.'+nsu+'&limit=1'});
    if(!items?.length||!items[0].xml_armazenamento)return json(res,404,{ok:false,erro:'Documento XML não encontrado'});
    const xml=zlib.gunzipSync(Buffer.from(items[0].xml_armazenamento,'base64'),{maxOutputLength:1024*1024}).toString('utf8');
    if(!/^</.test(xml.trim())||/<!DOCTYPE|<!ENTITY/i.test(xml))return json(res,422,{ok:false,erro:'Documento armazenado não possui XML válido'});
    const nome=(items[0].chave_acesso&&/^\d{44}$/.test(items[0].chave_acesso)?'NFe_'+items[0].chave_acesso:'DFe_NSU_'+nsu)+'.xml';
    res.setHeader('Content-Type','application/xml; charset=utf-8');
    res.setHeader('Content-Disposition','attachment; filename="'+nome+'"');
    res.setHeader('Cache-Control','no-store');
    return res.status(200).send(xml);
   }
   if(action==='documentos'){
    const rows=await restFiscal(TABELA_DOC,{query:'?select=nsu,chave_acesso,tipo_documento,emitente_cnpj,destinatario_cnpj,recebido_em&cnpj_consultado=eq.'+cnpj+'&modelo=eq.nfe&ambiente=eq.'+ambiente+'&order=nsu.desc&limit=30'});
    return json(res,200,{ok:true,ambiente,documentos:rows,consultas_fiscais_executadas:0});
   }
   const rows=await restFiscal(TABELA_NS,{query:'?select=ultimo_nsu,max_nsu,proxima_consulta_em,atualizado_em'+(fiscalAtivo()?',sincronizacao_nsu':'')+'&'+caminho(cnpj,ambiente).slice(1)+'&limit=1'});
   const docsOk=await restFiscal(TABELA_DOC,{query:'?select=nsu&cnpj_consultado=eq.'+cnpj+'&modelo=eq.nfe&ambiente=eq.'+ambiente+'&limit=1'});
   let certificado={valido:false,detalhe:'Certificado A1 indisponível ou fora da validade'};
   try{const t=await tlsDaEmpresa();certificado={valido:true,validade:t.validade,origem:t.origem}}catch{}
   return json(res,200,{ok:true,ambiente,cnpj_configurado:true,certificado,armazenamento_dfe:fiscalAtivo()?'fiscal_independente':'financeiro02',conexao_dfe_confirmada:Array.isArray(rows)&&Array.isArray(docsOk),cursor_producao_preservado:ambiente==='producao'&&rows?.length===1,cursor:rows?.[0]||null,consulta_real_executada:false,transmissao_eventos_habilitada:fiscalAtivo()&&ambiente==='producao'});
  }
  if(action==='sincronizar-nsu'){
   if(!fiscalAtivo()||ambiente!=='producao')return json(res,400,{ok:false,erro:'Sincronização disponível apenas no banco fiscal de produção.'});
   const c=await cursorFiscal(cnpj,ambiente),plano=planoSincronizacaoV545(c,req.body);
   if(!plano)return json(res,409,{ok:false,erro:'Referência NSU inválida ou alterada. Verifique a configuração novamente.'});
    if(c.proxima_consulta_em&&Date.parse(c.proxima_consulta_em)>Date.now())return json(res,429,{ok:false,erro:'Aguarde o fim da proteção DF-e antes de sincronizar, para não concorrer com uma consulta em curso.',proxima_consulta_em:c.proxima_consulta_em});
   const filtro=caminho(cnpj,ambiente)+'&ultimo_nsu=eq.'+encodeURIComponent(c.ultimo_nsu)+'&atualizado_em=eq.'+encodeURIComponent(c.atualizado_em)+'&sincronizacao_nsu->>nsu=eq.'+encodeURIComponent(c.sincronizacao_nsu.nsu)+(c.proxima_consulta_em?'&proxima_consulta_em=eq.'+encodeURIComponent(c.proxima_consulta_em):'&proxima_consulta_em=is.null');
   const gravados=await restFiscal(TABELA_NS,{method:'PATCH',query:filtro,body:plano});
   if(!Array.isArray(gravados)||gravados.length!==1)return json(res,409,{ok:false,erro:'Cursor alterado simultaneamente. Verifique novamente.'});
   return json(res,200,{ok:true,cursor:gravados[0],proxima_consulta_em:gravados[0].proxima_consulta_em,consulta_real_executada:false});
  }
  if(action!=='consultar')return json(res,400,{ok:false,erro:'Operação fiscal não permitida'});
  // Confere leitura do arquivo antes de solicitar qualquer lote oficial.
  await restFiscal(TABELA_DOC,{query:'?select=nsu&cnpj_consultado=eq.'+cnpj+'&modelo=eq.nfe&ambiente=eq.'+ambiente+'&limit=1'});
  const c=await cursorFiscal(cnpj,ambiente);
  if(!c)return json(res,503,{ok:false,erro:'Cursor fiscal não disponível'});
  if(c.proxima_consulta_em&&Date.parse(c.proxima_consulta_em)>Date.now())return json(res,429,{
   ok:false,erro:'Nova consulta bloqueada para preservar o limite SEFAZ e reduzir tráfego',proxima_consulta_em:c.proxima_consulta_em
  });
  if(fiscalAtivo()&&ambiente==='producao'&&c.sincronizacao_nsu)return json(res,409,{ok:false,erro:'Sincronize a referência NSU pendente antes de consultar novamente.',nsu_reportado_sefaz:c.sincronizacao_nsu.nsu,proxima_consulta_em:c.proxima_consulta_em});
  const cursorAnterior=c.ultimo_nsu||'000000000000000';
  // Verifica o A1 antes de adquirir o bloqueio, sem consumir quota da SEFAZ.
  const cert=await tlsDaEmpresa();
  const bloqueio=dataFutura(65),agora=new Date().toISOString();
  // Lock persistido, condicionado ao NSU anterior: duas abas não podem avançar com cursor obsoleto.
  const filtro=caminho(cnpj,ambiente)+'&ultimo_nsu=eq.'+encodeURIComponent(cursorAnterior)+
   '&or=(proxima_consulta_em.is.null,proxima_consulta_em.lte.'+encodeURIComponent(agora)+')';
  const acquired=await restFiscal(TABELA_NS,{method:'PATCH',query:filtro,body:{proxima_consulta_em:bloqueio}});
  if(!Array.isArray(acquired)||acquired.length!==1)return json(res,429,{ok:false,erro:'Consulta fiscal já está em processamento ou dentro do intervalo de proteção',proxima_consulta_em:bloqueio});
  let resultado;
  try{
   const resp=await pedirSoap(ambiente,xmlEnvelopar(cnpj,cursorAnterior,ambiente),cert.op);
   resultado=parseDistDFe(resp);
  }catch(e){
   return json(res,502,{ok:false,erro:'Não foi possível concluir a comunicação segura com a SEFAZ',codigo:codigoTransporte(e),proxima_consulta_em:bloqueio});
  }
  const confirmados=['137','138'].includes(resultado.codigo);
  const plano=intervaloFiscal(resultado);
  if(!confirmados){
   const proxima=dataFutura(plano.minutos);
   const consumoIndevido=resultado.codigo==='656';
   const pendente=fiscalAtivo()&&ambiente==='producao'&&consumoIndevido&&/^\d{15}$/.test(resultado.ultimo_nsu||'')&&BigInt(resultado.ultimo_nsu)>BigInt(cursorAnterior)?{sincronizacao_nsu:{nsu:resultado.ultimo_nsu,origem:'retorno_656_sefaz',registrado_em:new Date().toISOString()}}:{};
   await gravarCheckpoint(cnpj,ambiente,{proxima_consulta_em:proxima,...pendente});
   return json(res,consumoIndevido?429:422,{ok:false,codigo_sefaz:resultado.codigo,
     erro:consumoIndevido?'SEFAZ 656: consumo indevido. Não repetir a consulta antes do horário informado. Confira se outro emissor/contador consulta pelo mesmo CNPJ.':'A SEFAZ rejeitou a consulta fiscal.',
     motivo:resultado.motivo,proxima_consulta_em:proxima,registros_gravados:0,
     ultimo_nsu:cursorAnterior,nsu_reportado_sefaz:resultado.ultimo_nsu||null});
  }
  const docs=resultado.documentos.map(d=>({...d,cnpj_consultado:cnpj,modelo:'nfe',ambiente}));
  try{
   if(docs.length){
    await restFiscal(TABELA_DOC,{method:'POST',query:'?on_conflict=cnpj_consultado,modelo,ambiente,nsu',
     prefer:'resolution=merge-duplicates,return=minimal',body:docs});
   }
   const ult=resultado.ultimo_nsu||cursorAnterior;
   if(BigInt(ult)<BigInt(cursorAnterior))throw Error('SEFAZ retornou NSU inferior ao cursor');
   // Uma só página por solicitação; nunca executar varredura automática.
   const prox=dataFutura(plano.minutos);
   await gravarCheckpoint(cnpj,ambiente,{ultimo_nsu:ult,max_nsu:resultado.max_nsu,proxima_consulta_em:prox});
   return json(res,200,{ok:true,consulta_real_executada:true,codigo_sefaz:resultado.codigo,motivo:resultado.motivo,
    documentos_recebidos:docs.length,ultimo_nsu:ult,max_nsu:resultado.max_nsu,
    fila_pendente:plano.fila_pendente,proxima_consulta_em:prox,
    observacao:plano.fila_pendente?'Há mais documentos: continuar manualmente pelo último NSU após o intervalo de proteção.':'Fila consultada: aguarde o intervalo de proteção. Manifestação fiscal não transmitida.'});
  }catch(e){
   return json(res,503,{ok:false,erro:'Resposta SEFAZ recebida, mas a persistência fiscal não foi confirmada. O NSU anterior foi preservado.',proxima_consulta_em:bloqueio});
  }
 }catch(e){
  return json(res,503,{ok:false,erro:'Falha de preparação da consulta fiscal',codigo:codigoTransporte(e)});
 }
}
module.exports=handler;
module.exports._teste={planoSincronizacaoV545,FISCAL_TABLES,restFiscal,cursorFiscal,cnpjValido,xmlCampo,xmlEnvelopar,parseDistDFe,intervaloFiscal,resumoModulosFiscalV481,evento:'somente-leitura',caminho};