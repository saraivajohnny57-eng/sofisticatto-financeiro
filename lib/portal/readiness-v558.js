'use strict';
// Somente o endereço exclusivo do deployment, não o domínio público.
// Verifica permissões e conectividade sem retornar registros, senhas ou chaves.
const financeiro=require('./financeiro-config');
const health=require('./health-v557');
const tables=['usuarios','boletos','cobrancas_bancarias','integracoes_bancarias_titulos','integracoes_bradesco_segredos','gnre_guias_arquivo','coleta_agendamentos','logistica_rastreamentos','contas_pagar_v1','email_envios','central_documentos_v1'];
let cache=null,pending=null;
function allowed(req,env=process.env){
 const expected=String(env.VERCEL_URL||'').toLowerCase();
 const host=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim().toLowerCase();
 return env.VERCEL_ENV==='production'&&expected.endsWith('.vercel.app')&&host===expected;
}
function serviceKey(key){return key.startsWith('sb_secret_')||(()=>{try{return JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString()).role==='service_role'}catch{return false}})()}
async function check(){
 if(cache&&Date.now()-cache.time<60000)return cache.value;
 if(pending)return pending;
 pending=(async()=>{
  try{
   const {url,key}=financeiro.config();
   if(financeiro.selected()!=='relatorio-banco'||!serviceKey(key))return {ok:false,banco:'configuração inválida'};
   const result=await Promise.all(tables.map(async t=>{try{const r=await fetch(url+'/rest/v1/'+t+'?select=id&limit=0',{method:'HEAD',headers:{apikey:key,Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(8000)});return r.ok}catch{return false}}));
   const status=await health.check().catch(()=>[]);
   return {ok:result.every(Boolean),banco:'relatorio-banco',tabelasOk:result.filter(Boolean).length,tabelasTotal:tables.length,financeiro02:status.find(x=>x.nome==='Financeiro02')?.estado||'não verificado',fiscal:status.find(x=>x.nome==='Fiscal / relatório produção')?.estado||'não verificado'};
  }catch{return {ok:false,banco:'configuração indisponível'}}
 })();
 try{const value=await pending;cache={time:Date.now(),value};return value}finally{pending=null}
}
module.exports={allowed,check};
