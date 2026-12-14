'use strict';
const auth=require('../portal/secure'),store=require('./_utils');
const {validarDocumentoSSW}=require('./_ssw-validacao');
const META='_gestaoTransportadorasV588';
const idOk=x=>/^[a-zA-Z0-9_-]{1,100}$/.test(String(x??''));
const norm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const dig=x=>String(x??'').replace(/\D/g,'');
const qs=o=>'?'+Object.entries(o).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
function err(status,message){return Object.assign(Error(message),{status,publica:true})}
async function user(req,a){
 if(!a.sameOrigin(req))throw err(403,'Origem não autorizada.');
 const s=a.session(req);if(!s||!idOk(s.id))throw err(401,'Faça login novamente.');
 const r=await (await a.db('/rest/v1/usuarios'+qs({id:'eq.'+s.id,select:'id,login,tipo,ativo',limit:1}))).json();
 const u=Array.isArray(r)?r[0]:null;
 if(!u||u.ativo===false||u.login!==s.login||u.tipo!==s.tipo||!['admin','financeiro'].includes(u.tipo))throw err(403,'Acesso restrito ao administrador e Financeiro.');
 return u;
}
function tipo(x){const n=norm(x.transportadora_nome);if(/braspress/.test(n))return 'braspress';if(/rodonaves|correios|\balfa\b|uni[aã]o/.test(n))return null;if(/ssw/i.test(x.api_versao||'')||/ssw/i.test(x.integracao_tipo||''))return 'ssw';return null;}
async function catalogo(s){
 const rows=await s.supabaseRest('transportadora_integracoes',{query:'?select=convite_id,transportadora_nome,integracao_tipo,api_versao,ambiente_atual&limit=500'});
 const conv=await s.supabaseRest('integracao_convites',{query:'?select=id,transportadora_nome&transportadora_nome=ilike.*Braspress*&limit=20'});
 if(!Array.isArray(rows)||!Array.isArray(conv))throw err(503,'Catálogo indisponível.');
 const all=[...rows,...conv.filter(x=>!rows.some(y=>y.convite_id===x.id)).map(x=>({...x,convite_id:x.id}))];
 return all.filter(x=>idOk(x.convite_id)).map(x=>({id:String(x.convite_id),nome:String(x.transportadora_nome||''),tipo:tipo(x),ambiente:String(x.ambiente_atual||'producao').toLowerCase()}));
}
async function carregar(s,entry){
 if(!entry.tipo||(entry.tipo==='ssw'&&entry.ambiente!=='producao'))throw err(422,'Integração sem renovação automática habilitada.');
 const rows=await s.supabaseRest('integracao_credenciais',{query:qs({select:'id,convite_id,ambiente,payload_criptografado,iv,auth_tag,atualizado_em',convite_id:'eq.'+entry.id,ambiente:'eq.producao',limit:2})});
 if(!Array.isArray(rows)||rows.length!==1||!idOk(rows[0].id)||!rows[0].atualizado_em)throw err(409,'Não existe um cadastro de produção único neste cofre. Nenhuma alteração realizada.');
 const row=rows[0],c=s.descriptografar(row);if(!c||typeof c!=='object'||Array.isArray(c))throw err(409,'Cofre indisponível.');
 const m=c[META]||{};return {row,c,m};
}
function texto(x){if(typeof x!=='string'||!x.trim()||x.length>500||/[\r\n\u0000]/.test(x))throw err(400,'Preencha os campos obrigatórios sem quebras de linha.');return x;}
function candidato(entry,ctx,b){
 const nf=String(b.nf||'').trim();if(!/^\d{1,9}$/.test(nf))throw err(400,'Informe uma NF-e real já transportada por esta empresa para testar.');
 if(entry.tipo==='braspress'){
  const cnpj=dig(ctx.c.braspress_cnpj);if(cnpj.length!==14)throw err(409,'CNPJ Braspress não configurado no cofre.');
  const username=texto(b.username).trim(),password=texto(b.password);if(username.includes(':'))throw err(400,'Usuário Basic Auth inválido.');
  return {nf,cnpj,alteracoes:{username,password}};
 }
 const dominio=String(ctx.c.ssw_dominio||'').trim().toUpperCase(),cnpj=dig(ctx.c.ssw_cnpj_rastreio||'05451985000195');
 if(!/^[A-Z0-9]{3}$/.test(dominio)||cnpj.length!==14)throw err(409,'Domínio ou CNPJ de rastreio SSW não configurado.');
 return {nf,cnpj,dominio,alteracoes:{ssw_senha_rastreio:texto(b.password).trim()}};
}
async function testar(entry,v,f,timeout){
 let r,j;
 try{
  if(entry.tipo==='braspress'){
   const basic=Buffer.from(v.alteracoes.username+':'+v.alteracoes.password,'utf8').toString('base64');
   r=await f('https://api.braspress.com/v3/tracking/byNf/'+v.cnpj+'/'+v.nf+'/json',{headers:{Authorization:'Basic '+basic,Accept:'application/json'},redirect:'error',cache:'no-store',signal:timeout()});
   j=await r.json();
   const ok=r.ok&&Array.isArray(j?.conhecimentos)&&j.conhecimentos.length>0&&!j.erro&&!j.error;
   return {ok,http_status:r.status,servico:'Rastreamento Braspress'};
  }
  r=await f('https://ssw.inf.br/api/tracking',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({cnpj:v.cnpj,tipo_doc:'E',nro_nf:Number(v.nf),sigla_emp:v.dominio,senha:v.alteracoes.ssw_senha_rastreio}),redirect:'error',cache:'no-store',signal:timeout()});
  j=await r.json();
  const docs=[...(j?.documento?[j.documento]:[]),...(Array.isArray(j?.documentos)?j.documentos.map(x=>x.documento||x):[]),...(j?.header?[j]:[])];
  const identidade=validarDocumentoSSW(j,{numero_nfe:v.nf});
  const eventos=docs.length===1&&Array.isArray(docs[0]?.tracking)&&docs[0].tracking.some(x=>x?.ocorrencia||x?.descricao);
  const ok=r.ok&&j?.success!==false&&identidade.ok&&identidade.numeroNfe===String(Number(v.nf))&&eventos&&!/senha|negad|nao autorizad|inval/.test(norm([j?.message,j?.mensagem,j?.erro_msg].join(' ')));
  return {ok:!!ok,http_status:r.status,servico:'Rastreamento SSW (opção 383)'};
 }catch{return {ok:false,http_status:r?.status||null,servico:entry.tipo==='braspress'?'Rastreamento Braspress':'Rastreamento SSW'}}
}
function criarHandler({a=auth,s=store,f=globalThis.fetch,timeout=()=>AbortSignal.timeout(10000)}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','no-store');const reply=(status,b)=>res.status(status).json(b);
  try{
   if(!['GET','POST'].includes(req.method))return reply(405,{ok:false,erro:'Método não permitido.'});
   const u=await user(req,a),list=await catalogo(s);
   if(req.method==='GET'&&!req.query?.id)return reply(200,{ok:true,transportadoras:list});
   const b=req.method==='GET'?req.query:req.body||{};
   const matches=list.filter(x=>x.id===b.id);if(matches.length!==1)throw err(409,'Cadastro não identificado de forma única.');
   const entry=matches[0],ctx=await carregar(s,entry);
   const revogados=Array.isArray(ctx.m.revogados)?ctx.m.revogados:[],historico=Array.isArray(ctx.m.historico)?ctx.m.historico:[];
   if(u.tipo!=='admin'&&revogados.includes(String(u.id)))throw err(403,'Acesso revogado.');
   if(req.method==='GET'){
    let usuarios=[];
    if(u.tipo==='admin'){
     const rows=await (await a.db('/rest/v1/usuarios'+qs({select:'id,login,tipo,ativo',tipo:'eq.financeiro',limit:500}))).json();
     if(!Array.isArray(rows))throw err(503,'Lista de usuários indisponível.');
     usuarios=rows.filter(x=>x.tipo==='financeiro'&&x.ativo!==false&&idOk(x.id)).map(x=>({id:x.id,login:x.login,autorizado:!revogados.includes(String(x.id))}));
    }
    return reply(200,{ok:true,admin:u.tipo==='admin',nome:entry.nome,tipo:entry.tipo,renovado_em:ctx.m.renovado_em||null,usuarios,historico:historico.map(x=>({acao:String(x.acao||''),usuario:String(x.usuario||''),em:String(x.em||''),alvo:String(x.alvo||'')}))});
   }
   const op=b.operacao;let novo,acao,alvo='',resultado;
   let rev=[...revogados];
   if(op==='autorizar'){
    if(u.tipo!=='admin'||!idOk(b.usuario_id)||typeof b.autorizado!=='boolean')throw err(403,'Somente administrador pode alterar permissões.');
    const rows=await (await a.db('/rest/v1/usuarios'+qs({id:'eq.'+b.usuario_id,select:'id,login,tipo,ativo',limit:1}))).json();
    const v=rows?.[0];if(!v||String(v.id)!==String(b.usuario_id)||v.tipo!=='financeiro'||v.ativo===false)throw err(404,'Financeiro ativo não localizado.');
    rev=rev.filter(x=>x!==String(v.id));if(!b.autorizado)rev.push(String(v.id));
    acao=b.autorizado?'Acesso autorizado':'Acesso revogado';alvo=v.login;novo={};
   }else{
    if(!['testar','salvar'].includes(op))throw err(400,'Operação inválida.');
    const v=candidato(entry,ctx,b);resultado=await testar(entry,v,f,timeout);
    if(!resultado.ok)return reply(422,{ok:false,erro:'Teste não confirmou o acesso. Credenciais anteriores preservadas. Confira a NF e os dados da API.',resultado});
    if(op==='testar')return reply(200,{ok:true,salvo:false,resultado});
    novo=v.alteracoes;acao='Credenciais renovadas';
   }
   await user(req,a);
   const agora=new Date().toISOString(),m={...ctx.m,revogados:rev,renovado_em:op==='salvar'?agora:ctx.m.renovado_em||null,historico:[{acao,usuario:u.login,em:agora,alvo},...historico].slice(0,30)};
   const k=s.criptografar({...ctx.c,...novo,[META]:m});
   const rows=await s.supabaseRest('integracao_credenciais',{method:'PATCH',query:qs({id:'eq.'+ctx.row.id,convite_id:'eq.'+entry.id,ambiente:'eq.producao',atualizado_em:'eq.'+ctx.row.atualizado_em,select:'id'}),body:{payload_criptografado:k.payload,iv:k.iv,auth_tag:k.tag,atualizado_em:agora}});
   if(!Array.isArray(rows)||rows.length!==1)throw err(409,'Cadastro alterado durante a operação. Consulte novamente.');
   return reply(200,{ok:true,salvo:op==='salvar',resultado});
  }catch(e){return reply(e.publica?e.status:503,{ok:false,erro:e.publica?e.message:'Não foi possível confirmar a operação. Consulte o cadastro antes de repetir.'})}
 };
}
module.exports=criarHandler();module.exports.criarHandler=criarHandler;module.exports.tipo=tipo;module.exports.candidato=candidato;module.exports.testar=testar;
