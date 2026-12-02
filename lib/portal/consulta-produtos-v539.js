const auth=require('./secure');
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
 const ar=await auth.db('/rest/v1/usuarios?id=eq.'+encodeURIComponent(u.id)+'&select=id,login,tipo,ativo&limit=1');
 const a=ar.ok?(await ar.json())[0]:null;if(!a||a.ativo===false||a.login!==u.login||!a.tipo||a.tipo==='entregador')fail('Usuário sem acesso à consulta de produtos.',403);
 const q=query(req.body||{});
 const root=String(process.env.CODIGOS_PRODUTOS_SUPABASE_URL||'').replace(/\/$/,'');
 const key=process.env.CODIGOS_PRODUTOS_SUPABASE_KEY;
 if(root!==SOURCE||!key||!key.startsWith('sb_publishable_'))fail('Conexão independente de produtos não configurada.',503);
 const r=await fetch(root+'/rest/v1/produtos?'+q,{method:'GET',headers:{apikey:key,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Fonte indisponível');
 return res.status(200).json({ok:true,...normalize(await r.json())});
 }catch(e){return res.status(e.public?e.status:502).json({ok:false,erro:e.public?e.message:'Cadastro de encaixotamento indisponível. Tente novamente; nenhum dado foi alterado.'})}
};
module.exports._test={query,normalize};