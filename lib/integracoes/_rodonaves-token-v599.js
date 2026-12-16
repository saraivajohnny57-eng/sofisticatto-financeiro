'use strict';
const crypto=require('node:crypto');
// V601 — requisição de token restaurada da V588, com limites de segurança atuais.
const servicos=new Map([
 ['tracking-apigateway','Rastreio'],['pickup-apigateway','Coleta'],
 ['quotation-apigateway','Cotação'],['dne-api','CEP'],['customer-apigateway','Destinatário']
]);
function criarGerenciadorTokenV599({host='tracking-apigateway',fetcher=(...a)=>fetch(...a),now=()=>Date.now(),signal=()=>AbortSignal.timeout(10000)}={}){
 if(!servicos.has(host))throw Error('Serviço Rodonaves desconhecido');
 const nome=servicos.get(host);
 const cache=new Map(),salt=crypto.randomBytes(32);
 const key=c=>crypto.createHmac('sha256',salt).update(JSON.stringify([c.username,c.password])).digest('hex');
 const falha=(msg,status,codigo='RODONAVES_TOKEN_FALHA')=>Object.assign(new Error('Rodonaves ('+nome+'): '+msg),{httpStatus:status,codigo});
 async function obter(c){
  if(typeof c?.username!=='string'||!c.username.trim()||typeof c?.password!=='string'||!c.password.trim())throw falha('cadastro incompleto. Confira em Gerenciar APIs.',409);
  for(const [k,v] of cache)if(!v.promise&&Math.max(v.expira||0,v.bloqueado||0)<=now())cache.delete(k);
  const k=key(c),ant=cache.get(k);
  if(ant?.bloqueado>now())throw falha('aguarde '+Math.ceil((ant.bloqueado-now())/1000)+' s para tentar autenticar novamente.',429,'RODONAVES_TOKEN_PAUSADO');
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
  if(host!=='tracking-apigateway')body.set('companyId','1');
  const r=await fetcher('https://'+host+'.rte.com.br/token',{
    method:"POST",
    headers:{
      "Content-Type":"application/x-www-form-urlencoded",
      "Accept":"application/json"
    },
    body:body.toString(),redirect:"error",cache:"no-store",signal:signal()
  });
    const texto=await r.text();let d={};try{d=texto?JSON.parse(texto):{}}catch{d={raw:texto}}
    if(!r.ok||typeof d.access_token!=='string'||!d.access_token.trim()){
     const msg=String(d.error_description||d.error||d.Message||d.message||d.raw||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),status=r.status;
     const recusa=status===401||status===403||status===429||/invalid_grant|login ou senha invalid|invalid credentials|invalid password|credencia.*invalid/.test(msg);
     const detalhe=status===429?'limite de tentativas; aguarde.':status>=500?'serviço de autenticação indisponível.':status===403?'acesso recusado.':recusa?'login ou senha recusados. Confira em Gerenciar APIs → Rodonaves.':'autenticação não confirmada. Confira em Gerenciar APIs → Rodonaves.';
     throw falha(detalhe,status>=400?status:502,recusa?'RODONAVES_TOKEN_RECUSADO':'RODONAVES_TOKEN_FALHA');
    }
    const sec=Number(d.expires_in),ttl=Number.isFinite(sec)&&sec>30?Math.min(sec-30,host==='tracking-apigateway'?3600:60)*1000:0;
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
// Cada serviço usa seu próprio token. Nenhuma operação de negócio é reenviada.
const gerentes=new Map([...servicos.keys()].map(host=>[host,criarGerenciadorTokenV599({host})]));
const g=gerentes.get('tracking-apigateway');
function tokenServico(host,cred){return gerentes.get(host).obter(cred)}
const gerarTokenPickup=cred=>tokenServico('pickup-apigateway',cred);
module.exports={gerarTokenPickup,tokenServico,criarGerenciadorTokenV599,gerarTokenTracking:c=>g.obter(c),invalidarTokenTracking:(c,t)=>g.invalidar(c,t)};
