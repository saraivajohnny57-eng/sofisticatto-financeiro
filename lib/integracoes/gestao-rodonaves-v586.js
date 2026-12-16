'use strict';
const auth=require('../portal/secure'),store=require('./_utils');
const cofre=require('./_rodonaves-cofre-v600');
const vercel=require('./_rodonaves-vercel');
const META='_gestaoRodonavesV586';
// V595 — diagnóstico de autenticação sem expor corpo bruto, token ou senha.
function classificarTokenV595(status,ok,dados={}){
 if(ok&&typeof dados.access_token==='string'&&dados.access_token.trim())return 'ok';
 const msg=String(dados.error_description||dados.error||dados.raw||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(status===429)return 'limite';
 if(status>=500)return 'indisponivel';
 if(status===401||/invalid_grant|login ou senha invalid|invalid credentials|invalid password|credencia.*invalid/.test(msg))return 'credencial_recusada';
 if(status===403)return 'acesso_recusado';
 return 'resposta_nao_confirmada';
}
const endpoints=[['Rastreamento','tracking-apigateway',false],['Cotação','quotation-apigateway',true],['Coleta','pickup-apigateway',true],['Destinatário','customer-apigateway',true],['CEP','dne-api',true]];
const idOk=x=>/^[a-zA-Z0-9_-]{1,100}$/.test(String(x??''));
const qs=o=>Object.entries(o).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
function err(status,message){return Object.assign(Error(message),{status,publica:true})}
function candidato(b){
 if(typeof b?.username!=='string'||typeof b?.password!=='string'||!b.username.trim()||!b.password.trim()||b.username.length>250||b.password.length>500||/[\r\n\u0000]/.test(b.username+b.password))throw err(400,'Informe o novo usuário e a senha da API.');
 return {username:b.username.trim(),password:b.password};
}
function meta(c,row){const m=c[META]||{};return {revogados:Array.isArray(m.revogados)?m.revogados.filter(idOk).map(String):[],historico:Array.isArray(m.historico)?m.historico.slice(0,30):[],renovado_em:m.renovado_em||null,referencia_em:m.referencia_em||row.atualizado_em};}
function permitido(u,m){return u.tipo==='admin'||(u.tipo==='financeiro'&&!m.revogados.includes(String(u.id)))}
function registrar(m,u,acao,alvo){return {...m,historico:[{acao,usuario:String(u.login),em:new Date().toISOString(),...(alvo?{alvo}: {})},...m.historico].slice(0,30)}}
async function usuario(req,a){
 if(!a.sameOrigin(req))throw err(403,'Origem não autorizada.');
 const s=a.session(req);if(!s||!idOk(s.id))throw err(401,'Faça login novamente.');
 const rows=await (await a.db('/rest/v1/usuarios?'+qs({id:'eq.'+s.id,select:'id,login,tipo,ativo',limit:1}))).json();
 const u=rows?.[0];if(!u||u.ativo===false||u.login!==s.login||u.tipo!==s.tipo||!['admin','financeiro'].includes(u.tipo))throw err(403,'Usuário sem autorização ativa.');
 return u;
}
async function usuarios(a){const rows=await (await a.db('/rest/v1/usuarios?'+qs({select:'id,login,tipo,ativo',tipo:'eq.financeiro',order:'login.asc',limit:500}))).json();if(!Array.isArray(rows))throw err(503,'Lista indisponível.');return rows.filter(u=>u.ativo!==false&&u.tipo==='financeiro'&&idOk(u.id))}
async function carregar(s){
 const {row,c,naVercel}=await cofre.lerCofre(s);
 return {row,c,naVercel,m:meta(c,row)};
}
async function salvar(ctx,c,s){
 const k=s.criptografar(c),agora=new Date().toISOString();
 const rows=await s.supabaseRest('integracao_credenciais',{method:'PATCH',query:'?'+qs({id:'eq.'+ctx.row.id,convite_id:'eq.'+ctx.row.convite_id,ambiente:'eq.homologacao',atualizado_em:'eq.'+ctx.row.atualizado_em,select:'id,atualizado_em'}),body:{payload_criptografado:k.payload,iv:k.iv,auth_tag:k.tag,atualizado_em:agora}});
 if(!Array.isArray(rows)||rows.length!==1)throw err(409,'Cadastro alterado durante a operação. Abra novamente e confira.');
 return agora;
}
async function testar(c,f,timeout,apenas=null){
 async function um([servico,host,company]){
  try{
   const body=cofre.corpoToken(c,company);
   const r=await f('https://'+host+'.rte.com.br/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body,redirect:'error',cache:'no-store',signal:timeout()});
   const j=await r.json().catch(()=>({}));const diagnostico=classificarTokenV595(r.status,r.ok,j);return {servico,ok:diagnostico==='ok',http_status:r.status,diagnostico};
  }catch{return {servico,ok:false,http_status:null,diagnostico:'conexao_indisponivel'}}
 }
 if(apenas){const escolhido=endpoints.find(e=>e[0]===apenas);if(!escolhido)throw err(400,'Serviço inválido.');return [await um(escolhido)];}
 const primeiro=await um(endpoints[0]);if(!primeiro.ok)return [primeiro];
 return [primeiro,...await Promise.all(endpoints.slice(1).map(um))];
}
function publico(ctx,u,lista){
 const m=ctx.m,ref=m.renovado_em||m.referencia_em,t=Date.parse(ref);
 return {ok:true,variavel_ativa:ctx.naVercel,escrita_configurada:vercel.habilitada(),admin:u.tipo==='admin',renovado_em:m.renovado_em,referencia_em:ref,validade_estimada_em:Number.isFinite(t)?new Date(t+90*86400000).toISOString():null,usuarios:lista.map(x=>({id:x.id,login:x.login,autorizado:permitido(x,m)})),historico:m.historico.map(x=>({acao:String(x.acao||''),usuario:String(x.usuario||''),em:String(x.em||''),alvo:x.alvo?String(x.alvo):undefined}))};
}
function criarHandler({a=auth,s=store,f=globalThis.fetch,timeout=()=>AbortSignal.timeout(8000)}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','no-store');const reply=(status,b)=>res.status(status).json(b);
  try{
   if(!['GET','POST'].includes(req.method))return reply(405,{ok:false,erro:'Método não permitido.'});
   const u=await usuario(req,a),ctx=await carregar(s);
   if(!permitido(u,ctx.m))throw err(403,'Seu acesso à renovação Rodonaves foi revogado pelo administrador.');
   if(req.method==='GET')return reply(200,publico(ctx,u,u.tipo==='admin'?await usuarios(a):[]));
   const b=req.body||{},op=b.operacao;
   if(op==='sincronizar-vercel'){
    if(u.tipo!=='admin')throw err(403,'Somente o administrador pode repetir a sincronização.');
    return reply(200,{ok:true,vercel:await vercel.sincronizar(ctx,s)});
   }
   if(op==='autorizar'){
    if(u.tipo!=='admin')throw err(403,'Somente o administrador pode autorizar ou revogar.');
    if(!idOk(b.usuario_id)||typeof b.autorizado!=='boolean')throw err(400,'Autorização inválida.');
    const alvo=(await usuarios(a)).find(x=>String(x.id)===String(b.usuario_id));if(!alvo)throw err(404,'Usuário financeiro ativo não localizado.');
    const ids=new Set(ctx.m.revogados);if(b.autorizado)ids.delete(String(alvo.id));else ids.add(String(alvo.id));
    await salvar(ctx,{...ctx.c,[META]:registrar({...ctx.m,revogados:[...ids]},u,b.autorizado?'Acesso autorizado':'Acesso revogado',alvo.login)},s);return reply(200,{ok:true});
   }
   if(op==='testar-atuais'){
    // Só lê o cofre já autorizado; não recebe credenciais do navegador nem altera o cadastro.
    if(typeof ctx.c.username!=='string'||!ctx.c.username.trim()||typeof ctx.c.password!=='string'||!ctx.c.password.trim())return reply(409,{ok:false,erro:'Cadastro atual incompleto. Informe as credenciais na renovação.'});
    const resultados=await testar(ctx.c,f,timeout);
    const completos=resultados.length===endpoints.length&&resultados.every(x=>x.ok);
    return reply(completos?200:422,{ok:completos,salvo:false,origem:'cofre_atual',resultados,nao_testados:endpoints.filter(([nome])=>!resultados.some(x=>x.servico===nome)).map(([nome])=>nome),...(completos?{}:{erro:'Autenticação atual não confirmada. O cadastro permanece intacto.'})});
   }
   if(op==='testar-servico'){
    if(!endpoints.some(e=>e[0]===b.servico))throw err(400,'Serviço inválido.');
    if(typeof ctx.c.username!=='string'||!ctx.c.username.trim()||typeof ctx.c.password!=='string'||!ctx.c.password.trim())throw err(409,'Cadastro atual incompleto.');
    const resultados=await testar(ctx.c,f,timeout,b.servico);
    return reply(200,{ok:true,autenticado:resultados[0].ok,salvo:false,resultados,origem:'cofre_atual'});
   }
   if(op==='conferir-cadastro'){const c=candidato(b);return reply(200,{ok:true,corresponde:cofre.mesmoPar(ctx.c,c),origem:'cofre_rodonaves',atualizado_em:ctx.row.atualizado_em});}
   if(!['testar','salvar'].includes(op))throw err(400,'Operação inválida.');
   const c=candidato(b),resultados=await testar(c,f,timeout);
   if(resultados.length!==endpoints.length||resultados.some(x=>!x.ok))return reply(422,{ok:false,erro:'Autenticação não confirmada em todos os serviços. Credenciais anteriores preservadas.',resultados});
   if(op==='testar')return reply(200,{ok:true,salvo:false,resultados});
   const atual=await usuario(req,a);if(!permitido(atual,ctx.m))throw err(403,'Autorização não está ativa.');
   const m=registrar({...ctx.m,renovado_em:new Date().toISOString()},atual,'Credenciais renovadas');
   const atualizado_em=await salvar(ctx,{...ctx.c,...c,[META]:m},s);
   const confirmado=await carregar(s);
   if(!cofre.mesmoPar(confirmado.c,c))throw err(409,'Gravação não confirmada. Atualize a situação e confira o cadastro antes de repetir.');
   const sincronizacao=await vercel.sincronizar(confirmado,s);
   return reply(200,{ok:true,salvo:true,cofre_confirmado:true,resultados,atualizado_em,vercel:sincronizacao});
  }catch(e){return reply(e.publica?e.status:503,{ok:false,erro:e.publica?e.message:'Não foi possível confirmar a operação. Atualize a situação antes de tentar novamente.'})}
 };
}
module.exports=criarHandler();module.exports.criarHandler=criarHandler;

module.exports.classificarTokenV595=classificarTokenV595;
