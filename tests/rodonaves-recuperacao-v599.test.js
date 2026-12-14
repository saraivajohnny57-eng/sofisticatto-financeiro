'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {criarGerenciadorTokenV599}=require('../lib/integracoes/_rodonaves-token-v599');
const {consultarRodonavesLocalV599,pausarRodonavesV599}=require('../lib/integracoes/_rodonaves-lote-v599');
const c={username:'usuario-simulado',password:'senha & + simulada'};
const response=(status,data)=>({status,ok:status>=200&&status<300,text:async()=>JSON.stringify(data)});
test('token válido, concorrência, expiração e credencial diferente',async()=>{
 let t=0,calls=0;
 const g=criarGerenciadorTokenV599({now:()=>t,signal:()=>undefined,fetcher:async(url,opt)=>{calls++;assert.equal(url,'https://tracking-apigateway.rte.com.br/token');assert.equal(new URLSearchParams(opt.body).get('auth_type'),'DEV');assert.equal(new URLSearchParams(opt.body).get('grant_type'),'password');assert.equal(new URLSearchParams(opt.body).get('password'),c.password);return response(200,{access_token:'token-'+calls,expires_in:3600})}});
 assert.deepEqual(await Promise.all([g.obter(c),g.obter(c),g.obter(c)]),['token-1','token-1','token-1']);assert.equal(calls,1);assert.equal(await g.obter(c),'token-1');
 t=3570001;assert.equal(await g.obter(c),'token-2');assert.equal(await g.obter({...c,username:'novo'}),'token-3');g.invalidar(c,'token-2');await assert.rejects(g.obter(c),e=>e.codigo==='RODONAVES_TOKEN_PAUSADO');assert.equal(calls,3);
});
test('recusa HTTP 400, pausa, novo login e retomada',async()=>{
 let t=0,calls=0,ok=false;const g=criarGerenciadorTokenV599({now:()=>t,signal:()=>undefined,fetcher:async()=>{calls++;return ok?response(200,{access_token:'token',expires_in:120}):response(400,{error_description:'Login ou senha inválidos. stack senha-secreta'})}});
 await assert.rejects(g.obter(c),e=>e.codigo==='RODONAVES_TOKEN_RECUSADO'&&!e.message.includes('senha-secreta'));
 await assert.rejects(g.obter(c),e=>e.codigo==='RODONAVES_TOKEN_PAUSADO');assert.equal(calls,1);
 ok=true;assert.equal(await g.obter({...c,username:'outro'}),'token');t=900001;assert.equal(await g.obter(c),'token');assert.equal(calls,3);
});
test('validade ausente não fica em cache, falha de rede não vira sucesso',async()=>{
 let calls=0;const g=criarGerenciadorTokenV599({signal:()=>undefined,fetcher:async()=>{calls++;return response(200,{access_token:'token'})}});
 await g.obter(c);await g.obter(c);assert.equal(calls,2);
 const fail=criarGerenciadorTokenV599({signal:()=>undefined,fetcher:async()=>{throw Error('segredo')}});await assert.rejects(fail.obter(c),e=>e.codigo==='RODONAVES_TOKEN_FALHA'&&!e.message.includes('segredo'));
});
test('lote interno preserva autenticação e pausa apenas falhas de token',async()=>{
 const r=await consultarRodonavesLocalV599(async(req,res)=>{assert.equal(req.headers['x-integrations-admin-key'],'admin-simulado');assert.equal(req.query.nfe,'51234');res.status(400).json({codigo:'RODONAVES_TOKEN_RECUSADO'})},new URLSearchParams({nfe:'51234'}),'admin-simulado');
 assert.equal(r.ok,false);assert.equal(r.status,400);assert.equal(pausarRodonavesV599(await r.json()),true);assert.equal(pausarRodonavesV599({codigo:'RODONAVES_TOKEN_PAUSADO'}),true);assert.equal(pausarRodonavesV599({codigo:'RODONAVES_TOKEN_FALHA'}),true);assert.equal(pausarRodonavesV599({httpStatus:404}),false);assert.equal(pausarRodonavesV599({codigo:'SSW_TRANSPORTADORA_AMBIGUA'}),false);
});
