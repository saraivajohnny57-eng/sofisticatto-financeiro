'use strict';
// V556 — official Let's Encrypt cross-certificate from
// https://letsencrypt.org/certs/gen-y/root-yr-by-x1.pem
// Updated May 13 2026 certificate (serverAuth EKU). No new trust anchor.
// Only the national manifestation service uses this module.
const crypto=require('node:crypto'),tls=require('node:tls');
const X1_SHA='96BCEC06264976F37460779ACF28C5A7CFE8A3C0AAE11A8FFCEE05C0BDDF08C6';
const YR_SERIAL='F24B6D17F9D9AD7CB1C9FEA78782699F';
const CROSS_PEM="-----BEGIN CERTIFICATE-----\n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\n-----END CERTIFICATE-----";

function err(code){return Object.assign(Error(code),{code})}
function fp(x){return String(x.fingerprint256||'').replace(/:/g,'').toUpperCase()}
function cn(x){return String(x.subject||'').split('\n').find(v=>v.startsWith('CN='))?.slice(3)||''}
function valid(x,now){return x.ca===true&&Date.parse(x.validFrom)<=now&&now<Date.parse(x.validTo)}
function checkCross(x,root,now=Date.now()){
 if(fp(root)!==X1_SHA||!valid(root,now)||cn(root)!=='ISRG Root X1'||root.subject!==root.issuer||!root.verify(root.publicKey))throw err('ISRG_X1_INVALID');
 if(!valid(x,now)||cn(x)!=='Root YR'||String(x.serialNumber).toUpperCase().replace(/^00/,'')!==YR_SERIAL||x.subject===x.issuer||!x.checkIssued(root)||!x.verify(root.publicKey)||!Array.isArray(x.keyUsage)||!x.keyUsage.includes('1.3.6.1.5.5.7.3.1'))throw err('YR_CROSS_INVALID');
 return true;
}
async function load(){
 const defaults=typeof tls.getCACertificates==='function'?tls.getCACertificates('default'):tls.rootCertificates;
 // Require X1 in the actual default trust store. Do not add a self-signed YR.
 const root=defaults.map(p=>new crypto.X509Certificate(p)).find(c=>fp(c)===X1_SHA);
 if(!root)throw err('ISRG_X1_NOT_IN_TRUST_STORE');
 const cross=new crypto.X509Certificate(CROSS_PEM);
 checkCross(cross,root);
 return {ca:[...defaults,cross.toString()],raiz:'ISRG Root X1 — presente na confiança padrão, SHA-256 conferido',intermediario:'Root YR assinado por ISRG Root X1 (13/05/2026)',detalhes_ca:[{label:'Root YR cross-signed',estado:'assinatura, validade, serial e EKU conferidos',cn:cn(cross)}]};
}
module.exports={load,_test:{checkCross,X1_SHA,YR_SERIAL,CROSS_PEM}};
