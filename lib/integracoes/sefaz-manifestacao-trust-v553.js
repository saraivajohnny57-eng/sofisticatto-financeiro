'use strict';
// V553: confiança adicional exclusiva do serviço nacional de manifestação.
// Certificados públicos; nenhum A1 ou dado fiscal é enviado às fontes da CA.
const crypto=require('node:crypto'),https=require('node:https'),tls=require('node:tls');
const ROOT_SHA='6E0BFF069A26994C15DE2C4888CC54AF84882E5495B7FBF66BE9CCFFEC7489F6';
const ROOT_URL='https://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasilv10.crt';
const ROOT_MIRROR='https://ssl.sh/data/pki/roots/iti-brazil-autoridade-certificadora-raiz-brasileira-v10.pem';
const SOURCES=[
 ['SOLUTI G4','https://acraiz.icpbrasil.gov.br/credenciadas/SOLUTI/v10/p/AC-SOLUTI-SSL-EV-G4.crt',/^AC SOLUTI SSL EV(?: G4)?$/i],
 ['SOLUTI G3','https://acraiz.icpbrasil.gov.br/credenciadas/SOLUTI/v10/p/AC-SOLUTI-SSL-EV-G3.crt',/^AC SOLUTI SSL EV(?: G3)?$/i],
 ['SOLUTI G2','https://acraiz.icpbrasil.gov.br/credenciadas/SOLUTI/v10/p/AC-SOLUTI-SSL-EV-G2.crt',/^AC SOLUTI SSL EV(?: G2)?$/i],
 ['SERPRO SSLv1 ITI','https://acraiz.icpbrasil.gov.br/credenciadas/SERPRO/v10/p/AC-SERPRO-SSLv1-v10.crt',/^Autoridade Certificadora do SERPRO SSL\s*v1$/i],
 ['VALID SSL','https://acraiz.icpbrasil.gov.br/credenciadas/VALID/v10/p/AC-VALID-SSL-EV.crt',/^AC VALID SSL EV$/i],
 ['CERTISIGN G4','https://acraiz.icpbrasil.gov.br/credenciadas/CERTISIGN/v10/p/AC-Certisign-ICP-Brasil-SSL-EV-G4.crt',/^AC Certisign ICP-Brasil SSL EV(?: G4)?$/i]
];
let cached;
function error(code){return Object.assign(Error(code),{code})}
function current(x){return Date.parse(x.validFrom)<=Date.now()&&Date.now()<Date.parse(x.validTo)}
function rootValid(x){return x.ca===true&&current(x)&&x.subject===x.issuer&&x.verify(x.publicKey)&&x.fingerprint256.replace(/:/g,'').toUpperCase()===ROOT_SHA}
function cn(x){return String(x.subject||'').split('\n').find(v=>v.startsWith('CN='))?.slice(3)||''}
function intermediateProblem(x,root,pattern){
 if(x.ca!==true)return 'CA_NOT_CA';
 if(!current(x))return 'CA_EXPIRED';
 if(x.subject===root.subject||!x.checkIssued(root)||!x.verify(root.publicKey))return 'CA_WRONG_ISSUER';
 if(!pattern.test(cn(x)))return 'CA_SUBJECT_MISMATCH';
 return null;
}
function intermediateValid(x,root,pattern=SOURCES[0][2]){return !intermediateProblem(x,root,pattern)}
function safeCode(e){const s=String(e?.code||'CA_DOWNLOAD_OR_PARSE');return /^[A-Z0-9_]{1,80}$/.test(s)?s:'CA_DOWNLOAD_OR_PARSE'}
function download(url,ca,redirects=0){
 return new Promise((resolve,reject)=>{
  let req,timer,done=false;const chunks=[];let size=0;
  function end(e,b){if(done)return;done=true;clearTimeout(timer);e?reject(e):resolve(b)}
  req=https.get(url,{...(ca?{ca}:{}),rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false},r=>{
   if([301,302,307,308].includes(r.statusCode)&&r.headers.location&&redirects<1){
    r.resume();let next;try{next=new URL(r.headers.location,url)}catch{return end(error('CA_REDIRECT_INVALID'))}
    if(next.protocol!=='https:'||next.origin!==new URL(url).origin||next.username||next.password)return end(error('CA_REDIRECT_REJECTED'));
    done=true;clearTimeout(timer);download(next.href,ca,redirects+1).then(resolve,reject);return;
   }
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
 const root=await getRoot();
 const defaults=typeof tls.getCACertificates==='function'?tls.getCACertificates('default'):tls.rootCertificates;
 const base=[...defaults,root.toString()];
 const results=await Promise.all(SOURCES.map(async ([label,url,pattern])=>{
  try{
   const x=new crypto.X509Certificate(await download(url,base));
   const reason=intermediateProblem(x,root,pattern);
   return reason?{label,estado:reason,cn:cn(x).slice(0,180)}:{label,estado:'OK',cn:cn(x).slice(0,180),x};
  }catch(e){return {label,estado:safeCode(e)}}
 }));
 const candidates=results.filter(r=>r.x);
 // A raiz continua fixada por SHA-256; intermediários oficiais somente após
 // conferir validade, emissão e assinatura pela mesma raiz. TLS estrito.
 const value={ca:[...base,...candidates.map(r=>r.x.toString())],raiz:'ICP-Brasil v10 SHA-256 conferido',intermediario:candidates.map(r=>r.label).join(', ')||'nenhum acrescentado',detalhes_ca:results.map(({label,estado,cn})=>({label,estado,cn}))};
 cached={until:Math.min(Date.now()+(candidates.length?3600000:60000),Date.parse(root.validTo),...candidates.map(r=>Date.parse(r.x.validTo))),value};return value;
}
module.exports={load,_test:{rootValid,intermediateValid,intermediateProblem,ROOT_SHA,SOURCES}};
