'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {plano,projetar}=require('../lib/portal/integracoes-metadados-v602');
const g=require('../lib/integracoes/gestao-rodonaves-v586');
const p=new URLSearchParams({select:'*',order:'created_at.desc',limit:'100'});
test('metadados limitados, cofre e escrita permanecem bloqueados',()=>{
 for(const tipo of ['admin','financeiro'])for(const t of ['integracao_convites','integracao_logs']){const a=plano({tipo},t,'GET',p);assert.equal(a.status,200);assert.ok(!a.path.includes('payload_criptografado'));assert.ok(!a.path.includes('resposta_resumida'));assert.ok(!a.path.includes('mensagem'));assert.equal(plano({tipo},t,'POST',p).status,403);assert.equal(plano({tipo},t,'GET',new URLSearchParams({select:'*,integracao_credenciais(*)'})).status,403)}
 for(const tipo of ['banco','cobranca','gerente_rastreio','vendedora_rastreio','entregador'])assert.equal(plano({tipo},'integracao_convites','GET',p).status,403);
 assert.equal(plano({tipo:'admin'},'integracao_credenciais','GET',p),null);
 assert.equal(plano({tipo:'admin'},'integracao_logs','GET',new URLSearchParams({limit:'101'})).status,400);
 const a=projetar([{id:'x',sucesso:false,mensagem:'senha secreta',resposta_resumida:{token:'teste'}}],plano({tipo:'admin'},'integracao_logs','GET',p));
 assert.ok(!JSON.stringify(a).includes('senha secreta'));assert.ok(!JSON.stringify(a).includes('token'));
});
test('diagnóstico individual não grava nem retorna tokens e mantém autorização',async()=>{
 let calls=[],writes=0,tipo='financeiro';const a={sameOrigin:()=>true,session:()=>({id:'u',login:'operador',tipo}),db:async()=>({json:async()=>[{id:'u',login:'operador',tipo,ativo:true}]})};
 const s={descriptografar:()=>({username:'u-teste',password:'p-teste'}),supabaseRest:async(t,o)=>{if(o.method==='PATCH')writes++;return t==='transportadora_integracoes'?[{convite_id:'i'}]:[{id:'c',convite_id:'i',ambiente:'homologacao',atualizado_em:'2026-12-14T12:35:00Z'}]}};
 const h=g.criarHandler({a,s,timeout:()=>undefined,f:async(url,opt)=>{calls.push({url,body:opt.body});return url.includes('tracking')?{ok:false,status:400,json:async()=>({error_description:'Login ou senha inválidos'})}:{ok:true,status:200,json:async()=>({access_token:'token-privado'})}}});
 async function req(servico){let r;await h({method:'POST',body:{operacao:'testar-servico',servico,username:'ignorado',password:'ignorada'}},{setHeader(){},status(n){this.n=n;return this},json(j){r={status:this.n,j}}});return r}
 let r=await req('Rastreamento');assert.equal(r.j.autenticado,false);assert.equal(calls.length,1);assert.equal(r.j.resultados[0].http_status,400);
 r=await req('Cotação');assert.equal(r.j.autenticado,true);assert.equal(calls.length,2);assert.ok(calls[1].url.includes('quotation'));assert.ok(calls[1].body.includes('password=p-teste'));assert.ok(!JSON.stringify(r.j).includes('token-privado'));assert.equal(writes,0);
 r=await req('outro');assert.equal(r.status,400);assert.equal(calls.length,2);tipo='banco';r=await req('Cotação');assert.equal(r.status,403);assert.equal(calls.length,2);
});
test('admin navega em documentos e fiscal sem alterar demais perfis',()=>{
 const f=fs.readFileSync(require.resolve('../financeiro.js'),'utf8'),d=fs.readFileSync(require.resolve('../lib/portal/data.js'),'utf8'),i=fs.readFileSync(require.resolve('../index.html'),'utf8');
 assert.ok(f.includes('if(btnDoc) btnDoc.style.display=usuarioPodeModuloEmail()'));assert.ok(f.includes('if(usuarioLogado?.tipo==="admin"){'));assert.ok(f.includes('if(!["admin","financeiro"].includes(usuarioLogado?.tipo))return alert("Acesso restrito ao Financeiro e à Administração.")'));assert.ok(d.includes("'gnre_certificados','integracao_credenciais'"));assert.ok(i.includes('r586TestarServico'));
});
