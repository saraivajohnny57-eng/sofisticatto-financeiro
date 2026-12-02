const auth=require('./secure');
const TABLE='/rest/v1/produtos_complementares_faltas_v540';
const CAN_EDIT=new Set(['admin','financeiro','vendedora_rastreio','gerente_rastreio','vendedora']);
function produtoDados(b){const codigo=typeof b.codigo==='string'?b.codigo.trim():'',descricao=typeof b.descricao==='string'?b.descricao.trim():'';if(!/^[A-Za-z0-9._/-]{1,40}$/.test(codigo)||!descricao||descricao.length>250||/[\x00-\x1f]/.test(descricao)||/^[=+@-]/.test(descricao))fail('Confira código e descrição do produto.');return {codigo,descricao}}
async function complementos(q,opt){const r=await auth.db(TABLE+q,opt);return await r.json()}

// V541: consulta restrita à carteira da vendedora. Sem gravação de clientes.
function consultaClientesFaltas(termo,a){
 const v=typeof termo==='string'?termo.trim().replace(/\s+/g,' '):'';
 if(!/^[\p{L}\p{M}\p{N} .&'’-]{2,80}$/u.test(v))fail('Digite de 2 a 80 caracteres do nome.');
 const scope=a.tipo==='vendedora_rastreio'||a.tipo==='vendedora';
 if(!scope&&!['admin','financeiro','gerente_rastreio'].includes(a.tipo))fail('Consulta de clientes não autorizada.',403);
 const id=String(a.vendedora_id??'');
 if(scope&&!/^[A-Za-z0-9-]{1,80}$/.test(id))return null;
 return '/rest/v1/email_clientes?select=nome&ativo=not.is.false&nome=ilike.'+encodeURIComponent('*'+v+'*')+(scope?'&vendedora_id=eq.'+encodeURIComponent(id):'')+'&order=nome.asc&limit=15';
}
const SOURCE='https://gymyltthcegplqzbujrv.supabase.co';
function fail(msg,status=400){throw Object.assign(new Error(msg),{public:true,status})}
function query(body){
 const mode=body?.modo||'codigo',v=typeof body?.termo==='string'?body.termo.trim():'';
 if(mode==='codigo'){if(!/^[A-Za-z0-9._/-]{1,40}$/.test(v))fail('Informe um código válido.')}
 else if(mode==='nome'){if(v.length<3||v.length>60||!/^[\p{L}\p{N} .-]+$/u.test(v))fail('Informe pelo menos três letras ou números.')}
 else fail('Tipo de pesquisa inválido.');
 return 'select=codigo,descricao,numero_caixa,qtde_caixa&order=codigo.asc,id.asc&limit=31&'+(mode==='codigo'?'codigo='+encodeURIComponent('eq.'+v):'descricao='+encodeURIComponent('ilike.*'+v+'*'));
}
function normalize(rows){if(!Array.isArray(rows))throw Error('Resposta inválida');return {itens:rows.slice(0,30).map(r=>({codigo:String(r.codigo??''),descricao:String(r.descricao??''),numero_caixa:r.numero_caixa??null,qtde_caixa:r.qtde_caixa??null})),mais:rows.length>30}}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 try{
 if(req.method!=='POST')fail('Método inválido.',405);
 if(!auth.sameOrigin(req))fail('Origem inválida.',403);
 const u=auth.session(req);if(!u)fail('Sessão necessária.',403);
 const ar=await auth.db('/rest/v1/usuarios?id=eq.'+encodeURIComponent(u.id)+'&select=id,login,tipo,ativo,nome_exibicao,vendedora_id&limit=1');
 const a=ar.ok?(await ar.json())[0]:null;if(!a||a.ativo===false||a.login!==u.login||!a.tipo||a.tipo==='entregador')fail('Usuário sem acesso à consulta de produtos.',403);
 const b=req.body||{},usuario=String(a.nome_exibicao||a.login),pode_editar=CAN_EDIT.has(a.tipo);
 if(b.acao==='perfil')return res.status(200).json({ok:true,usuario,pode_editar,pode_consultar_clientes:['admin','financeiro','gerente_rastreio','vendedora_rastreio','vendedora'].includes(a.tipo)});
 if(b.acao==='buscar-clientes'){
  const path=consultaClientesFaltas(b.termo,a);
  if(!path)return res.status(200).json({ok:true,nomes:[]});
  const cr=await auth.db(path);
  const clientes=await cr.json();
  const nomes=[...new Set(clientes.map(c=>String(c.nome??'').trim()).filter(Boolean))].slice(0,15);
  return res.status(200).json({ok:true,nomes});
 }
 const dados=b.acao==='salvar-produto'?produtoDados(b):null;
 if(dados&&!pode_editar)fail('Sem permissão de cadastro.',403);
 const q=query(dados?{termo:dados.codigo}:b);
 const root=String(process.env.CODIGOS_PRODUTOS_SUPABASE_URL||'').replace(/\/$/,'');
 const key=process.env.CODIGOS_PRODUTOS_SUPABASE_KEY;
 if(root!==SOURCE||!key||!key.startsWith('sb_publishable_'))fail('Conexão independente de produtos não configurada.',503);
 const r=await fetch(root+'/rest/v1/produtos?'+q,{method:'GET',headers:{apikey:key,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Fonte indisponível');
 const original=normalize(await r.json());
 if(dados){
  if(original.itens.length||original.mais)fail('Código já existe no encaixotamento. Edite apenas a descrição da lista.',409);
  const actor=String(a.login),version=b.versao;
  const payload={descricao:dados.descricao,atualizado_por:actor,atualizado_em:new Date().toISOString()};
  let saved;
  if(version==null){
   try{saved=await complementos('?select=codigo,descricao,versao',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({...payload,codigo:dados.codigo,criado_por:actor})})}catch(e){if(e.status===409)fail('Código já cadastrado. Consulte novamente.',409);throw e}
  }else{
   if(!Number.isSafeInteger(version)||version<1)fail('Versão inválida.');
   saved=await complementos('?codigo=eq.'+encodeURIComponent(dados.codigo)+'&versao=eq.'+version+'&select=codigo,descricao,versao',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({...payload,versao:version+1})});
  }
  if(!saved?.length)fail('Produto alterado por outro usuário. Consulte novamente.',409);
  return res.status(200).json({ok:true,item:{...saved[0],origem:'complementar'}});
 }
 const v=String(b.termo).trim(),mode=b.modo||'codigo';
 const filter=mode==='codigo'?'codigo=eq.'+encodeURIComponent(v):'descricao=ilike.'+encodeURIComponent('*'+v+'*');
 const extra=await complementos('?select=codigo,descricao,versao&order=codigo.asc&limit=31&'+filter);
 const known=new Set(original.itens.map(p=>p.codigo));
 const itens=[...original.itens.map(p=>({...p,origem:'encaixotamento'})),...extra.filter(p=>!known.has(p.codigo)).map(p=>({...p,origem:'complementar',numero_caixa:null,qtde_caixa:null}))];
 return res.status(200).json({ok:true,itens:itens.slice(0,30),mais:original.mais||extra.length>30||itens.length>30,usuario,pode_editar});
 }catch(e){return res.status(e.public?e.status:502).json({ok:false,erro:e.public?e.message:(req.body?.acao==='buscar-clientes'?'Consulta de clientes indisponível. Você pode digitar o nome manualmente.':'Cadastro de encaixotamento indisponível. Tente novamente; nenhum dado foi alterado.')})}
};
module.exports._test={query,normalize,produtoDados,CAN_EDIT,consultaClientesFaltas};