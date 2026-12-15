'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const cofre=require('../lib/integracoes/_rodonaves-cofre-v600');
const mod=require('../lib/integracoes/gestao-rodonaves-v586');
test('cofre único, alteração persistente, comparação local e separação por transportadora',async()=>{
 let calls=[],writes=0,requests=0,duplicate=false,cred={username:'antigo',password:'anterior',outro:'preservado'},row={id:'c1',convite_id:'r1',ambiente:'homologacao',atualizado_em:'2026-12-14T12:00:00Z'};
 const s={descriptografar:()=>({...cred}),criptografar:x=>({payload:JSON.stringify(x),iv:'iv',tag:'tag'}),supabaseRest:async(t,o)=>{
 calls.push([t,o.query]);if(t==='transportadora_integracoes')return duplicate?[{convite_id:'r1'},{convite_id:'r2'}]:[{convite_id:'r1'}];if(t==='frete_transportadoras')return [{id:'t1'}];
 if(o.method==='PATCH'){writes++;cred=JSON.parse(o.body.payload_criptografado);row={...row,atualizado_em:o.body.atualizado_em};return [row]}return [row]}};
 const a={sameOrigin:()=>true,session:()=>({id:'u1',login:'financeiro',tipo:'financeiro'}),db:async()=>({json:async()=>[{id:'u1',login:'financeiro',tipo:'financeiro',ativo:true}]})};
 const h=mod.criarHandler({a,s,f:async()=>{requests++;return {ok:true,status:200,json:async()=>({access_token:'token-teste'})}},timeout:()=>undefined});
 async function req(body){let r;await h({method:'POST',body},{setHeader(){},status(n){this.n=n;return this},json(j){r={status:this.n,j}}});return r}
 let r=await req({operacao:'conferir-cadastro',username:'antigo',password:'anterior'});assert.equal(r.j.corresponde,true);assert.equal(requests,0);assert.equal(writes,0);assert.ok(!JSON.stringify(r.j).includes('anterior'));
 r=await req({operacao:'conferir-cadastro',username:'novo',password:'nova & + senha'});assert.equal(r.j.corresponde,false);assert.equal(requests,0);
 r=await req({operacao:'salvar',username:'novo',password:'nova & + senha'});assert.equal(r.status,200);assert.equal(r.j.cofre_confirmado,true);assert.equal(writes,1);assert.equal(requests,5);
 assert.equal((await cofre.contexto(s)).cred.password,'nova & + senha');assert.equal((await cofre.credenciais('r1',s)).username,'novo');assert.equal(cred.outro,'preservado');
 assert.ok(calls.filter(x=>x[0]==='integracao_credenciais').every(x=>x[1].includes('convite_id=eq.r1')&&x[1].includes('ambiente=eq.homologacao')));
 await assert.rejects(cofre.credenciais('outra',s),/Vínculo/);duplicate=true;await assert.rejects(cofre.contexto(s),/única/);
 assert.equal(cofre.corpoToken({username:'a',password:'b & + c'}),'auth_type=DEV&grant_type=password&username=a&password=b%20%26%20%2B%20c');
});
test('rotas operacionais usam a mesma fonte sem fallback',()=>{
 for(const p of ['_rodonaves-tracking','_rodonaves-pickup','cotar-rodonaves','agendar-coleta-rodonaves','agendar-coleta-rodonaves-endereco','verificar-cobertura','testar-rodonaves-auth']){
 const src=fs.readFileSync(require.resolve('../lib/integracoes/'+p+'.js'),'utf8');assert.ok(src.includes('_rodonaves-cofre-v600'));assert.ok(!src.includes('ambiente=eq.producao'));assert.ok(!src.includes('RODONAVES_PASSWORD'))}
 const ui=fs.readFileSync(require.resolve('../index.html'),'utf8');assert.ok(ui.includes('r586Conferir'));assert.match(ui,/gestao-rodonaves-v586\.js\?v=(?:600-cofre-unico|602-servico)/);
});
