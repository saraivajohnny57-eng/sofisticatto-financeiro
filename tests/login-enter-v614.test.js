'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),js=fs.readFileSync(path.join(__dirname,'../financeiro.js'),'utf8');
const start=js.indexOf('let loginEmAndamentoV614=false;'),end=js.indexOf('async function verificarBancosNoLoginV557()',start);
function setup(ok){
 const button={disabled:false,textContent:'Entrar'},fields={login:{value:'teste'},senha:{value:'senha-ficticia'},btnEntrarV614:button};
 let requests=0,entered=0,alerts=[];
 const document={getElementById:id=>fields[id]};
 const fetch=async()=>{requests++;return {ok,json:async()=>ok?{ok:true,usuario:{id:'teste'},bancoUrl:'mock'}:{ok:false,erro:'Login inválido'}}};
 const run=new Function('document','fetch','alert','definirBancoFinanceiroOrigem','localStorage','iniciarSistema','verificarBancosNoLoginV557','console','let usuarioLogado;'+js.slice(start,end)+';return entrar')(document,fetch,x=>alerts.push(x),()=>{}, {setItem(){}},()=>entered++,()=>{}, {error(){}});
 return {run,button,fields,alerts,stats:()=>({requests,entered})};
}
test('formulário usa submit nativo para Enter e clique, sem navegação',()=>{assert.ok(html.includes('onsubmit="event.preventDefault(); entrar(); return false;"'));assert.ok(html.includes('type="submit" id="btnEntrarV614"'));assert.ok(html.includes('type="password" id="senha"'));assert.ok(!html.includes('class="entrar" onclick="entrar()"'))});
test('credenciais válidas usam fluxo original e bloqueiam duplo envio',async()=>{const x=setup(true);await Promise.all([x.run(),x.run()]);assert.deepEqual(x.stats(),{requests:1,entered:1});assert.equal(x.fields.senha.value,'');assert.equal(x.button.disabled,false)});
test('credenciais inválidas não entram e permitem nova tentativa',async()=>{const x=setup(false);await x.run();assert.deepEqual(x.stats(),{requests:1,entered:0});assert.equal(x.button.disabled,false);assert.equal(x.alerts.length,1);await x.run();assert.equal(x.stats().requests,2)});
