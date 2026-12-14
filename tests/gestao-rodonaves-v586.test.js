'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
async function checks(mod,assert){
 const admin={id:'u1',login:'admin-teste',tipo:'admin',ativo:true},fin={id:'u2',login:'operador-teste',tipo:'financeiro',ativo:true};
 let u=admin,active=true,origin=true,valid=true,stale=false,fail=false,partial=false,calls=[],writes=0;
 let row={id:'c1',convite_id:'i1',ambiente:'homologacao',atualizado_em:'2026-12-01T12:00:00.000Z'},cred={username:'antigo',password:'segredo-antigo',outro:'preservar'};
 const a={sameOrigin:()=>origin,session:()=>u,db:async p=>({json:async()=>p.includes('tipo=eq.financeiro')?[fin]:[{...u,ativo:active}]})};
 const s={descriptografar:()=>JSON.parse(JSON.stringify(cred)),criptografar:o=>({payload:JSON.stringify(o),iv:'iv',tag:'tag'}),supabaseRest:async(table,opt)=>{
  if(table==='transportadora_integracoes')return [{convite_id:'i1'}];
  if(opt.method==='PATCH'){if(stale)return [];if(fail)throw Error('segredo-interno');writes++;cred=JSON.parse(opt.body.payload_criptografado);row={...row,atualizado_em:opt.body.atualizado_em};return [row]}return [row];
 }};
 const f=async(url,opt)=>{calls.push({url,opt});const ok=valid&&!(partial&&url.includes('pickup'));return {ok,status:ok?200:401,json:async()=>({access_token:ok?'token-secreto':undefined})}};
 const handler=mod.criarHandler({a,s,f,timeout:()=>undefined});
 async function req(body){let result;const res={setHeader(){},status(s){this.s=s;return this},json(j){result={status:this.s,body:j}}};await handler({method:body?'POST':'GET',body},res);return result}
 let n=0;function ok(x){n++;assert(x,'cenário '+n)}
 let r=await req();ok(r.status===200&&!JSON.stringify(r.body).includes('segredo-antigo'));ok(r.body.usuarios.length===1&&r.body.usuarios[0].autorizado);
 u=fin;r=await req();ok(r.status===200&&writes===0);
 u=admin;r=await req({operacao:'autorizar',usuario_id:'u2',autorizado:true});ok(r.status===200&&writes===1);
 u=fin;r=await req();ok(r.status===200&&!r.body.admin&&r.body.usuarios.length===0);
 r=await req({operacao:'autorizar',usuario_id:'u2',autorizado:false});ok(r.status===403);
 valid=false;calls=[];r=await req({operacao:'salvar',username:'novo',password:'nova senha'});ok(r.status===422&&calls.length===1&&writes===1&&cred.password==='segredo-antigo');
 valid=true;partial=true;r=await req({operacao:'salvar',username:'novo',password:'nova senha'});ok(r.status===422&&writes===1);
 partial=false;calls=[];r=await req({operacao:'testar',username:'novo',password:' senha & + '});ok(r.status===200&&calls.length===5&&writes===1);ok(!JSON.stringify(r.body).includes('token-secreto'));ok(calls[0].opt.body.includes('password=%20senha%20%26%20%2B%20'));ok(!calls[0].opt.body.includes('companyId')&&calls[1].opt.body.includes('companyId=1'));
 stale=true;r=await req({operacao:'salvar',username:'novo',password:'nova senha'});ok(r.status===409&&writes===1);
 stale=false;fail=true;r=await req({operacao:'salvar',username:'novo',password:'nova senha'});ok(r.status===503&&!JSON.stringify(r.body).includes('segredo-interno')&&writes===1);
 fail=false;r=await req({operacao:'salvar',username:'novo',password:'nova senha'});ok(r.status===200&&writes===2&&cred.password==='nova senha'&&cred.outro==='preservar');ok(cred._gestaoRodonavesV586.historico[0].usuario==='operador-teste');
 r=await req();ok(!!r.body.renovado_em&&!JSON.stringify(r.body).includes('nova senha'));
 active=false;r=await req();ok(r.status===403);active=true;origin=false;r=await req();ok(r.status===403);origin=true;
 u=admin;r=await req({operacao:'autorizar',usuario_id:'u2',autorizado:false});ok(r.status===200);u=fin;r=await req();ok(r.status===403);
 r=await req({operacao:'salvar',username:'novo',password:'teste'});ok(r.status===403&&writes===3);
 u=admin;r=await req({operacao:'autorizar',usuario_id:'u2',autorizado:true});ok(r.status===200);u=fin;r=await req();ok(r.status===200);
 u={...fin,id:'u3',tipo:'banco'};r=await req();ok(r.status===403);
 u={...fin,id:'u4',tipo:'vendedora_rastreio'};r=await req();ok(r.status===403);
 u={...fin,id:'u5',tipo:'cobranca'};r=await req();ok(r.status===403);
 u={...fin,id:'u6',login:'novo-financeiro'};r=await req();ok(r.status===200);
 return n;
}
test('V586: 28 cenários de rotação, autorização por perfil e falha segura',async()=>assert.equal(await checks(require('../lib/integracoes/gestao-rodonaves-v586'),assert.ok),28));
