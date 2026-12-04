'use strict';
// V553: confiança adicional exclusiva do serviço nacional de manifestação.
// Certificados públicos; nenhum A1 ou dado fiscal é enviado às fontes da CA.
const crypto=require('node:crypto'),https=require('node:https'),tls=require('node:tls');
const ROOT_SHA='6E0BFF069A26994C15DE2C4888CC54AF84882E5495B7FBF66BE9CCFFEC7489F6';
const ROOT_URL='https://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasilv10.crt';
const ROOT_MIRROR='https://ssl.sh/data/pki/roots/iti-brazil-autoridade-certificadora-raiz-brasileira-v10.pem';
const INTER_URL='https://acraiz.icpbrasil.gov.br/credenciadas/SOLUTI/v10/p/AC-SOLUTI-SSL-EV-G4.crt';
let cached;
function error(code){return Object.assign(Error(code),{code})}
function current(x){return Date.parse(x.validFrom)<=Date.now()&&Date.now()<Date.parse(x.validTo)}
function rootValid(x){return x.ca===true&&current(x)&&x.subject===x.issuer&&x.verify(x.publicKey)&&x.fingerprint256.replace(/:/g,'').toUpperCase()===ROOT_SHA}
function intermediateValid(x,root){return x.ca===true&&current(x)&&x.issuer===root.subject&&x.subject!==root.subject&&/CN=AC SOLUTI SSL EV(?:\n|$)/i.test(x.subject)&&x.verify(root.publicKey)}
function download(url){
 return new Promise((resolve,reject)=>{
  let req,timer,done=false;const chunks=[];let size=0;
  function end(e,b){if(done)return;done=true;clearTimeout(timer);e?reject(e):resolve(b)}
  req=https.get(url,{rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false},r=>{
   if(r.statusCode!==200){r.resume();end(error('CA_HTTP_'+r.statusCode));return}
   r.on('data',b=>{size+=b.length;if(size>32768){req.destroy(error('CA_SIZE'));return}chunks.push(b)});
   r.on('end',()=>end(null,Buffer.concat(chunks)));r.on('error',e=>end(e));r.on('aborted',()=>end(error('CA_ABORTED')));
  });req.on('error',e=>end(e));timer=setTimeout(()=>req.destroy(error('CA_TIMEOUT')),5000);
 });
}
async function getRoot(){
 const local=String(process.env.SEFAZ_MANIFESTACAO_CA_V10_BASE64||'').trim();
 if(local){const x=new crypto.X509Certificate(Buffer.from(local,'base64'));if(!rootValid(x))throw error('CA_ROOT_FINGERPRINT');return x}
 const attempt=async url=>{const x=new crypto.X509Certificate(await download(url));if(!rootValid(x))throw error('CA_ROOT_FINGERPRINT');return x};
 try{return await Promise.any([attempt(ROOT_URL),attempt(ROOT_MIRROR)])}catch(e){throw error('CA_ROOT_V10_UNAVAILABLE')}
}
async function load(){
 if(cached&&cached.until>Date.now())return cached.value;
 const inter=download(INTER_URL).then(b=>new crypto.X509Certificate(b)).catch(()=>null);
 const root=await getRoot(),candidate=await inter;
 const valid=!!candidate&&intermediateValid(candidate,root);
 // A raiz é conferida por fingerprint; o intermediário só entra se assinado por ela.
 // Hostname e cadeia continuam sendo verificados pelo Node/OpenSSL.
 const value={ca:[...(typeof tls.getCACertificates==='function'?tls.getCACertificates('default'):tls.rootCertificates),root.toString(),...(valid?[candidate.toString()]:[])],raiz:'ICP-Brasil v10 SHA-256 conferido',intermediario:valid?'AC SOLUTI SSL EV conferida':'não acrescentado (servidor pode enviar sua cadeia)'};
 cached={until:Math.min(Date.now()+3600000,Date.parse(root.validTo),valid?Date.parse(candidate.validTo):Infinity),value};return value;
}
module.exports={load,_test:{rootValid,intermediateValid,ROOT_SHA}};
