'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
async function checks(m,assert){
 let n=0;const ok=x=>{n++;assert(x,'cenário '+n)};
 ok(m.tipo({transportadora_nome:'Braspress'})==='braspress');
 ok(m.tipo({transportadora_nome:'Caiapó',api_versao:'SSW'})==='ssw');
 ok(m.tipo({transportadora_nome:'Correios',api_versao:'SSW'})===null);
 ok(m.tipo({transportadora_nome:'Indefinida',integracao_tipo:'webservice'})===null);
 const v=m.candidato({tipo:'ssw'},{c:{ssw_dominio:'ABC'}},{nf:'51308',password:' teste '});ok(v.alteracoes.ssw_senha_rastreio==='teste'&&!('password' in v.alteracoes));
 let calls=0,valid=true,wrong=false;
 const f=async(url,opt)=>{calls++;return {ok:valid,status:valid?200:401,json:async()=>({documento:{header:{nro_nf:wrong?12:51308},tracking:[{ocorrencia:'Em trânsito'}]}})}};
 ok((await m.testar({tipo:'ssw'},v,f,()=>null)).ok);wrong=true;ok(!(await m.testar({tipo:'ssw'},v,f,()=>null)).ok);valid=false;ok(!(await m.testar({tipo:'ssw'},v,f,()=>null)).ok);
 let actor={id:'f1',tipo:'financeiro',login:'teste',ativo:true},writes=0,cred={ssw_dominio:'ABC',password:'antiga',ssw_senha_rastreio:'antiga383'},row={id:'c1',atualizado_em:'2026-12-01',convite_id:'i1'};
 const a={sameOrigin:()=>true,session:()=>actor,db:async()=>({json:async()=>[actor]})};
 const s={supabaseRest:async(t,o)=>t==='transportadora_integracoes'?[{convite_id:'i1',transportadora_nome:'Caiapó',api_versao:'SSW',ambiente_atual:'producao'}]:t==='integracao_convites'?[]:o.method==='PATCH'?(writes++,cred=JSON.parse(o.body.payload_criptografado),[row]):[row],descriptografar:()=>cred,criptografar:c=>({payload:JSON.stringify(c),iv:'i',tag:'t'})};
 const h=m.criarHandler({a,s,f,timeout:()=>null});
 async function req(body){let out;await h({method:body?'POST':'GET',body,query:{}},{setHeader(){},status(x){this.x=x;return this},json(y){out={status:this.x,body:y}}});return out}
 let r=await req();ok(r.status===200&&!JSON.stringify(r.body).includes('antiga'));
 actor={...actor,tipo:'banco'};r=await req();ok(r.status===403);actor={...actor,tipo:'financeiro'};
 r=await req({id:'bad',operacao:'salvar'});ok(r.status===409&&writes===0);
 r=await req({id:'i1',operacao:'salvar',nf:'51308',password:'nova'});ok(r.status===422&&writes===0);
 valid=true;wrong=false;r=await req({id:'i1',operacao:'testar',nf:'51308',password:'nova'});ok(r.status===200&&writes===0);
 r=await req({id:'i1',operacao:'salvar',nf:'51308',password:'nova'});ok(r.status===200&&writes===1&&cred.password==='antiga'&&cred.ssw_senha_rastreio==='nova');
 return n;
}
test('V588: seleção de cofre, teste de rastreio e autorização',async()=>assert.equal(await checks(require('../lib/integracoes/gestao-transportadoras-v588'),assert.ok),14));
