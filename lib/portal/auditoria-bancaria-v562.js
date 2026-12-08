'use strict';
const auth=require('./secure'),rules=require('../../seguranca-emissao-v562'),crypto=require('node:crypto');
const table='auditoria_bancaria_v562';
const portal=()=>'/rest/v1/'+table;
function error(message,status){return Object.assign(Error(message),{publicStatus:status});}
async function ativo(req,roles=rules.roles){
 if(req.method!=='POST'||!auth.sameOrigin(req))throw error('Operação exige sessão autenticada do portal.',403);
 const u=auth.session(req);if(!u||!roles.includes(u.tipo))throw error('Sessão ou perfil sem autorização bancária.',403);
 const r=await auth.db('/rest/v1/usuarios?'+new URLSearchParams({id:'eq.'+u.id,select:'id,login,tipo,ativo',limit:'1'}));
 const a=(await r.json())[0];if(!a||a.ativo===false||a.login!==u.login||a.tipo!==u.tipo)throw error('Usuário sem autorização ativa.',403);
 return a;
}
async function iniciar(req,banco,action,amb){
 const a=await ativo(req,amb==='producao'?rules.roles:['admin','financeiro']);
 const body=req.body||{},x=rules.bancoCampos(banco,body),problema=amb==='producao'?rules.motivoBanco(banco,body,action):'';
 const id=crypto.randomUUID(),n=Number(x.valor);
 const item={id,banco,ambiente:amb,acao:action,usuario_id:String(a.id),usuario_login:a.login,usuario_tipo:a.tipo,referencia:String(x.referencia||'').trim().toUpperCase().slice(0,80),numero_nf:String(x.documento||'').slice(0,80),cliente_nome:String(body.nome||'').slice(0,180),relatorio_id:body.relatorio_id?String(body.relatorio_id).slice(0,80):null,valor:Number.isFinite(n)&&Math.abs(n)<1e12?n:null,origem:body.relatorio_id?'relatorio_financeiro':'emissao_direta_ou_piloto',finalidade:amb!=='producao'?'homologacao':problema?'revisao_necessaria':'cobranca_comercial',estado:problema?'bloqueado':'iniciado',motivo:problema||null};
 // Persistir antes de qualquer envio. Sem confirmação do banco de auditoria, não emitir.
 try{await auth.db(portal(),{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(item)});}catch(e){if(e.status===409)throw error('Já existe tentativa em andamento para este título. Confira o histórico antes de repetir.',409);throw error('Auditoria indisponível. Nenhuma emissão foi iniciada.',503);}
 if(problema)throw error(problema,422);
 return {id,usuario:a.login};
}
async function finalizar(reg,estado,http,nosso){
 if(!reg)return false;
 try{await auth.db(portal()+'?id=eq.'+encodeURIComponent(reg.id),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({estado,http_status:Number.isInteger(Number(http))&&http!=null?Number(http):null,nosso_numero:nosso?String(nosso).slice(0,80):null,finalizado_em:new Date().toISOString()})});return true;}catch{console.error('[V562] Auditoria de resultado pendente',reg.id);return false;}
}
module.exports={ativo,iniciar,finalizar,session:auth.session};
