'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const mod=require('../lib/integracoes/gestao-rodonaves-v586');
test('V595: cofre somente leitura, permissões, falhas e nenhuma credencial exposta',async()=>{
 let calls=[],writes=0,status=200,raw={},tipo='financeiro',revogados=[],origin=true;
 const cred={username:'usuario-ficticio',password:'senha-ficticia',_gestaoRodonavesV586:{revogados}};
 const a={sameOrigin:()=>origin,session:()=>({id:'u1',login:'operador',tipo}),db:async()=>({json:async()=>[{id:'u1',login:'operador',tipo,ativo:true}]})};
 const s={descriptografar:()=>cred,supabaseRest:async(t,o)=>{if(o.method==='PATCH'){writes++;throw Error('escrita indevida')}return t==='transportadora_integracoes'?[{convite_id:'i1'}]:[{id:'c1',atualizado_em:'2026-12-14T12:35:23Z'}]}};
 const f=async(url,o)=>{calls.push(o.body);return {status,ok:status===200,json:async()=>status===200?{access_token:'token-ficticio'}:raw}};
 const h=mod.criarHandler({a,s,f,timeout:()=>undefined});
 async function req(){let out;await h({method:'POST',body:{operacao:'testar-atuais',username:'ignorado',password:'ignorada'}},{setHeader(){},status(v){this.s=v;return this},json(j){out={status:this.s,body:j}}});return out}
 let r=await req();assert.equal(r.status,200);assert.equal(calls.length,5);assert.ok(calls.every(c=>c.includes('password=senha-ficticia')&&!c.includes('ignorada')));assert.equal(writes,0);assert.ok(!/senha-ficticia|usuario-ficticio|token-ficticio/.test(JSON.stringify(r.body)));assert.equal(r.body.salvo,false);
 status=400;raw={error_description:'Login ou senha inválidos. stack secreto'};calls=[];r=await req();assert.equal(r.status,422);assert.equal(calls.length,1);assert.equal(r.body.resultados[0].diagnostico,'credencial_recusada');assert.equal(r.body.nao_testados.length,4);assert.ok(!JSON.stringify(r.body).includes('stack secreto'));
 status=503;calls=[];r=await req();assert.equal(r.body.resultados[0].diagnostico,'indisponivel');assert.equal(calls.length,1);
 status=429;r=await req();assert.equal(r.body.resultados[0].diagnostico,'limite');
 revogados.push('u1');calls=[];r=await req();assert.equal(r.status,403);assert.equal(calls.length,0);revogados.pop();
 tipo='banco';r=await req();assert.equal(r.status,403);assert.equal(calls.length,0);tipo='admin';origin=false;r=await req();assert.equal(r.status,403);assert.equal(writes,0);
});
