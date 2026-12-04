'use strict';
// V549: primeiro evento real, exclusivamente Ciência da Emissão, sequência 1.
// Assinatura XMLDSig sobre XML restrito e canônico, sem texto livre.
// Reserva persistente antes do envio; nunca retransmite.
const crypto=require('node:crypto'),https=require('node:https'),zlib=require('node:zlib');
const forge=require('node-forge');
const portal=require('../portal/secure');
const gnre=require('./gnre-certificado');
const N='http://www.portalfiscal.inf.br/nfe',D='http://www.w3.org/2000/09/xmldsig#',W=N+'/wsdl/NFeRecepcaoEvento4';
const C='http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const URL='https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx';
const TABLE='sofisticatto_fiscal_eventos',DOC='sofisticatto_dfe_documentos',TYPE='210210';
const META='id,chave_acesso,tipo_evento,sequencia,estado,codigo_retorno,protocolo,atualizado_em';
const S=v=>String(v??'').trim();
function fail(message,status=422){throw Object.assign(Error(message),{safe:true,status})}
function tag(s,n){return S(String(s||'').match(new RegExp('<(?:[\\w-]+:)?'+n+'(?:\\s[^>]*)?>([^<]*)<\\/(?:[\\w-]+:)?'+n+'\\s*>','i'))?.[1])}
function block(s,n){return String(s||'').match(new RegExp('<(?:[\\w-]+:)?'+n+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?'+n+'\\s*>','i'))?.[1]||''}
function validKey(k){if(!/^\d{44}$/.test(k)||k.slice(20,22)!=='55')return false;let sum=0,w=2;for(let i=42;i>=0;i--){sum+=Number(k[i])*w;w=w===9?2:w+1}let d=11-sum%11;return Number(k[43])===(d>=10?0:d)}
function dt(){return new Date(Date.now()-10800000).toISOString().slice(0,19)+'-03:00'}
function parts(cnpj,k,dh){
 if(!/^\d{14}$/.test(cnpj)||!validKey(k)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/.test(dh))fail('Dados de assinatura inválidos.');
 const id='ID'+TYPE+k+'01';
 const body='<cOrgao>91</cOrgao><tpAmb>1</tpAmb><CNPJ>'+cnpj+'</CNPJ><chNFe>'+k+'</chNFe><dhEvento>'+dh+'</dhEvento><tpEvento>'+TYPE+'</tpEvento><nSeqEvento>1</nSeqEvento><verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>Ciencia da Operacao</descEvento></detEvento>';
 const inf='<infEvento Id="'+id+'">'+body+'</infEvento>';
 const canonical='<infEvento xmlns="'+N+'" Id="'+id+'">'+body+'</infEvento>';
 return {id,inf,canonical};
}
function signedInfo(id,digest){
 return '<SignedInfo xmlns="'+D+'"><CanonicalizationMethod Algorithm="'+C+'"></CanonicalizationMethod><SignatureMethod Algorithm="'+D+'rsa-sha1"></SignatureMethod><Reference URI="#'+id+'"><Transforms><Transform Algorithm="'+D+'enveloped-signature"></Transform><Transform Algorithm="'+C+'"></Transform></Transforms><DigestMethod Algorithm="'+D+'sha1"></DigestMethod><DigestValue>'+digest+'</DigestValue></Reference></SignedInfo>';
}
function sign(cnpj,k,dh,key,cert){
 const p=parts(cnpj,k,dh),digest=crypto.createHash('sha1').update(p.canonical,'utf8').digest('base64'),si=signedInfo(p.id,digest);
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
 return {key,cert:leaf,tls:cred.pfx?.length?{pfx:cred.pfx,passphrase:cred.passphrase}:{key,cert}};
}
function request(soap,tls){
 return new Promise((resolve,reject)=>{
  let count=0;const chunks=[];
  const r=https.request(URL,{method:'POST',...tls,rejectUnauthorized:true,minVersion:'TLSv1.2',timeout:22000,headers:{'Content-Type':'application/soap+xml; charset=utf-8; action="'+W+'/nfeRecepcaoEvento"','Content-Length':Buffer.byteLength(soap)}},res=>{
   res.on('data',b=>{count+=b.length;if(count>500000){r.destroy(Error('Resposta excessiva'));return}chunks.push(b)});
   res.on('end',()=>resolve({status:res.statusCode,xml:Buffer.concat(chunks).toString('utf8')}));res.on('error',reject);
  });r.on('timeout',()=>r.destroy(Error('Tempo limite')));r.on('error',reject);r.end(soap);
 });
}
function parse(xml,k){
 if(typeof xml!=='string'||xml.length>500000||/<!DOCTYPE|<!ENTITY/i.test(xml))return {estado:'resultado_incerto'};
 const lote=block(xml,'retEnvEvento'),loteCodigo=tag(lote,'cStat'),ev=block(block(lote,'retEvento'),'infEvento'),codigo=tag(ev,'cStat'),protocolo=tag(ev,'nProt');
 const confere=tag(lote,'tpAmb')==='1'&&loteCodigo==='128'&&tag(ev,'tpAmb')==='1'&&tag(ev,'cOrgao')==='91'&&tag(ev,'chNFe')===k&&tag(ev,'tpEvento')===TYPE&&tag(ev,'nSeqEvento')==='1';
 if(!confere)return {estado:'resultado_incerto',codigo:loteCodigo||null};
 if(codigo==='135'&&/^\d{15}$/.test(protocolo))return {estado:'confirmado',codigo,protocolo};
 if(['136','573'].includes(codigo)||!/^\d{3}$/.test(codigo))return {estado:'resultado_incerto',codigo:codigo||null};
 return {estado:'rejeitado',codigo};
}
function docCheck(d,k,cnpj){
 if(!d||!/^resNFe_v[\d.]+\.xsd$/i.test(d.tipo_documento||'')||d.chave_acesso!==k||d.cnpj_consultado!==cnpj||d.ambiente!=='producao')fail('Selecione um resumo de NF-e de entrada recebido pela distribuição oficial.');
 const xml=zlib.gunzipSync(Buffer.from(d.xml_armazenamento,'base64'),{maxOutputLength:1048576}).toString('utf8');
 if(/<!DOCTYPE|<!ENTITY/i.test(xml)||!/<(?:[\w-]+:)?resNFe\b/.test(xml)||tag(xml,'chNFe')!==k||tag(xml,'cSitNFe')!=='1'||k.slice(6,20)===cnpj)fail('Resumo não corresponde a uma NF-e de entrada autorizada.');
 return {chave:k,numero:String(Number(k.slice(25,34))),emitente:tag(xml,'xNome').slice(0,120),emissao:tag(xml,'dhEmi'),valor:tag(xml,'vNF')};
}
async function handler(req,res,{rest,cnpj,ambiente,fiscalAtivo,json}){
 if(!portal.sameOrigin(req)||!['admin','financeiro'].includes(portal.session(req)?.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
 if(!fiscalAtivo()||ambiente!=='producao')return json(res,409,{ok:false,erro:'Banco fiscal de produção independente obrigatório.'});
 const scope='&cnpj=eq.'+cnpj+'&ambiente=eq.producao';
 const docscope='&cnpj_consultado=eq.'+cnpj+'&modelo=eq.nfe&ambiente=eq.producao';
 const action=String(req.query?.operacao||'');
 try{
  if(action==='manifestacao-listar'&&req.method==='GET'){
   const docs=await rest(DOC,{query:'?select=nsu,chave_acesso,tipo_documento,emitente_cnpj,recebido_em&tipo_documento=like.resNFe*'+docscope+'&order=nsu.desc&limit=30'});
   const eventos=await rest(TABLE,{query:'?select='+META+scope+'&order=atualizado_em.desc&limit=60'});
   return json(res,200,{ok:true,documentos:docs,eventos,transmissoes:0});
  }
  if(req.method!=='POST'||!['manifestacao-preparar','manifestacao-enviar'].includes(action))return json(res,405,{ok:false,erro:'Operação inválida.'});
  const k=S(req.body?.chave),nsu=S(req.body?.nsu);
  if(!validKey(k)||!/^\d{15}$/.test(nsu))fail('Chave NF-e ou NSU inválido.');
  const rows=await rest(DOC,{query:'?select=nsu,chave_acesso,tipo_documento,cnpj_consultado,ambiente,xml_armazenamento&nsu=eq.'+nsu+docscope+'&limit=1'});
  const doc=docCheck(rows?.[0],k,cnpj);
  const q='&chave_acesso=eq.'+k+scope;
  const anteriores=await rest(TABLE,{query:'?select='+META+q});
  if(!Array.isArray(anteriores))fail('Histórico de eventos indisponível.',503);
  if(anteriores.length)return json(res,409,{ok:false,erro:'Existe manifestação ou tentativa anterior. Não retransmita.',eventos:anteriores});
  const eventosDfe=await rest(DOC,{query:'?select=tipo_documento&chave_acesso=eq.'+k+docscope+'&tipo_documento=not.like.resNFe*&limit=1'});
  if(eventosDfe?.length)fail('Há XML completo ou evento relacionado. Confira o histórico antes de manifestar.',409);
  const cert=await credentials(cnpj);
  const assinatura=sign(cnpj,k,dt(),cert.key,cert.cert);
  if(action==='manifestacao-preparar')return json(res,200,{ok:true,documento:doc,tipo:TYPE,assinatura_local:true,transmitido:false});
  if(req.body?.confirmacao!=='CIENCIA_REAL_'+k||req.body?.confirmar!==true)fail('Confirmação individual obrigatória.',400);
  // Reserva atômica com índice único. Falha de persistência interrompe antes da rede.
  let reserva;try{reserva=await rest(TABLE,{method:'POST',body:{cnpj,ambiente:'producao',chave_acesso:k,tipo_evento:TYPE,sequencia:1,estado:'em_transmissao',xml_envio:assinatura.event,solicitado_por:String(portal.session(req)?.tipo||'financeiro')}})}catch(e){fail('Reserva não confirmada. Não transmitir novamente; consulte o histórico.',409)}
  if(!Array.isArray(reserva)||reserva.length!==1||!reserva[0].id)fail('Reserva não confirmada. Não transmitir novamente.',503);
  const id=reserva[0].id,save=async body=>rest(TABLE,{method:'PATCH',query:'?id=eq.'+encodeURIComponent(id)+'&estado=eq.em_transmissao',body:{...body,atualizado_em:new Date().toISOString()}});
  let remote;try{remote=await request(assinatura.soap,cert.tls)}catch(e){await save({estado:'resultado_incerto'}).catch(()=>{});return json(res,502,{ok:false,estado:'resultado_incerto',erro:'Sem retorno confirmado. Não retransmita; confira no portal oficial.'})}
  const result=remote.status===200?parse(remote.xml,k):{estado:'resultado_incerto'};
  const saved=await save({estado:result.estado,codigo_retorno:result.codigo||null,protocolo:result.protocolo||null,xml_retorno:remote.xml}).catch(()=>null);
  if(!Array.isArray(saved)||saved.length!==1)return json(res,503,{ok:false,estado:'resultado_incerto',erro:'Retorno não arquivado. Não retransmita.'});
  return json(res,200,{ok:result.estado==='confirmado',...result,transmitido:true,aviso:result.estado==='confirmado'?'Ciência registrada. Respeite o intervalo DF-e antes de consultar o XML.':'Não retransmita; confira o resultado no portal oficial.'});
 }catch(e){return json(res,e.safe?e.status:503,{ok:false,erro:e.safe?e.message:'Falha de preparação/consulta. Se houve transmissão, não retransmita.'})}
}
module.exports={handler,_test:{parts,signedInfo,sign,parse,validKey}};
