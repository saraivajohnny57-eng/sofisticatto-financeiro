'use strict';
// Apenas a variável de produção deste projeto. O navegador nunca define o destino.
const endpoint='https://api.vercel.com/v9/projects/prj_TcQRKSssUtTxsv8SmfdFEwoGqNSG/env/Ckch4nZsyUN0qTZ5?teamId=team_ISxJ7Se1xsGM2DxeAt3438bc';
const key='RODONAVES_CREDENCIAIS';
function habilitada(env=process.env){
 return env.VERCEL_ENV==='production' && !!env.RODONAVES_VERCEL_TOKEN?.trim();
}
function ler(row,s,env=process.env){
 if(env.VERCEL_ENV!=='production'||!env[key])return null;
 try{
  const v=JSON.parse(env[key]);
  if(!row.id||!row.convite_id||String(v.id)!==String(row.id)||String(v.convite_id)!==String(row.convite_id))return null;
  const c=s.descriptografar(v);
  if(typeof c?.username!=='string'||!c.username.trim()||typeof c.password!=='string'||!c.password.trim())return null;
  return {username:c.username,password:c.password};
 }catch{return null}
}
async function sincronizar({row,c},s,env=process.env,f=globalThis.fetch){
 if(!habilitada(env))return 'sem_token';
 try{
  const {id,convite_id}=row;
  if(!id||!convite_id||!c.username?.trim()||!c.password?.trim())return 'pendente';
  const {payload,iv,tag}=s.criptografar({username:c.username,password:c.password});
  if(!payload||!iv||!tag)return 'pendente';
  const value=JSON.stringify({id,convite_id,payload_criptografado:payload,iv,auth_tag:tag});
  const r=await f(endpoint,{method:'PATCH',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),
   headers:{Authorization:'Bearer '+env.RODONAVES_VERCEL_TOKEN.trim(),'Content-Type':'application/json'},
   body:JSON.stringify({key,type:'sensitive',target:['production'],value})});
  if(!r.ok)return 'pendente';
  const out=await r.json();
  return out?.key===key&&out.type==='sensitive'&&out.target?.includes('production')?'gravada':'pendente';
 }catch{return 'pendente'}
}
module.exports={ler,habilitada,sincronizar};
