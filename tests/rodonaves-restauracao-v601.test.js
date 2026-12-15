'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {criarGerenciadorTokenV599}=require('../lib/integracoes/_rodonaves-token-v599');
test('V601: contrato de autenticação V588 e senha exata do cofre',async()=>{
 let req;
 const g=criarGerenciadorTokenV599({signal:()=>undefined,fetcher:async(url,options)=>{req={url,options};return {ok:true,status:200,text:async()=>JSON.stringify({access_token:'token-simulado',expires_in:300})}}});
 assert.equal(await g.obter({username:'login+teste',password:'senha & + %'}),'token-simulado');
 assert.equal(req.url,'https://tracking-apigateway.rte.com.br/token');
 assert.equal(req.options.method,'POST');
 assert.equal(req.options.body,'auth_type=DEV&grant_type=password&username=login%2Bteste&password=senha+%26+%2B+%25');
 assert.equal(req.options.headers['Content-Type'],'application/x-www-form-urlencoded');
 assert.equal(req.options.redirect,'error');
});
test('fila manual interrompe a Rodonaves, sem confundir NF inexistente com autenticação',()=>{
 const c=fs.readFileSync(require.resolve('../coletas.js'),'utf8');
 const h=new Function(c.slice(c.indexOf('function rastPausarRodonavesV601'))+';return rastPausarRodonavesV601')();
 assert.equal(h({codigo:'RODONAVES_TOKEN_RECUSADO'},400),true);
 assert.equal(h({codigo:'RODONAVES_TOKEN_PAUSADO'},429),true);
 assert.equal(h({codigo:'RODONAVES_CADASTRO'},409),true);
 assert.equal(h({},404),false);assert.equal(h({},400),false);
 assert.ok(c.includes("rota.action==='consultar-rastreio-rodonaves'&&rodonavesPausada"));
 assert.ok(c.includes('bar.value=feitos+pausados'));
});
