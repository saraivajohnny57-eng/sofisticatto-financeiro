'use strict';
// V549: primeiro evento real, exclusivamente Ciência da Emissão, sequência 1.
// Assinatura XMLDSig sobre XML restrito e canônico, sem texto livre.
// Reserva persistente antes do envio; nunca retransmite.
const crypto=require('node:crypto'),https=require('node:https'),zlib=require('node:zlib');
const forge=require('node-forge');
const trustV553=require('./sefaz-manifestacao-trust-v553');
const portal=require('../portal/secure');
const recuperacao=require('./sefaz-recuperacao-v559');
const gnre=require('./gnre-certificado');
const N='http://www.portalfiscal.inf.br/nfe',D='http://www.w3.org/2000/09/xmldsig#',W=N+'/wsdl/NFeRecepcaoEvento4';
const C='http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const URL='https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx';
const TABLE='sofisticatto_fiscal_eventos',DOC='sofisticatto_dfe_documentos',PONTUAL='sofisticatto_dfe_arquivo_pontual',TYPE='210210';
const TYPES=Object.freeze({'210200':'Confirmacao da Operacao','210210':'Ciencia da Operacao','210220':'Desconhecimento da Operacao','210240':'Operacao nao Realizada'});
function motivo(type,v){v=String(v??'').trim();if(!Object.hasOwn(TYPES,type))fail('Evento inválido.');if(type==='210240'){if(v.length<15||v.length>255||/[\x00-\x1f\x7f]/.test(v))fail('Justificativa de 15 a 255 caracteres, sem quebras de linha.');return v}if(v)fail('Justificativa somente para operação não realizada.');return ''}
function esc(v){return v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
const META='id,chave_acesso,tipo_evento,sequencia,estado,codigo_retorno,protocolo,atualizado_em';
const S=v=>String(v??'').trim();
function fail(message,status=422){throw Object.assign(Error(message),{safe:true,status})}
function tag(s,n){return S(String(s||'').match(new RegExp('<(?:[\\w-]+:)?'+n+'(?:\\s[^>]*)?>([^<]*)<\\/(?:[\\w-]+:)?'+n+'\\s*>','i'))?.[1])}
function block(s,n){return String(s||'').match(new RegExp('<(?:[\\w-]+:)?'+n+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?'+n+'\\s*>','i'))?.[1]||''}
function validKey(k){if(!/^\d{44}$/.test(k)||k.slice(20,22)!=='55')return false;let sum=0,w=2;for(let i=42;i>=0;i--){sum+=Number(k[i])*w;w=w===9?2:w+1}let d=11-sum%11;return Number(k[43])===(d>=10?0:d)}
function dt(){return new Date(Date.now()-10800000).toISOString().slice(0,19)+'-03:00'}
function parts(cnpj,k,dh,type=TYPE,just=''){
 const j=motivo(type,just);
 if(!/^\d{14}$/.test(cnpj)||!validKey(k)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/.test(dh))fail('Dados de assinatura inválidos.');
 const id='ID'+type+k+'01';
 const body='<cOrgao>91</cOrgao><tpAmb>1</tpAmb><CNPJ>'+cnpj+'</CNPJ><chNFe>'+k+'</chNFe><dhEvento>'+dh+'</dhEvento><tpEvento>'+type+'</tpEvento><nSeqEvento>1</nSeqEvento><verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>'+TYPES[type]+'</descEvento>'+(j?'<xJust>'+esc(j)+'</xJust>':'')+'</detEvento>';
 const inf='<infEvento Id="'+id+'">'+body+'</infEvento>';
 const canonical='<infEvento xmlns="'+N+'" Id="'+id+'">'+body+'</infEvento>';
 return {id,inf,canonical};
}
function signedInfo(id,digest){
 return '<SignedInfo xmlns="'+D+'"><CanonicalizationMethod Algorithm="'+C+'"></CanonicalizationMethod><SignatureMethod Algorithm="'+D+'rsa-sha1"></SignatureMethod><Reference URI="#'+id+'"><Transforms><Transform Algorithm="'+D+'enveloped-signature"></Transform><Transform Algorithm="'+C+'"></Transform></Transforms><DigestMethod Algorithm="'+D+'sha1"></DigestMethod><DigestValue>'+digest+'</DigestValue></Reference></SignedInfo>';
}
function sign(cnpj,k,dh,key,cert,type=TYPE,just=''){
 const p=parts(cnpj,k,dh,type,just),digest=crypto.createHash('sha1').update(p.canonical,'utf8').digest('base64'),si=signedInfo(p.id,digest);
 const x=new crypto.X509Certificate(cert),priv=crypto.createPrivateKey(key);
 if(!x.checkPrivateKey(priv)||priv.asymmetricKeyType!=='rsa')fail('Certificado e chave privada não correspondem.');
 const signature=crypto.sign('RSA-SHA1',Buffer.from(si),priv);
 if(!crypto.verify('RSA-SHA1',Buffer.from(si),x.publicKey,signature))fail('Assinatura local não conferida.');
 const event='<envEvento xmlns="'+N+'" versao="1.00"><idLote>'+String(Date.now())+'</idLote><evento versao="1.00">'+p.inf+'<Signature xmlns="'+D+'">'+si.replace(' xmlns="'+D+'"','')+'<SignatureValue>'+signature.toString('base64')+'</SignatureValue><KeyInfo><X509Data><X509Certificate>'+x.raw.toString('base64')+'</X509Certificate></X509Data></KeyInfo></Signature></evento></envEvento>';
 // Namespace padrão em cada nível; não herdar prefixos SOAP no C14N.
 return {event,soap:'<?xml version="1.0" encoding="utf-8"?><Envelope xmlns="http://www.w3.org/2003/05/soap-envelope"><Body><nfeDadosMsg xmlns="'+W+'">'+event+'</nfeDadosMsg></Body></Envelope>'};
}
async function credentials(cnpj){
 const cred=await gnre.credenciais();let key=cred.key,cert=cred.cert;
 if(!key||!cert){
  if(!cred.pfx?.length||!cred.passphrase)fail('A1 indisponível.');
  const p=forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(cred.pfx.toString('binary'))),false,cred.passphrase);
  const keys=[...(p.getBags({bagType:forge.pki.oids.pkcs8ShroudedKeyBag})[forge.pki.oids.pkcs8ShroudedKeyBag]||[]),...(p.getBags({bagType:forge.pki.oids.keyBag})[forge.pki.oids.keyBag]||[])];
  const certs=p.getBags({bagType:forge.pki.oids.certBag})[forge.pki.oids.certBag]||[];
  if(keys.length!==1||!keys[0].key)fail('A1 sem chave privada única.');
  key=forge.pki.privateKeyToPem(keys[0].key);
  const priv=crypto.createPrivateKey(key),matched=certs.map(b=>forge.pki.certificateToPem(b.cert)).filter(pem=>new crypto.X509Certificate(pem).checkPrivateKey(priv));
  if(matched.length!==1)fail('Não foi possível identificar o certificado assinante.');
  cert=matched[0];
 }
 const pems=String(cert).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)||[];
 const priv=crypto.createPrivateKey(key),leaf=pems.find(p=>new crypto.X509Certificate(p).checkPrivateKey(priv));
 if(!leaf)fail('A1 sem certificado correspondente à chave.');
 const m=gnre.metadadosCertificadoPem(leaf);
 if(m.expirado!==false||!m.cnpj||m.cnpj.slice(0,8)!==cnpj.slice(0,8))fail('A1 vencido ou CNPJ-base divergente do destinatário.');
 return {key,cert:leaf,tls:cred.key&&cred.cert?{key:cred.key,cert:cred.cert}:{pfx:cred.pfx,passphrase:cred.passphrase}};
}
// V552: GET WSDL only; no event, DF-e query or cursor change.
function safeError(e,stage){
 const code=String(e?.code||'UNKNOWN');return {etapa:stage,codigo:/^[A-Z0-9_]{1,80}$/.test(code)?code:'UNKNOWN'};
}
function transport(tls,soap=null,ca){
 return new Promise((resolve,reject)=>{
  const started=Date.now();let stage='dns_tcp',count=0,secure=false,finished=false;const chunks=[];
  const opt={method:soap===null?'GET':'POST',...tls,ca,rejectUnauthorized:true,allowPartialTrustChain:false,minVersion:'TLSv1.2',agent:false,headers:soap===null?{'Accept':'text/xml,application/xml'}:{'Content-Type':'application/soap+xml; charset=utf-8; action="'+W+'/nfeRecepcaoEvento"','Content-Length':Buffer.byteLength(soap)}};
  let r,timer;const done=(err,val)=>{if(finished)return;finished=true;clearTimeout(timer);err?reject(Object.assign(Error('Falha de comunicação'),{diagnostico:safeError(err,stage)})):resolve(val)};
  try{r=https.request(soap===null?URL+'?WSDL':URL,opt,res=>{
   stage='http_resposta';res.on('data',buf=>{count+=buf.length;if(count>500000){r.destroy(Object.assign(Error('Resposta excessiva'),{code:'RESPONSE_TOO_LARGE'}));return}chunks.push(buf)});
   res.on('end',()=>done(null,{status:res.statusCode,xml:Buffer.concat(chunks).toString('utf8'),tls_confirmado:secure,ms:Date.now()-started}));res.on('error',e=>done(e));res.on('aborted',()=>done({code:'RESPONSE_ABORTED'}));
  });r.on('socket',s=>{s.on('lookup',e=>{if(!e)stage='tcp'});s.on('connect',()=>{stage='tls'});s.on('secureConnect',()=>{secure=s.authorized===true;stage='aguardando_http'})});r.on('error',e=>done(e));timer=setTimeout(()=>r.destroy(Object.assign(Error('Tempo limite'),{code:'ETIMEDOUT'})),15000);r.end(soap===null?undefined:soap);
  }catch(e){done(e)}
 });
}
function request(soap,tls,ca){return transport(tls,soap,ca)}
async function diagnosticar(cnpj){
 let cert;try{cert=await credentials(cnpj)}catch(e){return {a1:false,diagnostico:safeError(e,'certificado_local'),transmissoes:0}}
 let trust;try{trust=await trustV553.load()}catch(e){return {a1:true,diagnostico:safeError(e,'cadeia_confianca'),transmissoes:0}}
 try{const r=await transport(cert.tls,null,trust.ca);return {a1:true,raiz:trust.raiz,intermediario:trust.intermediario,detalhes_ca:trust.detalhes_ca,tls_confirmado:r.tls_confirmado,http:r.status,ms:r.ms,wsdl_identificado:r.status===200&&/nfeRecepcaoEvento/i.test(r.xml)&&/definitions/i.test(r.xml),transmissoes:0,observacao:'GET WSDL não comprova aceitação de evento nem validação do certificado pelo serviço fiscal.'}}catch(e){return {a1:true,raiz:trust.raiz,intermediario:trust.intermediario,detalhes_ca:trust.detalhes_ca,diagnostico:e.diagnostico||safeError(e,'conexao'),transmissoes:0}}
}
function parse(xml,k,type=TYPE){
 if(typeof xml!=='string'||xml.length>500000||/<!DOCTYPE|<!ENTITY/i.test(xml))return {estado:'resultado_incerto'};
 const lote=block(xml,'retEnvEvento'),loteCodigo=tag(lote,'cStat'),ev=block(block(lote,'retEvento'),'infEvento'),codigo=tag(ev,'cStat'),protocolo=tag(ev,'nProt');
 const confere=tag(lote,'tpAmb')==='1'&&loteCodigo==='128'&&tag(ev,'tpAmb')==='1'&&tag(ev,'cOrgao')==='91'&&tag(ev,'chNFe')===k&&tag(ev,'tpEvento')===type&&tag(ev,'nSeqEvento')==='1';
 if(!confere)return {estado:'resultado_incerto',codigo:loteCodigo||null};
 if(codigo==='135'&&/^\d{15}$/.test(protocolo))return {estado:'confirmado',codigo,protocolo};
 if(['136','573'].includes(codigo)||!/^\d{3}$/.test(codigo))return {estado:'resultado_incerto',codigo:codigo||null};
 return {estado:'rejeitado',codigo,motivo:tag(ev,'xMotivo').slice(0,255)};
}
function docCheck(d,k,cnpj){
 if(!d||d.chave_acesso!==k||d.cnpj_consultado!==cnpj||d.ambiente!=='producao'||!validKey(k)||k.slice(6,20)===cnpj)fail('Documento não corresponde ao destinatário.');
 const xml=zlib.gunzipSync(Buffer.from(d.xml_armazenamento,'base64'),{maxOutputLength:1048576}).toString('utf8');
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))fail('XML inválido.');
 const full=/^procNFe_v[\d.]+\.xsd$/i.test(d.tipo_documento||''),summary=/^resNFe_v[\d.]+\.xsd$/i.test(d.tipo_documento||'');
 if(!full&&!summary)fail('Apenas NF-e e resumos de origem oficial são aptos à manifestação.');
 let emissao,autorizacao,emitente,valor,itens=[],parcelas=[];
 if(full){
  const inf=block(xml,'infNFe'),ide=block(inf,'ide'),emit=block(inf,'emit'),dest=block(inf,'dest'),prot=block(xml,'infProt');
  const id=xml.match(/<(?:[\w-]+:)?infNFe\b[^>]*\bId=["']NFe(\d{44})["']/)?.[1];
  if(id!==k||tag(dest,'CNPJ')!==cnpj||tag(emit,'CNPJ')!==k.slice(6,20)||tag(ide,'mod')!=='55'||tag(ide,'tpAmb')!=='1'||tag(prot,'tpAmb')!=='1'||tag(prot,'chNFe')!==k||!['100','150'].includes(tag(prot,'cStat'))||!/^\d{15}$/.test(tag(prot,'nProt')))fail('XML completo sem autorização/destinatário compatível.');
  emissao=tag(ide,'dhEmi');autorizacao=tag(prot,'dhRecbto');emitente=tag(emit,'xNome');valor=tag(block(inf,'ICMSTot'),'vNF');
  itens=[...inf.matchAll(/<(?:[\w-]+:)?det\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?det\s*>/g)].slice(0,100).map(x=>{const p=block(x[1],'prod');return {codigo:tag(p,'cProd'),descricao:tag(p,'xProd'),quantidade:tag(p,'qCom'),valor:tag(p,'vProd')}});
  parcelas=[...inf.matchAll(/<(?:[\w-]+:)?dup\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?dup\s*>/g)].slice(0,60).map(x=>({numero:tag(x[1],'nDup'),vencimento:tag(x[1],'dVenc'),valor:tag(x[1],'vDup')}));
 }else{
  if(!/<(?:[\w-]+:)?resNFe\b/.test(xml)||tag(xml,'chNFe')!==k||tag(xml,'cSitNFe')!=='1')fail('Resumo não corresponde à NF-e autorizada.');
  emissao=tag(xml,'dhEmi');autorizacao=tag(xml,'dhRecbto');emitente=tag(xml,'xNome');valor=tag(xml,'vNF');
 }
 if(!Number.isFinite(Date.parse(autorizacao))||!Number.isFinite(Number(valor))||!valor)fail('Autorização ou valor não confirmado no documento.');
 const dias=Math.floor((Date.now()-Date.parse(autorizacao))/86400000);
 return {chave:k,numero:String(Number(k.slice(25,34))),emitente:emitente.slice(0,160),emissao,autorizacao,valor,completo:full,dias,limite_ciencia:new Date(Date.parse(autorizacao)+10*86400000).toISOString(),limite_conclusiva:new Date(Date.parse(autorizacao)+90*86400000).toISOString(),itens,parcelas};
}
function allowedHistory(rows,type){return Array.isArray(rows)&&rows.every(e=>e.estado==='confirmado'&&e.tipo_evento==='210210'&&type!=='210210')}
function externalEvents(rows){return (rows||[]).filter(d=>/evento/i.test(d.tipo_documento||'')).map(d=>({tipo_documento:d.tipo_documento,nsu:d.nsu||null,origem:d.origem||'distNSU'}))}
async function handler(req,res,{rest,cnpj,ambiente,fiscalAtivo,json}){
 if(!portal.sameOrigin(req)||!['admin','financeiro'].includes(portal.session(req)?.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
 if(!fiscalAtivo||ambiente!=='producao')return json(res,409,{ok:false,erro:'Banco fiscal de produção independente obrigatório.'});
 const scope='&cnpj=eq.'+cnpj+'&ambiente=eq.producao';
 const docscope='&cnpj_consultado=eq.'+cnpj+'&modelo=eq.nfe&ambiente=eq.producao';
 const action=String(req.query?.operacao||'');
 try{
  if(action==='manifestacao-diagnostico'&&req.method==='GET')return json(res,200,{ok:true,...await diagnosticar(cnpj)});
  const pscope='&cnpj_consultado=eq.'+cnpj+'&ambiente=eq.producao';
  const meta='chave_acesso,nsu,tipo_documento,recebido_em';
  const docsFor=async k=>{
   const f='&chave_acesso=eq.'+k;
   const [d,p]=await Promise.all([rest(DOC,{query:'?select='+meta+f+docscope+'&limit=100'}),rest(PONTUAL,{query:'?select='+meta+',origem'+f+pscope+'&limit=100'})]);return [...d,...p];
  };
  if(action==='manifestacao-listar'&&req.method==='GET'){
   const [d,p,eventos]=await Promise.all([rest(DOC,{query:'?select='+meta+docscope+'&order=nsu.desc&limit=50'}),rest(PONTUAL,{query:'?select='+meta+',origem'+pscope+'&order=recebido_em.desc&limit=50'}),rest(TABLE,{query:'?select='+META+scope+'&order=atualizado_em.desc&limit=100'})]);
   const map=new Map();
   for(const item of [...d,...p]){if(!validKey(item.chave_acesso||'')||item.origem==='importacao_local'||! /^(resNFe|procNFe)_v[\d.]+\.xsd$/i.test(item.tipo_documento))continue;const old=map.get(item.chave_acesso);if(!old||(!/^procNFe/.test(old.tipo_documento)&&/^procNFe/.test(item.tipo_documento)))map.set(item.chave_acesso,item)}
   return json(res,200,{ok:true,documentos:[...map.values()],eventos,eventos_externos:[...d,...p].filter(x=>validKey(x.chave_acesso||'')&&/evento/i.test(x.tipo_documento)),transmissoes:0});
  }
  if(action==='manifestacao-reconciliar'&&req.method==='POST'){
   const k=S(req.body?.chave);if(!validKey(k))fail('Chave NF-e inválida.');
   const keyscope='&chave_acesso=eq.'+k;
   const pending=await rest(TABLE,{query:'?select=id,tipo_evento,sequencia,estado,xml_envio,xml_retorno'+scope+keyscope+'&estado=eq.resultado_incerto&limit=2'});
   if(!Array.isArray(pending)||pending.length!==1||pending[0].sequencia!==1)fail('Não há uma única tentativa incerta apta à reconciliação.',409);
   const e=pending[0];
   if(e.xml_retorno)fail('Há retorno original arquivado; requer conferência individual, sem sobrescrita.',409);
   const cols='tipo_documento,xml_armazenamento';
   const [d,p]=await Promise.all([rest(DOC,{query:'?select='+cols+docscope+keyscope+'&tipo_documento=like.procEventoNFe*&limit=20'}),rest(PONTUAL,{query:'?select='+cols+pscope+keyscope+'&origem=in.(consChNFe,consNSU)&tipo_documento=like.procEventoNFe*&limit=20'})]);
   const proofs=[];
   for(const row of [...d,...p]){try{const raw=zlib.gunzipSync(Buffer.from(row.xml_armazenamento,'base64'),{maxOutputLength:1048576}).toString('utf8');const found=recuperacao.proof(raw,{cnpj,chave:k,tipo:e.tipo_evento,xmlEnvio:e.xml_envio});if(found)proofs.push({found,raw})}catch{}}
   if(!proofs.length)return json(res,200,{ok:true,estado:'resultado_incerto',reconciliado:false,aviso:'Não existe protocolo correspondente nos arquivos oficiais locais. Confira os eventos no Portal Nacional. Não retransmita.',transmissoes:0});
   const unique=new Set(proofs.map(x=>x.found.protocolo)),match=proofs.find(x=>x.found.tentativa_identica);
   if(unique.size!==1||!match)return json(res,200,{ok:true,estado:'resultado_incerto',reconciliado:false,aviso:'Evento oficial encontrado, mas não foi possível vinculá-lo de modo único à assinatura original. Conferência fiscal necessária. Não retransmita.',transmissoes:0});
   const saved=await rest(TABLE,{method:'PATCH',query:'?id=eq.'+encodeURIComponent(e.id)+scope+keyscope+'&estado=eq.resultado_incerto&xml_retorno=is.null',body:{estado:'confirmado',codigo_retorno:'135',protocolo:match.found.protocolo,xml_retorno:match.raw,atualizado_em:new Date().toISOString()}});
   if(!Array.isArray(saved)||saved.length!==1)fail('Registro alterado simultaneamente; confira o histórico.',409);
   return json(res,200,{ok:true,reconciliado:true,estado:'confirmado',protocolo:match.found.protocolo,aviso:'Protocolo recuperado de XML oficial arquivado, com assinatura vinculada à reserva. Nenhum evento retransmitido.',transmissoes:0});
  }
  if(req.method!=='POST'||!['manifestacao-detalhar','manifestacao-preparar','manifestacao-enviar'].includes(action))return json(res,405,{ok:false,erro:'Operação inválida.'});
  const k=S(req.body?.chave);
  if(!validKey(k))fail('Chave NF-e inválida.');
  const f='&chave_acesso=eq.'+k;
  // Só arquivos recebidos da distribuição; não habilita evento a partir de importação local.
  const cols='chave_acesso,nsu,tipo_documento,cnpj_consultado,ambiente,xml_armazenamento';
  const [d,p]=await Promise.all([rest(DOC,{query:'?select='+cols+f+docscope+'&tipo_documento=like.procNFe*&limit=1'}),rest(PONTUAL,{query:'?select='+cols+',origem'+f+pscope+'&origem=in.(consChNFe,consNSU)&tipo_documento=like.procNFe*&limit=1'})]);
  let chosen=d[0]||p[0];
  if(!chosen){const [r,s]=await Promise.all([rest(DOC,{query:'?select='+cols+f+docscope+'&tipo_documento=like.resNFe*&limit=1'}),rest(PONTUAL,{query:'?select='+cols+',origem'+f+pscope+'&origem=in.(consChNFe,consNSU)&tipo_documento=like.resNFe*&limit=1'})]);chosen=r[0]||s[0]}
  const doc=docCheck(chosen,k,cnpj),q='&chave_acesso=eq.'+k+scope;
  const [anteriores,arquivos]=await Promise.all([rest(TABLE,{query:'?select='+META+q}),docsFor(k)]);
  if(!Array.isArray(anteriores))fail('Histórico indisponível.',503);
  const externos=externalEvents(arquivos);
  if(action==='manifestacao-detalhar')return json(res,200,{ok:true,documento:doc,eventos:anteriores,externos,aviso:'Eventos externos: apenas arquivos já recebidos; ausência no arquivo não comprova ausência na SEFAZ. Consulte o Portal Nacional com certificado.'});
  const type=S(req.body?.tipo)||TYPE,just=motivo(type,req.body?.justificativa);
  if(doc.dias<0||Date.now()>Date.parse(type===TYPE?doc.limite_ciencia:doc.limite_conclusiva))fail('Fora da janela geral adotada pelo portal. Consulte o fiscal; prazos especiais e retificações não automatizados.');
  if(!allowedHistory(anteriores,type))return json(res,409,{ok:false,erro:'Existe manifestação conclusiva ou tentativa anterior. Não retransmita; confira o histórico.',eventos:anteriores});
  if(externos.length)fail('Existem eventos externos arquivados. Confira com o fiscal antes de transmitir; envio conservadoramente bloqueado.',409);
  if(req.body?.historicoConferido!==true)fail('Confirme a consulta completa do histórico oficial e a inexistência de manifestação conflitante.',400);
  if(type==='210200'&&req.body?.recebimentoConfirmado!==true)fail('Confirme que a operação ocorreu e a mercadoria foi recebida/conferida.',400);
  const cert=await credentials(cnpj),assinatura=sign(cnpj,k,dt(),cert.key,cert.cert,type,just);
  if(action==='manifestacao-preparar')return json(res,200,{ok:true,documento:doc,tipo:type,descricao:TYPES[type],assinatura_local:true,transmitido:false,justificativa:just});
  if(req.body?.confirmacao!=='EVENTO_REAL_'+type+'_'+k||req.body?.confirmar!==true)fail('Confirmação individual obrigatória.',400);
  let trust;try{trust=await trustV553.load()}catch(e){return json(res,503,{ok:false,erro:'Cadeia de confiança não preparada. Nenhum evento enviado.',diagnostico:safeError(e,'cadeia_confianca')})}
  // Reserva atômica com índice único. Falha de persistência interrompe antes da rede.
  let reserva;try{reserva=await rest(TABLE,{method:'POST',body:{cnpj,ambiente:'producao',chave_acesso:k,tipo_evento:type,sequencia:1,estado:'em_transmissao',xml_envio:assinatura.event,solicitado_por:String(portal.session(req)?.login||'financeiro')}})}catch(e){fail('Reserva não confirmada. Não transmitir novamente; consulte o histórico.',409)}
  if(!Array.isArray(reserva)||reserva.length!==1||!reserva[0].id)fail('Reserva não confirmada. Não transmitir novamente.',503);
  const id=reserva[0].id,save=async body=>rest(TABLE,{method:'PATCH',query:'?id=eq.'+encodeURIComponent(id)+'&estado=eq.em_transmissao',body:{...body,atualizado_em:new Date().toISOString()}});
  let remote;try{remote=await request(assinatura.soap,cert.tls,trust.ca)}catch(e){const diag=e.diagnostico||safeError(e,'conexao');console.error('SEFAZ manifestacao V552',JSON.stringify(diag));await save({estado:'resultado_incerto'}).catch(()=>{});return json(res,502,{ok:false,estado:'resultado_incerto',erro:'Sem retorno confirmado. Não retransmita.',diagnostico:diag,motivo:diag.etapa+' / '+diag.codigo})}
  const result=remote.status===200?parse(remote.xml,k,type):{estado:'resultado_incerto'};
  const saved=await save({estado:result.estado,codigo_retorno:result.codigo||null,protocolo:result.protocolo||null,xml_retorno:remote.xml}).catch(()=>null);
  if(!Array.isArray(saved)||saved.length!==1)return json(res,503,{ok:false,estado:'resultado_incerto',erro:'Retorno não arquivado. Não retransmita.'});
  return json(res,200,{ok:result.estado==='confirmado',...result,transmitido:true,aviso:result.estado==='confirmado'?'Evento registrado e vinculado à NF-e. Protocolo arquivado.':'Não retransmita; confira o resultado no portal oficial.'});
 }catch(e){return json(res,e.safe?e.status:503,{ok:false,erro:e.safe?e.message:'Falha de preparação/consulta. Se houve transmissão, não retransmita.'})}
}
module.exports={handler,_test:{parts,signedInfo,sign,parse,validKey,motivo,allowedHistory,docCheck,externalEvents,safeError}};
