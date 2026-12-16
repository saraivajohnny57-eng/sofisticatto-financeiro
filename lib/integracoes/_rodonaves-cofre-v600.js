'use strict';
// V616: a variável só fornece o par quando coincide com a versão ativa do cofre.
const vercel=require('./_rodonaves-vercel');
// "homologacao" é o identificador legado do registro usado na operação real.
const store=require('./_utils');
const idOk=x=>/^[a-zA-Z0-9_-]{1,100}$/.test(String(x??''));
const qs=o=>Object.entries(o).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
const fail=m=>Object.assign(Error(m),{status:409,httpStatus:409,publica:true,codigo:'RODONAVES_CADASTRO'});
async function obterIntegracao(s=store){
 const i=await s.supabaseRest('transportadora_integracoes',{query:'?select=*&transportadora_nome=ilike.*Rodonaves*&limit=2'});
 if(!Array.isArray(i)||i.length!==1||!idOk(i[0].convite_id))throw fail('Cadastro Rodonaves não identificado de forma única.');
 return i[0];
}
async function lerCofre(s=store,esperado=null,integracao=null){
 const i=integracao||await obterIntegracao(s);
 if(!idOk(i.convite_id)||(esperado!==null&&String(esperado)!==String(i.convite_id)))throw fail('Vínculo da Rodonaves não corresponde ao cadastro ativo.');
 const rows=await s.supabaseRest('integracao_credenciais',{query:'?'+qs({select:'id,convite_id,ambiente,payload_criptografado,iv,auth_tag,atualizado_em',convite_id:'eq.'+i.convite_id,ambiente:'eq.homologacao',limit:2})});
 if(!Array.isArray(rows)||rows.length!==1||!idOk(rows[0].id)||!rows[0].atualizado_em)throw fail('Cadastro ativo da Rodonaves não identificado.');
 const row=rows[0];
 if((row.convite_id&&String(row.convite_id)!==String(i.convite_id))||(row.ambiente&&row.ambiente!=='homologacao'))throw fail('Vínculo do cofre inconsistente.');
 const c=s.descriptografar(row);
 if(!c||typeof c!=='object'||Array.isArray(c))throw fail('Cofre da Rodonaves indisponível.');
 const par=vercel.ler(row,s);
 const naVercel=!!par&&mesmoPar(c,par);
 // Permissões e histórico sempre vêm do cadastro atual, inclusive após rollback.
 return {integracao:i,row,c:naVercel?{...c,...par}:c,naVercel};
}
function validarPar(c){
 if(typeof c?.username!=='string'||!c.username.trim()||typeof c?.password!=='string'||!c.password.trim())throw fail('Usuário ou senha da Rodonaves ausente. Use Gerenciar APIs.');
 return c;
}
async function credenciais(conviteId,s=store){return validarPar((await lerCofre(s,conviteId)).c)}
async function contexto(s=store){
 const {integracao,c,row}=await lerCofre(s);
 const t=await s.supabaseRest('frete_transportadoras',{query:'?select=id,nome&nome=ilike.*Rodonaves*'});
 return {conviteId:integracao.convite_id,transportadoraIds:(t||[]).map(x=>x.id),cred:validarPar(c),atualizado_em:row.atualizado_em};
}
function corpoToken(c,company=false){const p={auth_type:'DEV',grant_type:'password',username:c.username,password:c.password};if(company)p.companyId='1';return qs(p)}
function mesmoPar(a,b){return typeof a?.username==='string'&&typeof a?.password==='string'&&a.username===b?.username&&a.password===b?.password}
module.exports={obterIntegracao,lerCofre,credenciais,contexto,corpoToken,mesmoPar};
