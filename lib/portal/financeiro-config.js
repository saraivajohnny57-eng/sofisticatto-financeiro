'use strict';
// Seletor explícito do banco financeiro. Nunca altera as variáveis do banco fiscal.
const FINANCEIRO02='https://xrtpidsqbfdlgjefuobs.supabase.co';
const RELATORIO='https://drtgtwwsbxrmqcaabzcs.supabase.co';
const clean=x=>String(x||'').trim().replace(/\/$/,'');
function selected(env=process.env){
 const value=String(env.PORTAL_FINANCEIRO_ATIVO||'financeiro02').trim().toLowerCase();
 if(!['financeiro02','relatorio-banco'].includes(value))throw Error('Seleção do banco financeiro inválida');
 return value;
}
function raw(env=process.env){
 if(selected(env)==='relatorio-banco'){
  const url=clean(env.SUPABASE_URL),key=String(env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
  if(url!==RELATORIO||!key)throw Error('Banco temporário não configurado corretamente');
  return {url,key};
 }
 return {url:clean(env.FINANCEIRO02_SUPABASE_URL||env.SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL),key:String(env.FINANCEIRO02_SUPABASE_SERVICE_ROLE_KEY||env.SUPABASE_SERVICE_ROLE_KEY||'').trim()};
}
function config(env=process.env){
 if(selected(env)==='relatorio-banco')return raw(env);
 const url=clean(env.FINANCEIRO02_SUPABASE_URL),key=String(env.FINANCEIRO02_SUPABASE_SERVICE_ROLE_KEY||'').trim();
 if(url!==FINANCEIRO02||!key)throw Error('Financeiro02 não configurado no servidor');
 return {url,key};
}
module.exports={FINANCEIRO02,RELATORIO,selected,raw,config};
