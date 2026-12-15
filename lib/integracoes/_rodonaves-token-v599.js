'use strict';
const crypto=require('node:crypto');
// V601 — requisição de token restaurada da V588, com limites de segurança atuais.
function criarGerenciadorTokenV599({fetcher=(...a)=>fetch(...a),now=()=>Date.now(),signal=()=>AbortSignal.timeout(10000)}={}){
 const cache=new Map(),salt=crypto.randomBytes(32);
 const key=c=>crypto.createHmac('sha256',salt).update(JSON.stringify([c.username,c.password])).digest('hex');
 const falha=(msg,status,codigo='RODONAVES_TOKEN_FALHA')=>Object.assign(new Error('Rodonaves: '+msg),{httpStatus:status,codigo});
 async function obter(c){
  if(typeof c?.username!=='string'||!c.username.trim()||typeof c?.password!=='string'||!c.password.trim())throw falha('cadastro incompleto. Confira em Gerenciar APIs.',409);
  for(const [k,v] of cache)if(!v.promise&&Math.max(v.expira||0,v.bloqueado||0)<=now())cache.delete(k);
  const k=key(c),ant=cache.get(k);
  if(ant?.bloqueado>now())throw falha('autenticação temporariamente pausada após recusa. Confira em Gerenciar APIs.',429,'RODONAVES_TOKEN_PAUSADO');
  if(ant?.token&&ant.expira>now())return ant.token;
  if(ant?.promise)return ant.promise;
  if(cache.size>=32)throw falha('limite local de autenticações simultâneas.',429,'RODONAVES_TOKEN_PAUSADO');
  const entry={};cache.set(k,entry);
  entry.promise=Promise.resolve().then(async()=>{
   try{
  const body=new URLSearchParams({
    auth_type:"DEV",
    grant_type:"password",
    username:c.username,
    password:c.password
  });
  const r=await fetcher("https://tracking-apigateway.rte.com.br/token",{
    method:"POST",
    headers:{
      "Content-Type":"application/x-www-form-urlencoded",
      "Accept":"application/json"
    },
    body:body.toString(),redirect:"error",cache:"no-store",signal:signal()
  });
    const texto=await r.text();let d={};try{d=texto?JSON.parse(texto):{}}catch{d={raw:texto}}
    if(!r.ok||typeof d.access_token!=='string'||!d.access_token.trim()){
     const msg=String(d.error_description||d.error||d.raw||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),status=r.status;
     const recusa=status===401||status===403||status===429||/invalid_grant|login ou senha invalid|invalid credentials|invalid password|credencia.*invalid/.test(msg);
     const detalhe=status===429?'limite de tentativas; aguarde.':status>=500?'serviço de autenticação indisponível.':status===403?'acesso recusado.':recusa?'login ou senha recusados. Confira em Gerenciar APIs → Rodonaves.':'autenticação não confirmada. Confira em Gerenciar APIs → Rodonaves.';
     throw falha(detalhe,status>=400?status:502,recusa?'RODONAVES_TOKEN_RECUSADO':'RODONAVES_TOKEN_FALHA');
    }
    const sec=Number(d.expires_in),ttl=Number.isFinite(sec)&&sec>30?Math.min(sec-30,3600)*1000:0;
    if(ttl){entry.token=d.access_token;entry.expira=now()+ttl}
    return d.access_token;
   }catch(e){
    entry.bloqueado=now()+(e.codigo==='RODONAVES_TOKEN_RECUSADO'?900000:60000);
    if(e.codigo)throw e;throw falha('sem resposta válida do serviço de autenticação.',502);
   }finally{delete entry.promise;if(!entry.token&&!entry.bloqueado)cache.delete(k)}
  });
  return entry.promise;
 }
 function invalidar(c,t){const k=key(c),entry=cache.get(k);if(entry?.token===t)cache.set(k,{bloqueado:now()+900000})}
 return {obter,invalidar};
}
const g=criarGerenciadorTokenV599();
module.exports={criarGerenciadorTokenV599,gerarTokenTracking:c=>g.obter(c),invalidarTokenTracking:(c,t)=>g.invalidar(c,t)};
