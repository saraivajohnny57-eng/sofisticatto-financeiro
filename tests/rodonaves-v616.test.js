'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const v=require('../lib/integracoes/_rodonaves-vercel');
const utils=require('../lib/integracoes/_utils');
const cofre=require('../lib/integracoes/_rodonaves-cofre-v600');
const row={id:'teste',convite_id:'convite',atualizado_em:'2026-12-14'};
const c={username:'somente-teste',password:'senha de teste &+ ',historico:'privado'};
const env={VERCEL_ENV:'production',RODONAVES_VERCEL_TOKEN:'simulado'};
process.env.INTEGRATIONS_ENCRYPTION_KEY='test-only-'.repeat(5);
test('Sincronização por PATCH envia somente o par cifrado para a variável de produção',async()=>{
 let value;
 const f=async(url,o)=>{
  assert.equal(new URL(url).origin,'https://api.vercel.com');
  assert.equal(o.method,'PATCH');assert.equal(o.redirect,'error');
  assert.equal(o.headers.Authorization,'Bearer simulado');
  const b=JSON.parse(o.body);value=b.value;
  assert.deepEqual(b.target,['production']);assert.equal(b.type,'sensitive');
  assert.ok(!value.includes(c.password));return Response.json(b);
 };
 assert.equal(await v.sincronizar({row,c},utils,env,f),'gravada');
 const e={...env,RODONAVES_CREDENCIAIS:value};
 assert.deepEqual(v.ler(row,utils,e),{username:c.username,password:c.password});
 assert.equal(v.ler({...row,id:'outro'},utils,e),null);
 assert.equal(v.ler(row,utils,{...e,VERCEL_ENV:'preview'}),null);
 assert.equal(v.ler(row,utils,{...e,RODONAVES_CREDENCIAIS:'invalido'}),null);
});
test('Sem token ou fora de produção não há gravação. Falhas remotas não expõem dados',async()=>{
 let chamadas=0;
 const f=async()=>{chamadas++;throw Error('interno')};
 for(const e of [{VERCEL_ENV:'production'},{...env,VERCEL_ENV:'preview'}])assert.equal(await v.sincronizar({row,c},utils,e,f),'sem_token');
 assert.equal(chamadas,0);assert.equal(await v.sincronizar({row,c},utils,env,f),'pendente');assert.equal(chamadas,1);
});
test('Publicação antiga não reativa senha anterior nem altera permissões',async()=>{
 const k=utils.criptografar(c);
 process.env.VERCEL_ENV='production';
 process.env.RODONAVES_CREDENCIAIS=JSON.stringify({...row,payload_criptografado:k.payload,iv:k.iv,auth_tag:k.tag});
 let atual={...c,historico:'atual'};
 const s={...utils,supabaseRest:async t=>{
 if(t==='transportadora_integracoes')return [{convite_id:row.convite_id}];
 const x=utils.criptografar(atual);return [{...row,payload_criptografado:x.payload,iv:x.iv,auth_tag:x.tag}];
 }};
 let a=await cofre.lerCofre(s);assert.equal(a.naVercel,true);assert.equal(a.c.historico,'atual');
 atual.password='nova';a=await cofre.lerCofre(s);assert.equal(a.naVercel,false);assert.equal(a.c.password,'nova');
});
