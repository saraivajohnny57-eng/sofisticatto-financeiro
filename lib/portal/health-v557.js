'use strict';
// V557: HEAD de disponibilidade dos bancos usados pelo portal, sem dados de usuários.
// Não tenta autenticar em projetos sem configuração explícita. Não faz retry automático.
const refs=[
 {nome:'Financeiro02',ref:'xrtpidsqbfdlgjefuobs',configs:[['FINANCEIRO02_SUPABASE_URL','FINANCEIRO02_SUPABASE_SERVICE_ROLE_KEY','usuarios']]},
 {nome:'Fiscal / relatório produção',ref:'wlsfdjcrruupcixqaqgz',configs:[['FISCAL_SUPABASE_URL','FISCAL_SUPABASE_SERVICE_ROLE_KEY','sofisticatto_dfe_cursor'],['CODIGOS_PRODUTOS_SUPABASE_URL','CODIGOS_PRODUTOS_SUPABASE_KEY','produtos']]},
 {nome:'Produção entrada-saída',ref:'owxdqrnutnrljlmffuld',configs:[['CODIGOS_PRODUTOS_SUPABASE_URL','CODIGOS_PRODUTOS_SUPABASE_KEY','produtos'],['HEALTH_PRODUCAO_URL','HEALTH_PRODUCAO_KEY',null,'HEALTH_PRODUCAO_TABLE']]},
 {nome:'Relatório banco',ref:'drtgtwwsbxrmqcaabzcs',configs:[['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','usuarios'],['HEALTH_RELATORIO_URL','HEALTH_RELATORIO_KEY',null,'HEALTH_RELATORIO_TABLE']]},
 {nome:'Financeiro antigo',ref:'gymyltthcegplqzbujrv',configs:[['HEALTH_LEGADO_URL','HEALTH_LEGADO_KEY',null,'HEALTH_LEGADO_TABLE']]}
];
const cache=new Map(),pending=new Map();
function config(p,env=process.env){
 const base='https://'+p.ref+'.supabase.co';
 for(const [urlName,keyName,defaultTable,tableName] of p.configs){
  const url=String(env[urlName]||'').replace(/\/$/,'');
  const key=String(env[keyName]||'');
  const table=defaultTable||String(env[tableName]||'');
  if(url===base&&key&&/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table))return {url,key,table};
 }
 return null;
}
async function probe(p){
 const c=config(p);if(!c)return {nome:p.nome,estado:'não configurado'};
 const last=cache.get(p.ref);
 if(last&&Date.now()-last.time<300000)return {...last.result,cache:true};
 if(pending.has(p.ref))return pending.get(p.ref);
 const task=(async()=>{
  let result;
  try{
   const headers={apikey:c.key};if(c.key.startsWith('eyJ'))headers.Authorization='Bearer '+c.key;
   const r=await fetch(c.url+'/rest/v1/'+c.table+'?select=*&limit=0',{method:'HEAD',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(2200)});
   result={nome:p.nome,estado:r.ok?'disponível':'indisponível',http:r.status};
  }catch{result={nome:p.nome,estado:'indisponível'}}
  cache.set(p.ref,{time:Date.now(),result});return result;
 })();
 pending.set(p.ref,task);try{return await task}finally{pending.delete(p.ref)}
}
async function check(){return Promise.all(refs.map(probe))}
module.exports={check,_test:{config,refs}};
