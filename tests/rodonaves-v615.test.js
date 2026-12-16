'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const utils=require('../lib/integracoes/_utils');
const cred={username:'teste',password:'somente+teste & %'};
const requests=[];
utils.exigirAdmin=()=>true;
utils.descriptografar=()=>cred;
utils.supabaseRest=async table=>{
 if(table==='transportadora_integracoes')return [{convite_id:'teste'}];
 if(table==='integracao_credenciais')return [{id:'id',atualizado_em:'2026-12-01'}];
 if(table==='rodonaves_cidades_cache')return [{cidade_id:123}];
 return [];
};
const cotar=require('../lib/integracoes/cotar-rodonaves');
const agendar=require('../lib/integracoes/agendar-coleta-rodonaves');
const {gerarTokenTracking,gerarTokenPickup}=require('../lib/integracoes/_rodonaves-token-v599');
async function run(handler,body){
 let result;
 await handler({method:'POST',body},{status(){return this},json(data){result=data}});
 return result;
}
test('Coleta recusada não envia pedido, não vaza o retorno e pausa só o serviço afetado',async t=>{
 t.mock.method(global,'fetch',async(url,opt)=>{
  requests.push(url);
  const p=new URLSearchParams(opt.body);
  assert.equal(p.get('password'),cred.password);
  if(url.includes('pickup')){
   assert.equal(p.get('companyId'),'1');
   return Response.json({Message:'Login ou senha inválidos. detalhe interno'},{status:400});
  }
  assert.equal(p.has('companyId'),false);
  return Response.json({access_token:'rastreio',expires_in:3600});
 });
 const r=await run(agendar,{protocol_id:1,schedule_date:'2027-01-01'});
 assert.equal(r.codigo,'RODONAVES_TOKEN_RECUSADO');
 assert.match(r.erro,/Coleta/);assert.doesNotMatch(r.erro,/detalhe interno/);
 await assert.rejects(gerarTokenPickup(cred),e=>e.codigo==='RODONAVES_TOKEN_PAUSADO'&&e.message.includes(' s '));
 assert.equal(await gerarTokenTracking(cred),'rastreio');
 assert.equal(requests.length,2);
 assert.ok(requests.every(url=>url.endsWith('/token')));
});
test('Cotação concorrente reaproveita autenticação e não chama DNE com CEPs conhecidos',async t=>{
 const urls=[];
 t.mock.method(global,'fetch',async(url,opt)=>{
  urls.push(url);
  if(url.endsWith('/token')){
   assert.equal(new URLSearchParams(opt.body).get('companyId'),'1');
   return Response.json({access_token:'cotacao',expires_in:300});
  }
  assert.equal(opt.headers.Authorization,'Bearer cotacao');
  return Response.json({Message:'simulado'},{status:400});
 });
 const body={cpf_cnpj_destino:'00000000000',cep_destino:'12345678',peso_total:1,valor_nf:10,volumes:1};
 await Promise.all([run(cotar,body),run(cotar,body)]);
 assert.equal(urls.filter(x=>x.endsWith('/token')).length,1);
 assert.equal(urls.length,3);
 assert.ok(urls.every(x=>x.startsWith('https://quotation-apigateway.rte.com.br/')));
});
